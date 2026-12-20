import json

import pytest
from fastapi.testclient import TestClient
from seed import SEED_DIR, install_storage, load_seed

from backend.main import app

SEED_COUNT = len(json.loads((SEED_DIR / "conversations.json").read_text()))


@pytest.fixture
def client(tmp_path, monkeypatch):
    install_storage(tmp_path, monkeypatch)
    monkeypatch.setenv("OVOHACK_LOCAL", "1")
    monkeypatch.delenv("OVOHACK_ACCOUNTS", raising=False)
    load_seed()
    with TestClient(app) as test_client:
        yield test_client


def test_workspace_returns_seeded_data(client):
    data = client.get("/api/workspace").json()
    assert len(data["profiles"]) == 4
    assert len(data["messages"]) == SEED_COUNT
    first = data["messages"][0]
    for field in ("id", "brand", "message", "fee", "status", "reply"):
        assert field in first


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
    assert edit["viewerFlags"]["Local manager"]["star"]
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


def test_membership_and_scope(client, monkeypatch):
    from hashlib import sha256

    users = {
        "owner": {
            "role": "manager",
            "workspace": "local",
            "name": "Taylor",
            "creatorIds": ["ava-chen"],
        },
        "peer": {
            "role": "creator",
            "workspace": "local",
            "name": "Leo",
            "creatorId": "leo-park",
        },
        "elsewhere": {"role": "manager", "workspace": "other", "name": "Taylor"},
        "tool": {"role": "integration", "workspace": "local", "name": "Automation"},
    }
    monkeypatch.setenv(
        "OVOHACK_ACCOUNTS",
        json.dumps({sha256(k.encode()).hexdigest(): v for k, v in users.items()}),
    )
    assert client.get("/api/workspace").status_code == 401
    for name in users:
        client.headers["Authorization"] = "Bearer " + name
        assert client.get("/api/templates").is_success == (name == "tool")
        response = client.get("/api/messages/Northline")
        assert response.is_success == (name == "owner")
        assert change(client, 0, star=True).is_success == (name == "owner")
        if name == "owner":
            assert client.get("/api/messages?creatorId=leo-park").json() == []
            assert client.post("/api/messages/Forma/analyze").status_code == 404
            assert client.get("/api/gmail/status").status_code == 403
            assert {m["creatorId"] for m in client.get("/api/messages").json()} == {
                "ava-chen"
            }
            assert (
                change(client, 1, creatorId="leo-park", confirmed=True).status_code
                == 403
            )
    assert client.get("/api/workspace").status_code == 403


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
    from backend import db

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


def test_migrate_copy_preserves_original_and_removes_legacy_approval(client, tmp_path):
    import sqlite3

    from backend.database.migrate import migrate

    from backend import db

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


@pytest.mark.parametrize("failure", ["timeout", "failed"])
def test_mailbox_recovers_without_duplicate_send(client, monkeypatch, failure):
    from backend import db
    ava = next(c for c in db.list_creators() if c["id"] == "ava-chen")
    with db.connect() as conn:
        conn.execute("UPDATE creators SET data=? WHERE id=?", (json.dumps({**ava, "address": "ava.chen@creators.example"}), ava["id"]))

    from hashlib import sha256

    from backend import gmail

    monkeypatch.setenv(
        "OVOHACK_ACCOUNTS",
        json.dumps(
            {
                sha256(b"test").hexdigest(): {
                    "role": "manager",
                    "name": "Taylor",
                    "workspace": "local",
                }
            }
        ),
    )
    client.headers["Authorization"] = "Bearer test"
    monkeypatch.setenv(
        "OVOHACK_GMAIL",
        json.dumps(
            {
                "local": {
                    "Northline": {
                        "mailbox": "ava.chen@creators.example",
                        "thread": "123",
                        "original": "1",
                        "token": "dummy",
                    }
                }
            }
        ),
    )
    import base64

    parts = [
        {
            "id": "1",
            "labelIds": [],
            "payload": {
                "headers": [
                    {"name": k, "value": v}
                    for k, v in {
                        "Message-ID": "<one@example.org>",
                        "From": "mia@northline.example",
                        "Subject": "Summer campaign partnership",
                    }.items()
                ]
            },
        }
    ]
    sent = []

    def fake(config, path, body=None):
        assert config["thread"] == "123"
        if path == "profile":
            return {"emailAddress": config["mailbox"]}
        if path.startswith("threads/"):
            return {"messages": parts}
        if path.startswith("messages?"):
            return {
                "messages": [{"id": "confirmed", "threadId": "123"}] if sent else []
            }
        assert path == "messages/send"
        if failure == "failed" and not sent:
            sent.append("rejected")
            raise gmail.Rejected()
        sent.append(body)
        if failure == "timeout":
            raise TimeoutError()
        return {"id": "confirmed"}

    monkeypatch.setattr(gmail, "api", fake)
    uid = "/api/messages/Northline"

    def state():
        return client.get(uid).json()["edit"]

    draft = {"text": "Let us discuss usage.", "to": "mia@northline.example"}
    assert change(client, 0, draft=draft).is_success
    assert change(client, 1, action="approve", version=1).is_success
    command = {"expectedRevision": 2, "commandId": "send", "version": 1}
    assert client.post(uid + "/deliver", json=command).status_code == 403
    monkeypatch.setenv("OVOHACK_DELIVERY", "gmail")
    assert client.post(uid + "/deliver", json=command).json()["status"] == (
        "failed" if failure == "failed" else "uncertain"
    )
    assert state()["draft"] == draft
    client.post(uid + "/deliver", json=command)
    assert len(sent) == 1
    if failure == "timeout":
        assert change(client, 2, draft=draft).status_code == 409
        monkeypatch.delenv("OVOHACK_DELIVERY")
        assert client.post(uid + "/sync").json()["status"] == "sent"
    else:
        assert (
            client.post(
                uid + "/deliver", json={**command, "commandId": "retry"}
            ).json()["status"]
            == "sent"
        )
    assert len(state()["sent"]) == 1 and not state().get("draft")
    assert client.get(uid + "/delivery").json()[0]["log"][-1]["status"] == "sent"
    assert client.post(uid + "/deliver", json=command).status_code in (403, 409)
    assert len([s for s in sent if isinstance(s, dict)]) == 1
    assert b"In-Reply-To: <one@example.org>" in base64.urlsafe_b64decode(
        sent[-1]["raw"]
    )
    parts.append(
        {
            "id": "2",
            "labelIds": ["INBOX"],
            "internalDate": "1810000000000",
            "payload": {
                "headers": [
                    *parts[0]["payload"]["headers"],
                    {"name": "To", "value": "creator@example.org"},
                    {"name": "Cc", "value": "team@example.org"},
                    {"name": "Bcc", "value": "private@example.org"},
                ],
                "mimeType": "text/plain",
                "body": {
                    "data": base64.urlsafe_b64encode(
                        b"Our revised offer is $5500"
                    ).decode()
                },
            },
        }
    )
    assert client.post(uid + "/sync").json()["received"] == 1
    assert client.post(uid + "/sync").json()["received"] == 0
    assert state()["lifecycle"] == "Open" and state()["inbound"][0]["id"] == "2"
    incoming = state()["inbound"][0]
    assert incoming["recipient"] == "creator@example.org"
    assert incoming["cc"] == "team@example.org"
    assert "bcc" not in incoming


def test_local_mode_never_authorizes_mailbox_access(client, monkeypatch):
    from backend import gmail

    monkeypatch.setenv("OVOHACK_ACCOUNTS", "{}")
    monkeypatch.setenv("OVOHACK_DELIVERY", "gmail")
    monkeypatch.setenv(
        "OVOHACK_GMAIL", json.dumps({"local": {"Northline": {"thread": "123"}}})
    )
    assert not gmail.enabled()
    assert gmail.binding("local", "Northline") is None


def test_ambiguous_account_names_are_rejected(client, monkeypatch):
    from hashlib import sha256

    users = {
        sha256(token.encode()).hexdigest(): {
            "name": "Taylor",
            "workspace": "local",
            "role": role,
        }
        for token, role in [("one", "manager"), ("two", "admin")]
    }
    monkeypatch.setenv("OVOHACK_ACCOUNTS", json.dumps(users))
    client.headers["Authorization"] = "Bearer one"
    assert client.get("/api/workspace").status_code == 503


def test_configuration_does_not_grant_correspondence_access(client, monkeypatch):
    from hashlib import sha256

    users = {
        sha256(k.encode()).hexdigest(): {**v, "workspace": "local"}
        for k, v in {
            "settings": {"role": "admin", "name": "Editor"},
            "owner": {"role": "manager", "name": "Taylor"},
            "reviewer": {"role": "creator", "creatorId": "ava-chen", "name": "Ava"},
        }.items()
    }
    monkeypatch.setenv("OVOHACK_ACCOUNTS", json.dumps(users))
    client.headers["Authorization"] = "Bearer settings"
    layout = client.get("/api/templates").json()["layout"]
    page = client.get("/api/workspace").json()
    assert page["profiles"] == page["messages"] == [] and page["edits"] == {}
    assert set(page["configurationRecords"][0]) == {"id", "number"}
    assert client.get("/api/messages/Northline").status_code == 404
    assert change(client, 0, star=True).status_code == 404
    client.headers["Authorization"] = "Bearer owner"
    assert client.put("/api/templates/layout", json=layout).status_code == 403
    assert change(
        client, 0, draft={"text": "Counter", "to": "test@example.com"}
    ).is_success
    assert change(client, 1, action="request", version=1).is_success
    client.headers["Authorization"] = "Bearer reviewer"
    assert client.get("/api/workspace").json()["handler"] == "Taylor"
    users.pop(sha256(b"reviewer").hexdigest())
    monkeypatch.setenv("OVOHACK_ACCOUNTS", json.dumps(users))
    client.headers["Authorization"] = "Bearer owner"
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


def test_creator_term_grant_preserves_handler_authority(client, monkeypatch):
    from hashlib import sha256

    creator = {
        "role": "creator",
        "creatorId": "ava-chen",
        "name": "Ava",
        "workspace": "local",
    }
    accounts = {
        sha256(b"reviewer").hexdigest(): creator,
        sha256(b"owner").hexdigest(): {
            "role": "manager",
            "name": "Taylor",
            "workspace": "local",
        },
    }
    monkeypatch.setenv("OVOHACK_ACCOUNTS", json.dumps(accounts))
    client.headers["Authorization"] = "Bearer owner"
    assert change(
        client, 0, draft={"text": "Counter", "to": "test@example.com"}
    ).is_success
    assert change(client, 1, action="request", version=1).is_success
    client.headers["Authorization"] = "Bearer reviewer"
    entry = {
        "status": "verified",
        "state": "known",
        "value": {"amount": "4500", "currency": "USD"},
    }
    decision = {"key": "base_fee", "entry": entry}
    correction = {"op": "decide", "decisions": [decision]}
    assert change(client, 2, terms=correction).status_code == 422
    assert change(client, 2, terms=correction, canCorrectTerms=True).status_code == 422
    creator["canCorrectTerms"] = True
    monkeypatch.setenv("OVOHACK_ACCOUNTS", json.dumps(accounts))
    assert client.get("/api/workspace").json()["account"]["canCorrectTerms"]
    injected = {**decision, "field": {"key": "base_fee", "type": "short_text"}}
    assert change(client, 2, terms={"op": "decide", "decisions": [injected]}).status_code == 422
    assert change(client, 2, terms=correction).is_success
    edit = client.get("/api/messages/Northline").json()["edit"]
    assert "approval" not in edit and edit["draft"]["text"] == "Counter"
    fee = edit["commercial"]["history"][-1]["entries"]["base_fee"]
    assert fee["actor"] == "Ava" and fee["value"] == entry["value"]
    assert change(client, 3, stage="Negotiating").status_code == 422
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
