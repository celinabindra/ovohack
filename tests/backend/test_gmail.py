import base64
import pytest
from fastapi.testclient import TestClient

from backend import db, gmail
from backend.services import inquiry_service
from backend.main import app


def b64(text: str) -> str:
    return base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")


def gmail_message(msg_id: str, sender: str, subject: str, body: str, html: bool = False,
                  to: str = "demo@gmail.com") -> dict:
    part = {"mimeType": "text/html" if html else "text/plain", "body": {"data": b64(body)}}
    return {
        "id": msg_id,
        "threadId": "t" + msg_id,
        "internalDate": "1797638400000",
        "snippet": body[:40],
        "payload": {
            "mimeType": "multipart/alternative",
            "headers": [
                {"name": "From", "value": sender},
                {"name": "To", "value": to},
                {"name": "Subject", "value": subject},
                {"name": "Date", "value": "Sat, 19 Dec 2026 10:00:00 -0500"},
            ],
            "parts": [part],
        },
    }


class _Request:
    def __init__(self, value):
        self.value = value

    def execute(self):
        return self.value


class FakeMessages:
    """Stands in for service.users().messages() so tests never touch a real inbox."""

    def __init__(self, messages):
        self.by_id = {m["id"]: m for m in messages}

    def list(self, userId, q, maxResults):  # noqa: N803 - Gmail API argument names
        return _Request({"messages": [{"id": i} for i in list(self.by_id)[:maxResults]]})

    def get(self, userId, id, format):  # noqa: A002, N803
        return _Request(self.by_id[id])


class FakeUsers:
    def __init__(self, messages):
        self._messages = FakeMessages(messages)

    def messages(self):
        return self._messages


class FakeService:
    def __init__(self, messages):
        self._users = FakeUsers(messages)

    def users(self):
        return self._users


def fake_service(messages):
    return FakeService(messages)


DEAL = gmail_message("m1", "Mia Ellis <mia@northline-brand.com>", "Summer campaign",
                     "Hi! We're offering $4,500 for 2 Instagram Reels live June 12.", to="demo+ava@gmail.com")
SCAM = gmail_message("m2", "Support <support@payouts-verify.biz>", "URGENT",
                     "Pay a small processing fee and send your login credentials at http://payouts-verify.biz/claim")
HTML = gmail_message("m3", "promo@shop.com", "Hello", "<p>Hi there<br>We pay <b>$2k</b></p>", html=True)


@pytest.fixture(autouse=True)
def temp_db(tmp_path, monkeypatch):
    monkeypatch.setenv("OVOHACK_DB", str(tmp_path / "test.db"))
    monkeypatch.setenv("OVOHACK_LOCAL", "1")
    monkeypatch.delenv("OVOHACK_ACCOUNTS", raising=False)


def test_parse_plain_message():
    email = gmail.parse_message(DEAL)
    assert email["sender"] == "Mia Ellis"
    assert email["address"] == "mia@northline-brand.com"
    assert email["subject"] == "Summer campaign"
    assert "$4,500" in email["message"]
    assert email["received"] == "2026-12-19T15:00:00Z"


def test_parse_html_message_strips_tags():
    email = gmail.parse_message(HTML)
    assert "<" not in email["message"]
    assert "We pay $2k" in email["message"]
    assert email["sender"] == "promo"


def test_sync_imports_into_inbox_and_flags_scams():
    db.init_db()
    db.upsert_creators([{"id": "ava-chen", "name": "Ava Chen"}])
    result = gmail.sync(service=fake_service([DEAL, SCAM, HTML]))
    assert result["imported"] == 3
    messages = {m["id"]: m for m in db.list_messages()}
    assert messages["gmail-m1"]["fee"] == "$4,500"
    assert messages["gmail-m1"]["status"] == "Priority"
    assert messages["gmail-m2"]["status"] == "Needs review"
    assert messages["gmail-m3"]["fee"] == "$2,000"
    assert messages["gmail-m1"]["creatorId"] == "ava-chen"
    assert "greeting" not in messages["gmail-m1"]
    assert messages["gmail-m2"]["creatorId"] is None  # no +tag and no name: manager assigns it
    assert {"ava-chen"} == {c["id"] for c in db.list_creators()}


def test_sync_twice_creates_no_duplicates():
    service = fake_service([DEAL, SCAM])
    gmail.sync(service=service)
    gmail.sync(service=service)
    assert len(db.list_messages()) == 2


def test_status_when_not_connected(tmp_path):
    assert gmail.status(tmp_path / "missing.json") == {"connected": False, "email": None}


def test_sync_endpoint_without_sign_in_returns_409(monkeypatch, tmp_path):
    monkeypatch.setattr(gmail, "TOKEN_FILE", tmp_path / "missing.json")
    monkeypatch.setattr(gmail, "load_credentials", lambda token_file=None: (_ for _ in ()).throw(
        gmail.GmailNotConnected("Run python scripts/gmail_connect.py first.")))
    with TestClient(app) as client:
        response = client.post("/api/gmail/sync")
    assert response.status_code == 409
    assert "gmail_connect" in response.json()["detail"]

def test_sync_keeps_ai_analysis_from_earlier_sync():
    service = fake_service([DEAL])
    gmail.sync(service=service)
    inquiry_service.save_analysis({**db.get_message("gmail-m1"), "analyzed": True, "reply": "Saved reply"})
    result = gmail.sync(service=service)
    assert result["imported"] == 0 and result["skipped"] == 1
    assert db.get_message("gmail-m1")["reply"] == "Saved reply"


def test_refresh_reimports_analyzed_messages():
    service = fake_service([DEAL])
    gmail.sync(service=service)
    inquiry_service.save_analysis({**db.get_message("gmail-m1"), "analyzed": True})
    assert gmail.sync(service=service, refresh=True)["imported"] == 1
