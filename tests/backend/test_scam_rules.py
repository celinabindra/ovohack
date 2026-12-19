from backend.scam_rules import check_email, merge_risk


def test_advance_fee_phishing_is_high_risk():
    result = check_email(
        "support@hyper-core-tech.biz",
        "URGENT: Collaboration for HyperCore X1",
        "Please click http://hyper-core-shipping-portal.net/register and pay a small "
        "$15 processing fee for insured shipping.",
    )
    assert result.risk == "high"
    assert any("fee" in reason for reason in result.reasons)


def test_credential_and_gift_card_request_is_high_risk():
    result = check_email(
        "partnerships@vape-cloud-discount.net",
        "Act Now!!!",
        "Payment via Western Union or Gift Cards. Reply with the creator's login credentials.",
    )
    assert result.risk == "high"


def test_normal_paid_offer_is_low_risk():
    result = check_email(
        "david.c@brew-haven.com",
        "Paid Partnership Inquiry: Brew Haven Cold Brew Launch",
        "We are proposing 1 YouTube Short and 1 Instagram post. Budget: $800 total. "
        "Content due by October 15th.",
    )
    assert result.risk == "low"
    assert result.reasons == []


def test_merge_keeps_the_more_cautious_risk():
    assert merge_risk("low", "high") == "high"
    assert merge_risk("medium", "low") == "medium"


def test_shipping_request_distinguishes_who_pays():
    sender = "pr@example.com"
    for text in (
        "You just cover the shipping costs on your end.",
        "Please pay for postage to receive the gift.",
        "You will need to cover shipping.",
    ):
        result = check_email(sender, "Product sample", text)
        assert result.risk != "low"
        assert any("shipping" in reason for reason in result.reasons)
    request = check_email(sender, "Sample", "Please cover the shipping fee.")
    assert request.score == 3
    for text in (
        "We cover all shipping costs.",
        "You don't need to pay for shipping.",
        "We will send the package to you with shipping included.",
    ):
        assert check_email(sender, "Product sample", text).risk == "low"
