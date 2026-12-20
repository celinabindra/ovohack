"""Durable send intents and provider reconciliation for approved versions only."""

import json
from email.utils import make_msgid

from fastapi import APIRouter, HTTPException, Request

from backend.models.creator import Creator
from backend.models.delivery import (
    DeliveryContext,
    DeliveryJob,
    DeliveryResult,
    Received,
    Send,
)
from backend.scam_rules import check_email
from backend.services.inquiry_service import InquiryService, now

router = APIRouter(prefix="/api/messages/{uid}")


class DeliveryService:
    def __init__(self, inquiries: InquiryService, gmail):
        self.inquiries = inquiries
        self.database = inquiries.database
        self.access = inquiries.access
        self.gmail = gmail

    def context(self, conn, user, uid) -> DeliveryContext:
        if not self.access.is_handler(user):
            raise HTTPException(403, "Handler required")
        inquiry = self.inquiries.record(conn, uid, user)
        person = self.inquiries.profiles(conn).get(inquiry.creator_id)
        config = self.gmail.assigned_binding(user.workspace, uid, person)
        if not config:
            raise HTTPException(
                409, "Connect the assigned mailbox and verify the thread first"
            )
        key = (config["mailbox"].casefold(), config["thread"])
        conn.bind_thread(*key, uid)
        if (
            conn.thread_owner(*key).fetchone()[0]
            != uid
        ):
            raise HTTPException(409, "Thread already belongs to another inquiry")
        return DeliveryContext(
            inquiry=inquiry, creator=Creator.model_validate(person), config=config
        )

    def event(self, status, user):
        return {"at": now(), "actor": user.name, "status": status}

    def finish(self, job, user, status, provider_id=None):
        with self.database.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.job(job).fetchone()
            if row["status"] in ("sent", "failed"):
                return {"status": row["status"]}
            payload = json.loads(row["payload"])
            log = json.loads(row["log"]) + [self.event(status, user)]
            if status == "sent":
                saved = payload["next"]
                saved["sent"][-1]["providerId"] = provider_id
                self.inquiries.put(conn, row["inquiry"], saved)
            conn.update_job(status, json.dumps(log), job)
            return {"status": status}

    def deliver(self, user, uid: str, body: Send) -> DeliveryResult:
        if not self.gmail.enabled():
            raise HTTPException(403, "External delivery is disabled")
        with self.database.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            delivery = self.context(conn, user, uid)
            m = delivery.inquiry.message
            state = delivery.inquiry.state
            config = delivery.config
            if state.get("revision", 0) != body.expectedRevision:
                raise HTTPException(409, "Refresh before sending")
            if state.get("approval", {}).get("version") != body.version:
                raise HTTPException(409, "Review the current draft")
            prior = conn.version_job(uid, body.version).fetchone()
            if prior and (prior["status"] != "failed" or prior["id"] == body.commandId):
                return {"status": prior["status"]}
            if conn.conflicting_job(body.commandId, uid).fetchone():
                raise HTTPException(409, "Resolve the previous attempt before sending")
            updated = self.inquiries.engine.apply(
                message=m,
                patch={**body.model_dump(), "action": "send"},
                actor=user.name,
                state=state,
                creator=delivery.creator.model_dump(exclude_unset=True),
                solo=False,
                base=delivery.inquiry.initial_terms,
                reviewerAvailable=delivery.creator.id in self.access.reviewers(user),
            )
            parts = self.gmail.thread(config, m)
            if next(self.gmail.incoming(parts, m, state), None):
                raise HTTPException(
                    409, "New mail has arrived. Sync and review before sending."
                )
            identifier = make_msgid(domain=config["mailbox"].split("@")[-1])
            try:
                raw = self.gmail.prepare(updated["sent"][-1], m["subject"], parts, identifier)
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
            log.append(self.event("pending", user))
            conn.save_job(body.commandId, uid, body.version, 'pending', json.dumps(payload), json.dumps(log))
        try:
            result = self.gmail.deliver(config, raw)
        except self.gmail.Rejected:
            return self.finish(body.commandId, user, "failed")
        except (HTTPException, OSError, KeyError, ValueError):
            return self.finish(body.commandId, user, "uncertain")
        return self.finish(body.commandId, user, "sent", result)

    def history(self, user, uid: str) -> list[DeliveryJob]:
        with self.database.connect() as conn:
            self.inquiries.record(conn, uid, user)
            return [
                {
                    "version": row["version"],
                    "status": row["status"],
                    "log": json.loads(row["log"]),
                }
                for row in conn.jobs(uid)
            ]

    def sync(self, user, uid: str) -> DeliveryResult | Received:
        with self.database.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            delivery = self.context(conn, user, uid)
            config = delivery.config
            job = conn.unresolved_job(uid).fetchone()
        if job:
            payload = json.loads(job["payload"])
            if any(config[key] != payload[key] for key in ("thread", "mailbox")):
                raise HTTPException(409, "Check the original delivery mailbox")
            result = self.gmail.lookup(config, payload["identifier"])
            return self.finish(job["id"], user, "sent" if result else "uncertain", result)
        parts = self.gmail.thread(config, delivery.inquiry.message)
        count = 0
        with self.database.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            inquiry = self.context(conn, user, uid).inquiry
            m = inquiry.message
            state = inquiry.state
            for incoming in self.gmail.incoming(parts, m, state):
                safety = check_email(m["address"], m["subject"], incoming["message"])
                if safety.risk != "low":
                    incoming["risk"] = " · ".join(safety.reasons) or "Verify this message"
                result = self.inquiries.transition(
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


@router.post("/deliver")
def deliver(request: Request, uid: str, body: Send) -> DeliveryResult:
    return request.app.state.services.delivery.deliver(request.state.user, uid, body)


@router.get("/delivery")
def history(request: Request, uid: str) -> list[DeliveryJob]:
    return request.app.state.services.delivery.history(request.state.user, uid)


@router.post("/sync")
def sync(request: Request, uid: str) -> DeliveryResult | Received:
    return request.app.state.services.delivery.sync(request.state.user, uid)
