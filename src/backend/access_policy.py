"""Resolve permissions from current membership on every request."""
from fastapi import HTTPException

from .models.account import Account


class AccessPolicy:
    def __init__(self, identities, sessions):
        self.db = identities
        self.sessions = sessions

    def authenticate(self, request):
        identity = self.sessions.current(request)
        return self.resolve(identity, request.headers.get("x-workspace"))

    def resolve(self, identity, selected):
        uid = identity["id"]
        if not selected:
            owned = self.db.one("SELECT id FROM workspaces WHERE owner=?", uid)
            if not owned:
                raise HTTPException(403, "Finish setting up your workspace first.")
            selected = owned["id"]
        ws = self.db.one("""SELECT w.*, u.name AS handler, m.creator AS linked
            FROM workspaces w JOIN users u ON u.id=w.owner
            LEFT JOIN memberships m ON m.workspace=w.id AND m.user=? WHERE w.id=?""", uid, selected)
        if not ws:
            raise HTTPException(403, "Workspace unavailable.")
        user = dict(userId=uid, email=identity["email"], name=identity["name"], workspace=selected,
                    workspaceName=ws["name"], ownerName=ws["handler"], personal=bool(ws["personal"]))
        if uid == ws["owner"]:
            return Account(**user, role="admin", handler=True, creatorId=ws["profile"])
        if ws["linked"]:
            return Account(**user, role="creator", creatorId=ws["linked"])
        grants = self.db.rows("""SELECT g.inquiry,g.send FROM grants g JOIN workspaces a ON a.id=g.agency
            JOIN memberships m ON m.workspace=a.id AND m.creator=g.creator
            WHERE g.workspace=? AND a.owner=? AND m.user=?""", selected, uid, ws["owner"])
        if not grants or not ws["personal"]:
            raise HTTPException(403, "Workspace access ended.")
        return Account(**user, role="manager", handler=True, delegated=True, creatorIds=[ws["profile"]],
                       grants={g["inquiry"]: bool(g["send"]) for g in grants})

    def is_handler(self, user: Account):
        return user.handler

    def permits(self, user: Account, creator_id: str | None):
        if user.role == "creator":
            return bool(creator_id and creator_id == user.creatorId)
        return user.handler and (user.creatorIds is None or creator_id in user.creatorIds)

    def can_view(self, user, cid, inquiry):
        return self.permits(user, cid) and (not user.delegated or inquiry in user.grants)

    def require_admin(self, user: Account):
        if user.role != "admin":
            raise HTTPException(403, "Workspace owner required.")

    def reviewers(self, user):
        return [r["creator"] for r in self.db.rows(
            "SELECT creator FROM memberships WHERE workspace=?", user.workspace)]

    def status(self, user):
        return dict(self.db.rows("""SELECT creator,'Invited' FROM invitations
            WHERE workspace=? AND expires>unixepoch() UNION ALL
            SELECT creator,'Linked' FROM memberships WHERE workspace=?""", user.workspace, user.workspace))
