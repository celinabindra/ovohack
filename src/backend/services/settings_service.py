"""Account preferences and workspace creator Playbooks."""

import json
import re

from fastapi import HTTPException

from backend.field_validator import FieldValidator
from backend.models.creator import ProfileUpdate
from backend.models.workspace import Preferences
from backend.services.inquiry_service import InquiryService


class SettingsService:
    def __init__(self, inquiries: InquiryService, fields: FieldValidator):
        self.inquiries = inquiries
        self.fields = fields

    def preferences(self, user, body: Preferences):
        with self.inquiries.database.connect() as conn:
            conn.save_preferences(user.name, body.model_dump())
        return body

    def save_profile(self, user, uid, body: ProfileUpdate):
        access = self.inquiries.access
        if not access.is_handler(user) or not access.permits(user, uid):
            raise HTTPException(403, "Handler access required")
        if not body.name.strip() or not body.name.isprintable():
            raise HTTPException(422, "Enter a creator name.")
        if body.address and not re.fullmatch(r"[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+", body.address):
            raise HTTPException(422, "Enter a valid email address.")
        if body.minimumCurrency not in self.fields.currencies:
            raise HTTPException(422, "Unsupported currency")
        with self.inquiries.database.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            current = self.inquiries.profiles(conn).get(uid)
            if not current:
                raise HTTPException(404, "Unknown creator")
            updated = {**current, **body.model_dump(), "name": body.name.strip()}
            sender_changed = any(current[k] != updated[k] for k in ("address", "name"))
            if sender_changed or current["approvalRequired"] != updated["approvalRequired"]:
                available = uid in access.reviewers(user)
                for row in conn.workspace_rows().fetchall():
                    state = json.loads(row["state"])
                    if state.get("creatorId", row["creator"]) != uid:
                        continue
                    self.inquiries.require_editable(conn, row["id"])
                    if state.get("draft"):
                        changed = self.inquiries.engine.policy(
                            state, updated, available, sender_changed=sender_changed
                        )
                        self.inquiries.put(conn, row["id"], changed)
            conn.save_creator(updated)
            return updated
