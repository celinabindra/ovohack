import json

import pytest
from fastapi.testclient import TestClient

from backend.loader import SEED_DIR
from backend.main import app

SEED_COUNT = len(json.loads((SEED_DIR / "conversations.json").read_text()))


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("OVOHACK_DB", str(tmp_path / "test.db"))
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
    from backend.loader import load_seed

    load_seed()
    load_seed()
    assert len(client.get("/api/messages").json()) == SEED_COUNT


def test_edit_is_saved_and_merged(client):
    client.patch("/api/messages/Northline/edit", json={"draft": "First draft"})
    client.patch("/api/messages/Northline/edit", json={"star": True})
    edit = client.get("/api/messages/Northline").json()["edit"]
    assert edit == {"draft": "First draft", "star": True}


def test_approve_keeps_exact_reply(client):
    reply = "Thanks! Paid usage needs a separate fee."
    client.post("/api/messages/Northline/approve", json={"reply": reply})
    edit = client.get("/api/workspace").json()["edits"]["Northline"]
    assert edit == {"status": "Approved", "draft": reply}


def test_unknown_message_returns_404(client):
    assert client.get("/api/messages/nope").status_code == 404


def test_scam_check_endpoint(client):
    result = client.post("/api/scam-check", json={
        "address": "support@hyper-core-tech.biz",
        "subject": "URGENT",
        "message": "Pay a small processing fee at http://hyper-core-shipping-portal.net/register",
    }).json()
    assert result["risk"] == "high"
