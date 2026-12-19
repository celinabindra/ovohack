"""Durable send intents and provider reconciliation for approved versions only."""

import json
from email.utils import make_msgid

from fastapi import APIRouter, HTTPException, Request

from backend import db, gmail
from backend import workflow as wf
from backend.models.api import Approval
from backend.scam_rules import check_email

router = APIRouter(prefix="/api/messages/{uid}")


class Send(Approval):
    expectResponse: bool = True


def context(conn, user, uid):
    if user.role not in ("manager", "admin"):
        raise HTTPException(403, "Handler required")
    m, state, cid, base = wf.record(conn, uid, user)
    config = gmail.binding(user.workspace, uid)
    person = wf.profiles(conn).get(cid)
    if (
        not config
        or not person
        or person["address"].casefold() != config["mailbox"].casefold()
    ):
        raise HTTPException(
            409, "Connect the assigned mailbox and verify the thread first"
        )
    key = (config["mailbox"].casefold(), config["thread"])
    conn.execute("INSERT OR IGNORE INTO mail_threads VALUES(?,?,?)", (*key, uid))
    if (
        conn.execute(
            "SELECT inquiry FROM mail_threads WHERE mailbox=? AND thread=?", key
        ).fetchone()[0]
        != uid
    ):
        raise HTTPException(409, "Thread already belongs to another inquiry")
    return m, state, config, person, base


def event(status, user):
    return {"at": wf.now(), "actor": user.name, "status": status}


def finish(job, user, status, provider_id=None):
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT * FROM outbox WHERE id=?", (job,)).fetchone()
        if row["status"] in ("sent", "failed"):
            return {"status": row["status"]}
        payload = json.loads(row["payload"])
        log = json.loads(row["log"]) + [event(status, user)]
        if status == "sent":
            saved = payload["next"]
            saved["sent"][-1]["providerId"] = provider_id
            wf.put(conn, row["inquiry"], saved)
        conn.execute(
            "UPDATE outbox SET status=?,log=? WHERE id=?",
            (status, json.dumps(log), job),
        )
        return {"status": status}


@router.post("/deliver")
def deliver(request: Request, uid: str, body: Send):
    user = request.state.user
    if not gmail.enabled():
        raise HTTPException(403, "External delivery is disabled")
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        m, state, config, person, base = context(conn, user, uid)
        if state.get("revision", 0) != body.expectedRevision:
            raise HTTPException(409, "Refresh before sending")
        if state.get("approval", {}).get("version") != body.version:
            raise HTTPException(409, "Review the current draft")
        prior = conn.execute(
            "SELECT * FROM outbox WHERE inquiry=? AND version=?", (uid, body.version)
        ).fetchone()
        if prior and (prior["status"] != "failed" or prior["id"] == body.commandId):
            return {"status": prior["status"]}
        if conn.execute(
            "SELECT 1 FROM outbox WHERE id=? OR (inquiry=? AND status IN ('pending','uncertain'))",
            (body.commandId, uid),
        ).fetchone():
            raise HTTPException(409, "Resolve the previous attempt before sending")
        updated = wf.rules(
            "delivered",
            message=m,
            patch={**body.model_dump(), "action": "send"},
            actor=user.name,
            state=state,
            creator=person,
            solo=False,
            base=base,
            reviewerAvailable=person["id"] in wf.reviewers(user),
        )
        parts = gmail.thread(config, m)
        if next(gmail.incoming(parts, m, state), None):
            raise HTTPException(
                409, "New mail has arrived. Sync and review before sending."
            )
        identifier = make_msgid(domain=config["mailbox"].split("@")[-1])
        try:
            raw = gmail.prepare(updated["sent"][-1], m["subject"], parts, identifier)
        except (ValueError, TypeError, IndexError) as exc:
            raise HTTPException(
                422, "Review the message and recipient headers"
            ) from exc
        payload = {
            "next": updated,
            "identifier": identifier,
            "thread": config["thread"],
            "mailbox": config["mailbox"],
        }
        log = json.loads(prior["log"]) if prior else []
        log.append(event("pending", user))
        conn.execute(
            "INSERT OR REPLACE INTO outbox VALUES(?,?,?,?,?,?)",
            (
                body.commandId,
                uid,
                body.version,
                "pending",
                json.dumps(payload),
                json.dumps(log),
            ),
        )
    try:
        result = gmail.deliver(config, raw)
    except gmail.Rejected:
        return finish(body.commandId, user, "failed")
    except (HTTPException, OSError, KeyError, ValueError):
        return finish(body.commandId, user, "uncertain")
    return finish(body.commandId, user, "sent", result)


@router.get("/delivery")
def history(request: Request, uid: str):
    with db.connect() as conn:
        wf.record(conn, uid, request.state.user)
        return [
            {
                "version": row["version"],
                "status": row["status"],
                "log": json.loads(row["log"]),
            }
            for row in conn.execute(
                "SELECT * FROM outbox WHERE inquiry=? ORDER BY version", (uid,)
            )
        ]


@router.post("/sync")
def sync(request: Request, uid: str):
    user = request.state.user
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        m, state, config, _, _ = context(conn, user, uid)
        job = conn.execute(
            "SELECT * FROM outbox WHERE inquiry=? AND status IN ('pending','uncertain')",
            (uid,),
        ).fetchone()
    if job:
        payload = json.loads(job["payload"])
        if any(config[key] != payload[key] for key in ("thread", "mailbox")):
            raise HTTPException(409, "Check the original delivery mailbox")
        result = gmail.lookup(config, payload["identifier"])
        return finish(job["id"], user, "sent" if result else "uncertain", result)
    parts = gmail.thread(config, m)
    count = 0
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        m, state, _, _, _ = context(conn, user, uid)
        for incoming in gmail.incoming(parts, m, state):
            safety = check_email(m["address"], m["subject"], incoming["message"])
            if safety.risk != "low":
                incoming["risk"] = " · ".join(safety.reasons) or "Verify this message"
            result = wf.transition(
                conn,
                uid,
                {
                    "commandId": "gmail-" + uid + "-" + incoming["id"],
                    "expectedRevision": state.get("revision", 0),
                    "inbound": incoming,
                },
                user,
            )
            state["revision"] = result["revision"]
            count += 1
    return {"received": count}
