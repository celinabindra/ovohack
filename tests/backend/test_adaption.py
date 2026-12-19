import json

from backend.adaption import convert_row, convert_rows, parse_email, split_rows

ROW = {
    "enhanced_prompt": (
        "Creator Profile:\nName: Jax Rivera\nNiche: Thrift Flips\nPlatform: TikTok\n"
        "Followers: 145k\nTypical Rate: $1,200 per dedicated video\nTone: High-energy\n\n"
        "Incoming Email:\nFrom: partnerships@luxe-essentials-global.com\n"
        "Subject: Exclusive Collab Opportunity for Jax!!\n"
        "Body: Hi Jax, we will send free product for a TikTok and 3 stories by next Friday."
    ),
    "enhanced_completion": json.dumps({
        "category": "gifting_only", "brand_name": "Luxe Essentials", "budget_usd": None,
        "deliverables": ["Dedicated TikTok video", "3 Instagram stories"],
        "deadline": "Next Friday", "usage_rights": None, "exclusivity": None,
        "missing_info": ["Usage rights"], "scam_risk": "low", "scam_reasons": [],
        "priority": 4, "suggested_reply": "Thanks! I don't do gifting-only work.",
    }),
}


def test_row_converts_to_inbox_format():
    creator, conversation, analysis = convert_row(ROW, 1)
    assert creator == {"id": "jax-rivera", "name": "Jax Rivera", "focus": "Thrift Flips",
                       "minimum": 1200, "platform": "TikTok", "tone": "High-energy"}
    assert conversation["brand"] == "Luxe Essentials"
    assert conversation["address"] == "partnerships@luxe-essentials-global.com"
    assert conversation["creatorId"] == "jax-rivera"
    assert conversation["subject"] == "Exclusive Collab Opportunity for Jax!!"
    assert analysis["kind"] == "Gifting"
    assert analysis["status"] == "Priority"
    assert analysis["fee"] == ""
    assert analysis["work"] == "Dedicated TikTok video, 3 Instagram stories"
    assert analysis["date"] == "Next Friday"
    assert conversation["expected"]["category"] == "gifting_only"


def test_address_without_name_is_not_split():
    email = parse_email("From: broker@john-day-basin-lands.com Subject: Listing Body: Hi")
    assert email["address"] == "broker@john-day-basin-lands.com"
    assert email["sender"] == "Broker"


def test_scam_goes_to_needs_review():
    row = dict(ROW, enhanced_completion=json.dumps({
        "category": "scam", "brand_name": "X", "budget_usd": 5000, "deliverables": [],
        "scam_risk": "high", "scam_reasons": ["Asks for bank login"], "priority": 5,
        "suggested_reply": "Do not reply.",
    }))
    _, _, analysis = convert_row(row, 2)
    assert analysis["status"] == "Needs review"
    assert analysis["risk"] == "Asks for bank login"


def test_bad_row_is_skipped_not_fatal():
    creators, conversations, _, errors = convert_rows([ROW, {"enhanced_prompt": "x", "enhanced_completion": "oops"}])
    assert len(conversations) == 1
    assert len(errors) == 1


def test_split_is_repeatable():
    rows = [{"n": i} for i in range(100)]
    assert split_rows(rows) == split_rows(rows)
    train, test = split_rows(rows)
    assert (len(train), len(test)) == (80, 20)
