import json

import pytest
from gmail_support import desk
from seed import SEED_DIR, load_seed

from backend import db

SEED_COUNT = len(json.loads((SEED_DIR / "conversations.json").read_text()))
OWNER = "manager@agency.com"
REVIEWER = "ava@gmail.com"


@pytest.fixture
def client(desk):
    agency = desk.register(OWNER, "agency")
    token = db.workspace_id.set(agency)
    try:
        load_seed()
        yield desk.client
    finally:
        db.workspace_id.reset(token)


def link_reviewer(desk):
    client = desk.client
    link = client.post("/api/creators/ava-chen/invite").raise_for_status().json()["invitationUrl"]
    desk.register(REVIEWER)
    client.post("/api/invitations/respond", json={
        "token": link.split("#invite=")[1], "accept": True,
    }).raise_for_status()
    desk.switch(OWNER)


def test_workspace_returns_seeded_data(client):
    data = client.get("/api/workspace").json()
    assert len(data["profiles"]) == 4
    assert len(data["messages"]) == SEED_COUNT
    first = data["messages"][0]
    for field in ("id", "brand", "message", "fee", "status"):
        assert field in first
    assert "reply" not in first and "draft" not in data["edits"][first["id"]]


def test_loading_twice_creates_no_duplicates(client):
    load_seed()
    load_seed()
    assert len(client.get("/api/messages").json()) == SEED_COUNT


def change(client, revision, **patch):
    return client.patch(
        "/api/messages/Northline/edit",
        json={"expectedRevision": revision, "commandId": f"cmd-{revision}", **patch},
    )


def test_edit_is_saved_and_merged(client):
    draft = {
        "text": "First draft",
        "to": "mia@northline.example",
        "cc": "agent@example.org",
    }
    assert change(client, 0, draft=draft).is_success
    assert change(client, 1, star=True).is_success
    load_seed()
    edit = client.get("/api/messages/Northline").json()["edit"]
    assert edit["draft"] == draft
    assert edit["viewerFlags"]["manager"]["star"]
    assert edit["revision"] == 2
    assert change(client, 1, star=True).json()["replay"]
    assert change(client, 1, star=False).status_code == 409


def test_approve_keeps_exact_reply(client):
    draft = {
        "text": "Thanks! Paid usage needs a separate fee.",
        "to": "mia@northline.example",
    }
    assert change(client, 0, draft=draft).is_success
    approval = {"commandId": "approve", "expectedRevision": 1, "version": 1}
    assert client.post("/api/messages/Northline/approve", json=approval).is_success
    assert client.post("/api/messages/Northline/approve", json=approval).json()[
        "replay"
    ]
    edit = client.get("/api/workspace").json()["edits"]["Northline"]
    assert edit["approval"]["version"] == 1
    assert edit["versions"][0]["reply"] == draft
    assert change(client, 2, draft={**draft, "text": "Revised"}).is_success
    assert "approval" not in client.get("/api/messages/Northline").json()["edit"]
    assert change(client, 1, draft=draft).status_code == 409
    assert change(client, 3, action="approve", version=1).status_code == 422
    assert change(client, 3, action="send").status_code == 422


def test_unknown_message_returns_404(client):
    assert client.get("/api/messages/nope").status_code == 404


def test_scam_check_endpoint(client):
    result = client.post(
        "/api/scam-check",
        json={
            "address": "support@hyper-core-tech.biz",
            "subject": "URGENT",
            "message": "Pay a small processing fee at http://hyper-core-shipping-portal.net/register",
        },
    ).json()
    assert result["risk"] == "high"


def test_membership_and_scope(client, desk):
    link_reviewer(desk)
    agency = db.workspace_id.get()
    client.cookies.clear()
    client.headers["Authorization"] = "Bearer owner"
    assert client.get("/api/workspace").status_code == 401
    desk.switch(REVIEWER, agency)
    assert client.get("/api/messages/Northline").is_success
    assert client.get("/api/messages/Forma").status_code == 404
    assert client.get("/api/messages?creatorId=leo-park").json() == []
    assert {m["creatorId"] for m in client.get("/api/messages").json()} == {"ava-chen"}
    assert change(client, 0, star=True).is_success
    assert change(client, 1, creatorId="leo-park", confirmed=True).status_code == 403
    assert client.get("/api/gmail/status").status_code == 403
    assert client.get("/api/templates").status_code == 403
    desk.register("other@example.com", "agency")
    desk.switch("other@example.com", agency)
    assert client.get("/api/workspace").status_code == 403
    assert change(client, 1, star=False).status_code == 403


def test_inquiry_types_layout_and_status(client):
    path = "/api/templates/layout"
    layout = client.get("/api/templates").json()["layout"]
    name = "Event appearance"
    layout["types"].append(name)
    layout["summaries"][name] = ["rights", "base_fee"]
    invalid = {**layout, "types": [*layout["types"], name.upper()]}
    assert client.put(path, json=invalid).status_code == 422
    assert client.put(path, json={**layout, "summaries": {name: ["bad_key"]}}).status_code == 422
    for currency, unit in [("XYZ", "days"), ("CAD", "hours")]:
        defaults = {"currency": currency, "durationUnit": unit}
        assert client.put(path, json={**layout, "defaults": defaults}).status_code == 422
    layout["defaults"] = {"currency": "CAD", "durationUnit": "months"}
    saved = client.put(path, json=layout)
    assert saved.json()["defaults"] == layout["defaults"]
    assert saved.is_success, saved.text
    assert client.put(path, json=layout).status_code == 409
    assert change(client, 0, attributes={"type": "Unknown type"}).status_code == 422
    attributes = {"brand": "Northline Events", "type": name, "contact": "M. Ellis"}
    updated = change(client, 0, attributes=attributes)
    assert updated.is_success, updated.text
    for revision, command in enumerate(["start", "wait", "open"], start=1):
        response = change(client, revision, action=command)
        assert response.is_success, response.text
    data = client.get("/api/workspace").json()
    assert data["layout"] == saved.json()
    state = data["edits"]["Northline"]
    assert state["attributes"] == attributes
    assert state["lifecycle"] == "Open"
    assert not state.get("waitingFor")
    assert data["messages"][0]["brand"] == "Northline"


def test_template_versions_and_migration(client):
    path = "/api/templates"

    def preview(**draft):
        return client.put(path + "/draft", json=draft)

    def publish(response):
        assert response.is_success, response.text
        return client.post(
            path + "/publish",
            json={"preview": response.json()["preview"], "reason": "Manage footage"},
        )

    original = client.get(path).json()["current"]
    fields = [
        *original["fields"],
        {
            "key": "footage",
            "label": "Footage",
            "type": "single_select",
            "options": [
                {"id": "all", "label": "All footage"},
                {"id": "none", "label": "None"},
            ],
        },
        {
            "key": "delivery",
            "label": "Delivery date",
            "type": "date",
            "when": {"all": [{"key": "footage", "any": ["all"]}]},
        },
    ]
    bad = {**fields[-2], "when": {"all": [{"key": "footage", "any": ["all"]}]}}
    assert preview(expectedVersion=1, fields=[*fields[:-2], bad]).status_code == 422
    initial = preview(expectedVersion=1, fields=fields)
    assert change(client, 0, star=True).is_success
    assert publish(initial).status_code == 409
    assert client.get(path).json()["draft"]["fields"] == fields
    assert publish(preview(expectedVersion=1, fields=fields)).json()["version"] == 2
    assert preview(expectedVersion=1, fields=fields).status_code == 409

    def pinned(uid):
        return client.get("/api/messages/" + uid).json()["edit"]["commercial"]

    assert pinned("Northline")["template"] == original
    record = db.get_message("Northline")
    db.upsert_messages([{**record, "id": "next"}])
    assert pinned("next")["template"]["version"] == 2
    migration = preview(expectedVersion=2, migrate=["Northline"])
    assert publish(migration).is_success
    assert pinned("Northline")["template"]["version"] == 2
    assert pinned("Northline")["history"][0]["version"] == 1
    assert publish(preview(expectedVersion=2, rollback=1)).json()["version"] == 3
    assert client.get(path).json()["current"]["fields"] == original["fields"]
    assert pinned("Northline")["template"]["version"] == 2


def test_migrate_copy_preserves_original_and_removes_legacy_approval(tmp_path, monkeypatch):
    import sqlite3

    from backend.database.migrate import migrate

    monkeypatch.setenv("OVOHACK_DB", str(tmp_path / "legacy.db"))
    load_seed()
    with db.connect() as conn:
        conn.execute("DELETE FROM inquiries WHERE id='Northline'")
        conn.execute(
            "INSERT INTO edits(id,data) VALUES(?,?)",
            ("Northline", json.dumps({"draft": "Legacy", "status": "Approved"})),
        )
    dest = tmp_path / "copy.db"
    before = db.db_path().read_bytes()
    assert migrate(db.db_path(), dest)["reviewRequired"] == 1
    assert before == db.db_path().read_bytes()
    with pytest.raises(FileExistsError):
        migrate(db.db_path(), dest)
    with sqlite3.connect(dest) as conn:
        saved = json.loads(
            conn.execute("SELECT data FROM inquiries WHERE id='Northline'").fetchone()[
                0
            ]
        )
    assert saved["draft"]["text"] == "Legacy" and "approval" not in saved


def test_same_display_name_does_not_grant_access(client, desk):
    agency = db.workspace_id.get()
    other = "manager@gmail.com"
    desk.register(other, "agency")
    assert client.get("/api/workspace").json()["handler"] == "manager"
    assert client.get("/api/messages/Northline").status_code == 404
    desk.switch(other, agency)
    assert client.get("/api/workspace").status_code == 403
    assert client.get("/api/templates").status_code == 403


def test_unlink_revokes_access_and_withdraws_pending_review(client, desk):
    link_reviewer(desk)
    agency = db.workspace_id.get()
    layout = client.get("/api/templates").json()["layout"]
    assert change(client, 0, draft={"text": "Counter", "to": "test@example.com"}).is_success
    assert change(client, 1, action="request", version=1).is_success
    desk.switch(REVIEWER, agency)
    assert client.put("/api/templates/layout", json=layout).status_code == 403
    assert client.get("/api/workspace").json()["handler"] == "manager"
    client.delete("/api/creators/ava-chen/link").raise_for_status()
    assert client.get("/api/messages/Northline").status_code == 403
    desk.switch(OWNER)
    edit = client.get("/api/messages/Northline").json()["edit"]
    assert edit["lifecycle"] == "Open" and "approval" not in edit
    assert edit["draft"]["text"] == "Counter" and edit["revision"] == 3


def test_terms_and_stage_are_independent(client):
    agreement = {
        "op": "agree",
        "confirmStage": True,
        "carry": True,
        "confirmed": True,
        "reason": "Both parties agreed",
        "decisions": [],
    }
    assert change(client, 0, terms=agreement).status_code == 422
    values = {
        "basis": "flat",
        "base_fee": {"amount": "4500", "currency": "CAD"},
        "deliverables": [{"id": "work", "values": {"item": "Two Reels"}}],
        "publication": "2026-06-12",
        "rights": "organic_only",
        "exclusivity": "None",
        "payment": "Net 30",
    }
    decisions = [
        {"key": key, "entry": {"status": "verified", "state": "known", "value": value}}
        for key, value in values.items()
    ]
    proposal = {"op": "decide", "decisions": decisions}
    assert change(client, 0, terms={**proposal, "confirmStage": True}).status_code == 422
    assert change(client, 0, terms=proposal).is_success
    assert change(client, 1, stage="Confirmed").is_success
    assert change(client, 1, stage="Confirmed").json()["replay"]
    edit = client.get("/api/messages/Northline").json()["edit"]
    assert edit["revision"] == 2 and edit["stage"] == "Confirmed"
    assert len(edit["commercial"]["history"]) == 2
    assert edit["commercial"]["history"][-1]["entries"]["base_fee"]["value"] == values["base_fee"]
    assert change(client, 2, stage="No deal yet").is_success


def test_creator_cannot_grant_term_edits_or_override_handler(client, desk):
    link_reviewer(desk)
    assert change(client, 0, draft={"text": "Counter", "to": "test@example.com"}).is_success
    assert change(client, 1, action="request", version=1).is_success
    desk.switch(REVIEWER, db.workspace_id.get())
    entry = {
        "status": "verified",
        "state": "known",
        "value": {"amount": "4500", "currency": "USD"},
    }
    decision = {"key": "base_fee", "entry": entry}
    correction = {"op": "decide", "decisions": [decision]}
    assert change(client, 2, terms=correction).status_code == 422
    assert change(client, 2, terms=correction, canCorrectTerms=True).status_code == 422
    assert not client.get("/api/workspace").json()["account"]["canCorrectTerms"]
    assert change(client, 2, stage="Negotiating").status_code == 422
    assert client.get("/api/messages/Northline").json()["edit"]["revision"] == 2
    desk.switch(OWNER)
    injected = {**decision, "field": {"key": "base_fee", "type": "short_text"}}
    assert change(client, 2, terms={"op": "decide", "decisions": [injected]}).status_code == 422
    assert change(client, 2, terms=correction).is_success
    edit = client.get("/api/messages/Northline").json()["edit"]
    assert "approval" not in edit and edit["draft"]["text"] == "Counter"
    fee = edit["commercial"]["history"][-1]["entries"]["base_fee"]
    assert fee["actor"] == "manager" and fee["value"] == entry["value"]
    desk.switch(REVIEWER, db.workspace_id.get())
    assert (
        change(client, 3, terms={"op": "alternative", "option": "Other"}).status_code
        == 422
    )
    assert change(client, 3, terms={**correction, "option": "Other"}).status_code == 422
    entry.update(status="retired", reason="Superseded")
    assert change(client, 3, terms=correction).status_code == 422
    assert client.get("/api/messages/Northline").json()["edit"]["revision"] == 3


def test_duplicate_links_are_atomic_and_reversible(client):
    def inquiry(uid):
        return client.get("/api/messages/" + uid).json()["edit"]

    def link(target, revision=0):
        return change(
            client, 0, close="Duplicate", duplicateOf=target, relatedRevision=revision
        )

    assert link("Northline").status_code == 409
    assert link("Forma").status_code == 409
    assert link("not-in-workspace").status_code == 404
    assert link("Fieldwork-0", 5).status_code == 409
    assert "duplicateOf" not in inquiry("Northline")
    assert link("Fieldwork-0").is_success
    assert link("Fieldwork-0").json()["replay"]
    assert inquiry("Northline")["lifecycle"] == "Closed"
    original = inquiry("Fieldwork-0")
    assert original["duplicates"] == ["Northline"]
    assert original["revision"] == 1
    assert "linked" in original["activity"][-1]["action"]
    for uid, target, rev in [
        ("Fieldwork-0", "Orbit Audio", 1),
        ("Orbit Audio", "Northline", 0),
    ]:
        res = client.patch(
            "/api/messages/" + uid + "/edit",
            json={
                "commandId": "chain-" + uid,
                "expectedRevision": rev,
                "close": "Duplicate",
                "duplicateOf": target,
                "relatedRevision": 1 if target == "Northline" else 0,
            },
        )
        assert res.status_code == 409
    assert change(client, 1, action="reopen", relatedRevision=0).status_code == 409
    assert change(client, 1, action="reopen", relatedRevision=1).is_success
    assert "duplicateOf" not in inquiry("Northline")
    assert inquiry("Fieldwork-0")["duplicates"] == []
    assert "unlinked" in inquiry("Fieldwork-0")["activity"][-1]["action"]
