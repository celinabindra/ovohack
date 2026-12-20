"""Offline text model and extraction baseline. Inference accepts only the input prompt."""

import hashlib
import json
import math
import re
from collections import Counter, defaultdict
from itertools import pairwise
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from backend.adaption import (
    COMPLETION_KEYS,
    MONEY,
    PROMPT_KEYS,
    _first,
    convert_row,
    parse_completion,
    parse_creator,
    parse_email,
)
from backend.scam_rules import check_email


class Prediction(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    category: Literal[
        "paid_deal",
        "lowball_offer",
        "gifting_only",
        "scam",
        "spam",
        "follow_up",
        "not_relevant",
    ]
    brand_name: str | None
    budget_usd: float | None = Field(ge=0, allow_inf_nan=False)
    deliverables: list[str]
    deadline: str | None
    usage_rights: str | None
    exclusivity: str | None
    missing_info: list[str]
    scam_risk: Literal["low", "medium", "high"]
    scam_reasons: list[str]
    priority: int = Field(ge=1, le=5)
    suggested_reply: str


def raw(row):
    if not isinstance(row, dict):
        raise TypeError("Expected an input object")
    prompt = _first(row, PROMPT_KEYS)
    if not isinstance(prompt, str) or not prompt.strip():
        raise ValueError("Missing prompt")
    uid = str(
        row.get("id") or "adaption-" + hashlib.sha256(prompt.encode()).hexdigest()[:20]
    )
    if not re.fullmatch(r"[a-zA-Z0-9_-]{1,120}", uid):
        raise ValueError("Invalid ID")
    return uid, prompt


def tokens(prompt):
    email = parse_email(prompt)
    text = email["subject"] + " " + email["message"]
    words = re.findall(r"[a-z]{3,}", text.lower())
    return set(words + [a + "_" + b for a, b in pairwise(words)])


def train(rows):
    """Fit multinomial naive Bayes on training rows only. Save weights, never completions."""
    counts, documents, ids = defaultdict(Counter), Counter(), set()
    priorities = defaultdict(Counter)
    for row in rows:
        uid, prompt = raw(row)
        expected = parse_completion(_first(row, COMPLETION_KEYS))
        category = expected.get("category")
        if category and uid not in ids:
            ids.add(uid)
            counts[category].update(tokens(prompt))
            documents[category] += 1
            if expected.get("priority") in range(1, 6):
                priorities[category].update([expected["priority"]])
    if not documents:
        raise ValueError("No labeled training examples")
    vocab = set().union(*counts.values())
    return {
        "ids": sorted(ids),
        "priority": {key: c.most_common(1)[0][0] for key, c in priorities.items()},
        "classes": {
            k: {
                "prior": math.log(documents[k] / documents.total()),
                "normalizer": math.log(c.total() + len(vocab)),
                "weights": {w: math.log(n + 1) for w, n in c.items()},
            }
            for k, c in counts.items()
        },
    }


def classify(prompt, model):
    words = tokens(prompt)

    def score(k):
        params = model["classes"][k]
        return params["prior"] + sum(
            params["weights"].get(w, 0) - params["normalizer"] for w in sorted(words)
        )

    return max(model["classes"], key=score)


def extract_brand(email):
    """Prefer explicit organization names. A sender's role or a generic mailbox isn't a brand."""
    sender, address = email["sender"], email["address"]
    domain = address.partition("@")[2].split(".")[0].casefold()
    if domain in {
        "gmail",
        "yahoo",
        "outlook",
        "hotmail",
        "mail",
        "icloud",
        "protonmail",
        "proton",
    }:
        domain = ""
    slug = domain.replace("-", "")
    text = email["subject"] + "\n" + email["message"]
    if slug:
        # Preserve the name's spelling when the sender or message corroborates the domain.
        if re.sub("[^a-z0-9]", "", sender.lower()).startswith(slug):
            return sender
        for match in re.finditer(r"\b[A-Z][\w&'-]*(?:[ \t]+[A-Z][\w&'-]*){0,5}", text):
            words = match[0].split()
            for i in range(len(words)):
                for j in range(i + 1, len(words) + 1):
                    identity = " ".join(words[i:j])
                    if re.sub("[^a-z0-9]", "", identity.lower()) == slug:
                        return identity
    named = re.search(
        r"(?i:\b(?:we are|we're|i'm from|i am from|from|representing|on behalf of|here at)) "
        r"([A-Z][\w&'-]*(?: (?:[A-Z][\w&'-]*|&)){0,4})\b",
        text,
    )
    if named and named[1] not in ("I", "We", "You", "The", "A"):
        return named[1]
    casing = {
        "saas": "SaaS",
        "ai": "AI",
        "inc": "Inc.",
        "pr": "PR",
        "llc": "LLC",
        "tv": "TV",
        "the": "the",
        "and": "and",
        "of": "of",
    }
    return " ".join(casing.get(w, w.title()) for w in domain.split("-") if w) or None


def predict(prompt: str, model: dict | None = None) -> Prediction:
    email = parse_email(prompt)
    profile = parse_creator(prompt)
    body, subject = email["message"], email["subject"]
    if not body or not (email["address"] or email["sender"]):
        raise ValueError("Check sender and message")
    rule = check_email(email["address"], subject, body)

    def find(pattern):
        match = re.search(pattern, body, re.IGNORECASE)
        return match[0].strip() if match else None

    brand = extract_brand(email)
    gift = find(
        r"\b(?:no (?:cash|monetary|budget)|gift(?:ing)?[- ]only|in exchange for (?:free|product)|product[- ]only|unpaid|no paid)\b"
    )
    model_category = classify(prompt, model) if model else None

    def is_fee(match: re.Match[str]) -> bool:
        before = body[max(0, match.start() - 64) : match.start()]
        after = body[match.end() :]
        # Product values, estimated earnings and ranges aren't fixed USD offers.
        return not (
            re.search(
                r"(?:\b(?:valued? (?:at|of)|worth|retail(?: value)?|deposit|shipping fee|"
                r"processing fee|CAD|AUD|earn(?: up to)?|creators (?:make|earn)|up to)"
                r"\s*|\b[AC]|\$[\d,.]+k?\s*(?:to|[-–—])\s*)$",
                before,
                re.IGNORECASE,
            )
            or re.match(
                r"\s*(?:s\b|CAD\b|AUD\b|per sale\b|(?:to|[-–—])\s*\$?\d)",
                after,
                re.IGNORECASE,
            )
        )

    amount = next((m for m in MONEY.finditer(body) if is_fee(m)), None)
    budget = (
        float(amount[1].replace(",", "")) * (1000 if amount[2] else 1)
        if amount
        else None
    )
    quantity = find(
        r"\b\d+\s+(?:sponsored |instagram |tiktok |youtube )?(?:posts?|videos?|reels?|stories|shorts?|features?)\b"
    )
    count = int(quantity.split()[0]) if quantity else 1
    if (
        budget
        and amount
        and re.match(r"\s*(?:per|/|each)", body[amount.end() :], re.IGNORECASE)
    ):
        budget *= count
    if rule.risk == "high" or model_category == "scam":
        category = "scam"
    elif gift or (
        model_category == "gifting_only"
        and not find(r"\b(?:budget of|fee of|pay you)\b")
    ):
        category, budget = "gifting_only", None
    elif (
        re.search(r"^(?:re:|follow.up)", subject, re.IGNORECASE)
        or model_category == "follow_up"
    ):
        category = "follow_up"
    elif budget is not None:
        category = (
            "lowball_offer" if budget < profile["minimum"] * count else "paid_deal"
        )
    else:
        category = model_category or "not_relevant"
    work = re.findall(
        r"\b(?:\d+|one|two|three|a)\s+(?:(?:dedicated|sponsored|instagram|ig|youtube|tiktok|short|video|blog)\s+){0,3}(?:posts?|videos?|reels?|stories|story|shorts?|features?|tutorials?|mentions?|reviews?|integrations?|shoutouts?)\b",
        body,
        re.IGNORECASE,
    )
    deadline = find(
        r"\b(?:(?:this|next) (?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|today|tomorrow|within \d+ (?:days|hours)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}(?:, \d{4})?)\b"
    )
    rights = find(
        r"\b(?:paid ads?|usage rights|whitelisting|licensing|repost|organic only|perpetual)\b[^.!?\n]{0,100}"
    )
    exclusive = find(r"\b(?:exclusive|exclusivity|non-compete)\b[^.!?\n]{0,90}")
    missing = [
        k
        for k, v in {
            "budget": budget,
            "deliverables": work or None,
            "publication date": deadline,
            "usage rights": rights,
            "exclusivity": exclusive,
        }.items()
        if v is None
    ]
    risk = "high" if category == "scam" or not email["address"] else rule.risk
    reasons = (
        ["Missing or invalid sender address. Verify before replying."]
        if not email["address"]
        else rule.reasons
        or (
            ["Suspicious language flagged by the classifier. Verify the sender."]
            if risk == "high"
            else []
        )
    )
    ask = (
        "Could you confirm the " + ", ".join(missing[:3]) + "?"
        if missing
        else "Could you send the full campaign brief and payment schedule?"
    )
    if category == "lowball_offer" and profile["minimum"]:
        ask = (
            f"My starting rate is ${profile['minimum']:,}. Is there flexibility in the budget? "
            + ask
        )
    if category == "gifting_only":
        ask = "Is there a paid partnership budget available for this campaign?"
    reply = (
        ""
        if risk == "high" or category in ("spam", "not_relevant")
        else (
            "Hi there,\n\nThanks for reaching out. "
            + ask
            + "\n\nBest,\n"
            + profile["name"]
        )
    )
    return Prediction(
        category=category,
        brand_name=brand or None,
        budget_usd=budget,
        deliverables=work,
        deadline=deadline,
        usage_rights=rights,
        exclusivity=exclusive,
        missing_info=missing,
        scam_risk=risk,
        scam_reasons=reasons,
        priority=(model or {})
        .get("priority", {})
        .get(category, 5 if risk == "high" else 3),
        suggested_reply=reply,
    )


def to_inbox(uid, prompt, prediction, index):
    """Adapt a validated prediction via the shared mapping, never import reference fields."""
    creator, message, analysis = convert_row(
        {"prompt": prompt, "completion": prediction.model_dump()}, index
    )
    message.pop("expected")
    creator["address"] = creator["id"] + "@creators.example"
    if prediction.budget_usd is not None:
        analysis["fee"] = f"${prediction.budget_usd:,.2f}".removesuffix(".00")
    message.update(analysis)
    message.update(id=uid, greeting="", signature="", input=prompt)
    return creator, message


def save_json(path: Path, obj):
    path.parent.mkdir(exist_ok=True, parents=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(
        json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
        encoding="utf-8",
    )
    temp.replace(path)
