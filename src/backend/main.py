from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict

from backend import db
from backend.loader import ensure_seeded
from backend.scam_rules import check_email


@asynccontextmanager
async def lifespan(_: FastAPI):
    ensure_seeded()
    yield


app = FastAPI(title="ovohack", lifespan=lifespan)


class EditPatch(BaseModel):
    """Fields the inbox saves for a message. Any subset can be sent."""

    model_config = ConfigDict(extra="allow")

    draft: str | None = None
    status: str | None = None
    star: bool | None = None
    read: bool | None = None
    archived: bool | None = None
    strategy: str | None = None
    tone: str | None = None


class Approval(BaseModel):
    reply: str


class EmailIn(BaseModel):
    address: str
    subject: str = ""
    message: str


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
def scam_check(email: EmailIn) -> dict:
    result = check_email(email.address, email.subject, email.message)
    return {"risk": result.risk, "score": result.score, "reasons": result.reasons}
