"""Decide whether a new inbox thread belongs in Deal Desk, before creating an inquiry."""
import re

from fastapi import HTTPException

from backend.gmail import headers
from backend.scam_rules import check_email
from .suggestion_provider import SAFETY, generate

SORT = SAFETY + """Decide if this email is an inquiry for a creator or talent manager.
Return {"route":"inquiry"} for genuine paid or gifted work, partnerships, pitches,
negotiations, appearances, licensing or a brand follow-up. Use "spam" for a scam or
unsolicited bulk solicitation. Use "ignore" for personal, transactional or unrelated
mail, including newsletters. Use "review" when unsure. Return only the route."""

DEAL = re.compile(
    r"\b(sponsor(?:ed|ship|ships)?|brand (?:deal|partner\w*)|partnership|collab(?:orate|oration)?|"
    r"paid (?:post|campaign|partnership|promotion)|media kit|rate card|deliverables?|"
    r"usage rights|gifting|gifted|ugc|ambassador|influencer|creator campaign)\b|"
    r"(?:\$\s?[\d,]+|\d+ (?:usd|eur|gbp))\s+for\b", re.I)
PERSONAL = re.compile(
    r"\b(newsletter|receipt|order confirmation|your order|shipping confirmation|"
    r"bank statement|calendar invitation|delivery update|family dinner|happy birthday|"
    r"(?:dinner|lunch) (?:plans|tonight|tomorrow)|your package|sign.in alert|"
    r"password reset|verification code|one.time (?:code|password)|new sign.in|"
    r"security alert|school pickup|weekly digest|appointment reminder)\b", re.I)
JUNK = re.compile(r"\b(buy followers|guaranteed followers|claim your prize|lottery winner|instant riches)\b", re.I)


def routine_subject(subject):
    return PERSONAL.search(subject) and not DEAL.search(subject)


def route_new(email, part, *, curated, ai):
    """A provider error or an ambiguous message must never discard a potential deal."""
    subject = email["subject"][:300]
    body = email["message"][:2000]
    text = subject + "\n" + body
    risk = check_email(email["address"], email["subject"], email["message"]).risk
    if risk == "high" or JUNK.search(text):
        return "spam"
    if curated:
        return "inquiry"
    if routine_subject(subject):
        return "ignore"
    if not DEAL.search(text):
        fields = headers(part)
        if (PERSONAL.search(body) or "list-unsubscribe" in fields
                or fields.get("precedence", "").lower() in {"bulk", "list"}
                or "CATEGORY_PROMOTIONS" in part.get("labelIds", [])):
            return "ignore"
    if ai:
        try:
            result = generate(SORT, {"subject": subject, "text": body})
        except HTTPException:
            return "review"
        route = result.get("route")
        return route if route in ("inquiry", "spam", "ignore", "review") else "review"
    if DEAL.search(text):
        return "inquiry"
    return "review"
