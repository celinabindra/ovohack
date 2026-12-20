"""Agency roster, verified membership and per-inquiry delegation."""
import json
import secrets
import time
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request

from backend.models.creator import CreatedCreator
from backend.models.identity import (
    AddCreator, Grant, Invitation, InvitationDecision, InvitationLink, Link, ManagerAccess, Result,
)
from backend.services.auth_service import clean, digest
from backend.services.inquiry_service import now

router = APIRouter(prefix="/api")


class ManagementService:
    def __init__(self, inquiries, origin):
        self.inquiries = inquiries
        self.origin = origin
        self.db = inquiries.access.db

    @staticmethod
    def agency(user):
        if user.role != "admin" or user.personal:
            raise HTTPException(403, "Agency owner required.")

    def create(self, user, body):
        self.agency(user)
        if body.email == user.email:
            raise HTTPException(422, "Choose a different email for the creator.")
        if body.invite:
            self.limit_invitations(user)
        profile = CreatedCreator(id=uuid4().hex, name=clean(body.name), address=body.email, minimum=0,
                                 tone="", organicOnly=False, approvalRequired=False)
        with self.db.joint() as conn:
            if any(p["address"].casefold() == body.email for p in self.inquiries.profiles(conn).values()):
                raise HTTPException(409, "This email is already on the roster.")
            conn.save_creator(profile.model_dump(exclude={"access"}))
            if body.invite:
                profile.invitationUrl = self._issue(conn, user, profile.id, body.email)
                profile.access = "Invited"
        return profile

    def _issue(self, conn, user, cid, email):
        if conn.execute("SELECT 1 FROM memberships WHERE workspace=? AND creator=?", (user.workspace, cid)).fetchone():
            raise HTTPException(409, "Creator is already linked.")
        if not email or user.email == email:
            raise HTTPException(422, "Enter the creator's email first.")
        token = secrets.token_urlsafe(32)
        conn.execute("INSERT OR REPLACE INTO invitations VALUES(?,?,?,?,?)",
                     (digest(token), user.workspace, cid, email.casefold(), int(time.time()) + 7 * 86400))
        return f"{self.origin}/inbox#invite={token}"

    def limit_invitations(self, user):
        if not self.db.throttle("invite:" + user.key, 50, 3600):
            raise HTTPException(429, "Too many invitations. Try again later.")

    def invite(self, user, cid):
        self.agency(user)
        self.limit_invitations(user)
        with self.db.joint() as conn:
            profile = self.inquiries.profiles(conn).get(cid)
            if not profile:
                raise HTTPException(404, "Creator unavailable.")
            url = self._issue(conn, user, cid, profile["address"])
        return InvitationLink(invitationUrl=url)

    def invitation(self, user, body, decide=False):
        with self.db.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("""SELECT i.*,w.name FROM invitations i JOIN workspaces w ON w.id=i.workspace
                WHERE digest=? AND expires>? AND email=? AND w.owner<>?""",
                (digest(body.token), time.time(), user.email, user.key)).fetchone()
            if not row:
                raise HTTPException(404, "Sign in with the invited email or request a new invitation.")
            if decide:
                if body.accept:
                    if conn.execute("SELECT 1 FROM memberships WHERE workspace=? AND user=?",
                                    (row["workspace"], user.key)).fetchone():
                        raise HTTPException(409, "This account already represents a creator here.")
                    conn.execute("INSERT INTO memberships VALUES(?,?,?)", (row["workspace"], row["creator"], user.key))
                conn.execute("DELETE FROM invitations WHERE digest=?", (row["digest"],))
            return Invitation(agency=row["name"], creator=row["email"], workspace=row["workspace"])

    def remove(self, user, cid, operation):
        if user.role != "creator" or user.creatorId != cid or operation != "unlink":
            self.agency(user)
        args = (user.workspace, cid)
        with self.db.joint() as conn:
            profile = self.inquiries.profiles(conn).get(cid)
            if not profile:
                raise HTTPException(404, "Creator unavailable.")
            conn.execute("DELETE FROM invitations WHERE workspace=? AND creator=?", args)
            if operation == "cancel":
                return Result(message="Invitation cancelled.")
            unlinked = conn.execute("DELETE FROM memberships WHERE workspace=? AND creator=?", args)
            if operation == "unlink" and not unlinked.rowcount:
                raise HTTPException(409, "This creator is no longer linked.")
            remove = operation == "remove"
            profile["removed"] = remove
            conn.save_creator(profile)
            for row in conn.workspace_rows().fetchall():
                state = json.loads(row["state"])
                if state.get("creatorId", row["creator"]) != cid or state.get("lifecycle") == "Closed":
                    continue
                self.inquiries.require_editable(conn, row["id"])
                if remove and state.get("draft"):
                    state = self.inquiries.engine.archive_draft(state, profile, self.inquiries.normalize(row), user.name)
                for key in ("approval", "checkpoint", "reviewerLost", "feedback", "waitingFor"):
                    state.pop(key, None)
                if remove:
                    for key in ("draft", "draftAuthor", "draftOwner", "change", "restoreWait"):
                        state.pop(key, None)
                    state.pop("creatorId", None)
                    message = json.loads(row["data"])
                    message["creatorId"] = None
                    conn.execute("UPDATE messages SET creator=NULL,data=? WHERE id=?", (json.dumps(message), row["id"]))
                elif state.get("draft"):
                    state["draftOwner"] = "manager"
                    state["reviewerLost"] = profile["approvalRequired"]
                state["lifecycle"] = "Open"
                state["revision"] = state.get("revision", 0) + 1
                action = "Creator removed" if remove else "Creator unlinked"
                state.setdefault("activity", []).append(dict(actor=user.name, action=f"{action} · {profile['name']}",
                                                              at=now(), scope=cid))
                self.inquiries.put(conn, row["id"], state)
        return Result(message="Creator removed." if remove else "Access revoked.")

    def managers(self, user, uid):
        if not user.personal or user.role != "admin":
            raise HTTPException(403, "Only the personal workspace owner can share an inquiry.")
        self.inquiries.detail(uid, user)
        return [ManagerAccess(id=r["id"], agency=r["agency"], name=r["name"],
                              shared=r["send"] is not None, send=bool(r["send"]))
                for r in self.db.rows("""SELECT a.id,a.name AS agency,u.name,g.send FROM memberships m
                    JOIN workspaces a ON a.id=m.workspace JOIN users u ON u.id=a.owner
                    LEFT JOIN grants g ON g.agency=m.workspace AND g.creator=m.creator AND g.workspace=? AND g.inquiry=?
                    WHERE m.user=?""", user.workspace, uid, user.key)]

    def share(self, user, uid, agency, body):
        if not user.personal or user.role != "admin":
            raise HTTPException(403, "Personal workspace owner required.")
        with self.db.joint() as conn:
            state = self.inquiries.record(conn, uid, user).state
            self.inquiries.require_editable(conn, uid)
            link = conn.execute("SELECT creator FROM memberships WHERE workspace=? AND user=?",
                                (agency, user.key)).fetchone()
            if not link:
                raise HTTPException(403, "Manager unavailable.")
            args = (user.workspace, uid, agency)
            conn.execute("DELETE FROM grants WHERE workspace=? AND inquiry=? AND agency=?", args)
            if body.shared:
                conn.execute("INSERT INTO grants VALUES(?,?,?,?,?)", (*args, link["creator"], body.send))
            state["revision"] = state.get("revision", 0) + 1
            action = ("Shared with sending permission" if body.send else "Shared for drafting") if body.shared else "Sharing revoked"
            state.setdefault("activity", []).append(dict(actor=user.name, at=now(), action=action))
            self.inquiries.put(conn, uid, state)
        return Result(message=action)


@router.post("/creators")
def create(request: Request, body: AddCreator) -> CreatedCreator:
    return request.app.state.services.management.create(request.state.user, body)


@router.post("/creators/{cid}/invite")
def invite(request: Request, cid: str) -> InvitationLink:
    return request.app.state.services.management.invite(request.state.user, cid)


@router.delete("/creators/{cid}/invite")
def cancel(request: Request, cid: str) -> Result:
    return request.app.state.services.management.remove(request.state.user, cid, "cancel")


@router.delete("/creators/{cid}/link")
def unlink(request: Request, cid: str) -> Result:
    return request.app.state.services.management.remove(request.state.user, cid, "unlink")


@router.delete("/creators/{cid}")
def remove(request: Request, cid: str) -> Result:
    return request.app.state.services.management.remove(request.state.user, cid, "remove")


@router.post("/invitations/inspect")
def inspect(request: Request, body: Link) -> Invitation:
    return request.app.state.services.management.invitation(request.state.user, body)


@router.post("/invitations/respond")
def respond(request: Request, body: InvitationDecision) -> Invitation:
    return request.app.state.services.management.invitation(request.state.user, body, True)


@router.get("/messages/{uid}/managers")
def managers(request: Request, uid: str) -> list[ManagerAccess]:
    return request.app.state.services.management.managers(request.state.user, uid)


@router.put("/messages/{uid}/managers/{agency}")
def share(request: Request, uid: str, agency: str, body: Grant) -> Result:
    return request.app.state.services.management.share(request.state.user, uid, agency, body)
