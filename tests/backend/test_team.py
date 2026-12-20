import pytest
from fastapi.testclient import TestClient
from seed import install_storage

from backend import db
from backend.services import analysis_service as ai, roster_service as team
from backend.main import app


@pytest.fixture(autouse=True)
def roster(tmp_path, monkeypatch):
    install_storage(tmp_path, monkeypatch)
    db.init_db()
    db.upsert_creators([
        {"id": "ava-chen", "name": "Ava Chen", "managedBy": "Taylor Morgan"},
        {"id": "leo-park", "name": "Leo Park"},
        {"id": "jordan-lee", "name": "Jordan Lee", "managedBy": None},
    ])


@pytest.mark.parametrize("to, expected", [
    ("ovohackdemo+ava@gmail.com", "ava-chen"),
    ("Leo <ovohackdemo+leo@gmail.com>", "leo-park"),
    ("ovohackdemo+Jordan@gmail.com", "jordan-lee"),
    ("ovohackdemo+jordan-lee@gmail.com", "jordan-lee"),
    ("ovohackdemo+someone@gmail.com", None),
    ("ovohackdemo@gmail.com", None),
])
def test_assign_by_plus_tag(to, expected):
    creator = team.assign(to)
    assert (creator["id"] if creator else None) == expected


def test_assign_by_greeting_when_no_tag():
    assert team.assign("ovohackdemo@gmail.com", "Collab", "Hi Leo, love your setup videos")["id"] == "leo-park"
    assert team.assign("ovohackdemo@gmail.com", "Collab", "Leonardo here from a brand") is None


def test_managed_and_independent_creators():
    assert team.by_id("ava-chen")["managedBy"] == "Taylor Morgan"
    assert team.by_id("jordan-lee")["managedBy"] is None


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("OVOHACK_LOCAL", "1")
    monkeypatch.delenv("OVOHACK_ACCOUNTS", raising=False)

    def no_key():
        raise ai.AIUnavailable("no key in tests")

    monkeypatch.setattr(ai, "make_client", no_key)
    with TestClient(app) as test_client:
        yield test_client


def test_creator_view_only_sees_own_emails(client):
    client.post("/api/emails", json={"to": "ovohackdemo+ava@gmail.com", "sender": "Glow",
                                     "address": "mia@glow.com", "message": "We offer $4,000 for a Reel."})
    client.post("/api/emails", json={"to": "ovohackdemo+jordan@gmail.com", "sender": "Fuel",
                                     "address": "sam@fuel.com", "message": "We offer $300 for 3 TikToks."})
    manager = client.get("/api/workspace").json()
    jordan = client.get("/api/workspace", params={"creatorId": "jordan-lee"}).json()
    assert len(manager["messages"]) == 2
    assert [m["creatorId"] for m in jordan["messages"]] == ["jordan-lee"]
    assert [p["id"] for p in jordan["profiles"]] == ["jordan-lee"]
    assert client.get("/api/team").json()["manager"]["name"] == "Local manager"


def test_unassigned_email_has_no_invented_reply(client):
    body = client.post("/api/emails", json={"sender": "Brand", "address": "x@brand.com",
                                            "message": "Who handles partnerships? Budget $1,000."}).json()
    assert body["creatorId"] is None
    assert body["reply"] == ""
