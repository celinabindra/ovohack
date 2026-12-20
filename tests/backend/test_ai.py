import json

import pytest
from fastapi.testclient import TestClient
from seed import install_storage

from backend import db
from backend.services import analysis_service as ai
from backend.main import app

CREATOR = {"id": "ava", "name": "Ava Monroe", "focus": "Wellness", "minimum": 1500,
           "platform": "Instagram", "tone": "Warm"}
DEAL = {"id": "m1", "creatorId": "ava", "sender": "Mia", "address": "mia@glowskin.com",
        "subject": "Paid partnership", "received": "2026-12-19T15:00:00Z",
        "message": "We'd love to pay you $2,500 for 1 Instagram Reel and 2 Stories by January 15."}
SCAM = {"id": "m2", "creatorId": "ava", "sender": "Support", "address": "support@payouts-verify.biz",
        "subject": "URGENT", "received": "2026-12-19T14:00:00Z",
        "message": "Pay a $99 processing fee and confirm your login password at http://bit.ly/claim-now"}
LOWBALL = {"id": "m3", "creatorId": "ava", "sender": "Jordan", "address": "jordan@brightleaf.com",
           "subject": "Partnership", "received": "2026-12-19T13:00:00Z",
           "message": "Our budget is $200 for 3 TikToks and 2 Reels."}

AI_ANSWER = {
    "category": "paid_deal", "brand_name": "Glow Skincare", "budget_usd": 2500,
    "deliverables": ["1 Instagram Reel", "2 Instagram Stories"], "deadline": "January 15",
    "usage_rights": "30 days", "exclusivity": None, "missing_info": ["Payment terms"],
    "scam_risk": "low", "scam_reasons": [], "priority": 5,
    "suggested_reply": "Hi Mia, this sounds great! Ava",
}


class _Response:
    def __init__(self, text):
        self.output_text = text


class FakeResponses:
    def __init__(self, text):
        self.text = text
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        return _Response(self.text)


class FakeClient:
    def __init__(self, text):
        self.responses = FakeResponses(text)


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    """Temporary database, and never call the real API from tests."""
    install_storage(tmp_path, monkeypatch)
    monkeypatch.setenv("OVOHACK_LOCAL", "1")
    monkeypatch.delenv("OVOHACK_ACCOUNTS", raising=False)

    def no_key():
        raise ai.AIUnavailable("no key in tests")

    monkeypatch.setattr(ai, "make_client", no_key)
    db.init_db()
    db.upsert_creators([CREATOR])
    db.upsert_messages([DEAL, SCAM, LOWBALL])


def test_ai_result_fills_inbox_fields():
    client = FakeClient("<think>hmm</think>Here you go:\n" + json.dumps(AI_ANSWER))
    updated = ai.analyze_and_save("m1", client)
    assert updated["aiSource"] == "ai"
    assert updated["fee"] == "$2,500"
    assert updated["work"] == "1 Instagram Reel, 2 Instagram Stories"
    assert updated["date"] == "January 15"
    assert updated["brand"] == "Glow Skincare"
    assert updated["status"] == "Priority"
    assert updated["reply"].startswith("Hi Mia")
    assert db.get_message("m1")["analyzed"] is True
    prompt = client.responses.calls[0]["input"]
    assert "Typical Rate: $1,500" in prompt and "Subject: Paid partnership" in prompt


def test_scam_rules_override_a_trusting_model():
    client = FakeClient(json.dumps({**AI_ANSWER, "category": "paid_deal", "scam_risk": "low"}))
    updated = ai.analyze_and_save("m2", client)
    assert updated["status"] == "Needs review"
    assert updated["riskReasons"]


def test_bad_model_output_falls_back_to_rules():
    updated = ai.analyze_and_save("m1", FakeClient("sorry, I can't help"))
    assert updated["aiSource"] == "rules"
    assert updated["fee"] == "$2,500"
    assert updated["reply"] == ""


def test_rules_backup_categories():
    assert ai.rules_analysis(SCAM, CREATOR)["category"] == "scam"
    assert ai.rules_analysis(LOWBALL, CREATOR)["category"] == "lowball_offer"
    assert ai.rules_analysis(DEAL, CREATOR)["category"] == "paid_deal"


def test_analyze_endpoint_without_key_uses_rules():
    with TestClient(app) as client:
        response = client.post("/api/messages/m3/analyze")
        saved = client.get("/api/messages/m3").json()
        missing = client.post("/api/messages/nope/analyze")
    assert response.status_code == 200
    assert response.json()["aiSource"] == "rules"
    assert response.json()["kind"] == "Sponsorship"
    assert saved["edit"]["commercial"]["history"][0]["entries"]["base_fee"]["raw"] == "$200"
    assert missing.status_code == 404


def test_reanalysis_preserves_reviewed_terms():
    path = "/api/messages/m3"
    fee = {"amount": "500", "currency": "CAD"}
    decision = {"key": "base_fee", "entry": {"status": "verified", "state": "known", "value": fee}}
    with TestClient(app) as client:
        assert client.post(path + "/analyze").is_success
        assert client.patch(path + "/edit", json={
            "commandId": "review-fee", "expectedRevision": 0,
            "terms": {"op": "decide", "decisions": [decision]},
        }).is_success
        reviewed = client.get(path).json()["edit"]
        assert reviewed["commercial"]["history"][-1]["entries"]["base_fee"]["value"] == fee
        assert client.post(path + "/analyze").json()["fee"] == "$200"
        assert client.get(path).json()["edit"] == reviewed


def test_paste_email_endpoint_adds_and_analyzes():
    with TestClient(app) as client:
        response = client.post("/api/emails", json={
            "sender": "Jordan", "address": "jordan@brightleaf.com", "subject": "Collab",
            "message": "Our budget is $200 for 5 videos.",
        })
        messages = client.get("/api/messages").json()
    body = response.json()
    assert body["id"].startswith("manual-")
    assert body["analyzed"] is True
    assert any(m["id"] == body["id"] for m in messages)


def test_parse_json_tolerates_trailing_commas_and_fences():
    text = '```json\n{"category": "scam", "deliverables": ["a", "b",], "priority": 1,}\n```'
    assert ai.parse_json(text) == {"category": "scam", "deliverables": ["a", "b"], "priority": 1}
