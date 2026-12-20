"""A mailbox belongs to a workspace. Only its owner can authorize or import mail."""
import json
import secrets
import sqlite3
import time
from importlib.util import find_spec
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import urlopen

from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import RedirectResponse

from backend.config import AdaptionSettings
from backend.gmail import api
from backend.models.identity import Authorization, Intake, MailboxInfo, Result
from .auth_service import digest, google_authorization

router = APIRouter(prefix="/api/gmail")
SCOPES = {"https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.send"}


class MailboxService:
    def __init__(self, access, settings):
        self.access = access
        self.db = access.db
        self.origin = settings.dealdesk_origin
        self.client = settings.google_client_id
        self.secret = settings.google_client_secret.get_secret_value() if settings.google_client_secret else None
        key = settings.dealdesk_mail_key.get_secret_value() if settings.dealdesk_mail_key else None
        self.cipher = Fernet(key) if key else None
        self.configured = bool(self.client and self.secret and self.cipher)
        self.redirect = self.origin + "/api/gmail/callback"
        self.access_tokens = {}

    def require_config(self):
        if not self.configured:
            raise HTTPException(503, "Configure Google OAuth and a mailbox encryption key first.")

    def connect(self, request):
        user = request.state.user
        self.access.require_admin(user)
        self.require_config()
        state = secrets.token_urlsafe(32)
        verifier = secrets.token_urlsafe(64)
        with self.db.connect() as conn:
            conn.execute("DELETE FROM oauth_states WHERE expires<=? OR workspace=?", (time.time(), user.workspace))
            conn.execute("INSERT INTO oauth_states VALUES(?,?,?,?,?)",
                         (digest(state), user.workspace, request.state.sid, verifier, int(time.time()) + 600))
        return google_authorization(self.client, self.redirect, state, verifier, scope=" ".join(sorted(SCOPES)),
                                    access_type="offline", prompt="consent select_account")

    def token(self, **params):
        self.require_config()
        data = urlencode(dict(client_id=self.client, client_secret=self.secret, **params)).encode()
        try:
            with urlopen("https://oauth2.googleapis.com/token", data=data, timeout=15) as response:
                result = json.load(response)
        except HTTPError as exc:
            if exc.code == 400:
                try:
                    error = json.load(exc)
                except (ValueError, OSError):
                    error = {}
                if isinstance(error, dict) and error.get("error") == "invalid_grant":
                    raise HTTPException(409, "Gmail authorization expired or was revoked. Reconnect Gmail.") from exc
            raise HTTPException(502, "Unable to authorize Gmail. Try again later.") from exc
        except (OSError, ValueError) as exc:
            raise HTTPException(502, "Unable to authorize Gmail. Reconnect or try again.") from exc
        scopes = result.get("scope")
        if (not result.get("access_token") or (scopes is None and params["grant_type"] == "authorization_code")
                or (scopes is not None and not SCOPES.issubset(scopes.split()))):
            raise HTTPException(409, "Reconnect and allow Gmail read and send access.")
        return result

    def callback(self, request, state, code):
        owner = self.access.sessions.current(request)
        with self.db.connect() as conn:
            record = conn.execute("""DELETE FROM oauth_states WHERE digest=? AND session=? AND expires>?
                AND workspace IN (SELECT id FROM workspaces WHERE owner=?) RETURNING *""",
                (digest(state), request.state.sid, time.time(), owner["id"])).fetchone()
        if not record or not code:
            raise HTTPException(400, "Connection cancelled or expired. Start again in Settings.")
        tokens = self.token(grant_type="authorization_code", code=code,
                            redirect_uri=self.redirect, code_verifier=record["verifier"])
        email = api({"token": tokens["access_token"]}, "profile")["emailAddress"].casefold()
        if not tokens.get("refresh_token"):
            raise HTTPException(409, "Reconnect and grant offline access.")
        secret = self.cipher.encrypt(tokens["refresh_token"].encode())
        with self.db.connect() as conn:
            try:
                saved = conn.execute("""INSERT INTO mailboxes(workspace,address,secret,label) VALUES(?,?,?,'INBOX')
                    ON CONFLICT(workspace) DO UPDATE SET secret=excluded.secret,sync_error='',
                        sync_token=NULL,sync_until=0,next_sync=0,next_active=0 WHERE address=excluded.address""",
                    (record["workspace"], email, secret))
            except sqlite3.IntegrityError as exc:
                raise HTTPException(409, "Mailbox already connected to another workspace.") from exc
            if not saved.rowcount:
                raise HTTPException(409, "Disconnect the existing mailbox first.")
        self.cache_token(record["workspace"], secret, tokens)
        return RedirectResponse(self.origin + "/inbox#mailbox", status_code=303)

    def binding(self, workspace):
        return self.db.one("SELECT * FROM mailboxes WHERE workspace=?", workspace)

    def decrypt(self, binding):
        self.require_config()
        try:
            return self.cipher.decrypt(binding["secret"]).decode()
        except InvalidToken as exc:
            raise HTTPException(409, "Reconnect this mailbox with the current encryption key.") from exc

    def cache_token(self, workspace, secret, token):
        lifetime = int(token.get("expires_in", 0)) - 60
        if lifetime > 0:
            self.access_tokens[workspace] = (secret, time.monotonic() + lifetime, token["access_token"])
        else:
            self.access_tokens.pop(workspace, None)

    def config(self, workspace, message=None):
        binding = self.binding(workspace)
        if not binding or (message and binding["address"] != message.get("mailbox")):
            raise HTTPException(409, "Connect the original Gmail mailbox in Settings.")
        cached = self.access_tokens.get(workspace)
        if cached and cached[0] == binding["secret"] and cached[1] > time.monotonic() and not binding["sync_error"]:
            access_token = cached[2]
        else:
            token = self.token(grant_type="refresh_token", refresh_token=self.decrypt(binding))
            self.cache_token(workspace, binding["secret"], token)
            access_token = token["access_token"]
        config = dict(token=access_token, mailbox=binding["address"])
        if message:
            config.update(thread=message["threadId"], original=message["original"])
        return config

    def status(self, user, *, local=False):
        self.access.require_admin(user)
        row = self.binding(user.workspace)
        result = MailboxInfo(connected=bool(row), configured=self.configured)
        if row:
            result.email, result.label, result.lastSync = row["address"], row["label"], row["synced"] or ""
            result.mailRevision, result.aiSort = row["mail_revision"], bool(row["ai_sort"])
            result.syncing = row["sync_until"] > time.time()
            result.syncError = row["sync_error"]
            if local:
                return result
            result.aiAvailable = bool(AdaptionSettings().adaption_api_key and find_spec("adaption"))
            try:
                labels = api(self.config(user.workspace), "labels")["labels"]
                result.labels = {label["id"]: label["name"] for label in labels
                                 if label["type"] == "user" or label["id"] == "INBOX"}
            except HTTPException as exc:
                result.error = exc.detail
        return result

    def intake(self, user, body):
        status = self.status(user)
        if body.label != status.label and body.label not in status.labels:
            raise HTTPException(422, "Choose a Gmail label or Inbox.")
        if body.aiSort and (body.label != "INBOX" or not status.aiAvailable):
            raise HTTPException(422, "AI sorting requires Entire inbox and a configured Adaption server.")
        with self.db.connect() as conn:
            saved = conn.execute("""UPDATE mailboxes SET label=?,ai_sort=?,
                cursor=CASE WHEN label=? THEN cursor END, synced=CASE WHEN label=? THEN synced END,
                next_sync=0,next_active=0,sync_error='',sync_until=0,sync_token=NULL WHERE workspace=? AND address=?""",
                (body.label, body.aiSort, body.label, body.label, user.workspace, status.email))
            if not saved.rowcount:
                raise HTTPException(409, "Mailbox changed. Refresh Settings.")
        return Result(message="Gmail settings saved.")

    def disconnect(self, user):
        self.access.require_admin(user)
        with self.db.connect() as conn:
            conn.execute("DELETE FROM oauth_states WHERE workspace=?", (user.workspace,))
            row = conn.execute("DELETE FROM mailboxes WHERE workspace=? RETURNING secret", (user.workspace,)).fetchone()
        if row:
            self.access_tokens.pop(user.workspace, None)
            try:
                data = urlencode({"token": self.decrypt(row)}).encode()
                with urlopen("https://oauth2.googleapis.com/revoke", data=data, timeout=15):
                    pass
            except (HTTPException, OSError):
                return Result(message="Disconnected locally. Revoke Deal Desk in your Google account too.")
        return Result(message="Disconnected. Saved inquiries remain available.")


@router.get("/status")
def status(request: Request) -> MailboxInfo:
    return request.app.state.services.connections.status(request.state.user)


@router.get("/progress")
def progress(request: Request) -> MailboxInfo:
    return request.app.state.services.connections.status(request.state.user, local=True)


@router.post("/heartbeat")
def heartbeat(request: Request) -> MailboxInfo:
    services = request.app.state.services
    user = request.state.user
    services.access.require_admin(user)
    try:
        services.mail.sync(user, active=True)
    except HTTPException:
        # The lease records the error, including reconnect instructions, for every tab.
        if not services.connections.binding(user.workspace):
            raise
    return services.connections.status(user, local=True)


@router.post("/connect")
def connect(request: Request) -> Authorization:
    return request.app.state.services.connections.connect(request)


@router.get("/callback")
def callback(request: Request, state: str, code: str = "") -> RedirectResponse:
    # Reuse the registered redirect. Each flow consumes its own browser-bound state.
    if state.startswith("signup."):
        response = request.app.state.services.auth.callback(request, state, code)
        response.headers["Referrer-Policy"] = "no-referrer"
        return response
    connections = request.app.state.services.connections
    try:
        response = connections.callback(request, state, code)
    except HTTPException as exc:
        if "text/html" not in request.headers.get("accept", ""):
            raise
        reason = "cancelled" if not code and exc.status_code == 400 else "failed"
        response = RedirectResponse(f"{connections.origin}/inbox?gmail={reason}#mailbox", status_code=303)
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


@router.put("/intake")
def intake(request: Request, body: Intake) -> Result:
    return request.app.state.services.connections.intake(request.state.user, body)


@router.post("/sync")
def sync(request: Request) -> Result:
    return request.app.state.services.mail.sync(request.state.user)


@router.delete("/disconnect")
def disconnect(request: Request) -> Result:
    return request.app.state.services.connections.disconnect(request.state.user)
