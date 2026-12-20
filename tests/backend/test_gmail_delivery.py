import base64
from email import policy
from email.parser import BytesParser
from uuid import uuid4

import pytest

from gmail_support import desk, message


def test_send_only_current_approved_version_in_original_thread(desk):
    desk.register()
    path = desk.import_one()
    c = desk.client
    unapproved = dict(commandId="before", expectedRevision=0, version=1)
    assert c.post(path + "/deliver", json=unapproved).status_code == 409
    send = desk.approve(path, cc="buyer@brand.com", bcc="team@gmail.com")
    for invalid in (dict(version=2), dict(expectedRevision=0)):
        assert c.post(path + "/deliver", json=send | invalid).status_code == 409
    assert not desk.google.sent
    assert c.post(path + "/deliver", json=send).json() == {"status": "sent"}
    c.post(path + "/deliver", json=send)
    packet, = desk.google.sent
    mail = BytesParser(policy=policy.default).parsebytes(base64.urlsafe_b64decode(packet["raw"]))
    assert packet["threadId"] == "t1"
    assert mail["From"] == "owner@gmail.com" and mail["To"] == "mia@brand.com"
    assert mail["Cc"] == "buyer@brand.com" and mail["Bcc"] == "team@gmail.com"
    assert mail["Subject"] == "Summer campaign"
    assert mail["In-Reply-To"] == mail["References"] == "<m1@brand.com>"
    assert mail["Message-ID"] and mail.get_content().strip() == "Thanks for your offer."
    assert c.get(path + "/delivery").json()[0]["status"] == "sent"


@pytest.mark.parametrize("receipt", [TimeoutError(), 503, {}, {"id": "unexpected", "threadId": "different"}])
def test_uncertain_send_locks_draft_until_exact_sent_match(desk, receipt):
    desk.register()
    path = desk.import_one()
    send = desk.approve(path)
    c = desk.client
    desk.google.receipt = receipt
    assert c.post(path + "/deliver", json=send).json() == {"status": "uncertain"}
    retry = send | {"commandId": uuid4().hex}
    assert c.post(path + "/deliver", json=retry).json() == {"status": "uncertain"}
    assert c.patch(path + "/edit", json=dict(commandId="edit", expectedRevision=2,
                                             draft=dict(text="changed", to="mia@brand.com"))).status_code == 409
    desk.google.matches = [dict(threadId="wrong", id="other")]
    assert c.post(path + "/sync").json() == {"status": "uncertain"}
    packet, = desk.google.sent
    mail = BytesParser(policy=policy.default).parsebytes(base64.urlsafe_b64decode(packet["raw"]))
    assert desk.google.calls[-1][1]["q"] == ["in:sent rfc822msgid:" + mail["Message-ID"].strip("<>")]
    desk.google.matches.append(dict(threadId="t1", id="sent1"))
    assert c.post(path + "/sync").json() == {"status": "sent"}
    assert len(c.get(path).json()["edit"]["sent"]) == 1
    assert len(desk.google.sent) == 1


def test_rejected_send_retains_draft_and_allows_explicit_retry(desk):
    desk.register()
    path = desk.import_one()
    send = desk.approve(path)
    c = desk.client
    desk.google.receipt = 403
    assert c.post(path + "/deliver", json=send).json() == {"status": "failed"}
    assert c.post(path + "/deliver", json=send).json() == {"status": "failed"}
    assert len(desk.google.sent) == 1
    assert c.get(path).json()["edit"]["draft"]["text"] == "Thanks for your offer."
    desk.google.receipt = dict(threadId="t1", id="sent2")
    assert c.post(path + "/deliver", json=send | {"commandId": uuid4().hex}).json() == {"status": "sent"}
    assert len(desk.google.sent) == 2


def test_incoming_reply_requires_sync_and_new_approval(desk):
    desk.register()
    path = desk.import_one()
    send = desk.approve(path)
    c = desk.client
    desk.google.threads["t1"].append(message("m2", text="Revised offer"))
    assert c.post(path + "/deliver", json=send).status_code == 409
    assert c.post(path + "/sync").json() == {"received": 1}
    edit = c.get(path).json()["edit"]
    assert not edit.get("approval")
    assert edit["inbound"][0]["message"] == "Revised offer"
    assert c.post(path + "/deliver", json=send).status_code == 409
    assert not desk.google.sent


def test_cannot_send_from_different_mailbox_or_changed_root(desk):
    desk.register()
    path = desk.import_one()
    send = desk.approve(path)
    desk.google.email = "wrong@gmail.com"
    assert desk.client.post(path + "/deliver", json=send).status_code == 409
    desk.google.email = "owner@gmail.com"
    desk.google.threads["t1"] = [message(sender="wrong@brand.com")]
    assert desk.client.post(path + "/deliver", json=send).status_code == 409
    assert not desk.google.sent


def test_draft_spam_and_trash_are_not_reply_targets(desk):
    desk.register()
    path = desk.import_one()
    send = desk.approve(path)
    for label in ("DRAFT", "TRASH", "SPAM"):
        desk.google.threads["t1"].append(message(label, labels=[label]))
    assert desk.client.post(path + "/deliver", json=send).json() == {"status": "sent"}
    raw = base64.urlsafe_b64decode(desk.google.sent[0]["raw"])
    assert b"In-Reply-To: <m1@brand.com>" in raw


@pytest.mark.parametrize("kind", ["personal", "agency"])
def test_full_conversation_keeps_terms_and_deduplicates_sent_copy(desk, kind):
    desk.register(kind=kind)
    path = desk.import_one()
    c = desk.client
    revision = 0
    if kind == "agency":
        creator = c.post("/api/creators", json=dict(name="Ava", email="ava@gmail.com")).raise_for_status().json()
        assign = dict(commandId="assign", expectedRevision=0, creatorId=creator["id"])
        revision = c.patch(path + "/edit", json=assign).raise_for_status().json()["revision"]
    fee = {"amount": "4500", "currency": "USD"}
    decisions = [dict(key="base_fee", entry=dict(status="verified", state="known", value=fee))]
    terms = dict(commandId="terms", expectedRevision=revision, terms=dict(op="decide", decisions=decisions))
    saved = c.patch(path + "/edit", json=terms).raise_for_status().json()
    send = desk.approve(path, revision=saved["revision"])
    assert c.post(path + "/deliver", json=send).json() == {"status": "sent"}
    reply = message("reply", text="Can we add another video?")
    reply["payload"]["headers"].extend([dict(name="Cc", value="team@brand.com"),
                                        dict(name="Bcc", value="private@brand.com")])
    desk.google.threads["t1"].extend([message("sent1", labels=["SENT"], sender="owner@gmail.com"), reply])
    assert c.post(path + "/sync").json() == {"received": 1}
    assert c.post(path + "/sync").json() == {"received": 0}
    detail = c.get(path).raise_for_status().json()
    edit = detail["edit"]
    assert edit["lifecycle"] == "Open" and not edit.get("draft")
    assert len(edit["sent"]) == 1 and not detail.get("history")
    assert edit["commercial"]["history"][-1]["entries"]["base_fee"]["value"] == fee
    inbound, = edit["inbound"]
    assert inbound["recipient"] == "owner@gmail.com" and inbound["cc"] == "team@brand.com"
    assert "bcc" not in inbound
    assert len(desk.google.sent) == 1


@pytest.mark.parametrize("extra", [{"cc": "MIA@brand.com"}, {"bcc": "invalid"}, {"cc": "a@b.co\r\nBcc: c@d.co"}])
def test_duplicate_or_invalid_recipient_cannot_be_approved(desk, extra):
    desk.register()
    path = desk.import_one()
    draft = dict(text="Thanks!", to="mia@brand.com", **extra)
    saved = desk.client.patch(path + "/edit", json=dict(commandId="draft", expectedRevision=0, draft=draft))
    if saved.is_success:
        review = dict(commandId="review", expectedRevision=saved.json()["revision"], version=1)
        saved = desk.client.post(path + "/approve", json=review)
    assert saved.status_code in (409, 422)
    assert not desk.google.sent
