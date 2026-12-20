import pytest
from gmail_support import desk
from seed import install_storage

from backend import db
from backend.services import roster_service as team


@pytest.fixture
def roster(tmp_path, monkeypatch):
    install_storage(tmp_path, monkeypatch)
    db.init_db()
    db.upsert_creators([
        {"id": "ava-chen", "name": "Ava Chen", "aliasTag": "ava", "managedBy": "Taylor Morgan"},
        {"id": "leo-park", "name": "Leo Park", "aliasTag": "leo"},
        {"id": "jordan-lee", "name": "Jordan Lee", "aliasTag": "jordan", "managedBy": None,
         "address": "ovohackdemo+jordan-lee@gmail.com"},
    ])


@pytest.mark.parametrize("to, expected", [
    ("ovohackdemo+ava@gmail.com", "ava-chen"),
    ("Leo <ovohackdemo+leo@gmail.com>", "leo-park"),
    ("ovohackdemo+Jordan@gmail.com", "jordan-lee"),
    ("ovohackdemo+jordan-lee@gmail.com", "jordan-lee"),
    ("ovohackdemo+ava-chen@gmail.com", None),
    ("ovohackdemo+ava@gmail.com, ovohackdemo+leo@gmail.com", None),
    ("ovohackdemo+someone@gmail.com", None),
    ("ovohackdemo@gmail.com", None),
])
def test_assign_by_configured_address_or_unique_plus_tag(roster, to, expected):
    creator = team.assign(to)
    assert (creator["id"] if creator else None) == expected


def test_greeting_alone_never_assigns_a_creator(roster):
    assert team.assign("ovohackdemo@gmail.com", "Collab", "Hi Leo, love your setup videos") is None
    assert team.assign("ovohackdemo@gmail.com", "Collab", "Leonardo here from a brand") is None


def test_managed_and_independent_creators(roster):
    assert team.by_id("ava-chen")["managedBy"] == "Taylor Morgan"
    assert team.by_id("jordan-lee")["managedBy"] is None


def test_creator_view_only_sees_own_emails(desk):
    owner, reviewer = "manager@agency.com", "jordan@gmail.com"
    agency = desk.register(owner, "agency")
    client = desk.client
    for email, name in [("ava@gmail.com", "Ava"), (reviewer, "Jordan")]:
        profile = client.post("/api/creators", json={
            "name": name, "email": email, "invite": email == reviewer,
        }).raise_for_status().json()
        client.post("/api/emails", json={
            "creatorId": profile["id"], "address": "mia@brand.com", "message": "An offer for " + name,
        }).raise_for_status()
    manager = client.get("/api/workspace").raise_for_status().json()
    assert len(manager["messages"]) == 2
    assert client.get("/api/team").json()["manager"]["name"] == "manager"
    desk.register(reviewer)
    client.post("/api/invitations/respond", json={
        "token": profile["invitationUrl"].split("#invite=")[1], "accept": True,
    }).raise_for_status()
    desk.switch(reviewer, agency)
    jordan = client.get("/api/workspace").raise_for_status().json()
    assert [m["message"] for m in jordan["messages"]] == ["An offer for Jordan"]
    assert [p["address"] for p in jordan["profiles"]] == [reviewer]
    cid = jordan["profiles"][0]["id"]
    desk.switch(owner)
    client.delete("/api/creators/" + cid).raise_for_status()
    desk.switch(reviewer, agency)
    assert client.get("/api/workspace").status_code == 403


def test_unassigned_email_has_no_invented_reply(desk):
    desk.register("manager@gmail.com", "agency")
    body = desk.client.post("/api/emails", json={
        "sender": "Brand", "address": "x@brand.com", "message": "Who handles partnerships?",
    }).raise_for_status().json()
    assert body["creatorId"] is None
    assert not body.get("reply")
    assert "draft" not in desk.client.get("/api/messages/" + body["id"]).raise_for_status().json()["edit"]
