"""Persistence boundary for the shared, deterministic inquiry transition rules."""

import hashlib
import json
import os
from datetime import UTC, datetime

from fastapi import HTTPException

from backend import db
from backend.transitions import WorkflowEngine
from backend.models.account import Account
from backend.models.inquiry import InquiryRecord


def now():
    return datetime.now(UTC).isoformat()


class AccessPolicy:
    def accounts(self):
        return {
            key: Account.model_validate(value)
            for key, value in json.loads(os.getenv("OVOHACK_ACCOUNTS", "{}")).items()
        }

    def authenticate(self, request):
        users = self.accounts()
        # Viewer flags and command receipts are scoped by account name in each workspace.
        if len({(u.workspace, u.name) for u in users.values()}) != len(users):
            raise HTTPException(503, "Account names must be unique within a workspace")
        handlers = [a for a in users.values() if self.is_handler(a)]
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

    def is_handler(self, user: Account):
        return user.role == "manager" or (user.role == "admin" and user.handler)

    def permits(self, user: Account, creator_id: str | None):
        if user.role == "creator":
            return bool(creator_id and creator_id == user.creatorId)
        if not self.is_handler(user):
            return False
        return user.creatorIds is None or creator_id in user.creatorIds

    def require_admin(self, user: Account):
        if user.role not in ("admin", "integration") or user.creatorIds is not None:
            raise HTTPException(403, "Workspace administration required")

    def reviewers(self, user):
        return [
            u.creatorId
            for u in self.accounts().values()
            if u.workspace == user.workspace and u.role == "creator" and u.creatorId
        ]


class InquiryService:
    def __init__(self, database: db.Database, access: AccessPolicy, engine: WorkflowEngine, gmail):
        self.database = database
        self.access = access
        self.engine = engine
        self.gmail = gmail

    def import_messages(self, messages):
        return self.database.upsert_messages(messages, self.pin)

    def initialize(self, user):
        self.database.init_db()
        with self.database.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            self.pin(conn)
            self.reconcile_reviewers(conn, user)

    def detail(self, uid, user):
        with self.database.connect() as conn:
            inquiry = self.record(conn, uid, user)
            return {**inquiry.message, "edit": self.filtered(inquiry.state, user)}

    def edit(self, uid, patch, user):
        with self.database.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            related = patch.get("duplicateOf")
            if patch.get("action") == "reopen":
                related = self.record(conn, uid, user).state.get("duplicateOf")
            result = self.transition(conn, uid, patch, user)
            result["edits"] = {
                key: self.filtered(self.record(conn, key, user).state, user)
                for key in (uid, related) if key
            }
            return result

    def inquiry_layout(self, conn):
        row = conn.layout().fetchone()
        return {**db.DEFAULT_LAYOUT, **json.loads(row[0])}

    def current_template(self, conn, version=None):
        row = conn.template(version).fetchone()
        if not row:
            raise HTTPException(404, "Unknown template version")
        return json.loads(row[0])

    def normalize(self, row):
        message = json.loads(row["data"])
        message.pop("expected", None)
        message.pop("input", None)
        message.setdefault("number", row["rowid"] + 1000)
        message.setdefault("brand", message.get("sender", ""))
        message.setdefault("unread", True)
        message.setdefault("creatorId", None)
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
                    "address": "" if sent else message.get("address", ""),
                }
        return message

    def pin(self, conn):
        rows = conn.uninitialized().fetchall()
        if not rows:
            return
        messages = [self.normalize(row) for row in rows]
        initial = self.engine.terms.initial(template=self.current_template(conn), messages=messages)
        for m in messages:
            key = m["id"]
            old = conn.legacy_edit(key).fetchone()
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
            conn.insert_inquiry(key, json.dumps(state), json.dumps(initial[key]))

    def save_analysis(self, message: dict) -> None:
        """Update analysis and seed suggestions only while the inquiry is untouched."""
        uid = message["id"]
        with self.database.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            self.require_editable(conn, uid)
            row = conn.inquiry(uid).fetchone()
            initial = json.loads(row["initial_terms"])
            if json.loads(row["data"]) == {"commercial": initial}:
                terms = self.engine.terms.initial(template=initial["template"], messages=[message])[uid]
                conn.replace_initial(json.dumps({'commercial': terms}), json.dumps(terms), uid)
            conn.update_message(json.dumps(message), uid)

    def profiles(self, conn):
        result = {}
        for row in conn.creators():
            person = json.loads(row["data"])
            person.setdefault("address", "")
            person.setdefault("approvalRequired", False)
            person.setdefault("tone", "")
            person.setdefault("minimum", 0)
            person.setdefault("organicOnly", False)
            result[row["id"]] = person
        return result

    def record(self, conn, uid, user: Account) -> InquiryRecord:
        row = conn.message(uid).fetchone()
        saved = conn.inquiry(uid).fetchone()
        if not row or not saved:
            raise HTTPException(404, "Inquiry not found")
        m, state = self.normalize(row), json.loads(saved["data"])
        cid = state.get("creatorId", m.get("creatorId"))
        if not self.access.permits(user, cid):
            raise HTTPException(404, "Inquiry not found")
        return InquiryRecord(
            message=m, state=state, creator_id=cid, initial_terms=json.loads(saved["initial_terms"])
        )

    def put(self, conn, uid, state):
        conn.update_inquiry(json.dumps(state), uid)

    def reconcile_reviewers(self, conn, user):
        """Remove stale authorization when the configured roster changes."""
        candidates = conn.pending_reviews().fetchall()
        if not candidates:
            return
        roster = self.profiles(conn)
        access = set(self.access.reviewers(user))
        for row in candidates:
            state = json.loads(row["data"])
            cid = state.get("creatorId", row["creator"])
            if state.get("draftOwner") != "manager" or cid not in roster:
                continue
            if (cid in access) != bool(state.get("reviewerLost")):
                continue
            updated = self.engine.policy(state, roster[cid], cid in access)
            self.put(conn, row["id"], updated)

    def filtered(self, state, user):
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

    def workspace(self, user, creator_id: str | None = None):
        if user.role == "integration":
            raise HTTPException(403, "Configuration access only")

        def visible(cid):
            return self.access.permits(user, cid) and (not creator_id or cid == creator_id)

        with self.database.connect() as conn:
            conn.execute("BEGIN")
            if user.role == "admin" and not user.handler:
                self.access.require_admin(user)
                records = [
                    dict(row)
                    for row in conn.references()
                ]
                return {
                    "account": user.model_dump(),
                    "profiles": [],
                    "messages": [],
                    "edits": {},
                    "preferences": conn.preferences(user.name),
                    "configurationRecords": records,
                    "layout": self.inquiry_layout(conn),
                    "reviewers": [],
                    "templateVersion": self.current_template(conn)["version"],
                }
            handler = (
                user.name
                if self.access.is_handler(user)
                else next(
                    (
                        a.name
                        for a in self.access.accounts().values()
                        if a.workspace == user.workspace
                        and self.access.is_handler(a)
                        and self.access.permits(a, user.creatorId)
                    ),
                    None,
                )
            )
            people = self.profiles(conn)
            roster = [p for cid, p in people.items() if visible(cid)]
            messages, edits = [], {}
            for row in conn.workspace_rows():
                state = json.loads(row["state"])
                cid = state.get("creatorId", row["creator"])
                if not visible(cid):
                    continue
                message = self.normalize(row)
                if self.access.is_handler(user) and self.gmail.assigned_binding(
                    user.workspace, row["id"], people.get(cid)
                ):
                    job = conn.latest_job(row['id']).fetchone()
                    status = (
                        job["status"]
                        if job
                        and job["version"] == state.get("approval", {}).get("version")
                        else None
                    )
                    message["delivery"] = {
                        "creatorId": cid,
                        "enabled": self.gmail.enabled(),
                        "status": status,
                    }
                messages.append(message)
                edits[row["id"]] = self.filtered(state, user)
            return {
                "handler": handler,
                "preferences": conn.preferences(user.name),
                "layout": self.inquiry_layout(conn),
                "profiles": roster,
                "messages": messages,
                "edits": edits,
                "account": user.model_dump(),
                "reviewers": [cid for cid in self.access.reviewers(user) if visible(cid)],
                "templateVersion": self.current_template(conn)["version"],
            }

    def require_editable(self, conn, uid):
        if conn.delivery_pending(uid).fetchone():
            raise HTTPException(409, "Resolve delivery before editing")

    def update_original(self, conn, uid, state, cid, patch, user):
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
        linked = self.record(conn, original_id, user)
        original = linked.state
        self.require_editable(conn, original_id)
        if event != "received" and original.get("revision", 0) != patch.get(
            "relatedRevision"
        ):
            raise HTTPException(
                409, "Original inquiry changed. Reload before linking or unlinking."
            )
        if (
            not cid
            or linked.creator_id != cid
            or uid == original_id
            or state.get("duplicates")
            or original.get("duplicateOf")
        ):
            raise HTTPException(409, "Choose an independent inquiry for the same creator")
        if event == "linked" and (
            original.get("lifecycle") == "Closed"
            or original.get("junk", linked.message.get("kind") == "Spam")
        ):
            raise HTTPException(409, "Choose an active original inquiry")
        updated = self.engine.apply(
            message=linked.message,
            state=original,
            patch={"related": {"event": event, "id": uid}},
            actor=user.name if event != "received" else "Mailbox",
            solo=False,
            creator=self.profiles(conn)[cid],
        )
        self.put(conn, original_id, updated)

    def transition(self, conn, uid, patch, user):
        inquiry = self.record(conn, uid, user)
        state = inquiry.state
        cid = inquiry.creator_id
        payload = json.dumps([uid, patch], sort_keys=True)
        command_id = patch["commandId"]
        receipt = conn.receipt(user.name, command_id).fetchone()
        if receipt:
            if receipt["payload"] != payload:
                raise HTTPException(409, "Command ID already used")
            return {"revision": receipt["revision"], "replay": True}
        if patch["expectedRevision"] != state.get("revision", 0):
            raise HTTPException(409, "Inquiry changed. Reload before continuing.")
        self.require_editable(conn, uid)
        if patch.get("creatorId") and state.get("duplicates"):
            raise HTTPException(409, "Unlink duplicates before reassigning this inquiry")
        people = self.profiles(conn)
        target = patch.get("creatorId")
        if target and (
            not self.access.permits(user, target) or target not in people or user.role == "creator"
        ):
            raise HTTPException(403, "Creator unavailable")
        if patch.get("retry") == "complete" and (
            not inquiry.message.get("failed") or state.get("retry") == "complete"
        ):
            raise HTTPException(409, "No failed analysis")
        if "terms" in patch:
            self.validate_decisions(patch["terms"])
        sources = self.access.reviewers(user)
        updated = self.engine.apply(
            state=state,
            patch=patch,
            message=inquiry.message,
            creator=people.get(cid),
            base=inquiry.initial_terms,
            actor=user.name,
            solo=user.role == "creator",
            canCorrectTerms=user.canCorrectTerms,
            reviewerAvailable=cid in sources,
            assignedTo=people[target]["name"] if target else None,
            inquiryTypes=self.inquiry_layout(conn)["types"],
        )
        self.update_original(conn, uid, state, cid, patch, user)
        self.put(conn, uid, updated)
        conn.save_receipt(user.name, command_id, payload, updated['revision'])
        return {"revision": updated["revision"]}

    def validate_decisions(self, change):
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


# Compatibility for the offline migration and analysis commands.
def pin(conn):
    from backend.services import Services

    Services(db.database).inquiries.pin(conn)


def save_analysis(message):
    from backend.services import Services

    Services(db.database).inquiries.save_analysis(message)
