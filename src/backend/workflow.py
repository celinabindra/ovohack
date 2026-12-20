"""Persistence boundary for the shared, deterministic inquiry transition rules."""

import hashlib
import json
import os
import subprocess
from datetime import UTC, datetime
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from backend import db, gmail


class Account(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1)
    workspace: str = Field(pattern=r"^[a-z0-9_-]{1,50}$")
    role: Literal["admin", "manager", "creator", "integration"]
    creatorId: str | None = None
    creatorIds: list[str] | None = None
    canCorrectTerms: bool = False

    handler: bool = False

    def is_handler(self):
        return self.role == "manager" or (self.role == "admin" and self.handler)

    def permits(self, creator_id):
        if self.role == "creator":
            return bool(creator_id and creator_id == self.creatorId)
        if not self.is_handler():
            return False
        return self.creatorIds is None or creator_id in self.creatorIds

    def require_admin(self):
        if self.role not in ("admin", "integration") or self.creatorIds is not None:
            raise HTTPException(403, "Workspace administration required")


def accounts():
    return {
        key: Account.model_validate(value)
        for key, value in json.loads(os.getenv("OVOHACK_ACCOUNTS", "{}")).items()
    }


def authenticate(request):
    users = accounts()
    # Viewer flags and command receipts are scoped by account name in each workspace.
    if len({(u.workspace, u.name) for u in users.values()}) != len(users):
        raise HTTPException(503, "Account names must be unique within a workspace")
    handlers = [a for a in users.values() if a.is_handler()]
    creators = [
        (a.workspace, a.creatorId) for a in users.values() if a.role == "creator"
    ]
    if len({a.workspace for a in handlers}) != len(handlers) or len(
        set(creators)
    ) != len(creators):
        raise HTTPException(
            503, "Use one handler per workspace and one reviewer per creator"
        )
    if not users and os.getenv("OVOHACK_LOCAL") == "1":
        return Account(
            name="Local manager", role="admin", handler=True, workspace="local"
        )
    token = request.headers.get("Authorization", "")
    key = hashlib.sha256(token.removeprefix("Bearer ").encode()).hexdigest()
    if not token.startswith("Bearer ") or key not in users:
        raise HTTPException(
            401, "Use a workspace access token or explicitly enable the local server."
        )
    return users[key]


def now():
    return datetime.now(UTC).isoformat()


def rules(operation, **data):
    try:
        job = subprocess.run(
            ["node", str(db.ROOT / "scripts/workflow.mjs")],
            input=json.dumps({"operation": operation, **data}, allow_nan=False),
            text=True,
            encoding="utf-8",
            check=False,
            capture_output=True,
            timeout=15,
            cwd=db.ROOT,
        )
        result = json.loads(job.stdout)
    except (ValueError, OSError, subprocess.TimeoutExpired) as exc:
        raise HTTPException(
            503, "Workflow engine unavailable. Check Node and retry."
        ) from exc
    if job.returncode:
        raise HTTPException(422, result["error"])
    return result


def inquiry_layout(conn):
    row = conn.execute("SELECT data FROM inquiry_layout WHERE id=1").fetchone()
    if row:
        return json.loads(row[0])
    return json.loads((db.ROOT / "src/frontend/mocks/data/inquiry.json").read_text())


def current_template(conn, version=None):
    row = conn.execute(
        "SELECT data FROM templates WHERE version=COALESCE(?,(SELECT max(version) FROM templates))",
        (version,),
    ).fetchone()
    if not row:
        raise HTTPException(404, "Unknown template version")
    return json.loads(row[0])


def normalize(row):
    message = json.loads(row["data"])
    message.pop("expected", None)
    message.pop("input", None)
    message.setdefault("number", row["rowid"] + 1000)
    for i, part in enumerate(message.get("history") or []):
        if isinstance(part, str):
            sender, _, text = part.partition(" · ")
            sent = sender != message.get("sender")
            message["history"][i] = {
                "id": message["id"] + f"-{i}",
                "outgoing": sent,
                "sender": sender,
                "message": text,
                "sentAt": message["received"],
                "recipient": message["sender"] + " <" + message.get("address", "") + ">"
                if sent
                else message.get("recipient")
                or (message.get("creatorId") or "Unknown recipient")
                .replace("-", " ")
                .title(),
                "address": (
                    message["creatorId"].replace("-", ".") + "@creators.example"
                    if sent
                    else message.get("address", "")
                ),
            }
    return message


def pin(conn):
    rows = conn.execute(
        "SELECT rowid,* FROM messages WHERE id NOT IN (SELECT id FROM inquiries)"
    ).fetchall()
    if not rows:
        return
    messages = [normalize(row) for row in rows]
    initial = rules("pin", template=current_template(conn), messages=messages)
    for m in messages:
        key = m["id"]
        old = conn.execute("SELECT data FROM edits WHERE id=?", (key,)).fetchone()
        legacy = json.loads(old[0]) if old else {}
        state = {"commercial": initial[key]}
        if isinstance(legacy.get("draft"), str) and legacy["draft"].strip():
            state.update(
                draft={"text": legacy["draft"], "to": m.get("address", "")},
                draftOwner="manager",
                lifecycle="Open",
                draftAuthor="Legacy import",
                activity=[
                    {
                        "at": now(),
                        "actor": "Migration",
                        "action": "Imported legacy text. Review again before sending.",
                    }
                ],
            )
        conn.execute(
            "INSERT INTO inquiries VALUES(?,?,?)",
            (key, json.dumps(state), json.dumps(initial[key])),
        )


def save_analysis(message: dict) -> None:
    """Update analysis and seed suggestions only while the inquiry is untouched."""
    uid = message["id"]
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        require_editable(conn, uid)
        row = conn.execute("SELECT * FROM inquiries WHERE id=?", (uid,)).fetchone()
        initial = json.loads(row["initial_terms"])
        if json.loads(row["data"]) == {"commercial": initial}:
            terms = rules("pin", template=initial["template"], messages=[message])[uid]
            conn.execute(
                "UPDATE inquiries SET data=?, initial_terms=? WHERE id=?",
                (json.dumps({"commercial": terms}), json.dumps(terms), uid),
            )
        conn.execute("UPDATE messages SET data=? WHERE id=?", (json.dumps(message), uid))


def profiles(conn):
    result = {}
    for row in conn.execute("SELECT id,data FROM creators ORDER BY id"):
        person = json.loads(row["data"])
        person.setdefault(
            "address", person["id"].replace("-", ".") + "@creators.example"
        )
        person.setdefault("approvalRequired", False)
        person.setdefault("tone", "")
        person.setdefault("organicOnly", False)
        result[row["id"]] = person
    return result


def record(conn, uid, user):
    row = conn.execute("SELECT rowid,* FROM messages WHERE id=?", (uid,)).fetchone()
    saved = conn.execute("SELECT * FROM inquiries WHERE id=?", (uid,)).fetchone()
    if not row or not saved:
        raise HTTPException(404, "Inquiry not found")
    m, state = normalize(row), json.loads(saved["data"])
    cid = state.get("creatorId", m.get("creatorId"))
    if not user.permits(cid):
        raise HTTPException(404, "Inquiry not found")
    return m, state, cid, json.loads(saved["initial_terms"])


def put(conn, uid, state):
    conn.execute("UPDATE inquiries SET data=? WHERE id=?", (json.dumps(state), uid))


def reviewers(user):
    return [
        u.creatorId
        for u in accounts().values()
        if u.workspace == user.workspace and u.role == "creator" and u.creatorId
    ]


def reconcile_reviewers(conn, user):
    """Remove stale authorization when the configured roster changes."""
    candidates = conn.execute("""
        SELECT i.id,i.data,m.creator FROM inquiries i JOIN messages m ON m.id=i.id
        WHERE (json_extract(i.data,'$.approval.status')='requested'
            OR json_extract(i.data,'$.approval.by')='creator'
            OR json_extract(i.data,'$.reviewerLost')=1)
        AND NOT EXISTS(SELECT 1 FROM outbox WHERE inquiry=i.id AND status IN ('pending','uncertain'))
    """).fetchall()
    if not candidates:
        return
    roster = profiles(conn)
    access = set(reviewers(user))
    for row in candidates:
        state = json.loads(row["data"])
        cid = state.get("creatorId", row["creator"])
        if state.get("draftOwner") != "manager" or cid not in roster:
            continue
        if (cid in access) != bool(state.get("reviewerLost")):
            continue
        updated = rules(
            "access", state=state, creator=roster[cid], reviewerAvailable=cid in access
        )
        put(conn, row["id"], updated)


def filtered(state, user):
    result = dict(state)
    if "viewerFlags" in result:
        result["viewerFlags"] = {user.name: state["viewerFlags"].get(user.name, {})}
    if user.role == "creator":
        result["versions"] = [
            v for v in state.get("versions", []) if v["creatorId"] == user.creatorId
        ]
        result["activity"] = [
            e
            for e in state.get("activity", [])
            if e.get("scope", user.creatorId) == user.creatorId
            and ("note" not in e or e["note"].get("creatorId") == user.creatorId)
        ]
    return result


def workspace(user, creator_id: str | None = None):
    if user.role == "integration":
        raise HTTPException(403, "Configuration access only")

    def visible(cid):
        return user.permits(cid) and (not creator_id or cid == creator_id)

    with db.connect() as conn:
        conn.execute("BEGIN")
        if user.role == "admin" and not user.handler:
            user.require_admin()
            records = [
                dict(row)
                for row in conn.execute(
                    "SELECT id,COALESCE(json_extract(data,'$.number'),rowid+1000) AS number FROM messages ORDER BY rowid"
                )
            ]
            return {
                "account": user.model_dump(),
                "profiles": [],
                "messages": [],
                "edits": {},
                "configurationRecords": records,
                "layout": inquiry_layout(conn),
                "reviewers": [],
                "templateVersion": current_template(conn)["version"],
            }
        handler = (
            user.name
            if user.is_handler()
            else next(
                (
                    a.name
                    for a in accounts().values()
                    if a.workspace == user.workspace
                    and a.is_handler()
                    and a.permits(user.creatorId)
                ),
                None,
            )
        )
        roster = [p for cid, p in profiles(conn).items() if visible(cid)]
        messages, edits = [], {}
        for row in conn.execute(
            "SELECT m.rowid,m.*,i.data AS state FROM messages m JOIN inquiries i ON i.id=m.id ORDER BY received DESC,m.id"
        ):
            state = json.loads(row["state"])
            if not visible(state.get("creatorId", row["creator"])):
                continue
            message = normalize(row)
            if user.role in ("manager", "admin") and gmail.binding(
                user.workspace, row["id"]
            ):
                job = conn.execute(
                    "SELECT status,version FROM outbox WHERE inquiry=? ORDER BY version DESC LIMIT 1",
                    (row["id"],),
                ).fetchone()
                status = (
                    job["status"]
                    if job
                    and job["version"] == state.get("approval", {}).get("version")
                    else None
                )
                message["delivery"] = {"enabled": gmail.enabled(), "status": status}
            messages.append(message)
            edits[row["id"]] = filtered(state, user)
        return {
            "handler": handler,
            "layout": inquiry_layout(conn),
            "profiles": roster,
            "messages": messages,
            "edits": edits,
            "account": user.model_dump(),
            "reviewers": [cid for cid in reviewers(user) if visible(cid)],
            "templateVersion": current_template(conn)["version"],
        }


def require_editable(conn, uid):
    if conn.execute(
        "SELECT 1 FROM outbox WHERE inquiry=? AND status IN ('pending','uncertain')",
        (uid,),
    ).fetchone():
        raise HTTPException(409, "Resolve delivery before editing")


def update_original(conn, uid, state, cid, patch, user):
    original_id = patch.get("duplicateOf") or state.get("duplicateOf")
    if not original_id:
        return
    if patch.get("duplicateOf"):
        event = "linked"
    elif patch.get("action") == "reopen":
        event = "unlinked"
    elif "inbound" in patch:
        event = "received"
    else:
        return
    message, original, owner, _ = record(conn, original_id, user)
    require_editable(conn, original_id)
    if event != "received" and original.get("revision", 0) != patch.get(
        "relatedRevision"
    ):
        raise HTTPException(
            409, "Original inquiry changed. Reload before linking or unlinking."
        )
    if (
        not cid
        or owner != cid
        or uid == original_id
        or state.get("duplicates")
        or original.get("duplicateOf")
    ):
        raise HTTPException(409, "Choose an independent inquiry for the same creator")
    if event == "linked" and (
        original.get("lifecycle") == "Closed"
        or original.get("junk", message.get("kind") == "Spam")
    ):
        raise HTTPException(409, "Choose an active original inquiry")
    updated = rules(
        "transition",
        message=message,
        state=original,
        patch={"related": {"event": event, "id": uid}},
        actor=user.name if event != "received" else "Mailbox",
        solo=False,
        creator=profiles(conn)[cid],
    )
    put(conn, original_id, updated)


def transition(conn, uid, patch, user):
    m, state, cid, base = record(conn, uid, user)
    payload = json.dumps([uid, patch], sort_keys=True)
    command_id = patch["commandId"]
    receipt = conn.execute(
        "SELECT * FROM receipts WHERE actor=? AND id=?", (user.name, command_id)
    ).fetchone()
    if receipt:
        if receipt["payload"] != payload:
            raise HTTPException(409, "Command ID already used")
        return {"revision": receipt["revision"], "replay": True}
    if patch["expectedRevision"] != state.get("revision", 0):
        raise HTTPException(409, "Inquiry changed. Reload before continuing.")
    require_editable(conn, uid)
    if patch.get("creatorId") and state.get("duplicates"):
        raise HTTPException(409, "Unlink duplicates before reassigning this inquiry")
    people = profiles(conn)
    target = patch.get("creatorId")
    if target and (
        not user.permits(target) or target not in people or user.role == "creator"
    ):
        raise HTTPException(403, "Creator unavailable")
    if patch.get("retry") == "complete" and (
        not m.get("failed") or state.get("retry") == "complete"
    ):
        raise HTTPException(409, "No failed analysis")
    if "terms" in patch:
        validate_decisions(patch["terms"])
    sources = reviewers(user)
    updated = rules(
        "delivered" if patch.get("action") == "send" else "transition",
        state=state,
        patch=patch,
        message=m,
        creator=people.get(cid),
        base=base,
        actor=user.name,
        solo=user.role == "creator",
        canCorrectTerms=user.canCorrectTerms,
        reviewerAvailable=cid in sources,
        assignedTo=people[target]["name"] if target else None,
        inquiryTypes=inquiry_layout(conn)["types"],
    )
    update_original(conn, uid, state, cid, patch, user)
    put(conn, uid, updated)
    conn.execute(
        "INSERT INTO receipts VALUES(?,?,?,?)",
        (user.name, command_id, payload, updated["revision"]),
    )
    return {"revision": updated["revision"]}


def validate_decisions(change):
    if change.get("op") not in ("decide", "restore") or "option" in change or "confirmStage" in change:
        raise HTTPException(422, "Unsupported terms operation")
    decisions = change.get("decisions", [])
    if not isinstance(decisions, list) or len(decisions) > 100:
        raise HTTPException(422, "Invalid term decisions")
    for decision in decisions:
        if (
            not isinstance(decision, dict)
            or "field" in decision
            or not isinstance(decision.get("entry"), dict)
        ):
            raise HTTPException(422, "Invalid term decision")
        entry = decision["entry"]
        if not isinstance(entry.get("source", {}), dict):
            raise HTTPException(422, "Invalid term entry")
        if entry.get("status") == "verified" and (
            entry.get("state") not in ("known", "unknown", "not_applicable")
            or ("source" in entry and entry["source"].get("kind") not in ("manual", "email"))
        ):
            raise HTTPException(422, "Invalid evidence")
