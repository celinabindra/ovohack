"""One-time Google verification, Deal Desk passwords and cookie sessions."""
import base64
import hashlib
import json
import secrets
import time
from urllib.parse import urlencode
from urllib.request import urlopen
from uuid import uuid4

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2.id_token import verify_oauth2_token

from backend.models.identity import (
    Authorization, EmailAddress, Login, Result, Session, SignupChoice, VerifiedSignup, WorkspaceSetup,
)

router = APIRouter(prefix="/api/auth")
COOKIE = "dealdesk_session"
SIGNUP_COOKIE = "dealdesk_signup"
SIGNUP_TTL = 600
LIFETIME = 7 * 86400


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def clean(value):
    if not value.strip() or not value.isprintable():
        raise HTTPException(422, "Enter a valid name.")
    return value.strip()


def google_authorization(client, redirect, state, verifier, **params):
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    query = urlencode(dict(client_id=client, redirect_uri=redirect, state=state, response_type="code",
                           code_challenge=challenge, code_challenge_method="S256", **params))
    return Authorization(url="https://accounts.google.com/o/oauth2/v2/auth?" + query)


class SessionService:
    def __init__(self, database, origin):
        self.db = database
        self.secure = origin.startswith("https://")

    def start(self, conn, request, response, uid):
        token = secrets.token_urlsafe(32)
        conn.execute("DELETE FROM sessions WHERE expires<=? OR digest=?",
                     (time.time(), digest(request.cookies.get(COOKIE, ""))))
        conn.execute("INSERT INTO sessions VALUES(?,?,?)", (digest(token), uid, int(time.time()) + LIFETIME))
        response.set_cookie(COOKIE, token, httponly=True, secure=self.secure, samesite="lax", max_age=LIFETIME)

    def current(self, request):
        sid = digest(request.cookies.get(COOKIE, ""))
        row = self.db.one(
            "SELECT u.id,u.email,u.name FROM users u JOIN sessions s ON s.user=u.id WHERE s.digest=? AND s.expires>?",
            sid, time.time())
        if not row:
            raise HTTPException(401, "Sign in to continue.")
        if request.headers.get("x-account", row["id"]) != row["id"]:
            raise HTTPException(401, "Account changed. Sign in again.")
        request.state.sid = sid
        return row

    def describe(self, user):
        choices = self.db.rows("""
            SELECT id,name,'owner' AS access FROM workspaces WHERE owner=?
            UNION ALL SELECT w.id,w.name,'creator' FROM workspaces w JOIN memberships m ON w.id=m.workspace WHERE m.user=?
            UNION SELECT w.id,w.name,'delegate' FROM workspaces w JOIN grants g ON w.id=g.workspace
            JOIN workspaces a ON a.id=g.agency WHERE a.owner=?
            ORDER BY access DESC,name
        """, user["id"], user["id"], user["id"])
        return Session(userId=user["id"], email=user["email"], name=user["name"],
                       workspaces=[dict(w) for w in choices])

    def logout(self, request, response):
        with self.db.connect() as conn:
            conn.execute("DELETE FROM sessions WHERE digest=?", (digest(request.cookies.get(COOKIE, "")),))
            signup = digest(request.cookies.get(SIGNUP_COOKIE, ""))
            conn.execute("DELETE FROM sign_in_states WHERE digest=?", (signup,))
            conn.execute("DELETE FROM verified_signups WHERE digest=?", (signup,))
        response.delete_cookie(SIGNUP_COOKIE)
        response.delete_cookie(COOKIE)
        return Result(message="Signed out.")


class AuthenticationService:
    def __init__(self, database, sessions, settings):
        self.db = database
        self.sessions = sessions
        self.hash = PasswordHasher()
        self.dummy = self.hash.hash(secrets.token_urlsafe(32))
        self.client = settings.google_client_id
        self.secret = settings.google_client_secret
        self.origin = settings.dealdesk_origin
        self.redirect = self.origin + "/api/gmail/callback"

    def start(self, request, response, kind):
        if not self.client:
            raise HTTPException(503, "Google verification is unavailable. Configure the Google web client.")
        state = "signup." + secrets.token_urlsafe(32)
        verifier = secrets.token_urlsafe(64)
        nonce = secrets.token_urlsafe(32)
        with self.db.connect() as conn:
            stale = (time.time(), digest(request.cookies.get(SIGNUP_COOKIE, "")))
            conn.execute("DELETE FROM sign_in_states WHERE expires<=? OR digest=?", stale)
            conn.execute("DELETE FROM verified_signups WHERE expires<=? OR digest=?", stale)
            conn.execute("INSERT INTO sign_in_states VALUES(?,?,?,?,?)",
                         (digest(state), verifier, nonce, int(time.time()) + SIGNUP_TTL, kind))
        response.set_cookie(SIGNUP_COOKIE, state, httponly=True, secure=self.sessions.secure,
                            samesite="lax", max_age=SIGNUP_TTL)
        return google_authorization(self.client, self.redirect, state, verifier,
                                    scope="openid email profile", prompt="select_account", nonce=nonce)

    def identity(self, code, record):
        data = urlencode(dict(client_id=self.client, client_secret=self.secret.get_secret_value(),
                              grant_type="authorization_code", code=code, redirect_uri=self.redirect,
                              code_verifier=record["verifier"])).encode()
        try:
            with urlopen("https://oauth2.googleapis.com/token", data=data, timeout=15) as response:
                token = json.load(response)["id_token"]
            claims = verify_oauth2_token(token, GoogleRequest(), audience=self.client)
            email = EmailAddress(email=claims["email"]).email
            if (claims.get("nonce") != record["nonce"] or claims.get("email_verified") is not True
                    or not isinstance(claims.get("sub"), str) or not claims["sub"]):
                raise ValueError("Missing or invalid Google identity")
        except (GoogleAuthError, OSError, ValueError, TypeError, KeyError) as exc:
            raise HTTPException(401, "Could not verify your Google account.") from exc
        name = (claims.get("name") or "").strip()
        return claims["sub"], email, name[:100] if name.isprintable() and name else email.split("@")[0][:100]

    def callback(self, request, state, code):
        def failure(reason):
            return RedirectResponse(f"{self.origin}/register?signup={reason}", status_code=303)

        cookie = request.cookies.get(SIGNUP_COOKIE, "")
        if not self.client or not secrets.compare_digest(state.encode(), cookie.encode()):
            return failure("expired")
        with self.db.connect() as conn:
            record = conn.execute("DELETE FROM sign_in_states WHERE digest=? AND expires>? RETURNING *",
                                  (digest(state), time.time())).fetchone()
        if not record:
            return failure("expired")
        if not code:
            return failure("cancelled")
        try:
            subject, email, name = self.identity(code, record)
        except HTTPException:
            return failure("failed")

        # Verification only permits finishing registration. It never opens an existing account.
        token = secrets.token_urlsafe(32)
        with self.db.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            existing = conn.execute("SELECT google_sub,email,password_hash FROM users WHERE google_sub=? OR email=?",
                                    (subject, email)).fetchall()
            for user in existing:
                if user["google_sub"] != subject or user["email"] != email:
                    return failure("conflict")
                if user["password_hash"]:
                    return RedirectResponse(self.origin + "/login?registered=1", status_code=303)
            conn.execute("INSERT INTO verified_signups VALUES(?,?,?,?,?,?)",
                         (digest(token), subject, email, name, record["kind"], int(time.time()) + SIGNUP_TTL))
        response = RedirectResponse(self.origin + "/onboarding", status_code=303)
        response.set_cookie(SIGNUP_COOKIE, token, httponly=True, secure=self.sessions.secure,
                            samesite="lax", max_age=SIGNUP_TTL)
        return response

    def pending(self, request):
        row = self.db.one("SELECT * FROM verified_signups WHERE digest=? AND expires>?",
                          digest(request.cookies.get(SIGNUP_COOKIE, "")), time.time())
        if not row:
            raise HTTPException(401, "Verification expired. Start sign-up again.")
        return row

    def setup(self, request, response, body):
        signup = self.pending(request)
        if body.email != signup["email"] or body.kind != signup["kind"]:
            raise HTTPException(409, "Sign-up changed in another tab. Reload to continue.")
        personal = signup["kind"] == "personal"
        name = clean(body.name)
        title = name if personal else clean(body.workspaceName)
        password = self.hash.hash(body.password)
        with self.db.connect() as conn:
            consumed = conn.execute("DELETE FROM verified_signups WHERE digest=? AND expires>?",
                                    (signup["digest"], time.time()))
            if not consumed.rowcount:
                raise HTTPException(401, "Verification expired. Start sign-up again.")
            subject, email = signup["google_sub"], signup["email"]
            # Existing Google-only accounts can set their first password without replacing a workspace.
            saved = conn.execute("""UPDATE users SET password_hash=?,name=?
                WHERE google_sub=? AND email=? AND password_hash IS NULL RETURNING id""",
                (password, name, subject, email)).fetchone()
            if not saved:
                saved = conn.execute("""INSERT INTO users(id,email,name,google_sub,password_hash) VALUES(?,?,?,?,?)
                    ON CONFLICT DO NOTHING RETURNING id""",
                    (uuid4().hex, email, name, subject, password)).fetchone()
            if not saved:
                raise HTTPException(409, "Account already exists. Log in with your Deal Desk password.")
            uid = saved["id"]
            if not conn.execute("SELECT 1 FROM workspaces WHERE owner=?", (uid,)).fetchone():
                wid = uuid4().hex
                profile = uuid4().hex if personal else None
                conn.execute("INSERT INTO workspaces VALUES(?,?,?,?,?)", (wid, uid, title, personal, profile))
                self.db.provision(conn, wid, profile, name, email)
            self.sessions.start(conn, request, response, uid)
        response.delete_cookie(SIGNUP_COOKIE)
        return Result(message="Account ready.")

    def login(self, request, response, body):
        key = "login:" + body.email
        if not self.db.throttle(key, 15, 300):
            raise HTTPException(429, "Too many attempts. Try again in five minutes.")
        user = self.db.one("SELECT id,password_hash FROM users WHERE email=?", body.email)
        stored = user["password_hash"] if user else None
        try:
            self.hash.verify(stored or self.dummy, body.password)
        except VerifyMismatchError as exc:
            raise HTTPException(401, "Incorrect email or password.") from exc
        if not stored:
            raise HTTPException(401, "Incorrect email or password.")
        with self.db.connect() as conn:
            conn.execute("DELETE FROM attempts WHERE key=?", (key,))
            self.sessions.start(conn, request, response, user["id"])
        return Result(message="Signed in.")


@router.post("/google")
def google(request: Request, response: Response, body: SignupChoice) -> Authorization:
    return request.app.state.services.auth.start(request, response, body.kind)


@router.get("/signup")
def signup(request: Request) -> VerifiedSignup:
    row = request.app.state.services.auth.pending(request)
    return VerifiedSignup(email=row["email"], name=row["name"], kind=row["kind"])


@router.post("/workspace")
def setup(request: Request, response: Response, body: WorkspaceSetup) -> Result:
    return request.app.state.services.auth.setup(request, response, body)


@router.post("/login")
def login(request: Request, response: Response, body: Login) -> Result:
    return request.app.state.services.auth.login(request, response, body)


@router.post("/logout")
def logout(request: Request, response: Response) -> Result:
    return request.app.state.services.sessions.logout(request, response)


@router.get("/me")
def me(request: Request) -> Session:
    sessions = request.app.state.services.sessions
    return sessions.describe(sessions.current(request))
