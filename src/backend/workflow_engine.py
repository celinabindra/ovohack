"""One command mutates a private copy. Only a completed command is persisted."""

import re
from copy import deepcopy
from datetime import UTC, datetime

from fastapi import HTTPException

from .term_rules import CommercialTerms


class WorkflowEngine:
    def __init__(self, terms: CommercialTerms):
        self.terms = terms

    def apply(self, *, actor_id=None, state, patch, message, actor, creator, solo=False, reviewerAvailable=False,
              assignedTo=None, base=None, inquiryTypes=(), canCorrectTerms=False):
        change = Transition(state, actor, creator, solo, message, patch)
        change.actor_id = actor_id or actor
        change.execute(self.terms, reviewerAvailable, assignedTo, base, inquiryTypes, canCorrectTerms)
        return change.state

    def archive_draft(self, state, creator, message, actor):
        change = Transition(state, actor, creator, False, message, {})
        change.checkpoint()
        change.state["revision"] -= 1
        return change.state

    def policy(self, state, creator, available, *, sender_changed=False):
        if not state.get("draft") or (not sender_changed and state.get("draftOwner") != "manager"):
            return state
        change = Transition(state, "Workspace permissions", creator, False, {}, {})
        version = change.approval.get("version")
        change.revoke()
        lost = creator["approvalRequired"] and not available
        change.state["reviewerLost"] = lost
        if sender_changed:
            change.drop("checkpoint")
            change.log("Sender changed. Review the reply again.", version)
            return change.state
        if creator["approvalRequired"] and available and version:
            change.request(version)
        change.log("Reviewer unavailable" if lost else "Review policy updated", version)
        return change.state


class Transition:
    def __init__(self, previous, actor, creator, solo, message, patch):
        self.state = deepcopy(previous)
        self.state["revision"] = previous.get("revision", 0) + 1
        self.state.setdefault("lifecycle", "New")
        self.actor = actor
        self.at = datetime.now(UTC).isoformat()
        self.creator = creator or {}
        self.cid = self.creator.get("id")
        self.handler = not solo
        self.by = "creator" if solo else "manager"
        self.message = message
        self.patch = patch
        self.approval = previous.get("approval", {})
        self.pending = self.approval.get("status") == "requested"
        self.draft = previous.get("draft")
        self.own = not self.draft or previous.get("draftOwner", "manager") == self.by
        inbound = previous.get("inbound", [])
        self.latest = inbound[-1]["id"] if inbound else message.get("id")

    @staticmethod
    def require(condition):
        if not condition:
            raise HTTPException(422, "Action unavailable. Check the current version, permissions and inquiry state.")

    def drop(self, *keys):
        for key in keys:
            self.state.pop(key, None)

    def status(self, lifecycle, waiting=None):
        self.state["lifecycle"] = lifecycle
        self.drop("waitingFor", "closedReason")
        if waiting:
            self.state["waitingFor"] = waiting

    def log(self, action, version=None, scope=None):
        events = self.state.setdefault("activity", [])
        key = self.patch.get("commandId", self.state["revision"])
        event = dict(id=f"{key}-{len(events)}", actor=self.actor, at=self.at,
                     action=action, status=self.state["lifecycle"])
        if version:
            event["version"] = version
        if scope:
            event["scope"] = scope
        events.append(event)
        return event

    def revoke(self):
        if self.state.pop("approval", None):
            if self.pending:
                self.status("Open")
            self.log("Approval request withdrawn" if self.pending else "Approval invalidated",
                     self.approval["version"], self.cid)

    def clear(self):
        self.drop("draft", "draftOwner", "draftAuthor", "checkpoint", "approval", "feedback", "reviewerLost")

    def checkpoint(self):
        s = self.state
        if not s.get("draft") or not self.cid:
            return None
        versions = s.setdefault("versions", [])
        sender = self.message.get("mailbox", "Draft only")
        snapshot = {"creatorId": self.cid, "from": sender, "subject": self.message.get("subject", ""),
                    "reply": s["draft"], "termsRevision": s.get("termRevision", 0), "inboundId": self.latest}
        if versions and versions[-1]["number"] == s.get("checkpoint") and all(
            versions[-1].get(key) == value for key, value in snapshot.items()
        ):
            return versions[-1]["number"]
        number = versions[-1]["number"] + 1 if versions else 1
        versions.append(dict(snapshot, author=s["draftAuthor"], at=self.at, number=number))
        s["checkpoint"] = number
        return number

    def invalidate(self, message):
        self.checkpoint()
        self.revoke()
        self.drop("checkpoint")
        self.state.update(restoreWait=False, change=message)
        self.status("Open")

    def request(self, version):
        self.state["approval"] = dict(status="requested", version=version, by="manager",
                                      at=self.at, reviewer=self.cid)
        self.status("Waiting", "creator")

    def execute(self, terms, available, assigned, base, types, correct):
        p, s, m = self.patch, self.state, self.message
        action = p.get("action")
        lifecycle = s["lifecycle"]
        undelivered = s.get("paid") and not s.get("delivered")
        flags = {key: p[key] for key in ("read", "star") if key in p}
        if flags:
            s.setdefault("viewerFlags", {}).setdefault(self.actor_id, {}).update(flags)
            if p.keys() <= {"star", "read", "commandId", "expectedRevision"}:
                return
        if "inbound" in p:
            incoming = p["inbound"]
            self.require(incoming["id"] and incoming["message"].strip() and incoming["id"] != m["id"]
                         and not any(i["id"] == incoming["id"] for i in s.get("inbound", [])))
            if lifecycle != "New" and not s.get("duplicateOf"):
                self.invalidate("A new message arrived. Check the latest terms before replying.")
            s.setdefault("inbound", []).append(incoming)
            if incoming.get("risk"):
                self.drop("riskReviewedBy")
            for viewer in s.get("viewerFlags", {}).values():
                viewer["read"] = False
            self.log("New message received")
        elif "outgoing" in p:
            if s.get("draft"):
                self.invalidate("A reply was sent in Gmail. Review before continuing.")
            elif lifecycle != "Closed":
                self.status("Waiting", "brand")
            self.log("Reply sent in Gmail")
        elif "related" in p:
            uid, event = p["related"]["id"], p["related"]["event"]
            if event == "received":
                self.invalidate("New mail on a linked duplicate. Review its thread.")
            elif event == "linked":
                s.setdefault("duplicates", []).append(uid)
            else:
                s["duplicates"] = [i for i in s.get("duplicates", []) if i != uid]
            self.log(f"Duplicate {uid} · {event}")
        elif p.get("note", "").strip():
            note = self.log("Internal note added", scope=self.cid)
            note["note"] = {"text": p["note"].strip()}
            if self.cid:
                note["note"]["creatorId"] = self.cid
        elif "junk" in p:
            self.require(self.handler and s.get("junk") != p["junk"])
            if p["junk"]:
                self.revoke()
            s["junk"] = p["junk"]
            self.log("Moved to Spam" if p["junk"] else "Returned from Spam")
        elif s.get("junk"):
            self.require(False)
        elif lifecycle == "Closed":
            self.require(action == "reopen" and self.handler)
            self.log_reopen(s["closedReason"])
        elif p.get("close"):
            self.require(self.handler and not undelivered and (not self.draft or (p.get("discardWork") and self.own)))
            if self.draft:
                version = self.checkpoint()
                self.revoke()
                self.clear()
                self.log("Draft discarded on closure", version, self.cid)
            self.drop("change")
            self.status("Closed")
            s.update(closedReason=p["close"], restoreWait=False)
            if p.get("duplicateOf"):
                s["duplicateOf"] = p["duplicateOf"]
            self.log("Closed · " + p["close"] + (" · " + p["duplicateOf"] if p.get("duplicateOf") else ""))
        elif "riskReviewedBy" in p:
            self.require(self.handler)
            if p["riskReviewedBy"]:
                s["riskReviewedBy"] = self.actor
                self.log("Payment warning cleared")
            else:
                self.checkpoint()
                self.revoke()
                self.drop("riskReviewedBy")
                self.log("Payment warning reopened")
        else:
            risk = m.get("risk") or any(i.get("risk") for i in s.get("inbound", []))
            self.require(not s.get("junk", m.get("kind") == "Spam") and (not risk or s.get("riskReviewedBy")))
            self.require(not (undelivered and ("attributes" in p or action in ("open", "start"))))
            self.handle(terms, available, assigned, base, types, correct, undelivered)

    def log_reopen(self, reason):
        self.status("Open")
        self.drop("duplicateOf")
        self.log("Reopened · " + reason)

    def handle(self, terms, available, assigned, base, types, correct, undelivered):
        p, s = self.patch, self.state
        action = p.get("action")
        if assigned:
            self.require(self.handler and (not self.cid or (not s.get("sent") and p.get("confirmed")))
                         and self.cid != p["creatorId"])
            self.checkpoint()
            self.revoke()
            self.clear()
            s["creatorId"] = p["creatorId"]
            if self.cid:
                s.update(commercial=base, termRevision=0)
            self.drop("stage", "change", "restoreWait", "paid", "delivered")
            self.status("Open")
            self.log(("Reassigned from " + self.creator["name"] + " to " if self.cid else "Assigned to ") + assigned)
        elif action == "start":
            self.require(self.handler and s["lifecycle"] == "New")
            self.status("Open")
            self.log("Started handling")
        elif "attributes" in p:
            self.require(self.handler)
            changes = []
            attrs = s.setdefault("attributes", {})
            for k, v in p["attributes"].items():
                self.require(v.strip() and not re.search(r"[\r\n]", v) and (k != "type" or v in types))
                if attrs.get(k) != v.strip():
                    attrs[k] = v.strip()
                    changes.append(k + " to " + v.strip())
            self.require(changes)
            if self.draft and "type" in p["attributes"]:
                self.invalidate("Inquiry type changed. Review the terms before replying.")
            self.log("Updated " + ", ".join(changes))
        elif not self.cid:
            self.require(False)
        elif action == "wait":
            self.require(self.handler and s["lifecycle"] == "Open" and not self.draft and not undelivered
                         and not s.get("change") and not s.get("reviewerLost"))
            self.status("Waiting", "brand")
            s["restoreWait"] = False
            self.log("Waiting on brand")
        elif action in ("open", "resume"):
            self.require(self.handler and s.get("waitingFor") == "brand")
            s["restoreWait"] = action == "resume"
            self.status("Open")
            self.log("Follow-up started" if action == "resume" else "Resumed handling")
        elif "terms" in p:
            command = p["terms"]
            self.require(self.handler or (correct and command["op"] == "decide" and all(
                d["entry"]["status"] == "verified" for d in command["decisions"])))
            m = self.message
            text = "\n\n".join(m[k] for k in ("greeting", "message", "signature") if m.get(k))
            sources = [{"id": m["id"], "message": text}, *m.get("history", []), *s.get("inbound", [])]
            record = terms.revise(s["commercial"], command, self.actor, sources, self.at,
                                  s.get("attributes", {}).get("type", m.get("kind", "")))
            if self.draft:
                self.invalidate("Commercial terms changed. Review the draft against the new terms.")
            if s["lifecycle"] == "New":
                self.status("Open")
            latest = record["history"][-1]
            s.update(commercial=record, termRevision=latest["revision"])
            self.log(latest["reason"], scope=self.cid)
        elif action == "acknowledge":
            self.require(self.handler and s.get("change"))
            self.drop("change")
            s["reviewedInbound"] = self.latest
            self.log("Changes reviewed")
        elif "stage" in p:
            old = s.get("stage", "No deal yet")
            stage = p["stage"]
            self.require(self.handler and old != stage)
            if stage == "No deal yet":
                self.drop("stage")
            else:
                s["stage"] = stage
            s["paid"] = stage == "Paid" or (stage == "Delivered" and bool(s.get("paid")))
            s["delivered"] = stage == "Delivered" or (stage == "Paid" and bool(s.get("delivered")))
            if s["lifecycle"] == "New":
                self.status("Open")
            self.log(f"Stage changed from {old} to {stage}", scope=self.cid)
        else:
            self.require(not s.get("change") and not s.get("reviewerLost"))
            self.compose(action, available)

    def compose(self, action, available):
        s, p = self.state, self.patch
        if self.pending and not self.handler and action in ("approve", "changes"):
            version = self.checkpoint()
            self.require(version and version == self.approval["version"] == p.get("version")
                         and self.approval.get("reviewer") == self.cid and available)
            self.status("Open")
            if action == "changes":
                self.require(p.get("reason", "").strip())
                s["feedback"] = p["reason"].strip()
                self.drop("approval")
                self.log("Changes requested · " + s["feedback"], version, self.cid)
            else:
                s["approval"] = dict(status="approved", version=version, by=self.by, forManager=True,
                                     reviewer=self.actor, at=self.at)
                self.log("Reply approved", version, self.cid)
            return
        self.require(self.own)
        if self.pending:
            self.require(action == "withdraw")
            self.revoke()
        elif "restore" in p:
            source = next((v for v in s.get("versions", []) if v["number"] == p["restore"]
                           and v["creatorId"] == self.cid), None)
            self.require(source and s.get("checkpoint") != p["restore"])
            self.checkpoint()
            self.revoke()
            s["restoreWait"] = s.get("waitingFor") == "brand" or bool(s.get("restoreWait"))
            self.status("Open")
            s.update(draft=source["reply"], draftAuthor=self.actor, draftOwner=self.by)
            self.drop("checkpoint")
            self.log(f"Restored v{p['restore']} as a new draft", self.checkpoint(), self.cid)
        elif action == "discard":
            self.require(self.draft or (self.handler and s.get("restoreWait")))
            version = self.checkpoint()
            self.revoke()
            self.clear()
            if s.get("restoreWait"):
                self.status("Waiting", "brand")
            s["restoreWait"] = False
            self.log("Draft discarded" if version else "Follow-up cancelled", version, self.cid)
        elif "draft" in p:
            self.require(p["draft"]["text"].strip())
            self.revoke()
            if s.get("waitingFor") == "brand":
                s["restoreWait"] = True
            self.status("Open")
            if not self.draft or s.get("checkpoint"):
                self.log("Draft revised" if self.draft else "Draft created",
                         len(s.get("versions", [])) + 1, self.cid)
            s.update(draft=p["draft"], draftOwner=self.by, draftAuthor=self.actor)
            self.drop("feedback", "checkpoint")
        else:
            previous = s.get("checkpoint")
            version = self.checkpoint()
            self.require(version and p.get("version", version) == version)
            if action == "checkpoint":
                self.require(previous != version)
            elif action == "handoff":
                self.require(available)
                self.revoke()
                s["draftOwner"] = "creator" if self.handler else "manager"
                self.log("Draft handed to " + (self.creator["name"] if self.handler else "manager"), version, self.cid)
            elif action == "edit" and self.approval:
                self.revoke()
            else:
                self.approve_or_send(action, version, available)

    def approve_or_send(self, action, version, available):
        s = self.state
        self.require(self.draft["text"].strip() and self.draft["to"].strip())
        seen = set()
        for field in ("to", "cc", "bcc"):
            value = self.draft.get(field, "")
            self.require(not re.search(r"[\r\n]", value))
            for address in re.split("[,;]", value):
                email = address.strip().casefold()
                if email:
                    self.require(email not in seen and re.fullmatch(r"[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+", email))
                    seen.add(email)
            if field == "to":
                self.require(seen)
        required = self.creator.get("approvalRequired")
        if action == "request":
            self.require(not self.approval and self.handler and available)
            self.request(version)
            self.log("Approval requested", version, self.cid)
        elif action == "approve":
            self.require(not self.approval and not (self.handler and required))
            s["approval"] = dict(status="approved", version=version, by=self.by, reviewer=self.actor, at=self.at)
            self.log("Reply approved", version, self.cid)
        else:
            self.require(action == "send" and self.handler)
            if required or self.approval:
                self.require(self.approval.get("status") == "approved" and self.approval["version"] == version
                             and (not required or (self.approval["by"] == "creator" and available)))
            expect = self.patch.get("expectResponse", True)
            v = s["versions"][-1]
            s.setdefault("sent", []).append({**v["reply"], "from": v["from"], "sentAt": self.at,
                "version": version, "expectResponse": expect, "id": self.patch["commandId"], "provider": True})
            self.clear()
            s["restoreWait"] = False
            self.status("Waiting", "brand") if expect else self.status("Open")
            self.log("Reply sent", version)
