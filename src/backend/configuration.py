"""Versioned, workspace-scoped definitions. Migrations always require a matching preview."""

import hashlib
import json

from fastapi import APIRouter, HTTPException, Request
from pydantic import Field

from backend import db
from backend.models.api import Strict
from backend.workflow import current_template, inquiry_layout, now, put, rules

router = APIRouter(prefix="/api/templates")


class Draft(Strict):
    expectedVersion: int = Field(ge=1)
    fields: list[dict] | None = None
    rollback: int | None = None
    migrate: list[str] = Field(default_factory=list)
    mapping: dict[str, dict] = Field(default_factory=dict)


class Publish(Strict):
    preview: str
    reason: str = Field(min_length=1, max_length=500)


def inspect(conn, user, draft, reason="Preview"):
    current = current_template(conn)
    if draft.expectedVersion != current["version"]:
        raise HTTPException(
            409, {"message": "Published version changed", "current": current}
        )
    if draft.rollback:
        fields = current_template(conn, draft.rollback)["fields"]
    else:
        fields = draft.fields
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
        for row in conn.execute("SELECT * FROM inquiries")
    }
    if draft.migrate:
        if set(draft.migrate) - records.keys():
            raise HTTPException(404, "Unknown inquiry")
        records = {k: records[k] for k in draft.migrate}
        for row in conn.execute(
            "SELECT inquiry FROM outbox WHERE status IN ('pending','uncertain')"
        ):
            if row["inquiry"] in records:
                raise HTTPException(409, "Resolve delivery before migrating")
    previous = (
        current
        if not draft.migrate
        else next(iter(records.values()))["commercial"]["template"]
    )
    result = rules(
        "preview",
        previous=previous,
        template=template,
        records=records,
        mapping=draft.mapping,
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


class TermDefaults(Strict):
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    durationUnit: str = Field(pattern=r"^(days|weeks|months|years)$")


class Layout(Strict):
    defaults: TermDefaults | None = None
    version: int = Field(ge=1)
    types: list[str]
    summaries: dict[str, list[str]]


@router.put("/layout")
def save_layout(request: Request, layout: Layout):
    request.state.user.require_admin()
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        previous = inquiry_layout(conn)
        if layout.version != previous["version"]:
            raise HTTPException(409, "Inquiry layout changed. Reload before saving.")
        if layout.defaults and layout.defaults.currency != previous.get("defaults", {}).get("currency"):
            rules("currency", currency=layout.defaults.currency)
        types = layout.types
        if (
            types[: len(previous["types"])] != previous["types"]
            or len({name.casefold() for name in types}) != len(types)
            or any(not name or len(name) > 60 or name.strip() != name or not name.isprintable() for name in types)
        ):
            raise HTTPException(422, "Keep existing types and add unique names up to 60 characters.")
        fields = {f["key"] for f in current_template(conn)["fields"]}
        for name, keys in layout.summaries.items():
            if keys == previous["summaries"].get(name):
                continue  # A rollback can leave a layout for an older, pinned definition.
            if name not in types or len(set(keys)) != len(keys) or set(keys) - fields:
                raise HTTPException(422, "Invalid inquiry type or summary fields.")
        updated = layout.model_dump(exclude_none=True)
        updated["version"] += 1
        conn.execute("INSERT OR REPLACE INTO inquiry_layout VALUES(1,?)", (json.dumps(updated),))
        return updated


@router.get("")
def get(request: Request):
    user = request.state.user
    user.require_admin()
    with db.connect() as conn:
        row = conn.execute(
            "SELECT data FROM definition_drafts WHERE actor=?", (user.name,)
        ).fetchone()
        return {
            "current": current_template(conn),
            "layout": inquiry_layout(conn),
            "draft": json.loads(row[0]) if row else None,
            "migrations": [
                json.loads(r[0])
                for r in conn.execute("SELECT data FROM migrations ORDER BY rowid DESC")
            ],
            "history": [
                json.loads(r[0])
                for r in conn.execute(
                    "SELECT audit FROM templates ORDER BY version DESC"
                )
            ],
        }


@router.put("/draft")
def preview(request: Request, draft: Draft):
    user = request.state.user
    user.require_admin()
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        result = inspect(conn, user, draft)
        result.pop("migrated", None)
        conn.execute(
            "INSERT OR REPLACE INTO definition_drafts VALUES(?,?)",
            (user.name, draft.model_dump_json()),
        )
        return result


@router.delete("/draft")
def cancel(request: Request):
    user = request.state.user
    user.require_admin()
    with db.connect() as conn:
        conn.execute("DELETE FROM definition_drafts WHERE actor=?", (user.name,))
    return {"cancelled": True}


@router.post("/publish")
def publish(request: Request, body: Publish):
    user = request.state.user
    user.require_admin()
    if not body.reason.strip():
        raise HTTPException(422, "Give a reason for this change")
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute(
            "SELECT data FROM definition_drafts WHERE actor=?", (user.name,)
        ).fetchone()
        if not row:
            raise HTTPException(409, "Preview the draft first")
        draft = Draft.model_validate_json(row[0])
        result = inspect(conn, user, draft, body.reason)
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
                put(conn, key, state)
            conn.execute("INSERT INTO migrations(data) VALUES(?)", (json.dumps(audit),))
        else:
            conn.execute(
                "INSERT INTO templates VALUES(?,?,?)",
                (template["version"], json.dumps(template), json.dumps(audit)),
            )
        conn.execute("DELETE FROM definition_drafts WHERE actor=?", (user.name,))
        return audit
