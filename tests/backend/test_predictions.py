import json

import pytest

from arena import OFFLINE, batch, export, inputs, load
from backend import db
from backend.adaption import read_rows


def test_prediction_isolation_retry_and_export(tmp_path, monkeypatch):
    monkeypatch.setenv("OVOHACK_DB", str(tmp_path / "inbox.db"))
    model = {"ids": []}
    rows = read_rows(OFFLINE / "data/adaption/test.jsonl")[:2]
    only_inputs = [{"prompt": r["enhanced_prompt"]} for r in rows]
    answers = batch(rows, model)["predictions"]
    assert answers and answers == batch(only_inputs, model)["predictions"]
    mixed = tmp_path / "broken.jsonl"
    mixed.write_text(json.dumps(rows[0]) + "\n{", encoding="utf-8")
    one_bad = batch(inputs(mixed), model)
    assert len(one_bad["predictions"]) == len(one_bad["errors"]) == 1
    assert batch(rows, model, one_bad["predictions"])["predictions"] == answers
    assert batch([rows[0], rows[0]], model)["errors"]
    with pytest.raises(ValueError):
        export(rows, one_bad["predictions"])
    first = json.dumps(export(rows, answers))
    for _ in range(2):
        assert load(only_inputs, answers, tmp_path) == 2
    assert db.count_messages() == 2
    assert all("expected" not in m for m in db.list_messages())
    with db.connect() as conn:
        conn.execute(
            "UPDATE inquiries SET data = json_set(data,'$.draft.text','Human reply')"
        )
    load(only_inputs, answers, tmp_path)
    with db.connect() as conn:
        assert all(
            json.loads(row[0])["draft"]["text"] == "Human reply"
            for row in conn.execute("SELECT data FROM inquiries")
        )
    assert json.dumps(export(rows, answers)) == first


@pytest.mark.parametrize(
    "sender,subject,body,expected",
    [
        (
            "team@hara-home.example",
            "Collaboration with Hara Home",
            "We are a small family business.",
            "Hara Home",
        ),
        (
            "GlowUp Beauty <team@glowup.example>",
            "Inquiry",
            "We're looking for a partner.",
            "GlowUp Beauty",
        ),
        (
            "CEO <ceo@hyper-growth-saas.com>",
            "Proposal",
            "We're a team of five.",
            "Hyper Growth SaaS",
        ),
        (
            "Mary <mary@gmail.com>",
            "Hello",
            "I am from Northline and have a proposal.",
            "Northline",
        ),
        ("Mary <mary@gmail.com>", "Hello", "We are looking for help.", ""),
    ],
)
def test_brand_from_identity(sender, subject, body, expected):
    from backend.prediction import predict

    prediction = predict(f"From: {sender}\nSubject: {subject}\nBody: {body}")
    assert (prediction.brand_name or "") == expected


@pytest.mark.parametrize(
    "body,expected,display",
    [
        ("Our fee is $0 plus 15% commission.", 0, "$0"),
        ("Other creators make $1,000s in commissions.", None, ""),
        ("Earn up to $500 per sale.", None, ""),
        ("A product worth $199 and a flat fee of $120.75.", 120.75, "$120.75"),
        ("Our budget is $1,500 CAD.", None, ""),
        ("We can offer $2,500–$4,000.", None, ""),
    ],
)
def test_predictions_keep_fees_distinct_from_earnings_and_ranges(
    body, expected, display
):
    from backend.prediction import predict, to_inbox

    prompt = f"From: team@brand.example\nSubject: New campaign\nBody: {body}"
    result = predict(prompt)
    assert result.budget_usd == expected
    _, record = to_inbox("campaign", prompt, result, 1)
    assert record["fee"] == display
