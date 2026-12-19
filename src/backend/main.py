from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException

from backend import db, gmail
from backend.models import Approval, EditPatch, EmailIn, ScamCheckResult
from backend.scam_rules import check_email


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init_db()
    yield


app = FastAPI(title="ovohack", lifespan=lifespan)


def _require_message(message_id: str) -> dict:
    message = db.get_message(message_id)
    if message is None:
        raise HTTPException(status_code=404, detail="Message not found")
    return message


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/workspace")
def workspace() -> dict:
    """Everything the inbox needs in one call: creators, messages and saved edits."""
    return {"profiles": db.list_creators(), "messages": db.list_messages(), "edits": db.get_edits()}


@app.get("/api/creators")
def creators() -> list[dict]:
    return db.list_creators()


@app.get("/api/messages")
def messages() -> list[dict]:
    return db.list_messages()


@app.get("/api/messages/{message_id}")
def message(message_id: str) -> dict:
    return {**_require_message(message_id), "edit": db.get_edits().get(message_id, {})}


@app.patch("/api/messages/{message_id}/edit")
def save_edit(message_id: str, patch: EditPatch) -> dict:
    _require_message(message_id)
    return db.save_edit(message_id, patch.model_dump(exclude_none=True))


@app.post("/api/messages/{message_id}/approve")
def approve(message_id: str, approval: Approval) -> dict:
    """Save the exact reviewed reply. Nothing is sent."""
    _require_message(message_id)
    return db.save_edit(message_id, {"status": "Approved", "draft": approval.reply})


@app.post("/api/scam-check")
def scam_check(email: EmailIn) -> ScamCheckResult:
    result = check_email(email.address, email.subject, email.message)
    return ScamCheckResult(risk=result.risk, score=result.score, reasons=result.reasons)


@app.get("/api/gmail/status")
def gmail_status() -> dict:
    """Whether a Gmail account is connected, and which one."""
    return gmail.status()


@app.post("/api/gmail/sync")
def gmail_sync(max_results: int = 20) -> dict:
    """Pull recent emails from the connected Gmail account into the inbox."""
    try:
        return gmail.sync(max_results=max_results)
    except gmail.GmailNotConnected as error:
        raise HTTPException(status_code=409, detail=str(error)) from error