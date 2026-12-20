"""Cookie sessions, single-use email verification and credential recovery."""
import hashlib
import secrets
import smtplib
import ssl
import time
from email.message import EmailMessage
from uuid import uuid4

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, HTTPException, Request, Response

from backend.identity_db import IdentityDatabase
from backend.models.identity import EmailAddress, Login, Registration, Reset, Result, Session

router = APIRouter(prefix="/api/auth")
COOKIE = "dealdesk_session"
LIFETIME = 7 * 86400


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def clean(value):
    if not value.strip() or not value.isprintable():
        raise HTTPException(422, "Enter a valid name.")
    return value.strip()


class TransactionalMail:
    def __init__(self, settings):
        self.settings = settings
        self.origin = settings.dealdesk_origin

    def send(self, email, subject, purpose, token):
        host = self.settings.smtp_host
        sender = self.settings.smtp_from
        if not host or not sender:
            raise HTTPException(503, "Configure the application's SMTP sender first.")
        mail = EmailMessage()
        mail["From"], mail["To"], mail["Subject"] = sender, email, subject
        mail.set_content(
            f"{subject}\n\n{self.origin}/inbox#{purpose}={token}\n\n"
            "Open this single-use link in your browser. If you did not expect this email, ignore it."
        )
        port = self.settings.smtp_port
        context = ssl.create_default_context()
        try:
            with (smtplib.SMTP_SSL(host, port, timeout=15, context=context) if port == 465
                  else smtplib.SMTP(host, port, timeout=15)) as smtp:
                if port != 465:
                    smtp.starttls(context=context)
                if self.settings.smtp_user:
                    smtp.login(self.settings.smtp_user, self.settings.smtp_password.get_secret_value())
                smtp.send_message(mail)
        except (OSError, smtplib.SMTPException) as exc:
            raise HTTPException(503, "Could not deliver the email. Check SMTP and retry.") from exc


class SessionService:
    def __init__(self, database, mail):
        self.db = database
        self.secure = mail.origin.startswith("https://")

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
        response.delete_cookie(COOKIE)
        return Result(message="Signed out.")


class AuthenticationService:
    def __init__(self, database: IdentityDatabase, sessions: SessionService, mail: TransactionalMail):
        self.db = database
        self.sessions = sessions
        self.mail = mail
        self.hash = PasswordHasher()
        self.dummy = self.hash.hash(secrets.token_urlsafe())

    def challenge(self, email, purpose):
        result = Result(message="If this address is eligible, check your email for a link. It expires in 30 minutes.")
        if not self.db.throttle("link:" + email, 5, 900):
            return result
        exists = self.db.one("SELECT id FROM users WHERE email=?", email)
        if bool(exists) != (purpose == "reset"):
            return result
        token = secrets.token_urlsafe(32)
        with self.db.connect() as conn:
            conn.execute("INSERT OR REPLACE INTO challenges VALUES(?,?,?,?)",
                         (digest(token), email, purpose, int(time.time()) + 1800))
        title = "Reset your Deal Desk password" if exists else "Verify your email and finish joining Deal Desk"
        self.mail.send(email, title, purpose, token)
        return result

    def consume(self, conn, token, purpose):
        row = conn.execute("DELETE FROM challenges WHERE digest=? AND purpose=? AND expires>? RETURNING email",
                           (digest(token), purpose, time.time())).fetchone()
        if not row:
            raise HTTPException(400, "Invalid or expired link. Request a new one.")
        return row["email"]

    def register(self, body, request, response):
        personal = body.kind == "personal"
        name = clean(body.name)
        title = name if personal else clean(body.workspaceName)
        uid = uuid4().hex
        password = self.hash.hash(body.password)
        with self.db.connect() as conn:
            email = self.consume(conn, body.token, "verify")
            conn.execute("INSERT INTO users VALUES(?,?,?,?)", (uid, email, name, password))
            wid = uuid4().hex
            profile = uuid4().hex if personal else None
            conn.execute("INSERT INTO workspaces VALUES(?,?,?,?,?)", (wid, uid, title, personal, profile))
            self.db.provision(conn, wid, profile, name, email)
            self.sessions.start(conn, request, response, uid)
        return Result(message="Account created.")

    def login(self, body, request, response):
        if not self.db.throttle("login:" + body.email, 15, 300):
            raise HTTPException(429, "Too many attempts. Try again in five minutes.")
        user = self.db.one("SELECT * FROM users WHERE email=?", body.email)
        try:
            self.hash.verify(user["password_hash"] if user else self.dummy, body.password)
        except VerifyMismatchError as exc:
            raise HTTPException(401, "Incorrect email or password.") from exc
        with self.db.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            if not user or not conn.execute("SELECT 1 FROM users WHERE id=? AND password_hash=?",
                                             (user["id"], user["password_hash"])).fetchone():
                raise HTTPException(401, "Sign in again.")
            self.sessions.start(conn, request, response, user["id"])
        return Result(message="Signed in.")

    def reset(self, body):
        password = self.hash.hash(body.password)
        with self.db.connect() as conn:
            email = self.consume(conn, body.token, "reset")
            uid = conn.execute("UPDATE users SET password_hash=? WHERE email=? RETURNING id",
                               (password, email)).fetchone()[0]
            conn.execute("DELETE FROM sessions WHERE user=?", (uid,))
        return Result(message="Password changed. Sign in again.")


@router.post("/register")
def register(request: Request, body: EmailAddress) -> Result:
    return request.app.state.services.auth.challenge(body.email, "verify")


@router.post("/verify")
def verify(request: Request, response: Response, body: Registration) -> Result:
    return request.app.state.services.auth.register(body, request, response)


@router.post("/login")
def login(request: Request, response: Response, body: Login) -> Result:
    return request.app.state.services.auth.login(body, request, response)


@router.post("/recover")
def recover(request: Request, body: EmailAddress) -> Result:
    return request.app.state.services.auth.challenge(body.email, "reset")


@router.post("/reset")
def reset(request: Request, body: Reset) -> Result:
    return request.app.state.services.auth.reset(body)


@router.post("/logout")
def logout(request: Request, response: Response) -> Result:
    return request.app.state.services.sessions.logout(request, response)


@router.get("/me")
def me(request: Request) -> Session:
    sessions = request.app.state.services.sessions
    return sessions.describe(sessions.current(request))
