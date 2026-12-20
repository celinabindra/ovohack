"""Versioned, workspace-scoped definitions. Migrations always require a matching preview."""

import hashlib
import json

from fastapi import APIRouter, HTTPException, Request

from backend.models.template_configuration import (
    Audit, Cancelled, Configuration, Draft, Layout, LayoutUpdate, Preview, Publish,
)
from backend.services.inquiry_service import InquiryService, now

router = APIRouter(prefix="/api/templates")


class ConfigurationService:
    def __init__(self, inquiries: InquiryService, terms):
        self.inquiries = inquiries
        self.database = inquiries.database
        self.access = inquiries.access
        self.terms = terms

    def inspect(self, conn, user, draft, reason="Preview"):
        current = self.inquiries.current_template(conn)
        if draft.expectedVersion != current["version"]:
            raise HTTPException(
                409, {"message": "Published version changed", "current": current}
            )
        if draft.rollback:
            fields = self.inquiries.current_template(conn, draft.rollback)["fields"]
        else:
            fields = draft.model_dump()["fields"]
        if draft.migrate and (fields is not None or draft.rollback):
            raise HTTPException(
                422, "Migration is a separate review of the published version"
            )
        template = (
            {"version": current["version"] + 1, "fields": fields}
            if fields is not None
            else current
        )
        records = {
            row["id"]: json.loads(row["data"])
            for row in conn.inquiries()
        }
        if draft.migrate:
            if set(draft.migrate) - records.keys():
                raise HTTPException(404, "Unknown inquiry")
            records = {k: records[k] for k in draft.migrate}
            for row in conn.pending_jobs():
                if row["inquiry"] in records:
                    raise HTTPException(409, "Resolve delivery before migrating")
        previous = (
            current
            if not draft.migrate
            else next(iter(records.values()))["commercial"]["template"]
        )
        result = self.terms.preview(
            previous=previous,
            template=template,
            records=records,
            mapping=draft.model_dump()["mapping"],
            rollback=bool(draft.rollback or draft.migrate),
            actor=user.name,
            reason=reason,
            migrate=bool(draft.migrate),
        )
        if not draft.migrate and not result["changes"]:
            raise HTTPException(422, "No definition changes")
        if draft.migrate and not result["affected"]:
            raise HTTPException(422, "Selected inquiries already use this version")
        fingerprint = [
            draft.model_dump(),
            {k: v.get("revision", 0) for k, v in records.items()},
        ]
        result["preview"] = hashlib.sha256(
            json.dumps(fingerprint, sort_keys=True).encode()
        ).hexdigest()
        result["template"] = template
        return result

    def save_layout(self, user, layout: LayoutUpdate):
        self.access.require_admin(user)
        with self.database.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            previous = self.inquiries.inquiry_layout(conn)
            if layout.version != previous["version"]:
                raise HTTPException(409, "Inquiry layout changed. Reload before saving.")
            if "defaults" in layout.model_fields_set and layout.defaults.currency != previous.get("defaults", {}).get("currency"):
                if layout.defaults.currency not in self.terms.validator.currencies:
                    raise HTTPException(422, "Choose a supported default currency.")
            types = layout.types
            if (
                types[: len(previous["types"])] != previous["types"]
                or len({name.casefold() for name in types}) != len(types)
                or any(not name or len(name) > 60 or name.strip() != name or not name.isprintable() for name in types)
            ):
                raise HTTPException(422, "Keep existing types and add unique names up to 60 characters.")
            fields = {f["key"] for f in self.inquiries.current_template(conn)["fields"]}
            for name, keys in layout.summaries.items():
                if keys == previous["summaries"].get(name):
                    continue  # A rollback can leave a layout for an older, pinned definition.
                if name not in types or len(set(keys)) != len(keys) or set(keys) - fields:
                    raise HTTPException(422, "Invalid inquiry type or summary fields.")
            updated = layout.model_dump(exclude_none=True)
            updated.setdefault("defaults", previous["defaults"])
            updated["version"] += 1
            conn.save_layout(json.dumps(updated))
            return updated

    def get(self, user):
        self.access.require_admin(user)
        with self.database.connect() as conn:
            row = conn.definition_draft(user.key).fetchone()
            return {
                "current": self.inquiries.current_template(conn),
                "layout": self.inquiries.inquiry_layout(conn),
                "draft": json.loads(row[0]) if row else None,
                "migrations": [
                    json.loads(r[0])
                    for r in conn.migrations()
                ],
                "history": [
                    json.loads(r[0])
                    for r in conn.versions()
                ],
            }

    def preview(self, user, draft: Draft):
        self.access.require_admin(user)
        with self.database.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            result = self.inspect(conn, user, draft)
            result.pop("migrated", None)
            conn.save_draft(user.key, draft.model_dump_json())
            return result

    def cancel(self, user):
        self.access.require_admin(user)
        with self.database.connect() as conn:
            conn.delete_draft(user.key)
        return {"cancelled": True}

    def publish(self, user, body: Publish):
        self.access.require_admin(user)
        if not body.reason.strip():
            raise HTTPException(422, "Give a reason for this change")
        with self.database.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.definition_draft(user.key).fetchone()
            if not row:
                raise HTTPException(409, "Preview the draft first")
            draft = Draft.model_validate_json(row[0])
            result = self.inspect(conn, user, draft, body.reason)
            if result["preview"] != body.preview:
                raise HTTPException(409, "Records changed. Preview again.")
            template = result["template"]
            audit = {
                "version": template["version"],
                "actor": user.name,
                "at": now(),
                "reason": body.reason,
                "workspace": user.workspace,
                "changes": result["changes"],
                "affected": result["affected"],
                "rollback": draft.rollback,
            }
            if draft.migrate:
                if result["conflicts"]:
                    raise HTTPException(409, "Resolve the incompatible values first")
                for key, state in result["migrated"].items():
                    self.inquiries.put(conn, key, state)
                conn.save_migration(json.dumps(audit))
            else:
                conn.publish_template(template['version'], json.dumps(template), json.dumps(audit))
            conn.delete_draft(user.key)
            return audit


@router.put("/layout", response_model=Layout, response_model_exclude_unset=True)
def save_layout(request: Request, layout: LayoutUpdate):
    return request.app.state.services.configuration.save_layout(request.state.user, layout)


@router.get("", response_model=Configuration, response_model_exclude_unset=True)
def get(request: Request):
    return request.app.state.services.configuration.get(request.state.user)


@router.put("/draft", response_model=Preview, response_model_exclude_unset=True)
def preview(request: Request, draft: Draft):
    return request.app.state.services.configuration.preview(request.state.user, draft)


@router.delete("/draft", response_model=Cancelled, response_model_exclude_unset=True)
def cancel(request: Request):
    return request.app.state.services.configuration.cancel(request.state.user)


@router.post("/publish", response_model=Audit, response_model_exclude_unset=True)
def publish(request: Request, body: Publish):
    return request.app.state.services.configuration.publish(request.state.user, body)
