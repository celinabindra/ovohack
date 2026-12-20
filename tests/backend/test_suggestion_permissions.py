import pytest

from backend.services import suggestion_service as ai
from gmail_support import desk, message
from test_gmail_permissions import CREATOR, MANAGER, link


@pytest.fixture(autouse=True)
def prevent_provider_requests(monkeypatch):
    monkeypatch.setattr(ai, "generate", lambda *_: pytest.fail("Unexpected Adaption request"))


def test_wrong_workspace_unauthenticated_stale_and_inactive_requests(desk):
    c = desk.client
    desk.register()
    path = desk.import_one() + "/suggestions"
    body = dict(expectedRevision=0, field="base_fee")
    assert c.post(path, json=dict(body, expectedRevision=1)).status_code == 409
    assert c.post(path, json=dict(body, field="upper_fee")).status_code == 422
    assert c.post(path, json=dict(body, field="made_up")).status_code == 422
    assert c.post(path, json=dict(body, message="Injected")).status_code == 422
    assert c.post(path + "/reply", json=dict(expectedRevision=0, intent="send")).status_code == 422
    desk.register("other@company.com")
    assert c.post(path, json=body).status_code == 404
    c.cookies.clear()
    assert c.post(path, json=body).status_code == 401


def test_flagged_and_approved_replies_stay_locked(desk):
    desk.register()
    desk.google.threads["t2"] = [message("m2", "t2", text="Pay a shipping fee to claim your prize. Send your password.")]
    desk.connect()
    desk.sync()
    c = desk.client
    items = c.get("/api/messages").json()
    safe, = [m for m in items if not m.get("risk")]
    flagged, = [m for m in items if m.get("risk")]
    blocked = "/api/messages/" + flagged["id"] + "/suggestions"
    assert c.post(blocked, json=dict(expectedRevision=0, field="base_fee")).status_code == 409
    path = "/api/messages/" + safe["id"]
    revision = desk.approve(path)["expectedRevision"]
    assert c.post(path + "/suggestions/reply", json=dict(expectedRevision=revision, intent="clarify")).status_code == 409
    assert not desk.google.sent


def test_reviewer_cannot_edit_terms_type_or_another_owners_reply(desk):
    agency, _ = link(desk)
    c = desk.client
    desk.switch(MANAGER)
    desk.google.email = MANAGER
    path = desk.import_one()
    draft = dict(text="Manager draft", to="brand@example.com")
    c.patch(path + "/edit", json=dict(commandId="manager", expectedRevision=0, draft=draft)).raise_for_status()
    desk.switch(CREATOR, agency)
    assert c.post(path + "/suggestions", json=dict(expectedRevision=1)).status_code == 403
    assert c.post(path + "/suggestions", json=dict(expectedRevision=1, field="base_fee")).status_code == 403
    assert c.post(path + "/suggestions/reply", json=dict(expectedRevision=1, intent="interest")).status_code == 409
