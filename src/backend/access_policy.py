"""Workspace authentication, roles and creator access."""

import hashlib
import json
import os

from fastapi import HTTPException

from backend.models.account import Account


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
