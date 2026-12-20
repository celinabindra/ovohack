import base64
import hashlib
import time
from io import BytesIO
from urllib.error import HTTPError

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from backend.main import app
from backend.services.mailbox_service import SCOPES
from gmail_support import HEADERS, ORIGIN, desk


def test_authorization_requires_session_and_configuration(desk, monkeypatch):
    c = desk.client
    monkeypatch.setenv("OVOHACK_LOCAL", "1")
    monkeypatch.setenv("OVOHACK_GMAIL", '{"local":{"thread":"unused"}}')
    assert c.post("/api/gmail/sync").status_code == 401
    assert c.post("/api/gmail/connect").status_code == 401
    assert c.get("/api/gmail/callback?state=anything").status_code == 401
    desk.register()
    assert c.get("/api/gmail/status").json()["connected"] is False
    assert c.post("/api/gmail/sync").status_code == 409
    assert c.post("/api/gmail/connect", headers={"Origin": "https://elsewhere.example"}).status_code == 403
    monkeypatch.setattr(app.state.services.connections, "configured", False)
    assert c.post("/api/gmail/connect").status_code == 503
    assert desk.google.calls == []


def test_pkce_single_use_state_and_session_binding(desk):
    desk.register()
    query = desk.authorize()
    assert query["redirect_uri"] == [ORIGIN + "/api/gmail/callback"]
    assert set(query["scope"][0].split()) == SCOPES
    assert query["access_type"] == ["offline"]
    assert query["code_challenge_method"] == ["S256"]
    state, = query["state"]
    desk.register("other@agency.co")
    assert desk.callback(state).status_code == 400
    assert not desk.google.calls
    desk.switch("owner@gmail.com")
    result = desk.callback(state)
    assert result.status_code == 303 and result.headers["location"] == ORIGIN + "/inbox#mailbox"
    params = desk.google.calls[0][1]
    verifier = params["code_verifier"][0]
    assert base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=") == query["code_challenge"][0]
    assert params["redirect_uri"] == query["redirect_uri"]
    assert desk.callback(state).status_code == 400


def test_expired_and_cancelled_states_cannot_be_reused(desk, monkeypatch):
    desk.register()
    state = desk.authorize()["state"][0]
    assert desk.callback(state, code="").status_code == 400
    assert desk.callback(state).status_code == 400
    state = desk.authorize()["state"][0]
    future = time.time() + 601
    monkeypatch.setattr(time, "time", lambda: future)
    assert desk.callback(state).status_code == 400
    assert not desk.google.calls


def test_browser_consent_failure_returns_to_settings_without_leaking_the_code(desk):
    desk.register()
    for code, reason in [("", "cancelled"), ("sensitive-code", "failed")]:
        state = desk.authorize()["state"][0]
        desk.google.tokens = 503
        response = desk.client.get("/api/gmail/callback", params={"state": state, "code": code},
                                   headers={"Accept": "text/html"}, follow_redirects=False)
        assert response.status_code == 303
        assert response.headers["location"] == ORIGIN + f"/inbox?gmail={reason}#mailbox"
        assert response.headers["referrer-policy"] == "no-referrer"
        assert desk.callback(state).status_code == 400


@pytest.mark.parametrize("missing", ["scope", "refresh_token", "access_token"])
def test_partial_consent_never_binds_a_mailbox(desk, missing):
    desk.register()
    desk.google.tokens.pop(missing)
    assert desk.callback(desk.authorize()["state"][0]).status_code == 409
    assert not desk.client.get("/api/gmail/status").json()["connected"]


def test_refresh_is_encrypted_and_survives_restart(desk):
    workspace = desk.register()
    desk.connect()
    saved = app.state.services.connections.binding(workspace)
    assert b"refresh" not in saved["secret"]
    assert app.state.services.connections.decrypt(saved) == "refresh"
    desk.google.tokens = {"access_token": "access"}
    with TestClient(app, headers=HEADERS, cookies=desk.client.cookies) as restarted:
        status = restarted.get("/api/gmail/status").raise_for_status()
        assert status.json()["label"] == "Label_1"
        assert status.json()["labels"] == {"Label_1": "Deals", "INBOX": "Inbox"}
        assert "refresh" not in status.text and "access_token" not in status.text
        assert desk.google.calls[-2][1]["refresh_token"] == ["refresh"]


def test_reconnect_after_lost_key_and_disconnect_preserves_inquiries(desk, monkeypatch):
    desk.register()
    path = desk.import_one()
    c = desk.client
    monkeypatch.setattr(app.state.services.connections, "cipher", Fernet(Fernet.generate_key()))
    assert "Reconnect" in c.get("/api/gmail/status").json()["error"]
    desk.connect()
    assert c.delete("/api/gmail/disconnect").is_success
    assert desk.google.calls[-1] == ("/revoke", {"token": ["refresh"]})
    assert not c.get("/api/gmail/status").json()["connected"]
    assert c.get(path).is_success
    assert c.post(path + "/sync").status_code == 409


def test_cannot_replace_or_share_a_connected_address(desk):
    desk.register()
    desk.connect()
    desk.google.email = "other@agency.co"
    assert desk.callback(desk.authorize()["state"][0]).status_code == 409
    desk.register("other@agency.co", "agency")
    desk.google.email = "OWNER@gmail.com"
    assert desk.callback(desk.authorize()["state"][0]).status_code == 409


def test_revoked_token_requires_reconnect_and_keeps_intake(desk):
    desk.register()
    desk.connect()
    saved = desk.google.tokens
    desk.google.tokens = HTTPError("https://oauth2.googleapis.com/token", 400, "Bad request", {},
                                   BytesIO(b'{"error":"invalid_grant"}'))
    status = desk.client.get("/api/gmail/status").json()
    assert "Reconnect" in status["error"]
    desk.google.tokens.seek(0)
    assert desk.client.post("/api/gmail/sync").status_code == 409
    desk.google.tokens = saved
    assert desk.callback(desk.authorize()["state"][0]).status_code == 303
    assert desk.client.get("/api/gmail/status").json()["label"] == "Label_1"
