"""Convert Adaption dataset rows into the inbox format.

Each Adaption row has a prompt (a creator profile plus one brand email) and
a completion (the expected JSON analysis). This module turns one row into the
three records the inbox uses: a creator, a conversation and an analysis.
The original expected answer is kept under "expected" for evaluation.
"""

import json
import random
import re
from pathlib import Path

from backend.scam_rules import check_email, merge_risk

PROMPT_KEYS = ("enhanced_prompt", "prompt", "instruction", "input", "question")
COMPLETION_KEYS = ("enhanced_completion", "completion", "response", "output", "answer")

KIND_BY_CATEGORY = {
    "paid_deal": "Sponsorship",
    "lowball_offer": "Sponsorship",
    "gifting_only": "Gifting",
    "scam": "Suspected scam",
    "spam": "Spam",
    "follow_up": "Follow-up",
    "not_relevant": "Other",
}
COLORS = ["#234c3d", "#e8663d", "#6b5bd6", "#2f6f4f", "#f08a24", "#5e60ce", "#b5651d", "#2a7ab0"]
MONEY = re.compile(r"\$\s?([\d,]+(?:\.\d+)?)\s*(k)?", re.IGNORECASE)


def _first(row: dict, keys: tuple[str, ...]):
    for key in keys:
        if row.get(key) not in (None, ""):
            return row[key]
    return None


def _field(text: str, *labels: str) -> str | None:
    """Find 'Label: value' in a profile, stopping at the next label or line end."""
    for label in labels:
        match = re.search(
            rf"{label}\s*:\s*(.+?)(?=\s+(?:Name|Handle|Niche|Platform|Follower Count|Followers|"
            rf"Subscribers|Typical Rate[\w ]*|Baseline Rate|Tone[\w ]*)\s*:|\n|$)",
            text, re.IGNORECASE,
        )
        if match:
            return match.group(1).strip(" .")
    return None


def parse_money(text: str | None) -> int | None:
    if not text:
        return None
    match = MONEY.search(text)
    if not match:
        return None
    value = float(match.group(1).replace(",", ""))
    return int(value * 1000 if match.group(2) else value)


ADDRESS = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")


def parse_email(prompt: str) -> dict:
    """Pull the sender, address, subject and body out of the prompt text."""
    from_line = re.search(r"From:\s*(.+?)(?=\s+(?:To|Subject|Body):|\n|$)", prompt)
    sender, address = "", ""
    if from_line:
        value = from_line.group(1)
        found = ADDRESS.search(value)
        if found:
            address = found.group(0).lower()
            sender = value[: found.start()]
        else:
            sender = value
        sender = re.sub(r"\s*\((?:.*?)\)\s*|[<>()]", " ", sender).strip(" ,-")
    if not sender and address:
        local = address.split("@")[0]
        generic = {"info", "hello", "partnerships", "marketing", "support", "admin", "team", "pr",
                   "collab", "collabs", "contact", "deals", "brand", "sales", "media", "outreach"}
        if local in generic:
            sender = ""
        elif len(local) <= 3:
            sender = local.upper()
        else:
            sender = local.replace(".", " ").replace("_", " ").title()
    subject = re.search(r"Subject:\s*(.+?)(?=\s+Body:|\n|$)", prompt)
    body_match = re.search(r"Body:\s*(.+?)(?=\n\s*(?:---|Creator Profile|CREATOR PROFILE)|$)", prompt, re.S)
    if body_match:
        body = body_match.group(1)
    else:
        start = subject.end() if subject else (from_line.end() if from_line else 0)
        rest = prompt[start:]
        end = re.search(r"\n\s*(?:CREATOR PROFILE|Creator Profile|---|Task:)", rest)
        body = rest[: end.start()] if end else rest
    return {
        "sender": sender,
        "address": address,
        "subject": subject.group(1).strip() if subject else "(no subject)",
        "message": body.strip(),
    }


def parse_creator(prompt: str) -> dict:
    profile = prompt.split("Creator Profile", 1)[-1] if "Creator Profile" in prompt else prompt
    profile = profile.split("CREATOR PROFILE", 1)[-1]
    name = _field(profile, "Name")
    if not name:
        bare = re.search(r"(?:Creator Profile|Creator)\s*:\s*([^|:\n]+?)\s*(?:\||\n|Niche\s*:)", prompt)
        name = bare.group(1).strip(" .") if bare and len(bare.group(1)) < 50 else None
    niche = _field(profile, "Niche") or "Creator"
    rate = parse_money(_field(profile, r"Typical Rate[\w ]*", "Baseline Rate"))
    slug = re.sub(r"[^a-z0-9]+", "-", (name or niche).lower()).strip("-")
    return {
        "id": slug or "creator",
        "name": name or niche,
        "focus": niche,
        "minimum": rate or 0,
        "platform": _field(profile, "Platform") or "",
        "tone": _field(profile, r"Tone[\w ]*") or "",
    }


def parse_completion(raw) -> dict:
    if isinstance(raw, dict):
        return raw
    text = str(raw or "")
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end == -1:
        raise ValueError("No JSON object in completion")
    return json.loads(text[start : end + 1])


def _as_list(value) -> list[str]:
    if value in (None, "", []):
        return []
    if isinstance(value, list):
        return [str(v) for v in value if str(v).strip()]
    return [part.strip() for part in re.split(r",|;", str(value)) if part.strip()]


def _text(value) -> str:
    if value is None:
        return ""
    text = ", ".join(value) if isinstance(value, list) else str(value)
    return "" if text.strip().lower() in {"not specified", "n/a", "none", "null", "unspecified"} else text


def convert_row(row: dict, index: int) -> tuple[dict, dict, dict]:
    """Return (creator, conversation, analysis) for one Adaption row."""
    prompt = str(_first(row, PROMPT_KEYS) or "")
    expected = parse_completion(_first(row, COMPLETION_KEYS))
    email = parse_email(prompt)
    creator = parse_creator(prompt)

    category = str(expected.get("category", "")).lower()
    budget = expected.get("budget_usd")
    rule = check_email(email["address"], email["subject"], email["message"])
    risk = merge_risk(rule.risk, str(expected.get("scam_risk", "low")).lower())
    reasons = _as_list(expected.get("scam_reasons")) or rule.reasons

    if category == "scam" or risk == "high":
        status = "Needs review"
    elif category in {"spam", "not_relevant"}:
        status = "Junk"
    else:
        status = "Priority"

    message_id = f"adaption-{index:04d}"
    first_name = creator["name"].split()[0] if creator["name"] else "there"
    conversation = {
        "id": message_id,
        "brand": expected.get("brand_name") or email["sender"] or "Unknown brand",
        "sender": email["sender"] or expected.get("brand_name") or "Unknown sender",
        "address": email["address"],
        "subject": email["subject"],
        "message": email["message"],
        "creatorId": creator["id"],
        "color": COLORS[index % len(COLORS)],
        "minutes": 2 + index * 3,
        "received": f"2026-06-{(index % 28) + 1:02d}T{9 + index % 9:02d}:{index % 60:02d}:00Z",
        "unread": True,
        "greeting": f"Hi {first_name},",
        "signature": f"Best,\n{email['sender'] or expected.get('brand_name') or 'The team'}",
    }
    analysis = {
        "id": message_id,
        "fee": f"${budget:,.0f}" if isinstance(budget, (int, float)) and budget > 0 else "",
        "work": _text(expected.get("deliverables")),
        "date": _text(expected.get("deadline")),
        "rights": _text(expected.get("usage_rights")),
        "exclusive": _text(expected.get("exclusivity")),
        "status": status,
        "reply": expected.get("suggested_reply", ""),
        "kind": KIND_BY_CATEGORY.get(category, "Other"),
        "missing": _as_list(expected.get("missing_info")),
        "priority": expected.get("priority"),
    }
    if risk != "low" and reasons:
        analysis["risk"] = reasons[0]
        analysis["riskReasons"] = reasons
    conversation["expected"] = expected
    return creator, conversation, analysis


def read_rows(path: Path) -> list[dict]:
    text = Path(path).read_text(encoding="utf-8").strip()
    if text.startswith("["):
        return json.loads(text)
    return [json.loads(line) for line in text.splitlines() if line.strip()]


def split_rows(rows: list[dict], test_share: float = 0.2, seed: int = 48) -> tuple[list, list]:
    """Shuffle with a fixed seed so the split is the same every run."""
    shuffled = rows[:]
    random.Random(seed).shuffle(shuffled)
    cut = int(len(shuffled) * (1 - test_share))
    return shuffled[:cut], shuffled[cut:]


def convert_rows(rows: list[dict]) -> tuple[list[dict], list[dict], list[dict], list[str]]:
    """Convert many rows. A bad row is skipped and reported, not fatal."""
    creators: dict[str, dict] = {}
    conversations, analyses, errors = [], [], []
    for index, row in enumerate(rows, start=1):
        try:
            creator, conversation, analysis = convert_row(row, index)
        except (ValueError, json.JSONDecodeError) as error:
            errors.append(f"row {index}: {error}")
            continue
        creators.setdefault(creator["id"], creator)
        conversations.append(conversation)
        analyses.append(analysis)
    return list(creators.values()), conversations, analyses, errors
