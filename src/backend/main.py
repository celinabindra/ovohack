from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

from backend import db
from backend import workflow as wf
from backend.configuration import router as configuration
from backend.delivery import router as delivery
from backend.models import Approval, EditPatch, EmailIn, ScamCheckResult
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
def workspace(request: Request) -> dict:
    return wf.workspace(request.state.user)


@app.get("/api/creators")
def creators(request: Request) -> list[dict]:
    return workspace(request)["profiles"]


@app.get("/api/messages")
def messages(request: Request) -> list[dict]:
    return workspace(request)["messages"]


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
