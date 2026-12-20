import pytest

from gmail_support import desk, message
from backend.config import AdaptionSettings
from backend.services import suggestion_service as ai
from backend.services import suggestion_provider as provider

OFFER = "We can offer a flat fee of USD 4500 for two videos."
FEE = dict(amount="4500", currency="USD")


@pytest.fixture
def inquiry(desk, monkeypatch):
    monkeypatch.setattr(ai, "generate", lambda *_: pytest.fail("Unexpected Adaption call"))
    desk.register()
    desk.google.threads["t1"] = [message(text=OFFER)]
    return desk.import_one()


def add_type(client, name):
    layout = client.get("/api/templates").raise_for_status().json()["layout"]
    layout["types"].append(name)
    return client.put("/api/templates/layout", json=layout).raise_for_status().json()["types"]


def test_classification_uses_current_workspace_types_and_only_saves_on_acceptance(desk, inquiry, monkeypatch):
    c = desk.client
    before = c.get(inquiry).json()
    path = inquiry + "/suggestions"
    name = "Paid video production"
    calls = []

    def generate(task, data):
        assert task == provider.CLASSIFY
        calls.append(data)
        return dict(value=name, quote="two videos")

    monkeypatch.setattr(ai, "generate", generate)
    body = dict(expectedRevision=0)
    assert c.post(path, json={**body, "types": [name]}).status_code == 422
    assert c.post(path, json=body).raise_for_status().json()["value"] is None
    types = add_type(c, name)
    result = c.post(path, json=body).raise_for_status().json()
    assert result["value"] == name and result["reason"] == "two videos"
    assert len(calls) == 2 and name not in calls[0]["types"]
    assert calls[1] == dict(types=types, subject=before["subject"], messages=[OFFER])
    assert c.get(inquiry).json() == before
    edit = dict(commandId="accept-type", expectedRevision=0, attributes=dict(type=result["value"]))
    c.patch(inquiry + "/edit", json=edit).raise_for_status()
    assert c.get(inquiry).json()["edit"]["attributes"]["type"] == name


def test_no_type_for_unclear_or_unsupported_classification(desk, inquiry, monkeypatch):
    output = {}
    monkeypatch.setattr(ai, "generate", lambda *_: output)
    for value, quote in [(None, ""), ("sponsorship", OFFER), ("Sponsorship", "invented evidence")]:
        output.update(value=value, quote=quote)
        result = desk.client.post(inquiry + "/suggestions", json=dict(expectedRevision=0)).raise_for_status()
        assert result.json()["value"] is None


def test_type_list_change_during_classification_discards_result(desk, inquiry, monkeypatch):
    def generate(*_):
        add_type(desk.client, "Paid video production")
        return dict(value="Sponsorship", quote="flat fee")

    monkeypatch.setattr(ai, "generate", generate)
    response = desk.client.post(inquiry + "/suggestions", json=dict(expectedRevision=0))
    assert response.status_code == 409 and "Sponsorship" not in response.text


def test_only_acceptance_saves_quote_then_reply_uses_verified_terms(desk, inquiry, monkeypatch):
    calls = []

    def generate(task, data):
        calls.append(data)
        if task == ai.EXTRACT:
            return dict(value=FEE, quote="USD 4500")
        return dict(text="Could you clarify usage rights?")

    monkeypatch.setattr(ai, "generate", generate)
    c = desk.client
    before = c.get(inquiry).json()
    path = inquiry + "/suggestions"
    result = c.post(path, json=dict(expectedRevision=0, field="base_fee")).raise_for_status().json()
    assert result["value"] == FEE and result["source"]["quote"] == "USD 4500"
    assert c.get(inquiry).json() == before
    entry = dict(status="verified", state="known", value=result["value"], source=result["source"])
    terms = dict(op="decide", decisions=[dict(key="base_fee", entry=entry)])
    c.patch(inquiry + "/edit", json=dict(commandId="accept", expectedRevision=0, terms=terms)).raise_for_status()
    draft = dict(to="brand@example.com", bcc="hidden@example.com", text="private draft")
    c.patch(inquiry + "/edit", json=dict(commandId="draft", expectedRevision=1, draft=draft)).raise_for_status()
    saved = c.get(inquiry).json()
    body = dict(expectedRevision=2, intent="clarify", tone="Friendly", instructions="Ask about usage")
    reply = c.post(path + "/reply", json=body).raise_for_status().json()
    assert reply["text"] == "Could you clarify usage rights?"
    assert calls[1]["intent"] == "clarify" and calls[1]["tone"] == "Friendly"
    assert "4500" in str(calls[1]["verified_terms"])
    assert all(secret not in str(calls) for secret in ("@", "private draft", "minimum", "access_token"))
    assert saved == c.get(inquiry).json() and not desk.google.sent


def test_term_shapes_and_evidence(desk, inquiry, monkeypatch):
    result = {}
    monkeypatch.setattr(ai, "generate", lambda *_: result)
    path = inquiry + "/suggestions"

    def suggest(key):
        return desk.client.post(path, json=dict(expectedRevision=0, field=key))

    result.update(value=None)
    assert suggest("base_fee").json()["value"] is None
    for amount, quote in (("4500", "invented"), ("2500", OFFER), ("invalid", OFFER)):
        result.update(value=dict(FEE, amount=amount), quote=quote)
        assert suggest("base_fee").status_code == 502
    result.update(value=dict(FEE, currency="EUR"), quote=OFFER)
    assert suggest("base_fee").status_code == 502
    result.update(value=dict(FEE, amount="4500.00"), quote=OFFER)
    assert suggest("base_fee").status_code == 200
    result.update(value="retired", quote=OFFER)
    assert suggest("basis").status_code == 502
    result.update(value=[dict(id="1", values=dict(item="two videos"))], quote="two videos")
    assert suggest("deliverables").json()["value"] == result["value"]
    result["value"][0]["values"] = {"unpublished": "two videos"}
    assert suggest("deliverables").status_code == 502


@pytest.mark.parametrize("key, quote, wrong, correct", [
    ("base_fee", "Our fee is €4,500.", FEE, dict(FEE, currency="EUR")),
    ("base_fee", "Our fee is eur 4,500.", FEE, dict(FEE, currency="EUR")),
    ("base_fee", "Our fee is 4,500 euros.", FEE, dict(FEE, currency="EUR")),
    ("publication", "Publish on March 1, 2027.", "2027-06-12", "2027-03-01"),
    ("payment", "We pay within 60 days.", "Payment due immediately", "We pay within 60 days."),
])
def test_contradictory_evidence_cannot_be_previewed_or_saved(desk, monkeypatch, key, quote, wrong, correct):
    desk.register()
    desk.google.threads["t1"] = [message(text=quote)]
    path = desk.import_one()
    c = desk.client
    before = c.get(path).json()
    output = dict(value=wrong, quote=quote)
    monkeypatch.setattr(ai, "generate", lambda *_: output)
    body = dict(expectedRevision=0, field=key)
    assert c.post(path + "/suggestions", json=body).status_code == 502
    output["value"] = correct
    result = c.post(path + "/suggestions", json=body).raise_for_status().json()
    assert result["value"] == correct

    def accept(value, command):
        entry = dict(status="verified", state="known", value=value, source=result["source"])
        terms = dict(op="decide", decisions=[dict(key=key, entry=entry)])
        return c.patch(path + "/edit", json=dict(commandId=command, expectedRevision=0, terms=terms))

    assert accept(wrong, "wrong").status_code == 422
    assert c.get(path).json() == before
    accept(correct, "correct").raise_for_status()
    saved = c.get(path).json()["edit"]["commercial"]["history"][-1]["entries"][key]
    assert saved["value"] == correct and saved["source"] == result["source"]


def test_recheck_after_inference(desk, inquiry, monkeypatch):
    def generate(*_):
        patch = dict(commandId="concurrent", expectedRevision=0, attributes={"type": "Sponsorship"})
        desk.client.patch(inquiry + "/edit", json=patch).raise_for_status()
        return dict(text="Superseded")

    monkeypatch.setattr(ai, "generate", generate)
    result = desk.client.post(inquiry + "/suggestions/reply", json=dict(expectedRevision=0, intent="interest"))
    assert result.status_code == 409 and "Superseded" not in result.text


def test_missing_key_is_actionable(monkeypatch):
    monkeypatch.setattr(provider, "AdaptionSettings", lambda: AdaptionSettings(_env_file=None, adaption_api_key=None))
    with pytest.raises(ai.HTTPException) as error:
        provider.generate(provider.REPLY, {})
    assert error.value.status_code == 503


def test_sdk_call_is_non_storing_and_provider_error_is_private(monkeypatch):
    adaption = pytest.importorskip("adaption")
    monkeypatch.setenv("ADAPTION_API_KEY", "test-only")
    calls = []

    class Client:
        def __init__(self, **kwargs):
            assert kwargs["max_retries"] == 0
            self.responses = self

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def create(self, **kwargs):
            calls.append(kwargs)
            raise adaption.AdaptionError("private provider details")

    monkeypatch.setattr(adaption, "Adaption", Client)
    with pytest.raises(ai.HTTPException) as error:
        provider.generate(provider.REPLY, {})
    assert error.value.status_code == 502 and "private" not in error.value.detail
    assert len(calls) == 1 and calls[0]["store"] is False and calls[0]["tools"] == []
