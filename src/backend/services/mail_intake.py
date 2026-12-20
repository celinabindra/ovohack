"""Optional review hints for mail that will always appear in the inbox."""

from fastapi import HTTPException

from backend.scam_rules import check_email
from .suggestion_provider import SAFETY, generate

SORT = SAFETY + """Classify this incoming message for the mailbox owner.
Return {"route":"inquiry"} for a likely creator or talent management inquiry.
Return {"route":"review"} for unrelated, suspicious or uncertain mail.
Return only the route."""


def needs_review(email, *, ai):
    if check_email(email["address"], email["subject"], email["message"]).risk != "low":
        return True
    if not ai:
        return False
    try:
        result = generate(SORT, {"subject": email["subject"][:300], "text": email["message"][:2000]})
    except HTTPException:
        return True
    return result.get("route") != "inquiry"
