"""AI analysis of brand emails using Adaption's model API.

For one email and one creator profile it returns the same JSON the Adaption
dataset uses: category, brand, budget, deliverables, deadline, usage rights,
exclusivity, missing info, scam risk, priority and a suggested reply.

Needs ADAPTION_API_KEY, either set in the terminal or in a .env file at the
repo root (.env is gitignored, never commit it). If the key is missing or the
model call fails, a rules-based backup runs instead so the demo never breaks.
"""

import json
import os
import re

from backend import db, team, workflow
from backend.adaption import KIND_BY_CATEGORY, _as_list, _text
from backend.scam_rules import check_email, merge_risk

DEFAULT_MODEL = "gemma-4-31b-it"  # fast and cheap; override with ADAPTION_MODEL in .env
CATEGORIES = ["paid_deal", "lowball_offer", "gifting_only", "scam", "spam", "follow_up", "not_relevant"]
MONEY = re.compile(r"\$\s?([\d,]+(?:\.\d+)?)\s*(k)?\b", re.IGNORECASE)

INSTRUCTIONS = f"""You are Deal Desk, an assistant that triages brand sponsorship emails for content creators.
Read the creator profile and the incoming email, then answer with ONE JSON object and nothing else.

Keys:
- "category": one of {", ".join(CATEGORIES)}.
  paid_deal = fair cash offer near or above the creator's typical rate.
  lowball_offer = cash offer clearly below the typical rate, or too much work/rights for the money.
  gifting_only = free product or affiliate commission only, no cash fee.
  scam = asks the creator to pay a fee, share passwords or bank details, click suspicious links, or is impersonation.
  spam = mass marketing, not a real collaboration. follow_up = brand following up on an earlier thread.
  not_relevant = anything else.
- "brand_name": string.
- "budget_usd": number or null (cash fee only, not product value).
- "deliverables": list of strings (e.g. "1 Instagram Reel").
- "deadline": string or null.
- "usage_rights": string or null.
- "exclusivity": string or null.
- "missing_info": list of strings the creator should ask about.
- "scam_risk": "low", "medium" or "high".
- "scam_reasons": list of strings (empty if low).
- "priority": integer 1-5 (5 = act now on a good paid deal, 1 = ignore).
- "suggested_reply": a short email reply written as the creator, in the creator's tone. For a scam, politely decline
  and share nothing. For a lowball, counter at the creator's typical rate. Sign with the creator's first name.

Never invent facts that are not in the email. Output only the JSON object."""


class AIUnavailable(Exception):
    pass


def _load_env() -> None:
    """Read KEY=VALUE lines from .env at the repo root without overriding real env vars."""
    env_file = db.ROOT / ".env"
    if not env_file.exists():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def make_client():
    _load_env()
    if not os.environ.get("ADAPTION_API_KEY"):
        raise AIUnavailable("ADAPTION_API_KEY is not set")
    from adaption import Adaption

    return Adaption(timeout=60, max_retries=1)


def build_prompt(email: dict, creator: dict) -> str:
    """Same layout as the Adaption dataset prompts."""
    rate = creator.get("minimum") or 0
    lines = [
        "Creator Profile:",
        f"Name: {creator.get('name', 'Creator')}",
        f"Niche: {creator.get('focus', '')}",
        f"Platform: {creator.get('platform', '')}",
        f"Typical Rate: ${rate:,.0f} per dedicated video" if rate else "Typical Rate: not listed",
        f"Tone: {creator.get('tone', 'Friendly and professional')}",
        "",
        "Incoming Email:",
        f"From: {email.get('sender', '')} <{email.get('address', '')}>",
        f"Subject: {email.get('subject', '')}",
        "Body:",
        email.get("message", ""),
    ]
    return "\n".join(lines)


def model_name() -> str:
    _load_env()
    return os.environ.get("ADAPTION_MODEL", DEFAULT_MODEL)


def parse_json(text: str) -> dict:
    """Read the model's JSON even if it adds thinking, code fences or trailing commas."""
    text = re.sub(r"(?s)<think>.*?</think>", "", text)
    text = re.sub(r"```(?:json)?", "", text)
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end == -1:
        raise ValueError("No JSON object in model output")
    body = text[start : end + 1]
    try:
        return json.loads(body)
    except json.JSONDecodeError:
        body = re.sub(r",\s*([}\]])", r"\1", body)  # trailing commas
        body = re.sub(r"\bNone\b", "null", body)
        body = re.sub(r"\bTrue\b", "true", re.sub(r"\bFalse\b", "false", body))
        return json.loads(body)


def call_model(prompt: str, client) -> dict:
    response = client.responses.create(
        model=model_name(),
        instructions=INSTRUCTIONS,
        input=prompt,
        temperature=0.2,
        max_output_tokens=1200,
        tools=[],
    )
    result = parse_json(response.output_text or "")
    if str(result.get("category", "")).lower() not in CATEGORIES:
        result["category"] = "not_relevant"
    return result


def rules_analysis(email: dict, creator: dict) -> dict:
    """Backup when the model is unavailable: scam rules, fee detection and a template reply."""
    rule = check_email(email.get("address", ""), email.get("subject", ""), email.get("message", ""))
    found = MONEY.search(email.get("message", ""))
    budget = None
    if found:
        budget = float(found.group(1).replace(",", "")) * (1000 if found.group(2) else 1)
    rate = creator.get("minimum") or 0
    first = (creator.get("name") or "there").split()[0]
    brand = email.get("sender") or "there"

    if rule.risk == "high":
        category, priority = "scam", 1
        reply = f"Hi {brand},\n\nThanks for reaching out, but I'm not able to move forward with this.\n\n{first}"
    elif budget is None:
        category, priority = "gifting_only", 2
        reply = (f"Hi {brand},\n\nThanks for thinking of me! I only take paid partnerships right now. "
                 f"If you have a budget for this campaign, I'd be happy to talk.\n\n{first}")
    elif rate and budget < rate * 0.6:
        category, priority = "lowball_offer", 3
        reply = (f"Hi {brand},\n\nThanks for the offer! My rate for this kind of content starts at "
                 f"${rate:,.0f}. If that works for your budget, I'd love to hear more about the timeline "
                 f"and usage rights.\n\n{first}")
    else:
        category, priority = "paid_deal", 5
        reply = (f"Hi {brand},\n\nThanks so much, this sounds like a great fit! Could you send over the full "
                 f"brief, timeline and usage terms so I can confirm?\n\n{first}")
    return {
        "category": category,
        "brand_name": brand,
        "budget_usd": budget,
        "deliverables": [],
        "deadline": None,
        "usage_rights": None,
        "exclusivity": None,
        "missing_info": ["Deliverables", "Deadline", "Usage rights"],
        "scam_risk": rule.risk,
        "scam_reasons": rule.reasons,
        "priority": priority,
        "suggested_reply": reply,
    }


def analyze_email(email: dict, creator: dict, client=None) -> tuple[dict, str]:
    """Return (analysis, source). Source is "ai" or "rules"."""
    try:
        client = client or make_client()
        return call_model(build_prompt(email, creator), client), "ai"
    except Exception as error:  # missing key, network error, bad JSON: fall back
        result = rules_analysis(email, creator)
        result["fallback_reason"] = str(error)[:200]
        return result, "rules"


def to_inbox_fields(result: dict, email: dict) -> dict:
    """Turn the analysis JSON into the fields the inbox shows."""
    category = str(result.get("category", "")).lower()
    rule = check_email(email.get("address", ""), email.get("subject", ""), email.get("message", ""))
    risk = merge_risk(rule.risk, str(result.get("scam_risk", "low")).lower())
    reasons = _as_list(result.get("scam_reasons")) or rule.reasons
    budget = result.get("budget_usd")

    if category == "scam" or risk == "high":
        status = "Needs review"
    elif category in {"spam", "not_relevant"}:
        status = "Junk"
    else:
        status = "Priority"

    fields = {
        "fee": f"${budget:,.0f}" if isinstance(budget, (int, float)) and budget > 0 else "",
        "work": _text(result.get("deliverables")),
        "date": _text(result.get("deadline")),
        "rights": _text(result.get("usage_rights")),
        "exclusive": _text(result.get("exclusivity")),
        "status": status,
        "reply": result.get("suggested_reply", ""),
        "kind": KIND_BY_CATEGORY.get(category, "Other"),
        "missing": _as_list(result.get("missing_info")),
        "priority": result.get("priority"),
        "analysis": result,
        "analyzed": True,
    }
    if result.get("brand_name"):
        fields["brand"] = result["brand_name"]
    if risk != "low" and reasons:
        fields["risk"] = reasons[0]
        fields["riskReasons"] = reasons
    return fields


def analyze_message(message: dict, creator: dict, client=None) -> dict:
    """Analyze a stored inbox message and return the updated record (not yet saved)."""
    result, source = analyze_email(message, creator, client)
    fields = to_inbox_fields(result, message)
    base = {k: v for k, v in message.items() if k not in ("risk", "riskReasons")}
    return {**base, **fields, "aiSource": source}


def creator_for(message: dict) -> dict:
    """The creator an email is for. Unassigned emails are answered by the manager."""
    creator_id = message.get("creatorId") or message.get("creator")
    if not creator_id:
        return team.MANAGER_PROFILE
    for creator in db.list_creators():
        if creator["id"] == creator_id:
            return creator
    return team.by_id(creator_id) or {"id": creator_id, "name": "Creator", "minimum": 0}


def analyze_and_save(message_id: str, client=None) -> dict | None:
    message = db.get_message(message_id)
    if message is None:
        return None
    updated = analyze_message(message, creator_for(message), client)
    workflow.save_analysis(updated)
    return updated


def status() -> dict:
    _load_env()
    return {"model": model_name(), "keySet": bool(os.environ.get("ADAPTION_API_KEY"))}
