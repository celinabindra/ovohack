from contextlib import asynccontextmanager
from datetime import UTC, datetime

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

from backend import ai, db, gmail, team
from backend import workflow as wf
from backend.configuration import router as configuration
from backend.delivery import router as delivery
from backend.models import Approval, EditPatch, EmailIn, NewEmail, ScamCheckResult
from backend.scam_rules import check_email


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init_db()
    yield


app = FastAPI(title="ovohack", lifespan=lifespan)


app.include_router(configuration)
app.include_router(delivery)


@app.middleware("http")
async def membership(request: Request, call_next):
    if request.url.path in ("/api/health", "/api/scam-check"):
        return await call_next(request)
    try:
        user = wf.authenticate(request)
    except HTTPException as exc:
        return JSONResponse({"detail": exc.detail}, status_code=exc.status_code)
    token = db.workspace_id.set(user.workspace)
    try:
        request.state.user = user
        db.init_db()
        with db.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            wf.pin(conn)
            wf.reconcile_reviewers(conn, user)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response
    finally:
        db.workspace_id.reset(token)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/workspace")
def workspace(request: Request, creatorId: str | None = None) -> dict:
    return wf.workspace(request.state.user, creatorId)


@app.get("/api/team")
def get_team(request: Request) -> dict:
    """The talent manager and the demo creators, with who is managed."""
    roster = team.roster()
    roster["creators"] = [
        c for c in roster["creators"] if request.state.user.permits(c["id"])
    ]
    return roster


@app.get("/api/creators")
def creators(request: Request) -> list[dict]:
    return workspace(request)["profiles"]


@app.get("/api/messages")
def messages(request: Request, creatorId: str | None = None) -> list[dict]:
    return workspace(request, creatorId)["messages"]


@app.get("/api/messages/{message_id}")
def message(request: Request, message_id: str) -> dict:
    with db.connect() as conn:
        m, state, _, _ = wf.record(conn, message_id, request.state.user)
        return {**m, "edit": wf.filtered(state, request.state.user)}


@app.patch("/api/messages/{message_id}/edit")
def save_edit(request: Request, message_id: str, patch: EditPatch) -> dict:
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        return wf.transition(
            conn, message_id, patch.model_dump(exclude_none=True), request.state.user
        )


@app.post("/api/messages/{message_id}/approve")
def approve(request: Request, message_id: str, approval: Approval) -> dict:
    return save_edit(
        request, message_id, EditPatch(**approval.model_dump(), action="approve")
    )


@app.post("/api/scam-check")
def scam_check(email: EmailIn) -> ScamCheckResult:
    result = check_email(email.address, email.subject, email.message)
    return ScamCheckResult(risk=result.risk, score=result.score, reasons=result.reasons)


def _require_local_mailbox(request: Request):
    # The demo token file is shared by the server, unlike per-workspace bindings.
    if wf.accounts() or request.state.user.workspace != "local":
        raise HTTPException(403, "Demo mailbox available only in local mode")


@app.get("/api/gmail/status")
def gmail_status(request: Request) -> dict:
    """Whether a Gmail account is connected, and which one."""
    _require_local_mailbox(request)
    return gmail.status()


@app.post("/api/gmail/sync")
def gmail_sync(request: Request, max_results: int = 20, analyze: bool = True, refresh: bool = False) -> dict:
    """Pull recent emails from the connected Gmail account into the inbox, then analyze the new ones.

    refresh=true re-imports and re-analyzes emails that were already synced.
    """
    _require_local_mailbox(request)
    try:
        result = gmail.sync(max_results=max_results, refresh=refresh)
    except gmail.GmailNotConnected as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    if analyze:
        sources = [ai.analyze_and_save(message_id)["aiSource"] for message_id in result["ids"]]
        result["analyzed"] = len(sources)
        result["usedAI"] = sources.count("ai")
    return result


@app.get("/api/ai/status")
def ai_status() -> dict:
    """Which model is used and whether the Adaption API key is set."""
    return ai.status()


@app.post("/api/messages/{message_id}/analyze")
def analyze(request: Request, message_id: str) -> dict:
    """Run the AI on one email: deal details, scam risk and a draft reply. Saves the result."""
    user = request.state.user
    with db.connect() as conn:
        wf.record(conn, message_id, user)
        if not user.is_handler():
            raise HTTPException(403, "Handler access required")
        wf.require_editable(conn, message_id)
    ai.analyze_and_save(message_id)
    with db.connect() as conn:
        return wf.record(conn, message_id, user)[0]


@app.post("/api/emails")
def add_email(request: Request, email: NewEmail) -> dict:
    """Add a pasted email to the inbox and analyze it."""
    now = datetime.now(UTC)
    record = {
        "id": f"manual-{now.strftime('%Y%m%d%H%M%S%f')}",
        "source": "manual",
        "brand": email.sender or email.address.split("@")[-1].split(".")[0].title() or "Unknown brand",
        "sender": email.sender or email.address.split("@")[0],
        "address": email.address.lower(),
        "subject": email.subject or "(no subject)",
        "message": email.message,
        "to": email.to,
        "creatorId": email.creatorId,
        "received": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "unread": True,
        "greeting": "Hi,",
        "signature": f"Best,\n{email.sender or 'The team'}",
    }
    if not email.creatorId:
        creator = team.assign(email.to, email.subject, email.message)
        record["creatorId"] = creator["id"] if creator else None
    user = request.state.user
    if not user.is_handler() or not user.permits(record["creatorId"]):
        raise HTTPException(403, "Handler access required for this creator")
    db.upsert_creators(team.CREATORS)
    db.upsert_messages([record])
    return ai.analyze_and_save(record["id"])
