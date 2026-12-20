import base64
import pytest
from fastapi.testclient import TestClient
from seed import install_storage

from backend import db, gmail
from backend.models.account import Account
from backend.services import mail_service
from backend.services.graph import Services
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


OWNER = Account(name="Manager", workspace="local", role="admin", handler=True)
MAILBOX = "demo@gmail.com"


def fake_service(monkeypatch, messages):
    """Keep the provider boundary local and exercise the workspace sync path."""
    service = Services(db.database)
    binding = dict(address=MAILBOX, label="INBOX", cursor=None, secret=b"unused")
    monkeypatch.setattr(service.connections, "binding", lambda _: binding)
    monkeypatch.setattr(service.connections, "config", lambda _: {"mailbox": MAILBOX})
    threads = {m["threadId"]: {**m, "labelIds": ["INBOX"]} for m in messages}

    def provider(config, path):
        if path == "profile":
            return {"historyId": "1"}
        if path.startswith("threads?"):
            return {"threads": [{"id": key} for key in threads]}
        thread = path.split("?")[0].removeprefix("threads/")
        return {"messages": [threads[thread]]}

    monkeypatch.setattr(mail_service, "api", provider)
    return service


DEAL = gmail_message("m1", "Mia Ellis <mia@northline-brand.com>", "Summer campaign",
                     "Hi! We're offering $4,500 for 2 Instagram Reels live June 12.", to="demo+ava@gmail.com")
SCAM = gmail_message("m2", "Support <support@payouts-verify.biz>", "URGENT",
                     "Pay a small processing fee and send your login credentials at http://payouts-verify.biz/claim")
HTML = gmail_message("m3", "promo@shop.com", "Hello", "<p>Hi there<br>We pay <b>$2k</b></p>", html=True)


@pytest.fixture(autouse=True)
def temp_db(tmp_path, monkeypatch):
    install_storage(tmp_path, monkeypatch)
    db.init_db()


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


def test_sync_imports_into_inbox_and_flags_scams(monkeypatch):
    db.upsert_creators([{"id": "ava-chen", "name": "Ava Chen", "aliasTag": "ava"}])
    service = fake_service(monkeypatch, [DEAL, SCAM, HTML])
    assert service.mail.sync(OWNER).message == "Synced 3 new messages."
    messages = {m["original"]: m for m in db.list_messages()}
    assert "$4,500" in messages["m1"]["message"]
    assert not messages["m1"].get("risk")
    assert messages["m2"]["risk"]
    assert "We pay $2k" in messages["m3"]["message"]
    assert messages["m1"]["creatorId"] == "ava-chen"
    assert "greeting" not in messages["m1"]
    assert messages["m2"]["creatorId"] is None
    assert {"ava-chen"} == {c["id"] for c in db.list_creators()}


def test_sync_twice_creates_no_duplicates(monkeypatch):
    service = fake_service(monkeypatch, [DEAL, SCAM])
    service.mail.sync(OWNER)
    service.mail.sync(OWNER)
    assert len(db.list_messages()) == 2


def test_status_when_not_connected():
    status = Services(db.database).connections.status(OWNER)
    assert not status.connected and not status.email


def test_sync_endpoint_requires_sign_in():
    with TestClient(app) as client:
        response = client.post("/api/gmail/sync", headers={"X-Deal-Desk": "1"})
    assert response.status_code == 401
    assert "Sign in" in response.json()["detail"]


def test_sync_keeps_ai_analysis_from_earlier_sync(monkeypatch):
    service = fake_service(monkeypatch, [DEAL])
    service.mail.sync(OWNER)
    message, = db.list_messages()
    service.inquiries.save_analysis({**message, "analyzed": True, "reply": "Saved reply"})
    assert service.mail.sync(OWNER).message == "Synced 0 new messages."
    assert db.get_message(message["id"])["reply"] == "Saved reply"


def test_refresh_imports_new_messages_on_existing_thread(monkeypatch):
    service = fake_service(monkeypatch, [DEAL])
    service.mail.sync(OWNER)
    message, = db.list_messages()
    service.inquiries.save_analysis({**message, "analyzed": True})
    follow_up = {**DEAL, "id": "followup"}
    assert service.mail.ingest(OWNER, MAILBOX, DEAL["threadId"], [DEAL, follow_up]) == 1
    assert db.get_message(message["id"])["analyzed"]
