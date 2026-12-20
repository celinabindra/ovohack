"""The demo team: one talent manager and the creators whose brand emails arrive in Gmail.

All brand emails land in one Gmail inbox. Gmail delivers anything sent to
name+tag@gmail.com to name@gmail.com, so the "+tag" in the To address says
which creator an email is for:

    ovohackdemo+ava@gmail.com     -> Ava Chen (managed by Taylor Morgan)
    ovohackdemo+leo@gmail.com     -> Leo Park (managed by Taylor Morgan)
    ovohackdemo+jordan@gmail.com  -> Jordan Lee (independent, no manager)

An email sent to the plain address goes to whichever creator it greets by
name ("Hi Leo"). If none, it stays unassigned for the manager to assign.
"""

import re

MANAGER = {"name": "Taylor Morgan", "role": "Talent manager"}

CREATORS = [
    {
        "id": "ava-chen",
        "name": "Ava Chen",
        "focus": "Lifestyle & travel",
        "minimum": 3500,
        "platform": "Instagram & TikTok",
        "tone": "Warm, friendly and professional",
        "managedBy": MANAGER["name"],
        "aliasTag": "ava",
    },
    {
        "id": "leo-park",
        "name": "Leo Park",
        "focus": "Design & technology",
        "minimum": 2500,
        "platform": "YouTube & Instagram",
        "tone": "Clear, thoughtful and concise",
        "managedBy": MANAGER["name"],
        "aliasTag": "leo",
    },
    {
        "id": "jordan-lee",
        "name": "Jordan Lee",
        "focus": "Fitness & wellness",
        "minimum": 1500,
        "platform": "TikTok & Instagram",
        "tone": "High-energy, casual and upbeat",
        "managedBy": None,
        "aliasTag": "jordan",
    },
]

# Used when an email isn't assigned to a creator: the manager replies.
MANAGER_PROFILE = {
    "id": None,
    "name": MANAGER["name"],
    "focus": "Talent management",
    "minimum": 0,
    "tone": "Professional and friendly",
}

PLUS_TAG = re.compile(r"[\w.-]+\+([\w.-]+)@", re.IGNORECASE)


def by_id(creator_id: str | None) -> dict | None:
    return next((c for c in CREATORS if c["id"] == creator_id), None)


def _by_tag(tag: str) -> dict | None:
    tag = tag.lower()
    for creator in CREATORS:
        first = creator["name"].split()[0].lower()
        if tag in (creator["aliasTag"], creator["id"], first):
            return creator
    return None


def assign(to_header: str, subject: str = "", body: str = "") -> dict | None:
    """Pick the creator an email is for: +tag in the To address first, then a greeting by name."""
    for tag in PLUS_TAG.findall(to_header or ""):
        creator = _by_tag(tag)
        if creator:
            return creator
    opening = f"{subject}\n{(body or '')[:200]}".lower()
    for creator in CREATORS:
        first = creator["name"].split()[0].lower()
        if re.search(rf"\b(?:hi|hey|hello|dear)\s+{first}\b", opening):
            return creator
    return None


def roster() -> dict:
    """The manager and creators, for the frontend's role switcher."""
    return {"manager": MANAGER, "creators": CREATORS}
