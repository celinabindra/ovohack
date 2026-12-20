"""Scam checks for brand emails.

Looks for common warning signs in the xsender address, links and wording, and return a risk level with reasons.
The AI pipeline's own scam check can be merged with these results.
"""

import re
from urllib.parse import urlparse

from backend.models.analysis import ScamCheckResult

RISKY_TLDS = {"biz", "xyz", "top", "click", "zip", "info", "loan", "work"}
LINK_SHORTENERS = {"bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "ow.ly", "rb.gy"}
LOOKALIKE_WORDS = ("secure", "verify", "portal", "claim", "promo", "payments", "support", "fake")
URL_PATTERN = re.compile(r"(?:https?://|www\.)[^\s<>\"')\]]+", re.IGNORECASE)

# (reason shown to the user, phrases that trigger it, points)
PHRASE_RULES = [
    ("Suspicious promotion", (
        "buy followers", "guaranteed followers", "claim your prize", "lottery winner", "instant riches"), 2),
    ("Asks the creator to pay a fee", (
        "processing fee", "verification fee", "shipping fee", "pay a small",
        "pay a fee", "deposit", "pay to receive", "release the funds", "release your funds"), 3),
    ("Unusual payment method", (
        "gift card", "giftcard", "western union", "crypto only", "pay via crypto",
        "wallet address", "bitcoin"), 3),
    ("Asks for passwords or account access", (
        "login credentials", "password", "verify your account", "account credentials",
        "log in to", "your login"), 3),
    ("Asks for sensitive personal documents", (
        "driver's license", "drivers license", "passport", "social security",
        "bank details", "banking details", "routing number"), 3),
    ("Pressure to act fast", (
        "urgent", "act now", "within 2 hours", "within 24 hours", "expires in",
        "time is running out", "spots left", "immediately", "by tonight",
        "will be forfeited", "final notice"), 1),
    ("Threatens a penalty", ("blacklist", "forfeit", "suspended", "legal action"), 2),
    ("Requests false or risky claims", (
        "guaranteed", "zero risk", "medically proven", "cure", "only recommended"), 2),
]


def _domain(address: str) -> str:
    return address.rsplit("@", 1)[-1].strip().lower() if "@" in address else ""


def _link_domains(text: str) -> list[str]:
    domains = []
    for url in URL_PATTERN.findall(text):
        if not url.lower().startswith("http"):
            url = "http://" + url
        host = (urlparse(url).hostname or "").lower()
        if host:
            domains.append(host.removeprefix("www."))
    return domains


def _tld(domain: str) -> str:
    return domain.rsplit(".", 1)[-1] if "." in domain else ""


def check_email(sender_address: str, subject: str, body: str) -> ScamCheckResult:
    """Score one email and explain every warning sign found."""
    text = f"{subject}\n{body}".lower()
    sender = _domain(sender_address)
    reasons: list[str] = []
    score = 0

    def flag(reason: str, points: int) -> None:
        nonlocal score
        if reason not in reasons:
            reasons.append(reason)
            score += points

    if _tld(sender) in RISKY_TLDS:
        flag(f"Sender uses a high-risk domain ending (.{_tld(sender)})", 2)
    if any(word in sender for word in LOOKALIKE_WORDS):
        flag(f"Sender domain looks like an imitation ({sender})", 2)

    for link in _link_domains(body):
        if link in LINK_SHORTENERS:
            flag(f"Uses a link shortener that hides the real address ({link})", 2)
        elif re.fullmatch(r"[\d.]+", link):
            flag(f"Links to a raw IP address ({link})", 3)
        elif _tld(link) in RISKY_TLDS:
            flag(f"Links to a high-risk domain ({link})", 2)
        if sender and link != sender and not link.endswith("." + sender):
            if any(word in link for word in LOOKALIKE_WORDS):
                flag(f"Link goes to a different site than the sender ({link})", 3)

    shipping_request = re.search(
        r"\b(?:please|you(?: will|['’]ll)?(?: (?:just|only|must))?(?: need to)?)\s+"
        r"(?:cover|pay(?: for)?)\s+(?:(?:the|a|our|your|all|small)\s+)*"
        r"(?:shipping|postage|delivery costs?)\b",
        text,
    )

    for reason, phrases, points in PHRASE_RULES:
        if any(phrase in text for phrase in phrases):
            flag(reason, points)

    # A request to pay the shipping fee is one advance-fee signal.
    if shipping_request and "Asks the creator to pay a fee" not in reasons:
        flag("Asks the creator to pay for shipping", 3)

    risk = "high" if score >= 5 else "medium" if score >= 2 else "low"
    return ScamCheckResult(risk=risk, score=score, reasons=reasons)


RISK_ORDER = {"low": 0, "medium": 1, "high": 2}


def merge_risk(rule_risk: str, ai_risk: str) -> str:
    """Use whichever check is more cautious."""
    return max(rule_risk, ai_risk, key=lambda r: RISK_ORDER.get(r, 0))
