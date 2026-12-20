"""Route incoming mail against the active workspace's creator roster."""

import re
from email.utils import getaddresses

from backend import db

PLUS_TAG = re.compile(r"[\w.-]+\+([\w.-]+)@", re.IGNORECASE)


class RosterService:
    def __init__(self, database: db.Database):
        self.database = database

    def by_id(self, creator_id: str | None) -> dict | None:
        return next((c for c in self.database.list_creators() if c["id"] == creator_id), None)

    def assign(self, to_header: str, subject: str = "", body: str = "") -> dict | None:
        """Prefer an exact address, then a routing tag, then an unambiguous greeting."""
        roster = self.database.list_creators()
        addresses = {a.lower() for _, a in getaddresses([to_header or ""]) if a}
        matches = [c for c in roster if (c.get("address") or "").lower() in addresses]
        if not matches:
            tags = {tag.lower() for address in addresses for tag in PLUS_TAG.findall(address)}
            opening = f"{subject}\n{(body or '')[:200]}".lower()
            for creator in roster:
                first = creator["name"].lower().split()[0]
                if tags:
                    if tags & {first, creator["id"].lower(), (creator.get("aliasTag") or "").lower()}:
                        matches.append(creator)
                elif re.search(rf"\b(?:hi|hey|hello|dear)\s+{re.escape(first)}\b", opening):
                    matches.append(creator)
        return matches[0] if len(matches) == 1 else None


_roster = RosterService(db.database)
by_id = _roster.by_id
assign = _roster.assign
