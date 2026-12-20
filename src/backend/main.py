from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException

from datetime import datetime, timezone

from backend import ai, db, gmail, team
from backend.models import Approval, EditPatch, EmailIn, NewEmail, ScamCheckResult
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


def _for_creator(items: list[dict], creator_id: str | None, key: str = "creatorId") -> list[dict]:
    return items if not creator_id else [item for item in items if item.get(key) == creator_id]


@app.get("/api/workspace")
def workspace(creatorId: str | None = None) -> dict:  # noqa: N803 - matches the frontend field name
    """Everything the inbox needs in one call: creators, messages and saved edits.

    The talent manager calls it with no creatorId and sees everyone. A creator
    passes their own creatorId and sees only their profile and emails.
    """
    messages = _for_creator(db.list_messages(), creatorId)
    ids = {m["id"] for m in messages}
    return {
        "profiles": _for_creator(db.list_creators(), creatorId, key="id"),
        "messages": messages,
        "edits": {k: v for k, v in db.get_edits().items() if k in ids},
    }


@app.get("/api/team")
def get_team() -> dict:
    """The talent manager and the demo creators, with who is managed."""
    return team.roster()


@app.get("/api/creators")
def creators() -> list[dict]:
    return db.list_creators()


@app.get("/api/messages")
def messages(creatorId: str | None = None) -> list[dict]:  # noqa: N803
    """All messages, or only one creator's when creatorId is given."""
    return _for_creator(db.list_messages(), creatorId)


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
def gmail_sync(max_results: int = 20, analyze: bool = True, refresh: bool = False) -> dict:
    """Pull recent emails from the connected Gmail account into the inbox, then analyze the new ones.

    refresh=true re-imports and re-analyzes emails that were already synced.
    """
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
def analyze(message_id: str) -> dict:
    """Run the AI on one email: deal details, scam risk and a draft reply. Saves the result."""
    updated = ai.analyze_and_save(message_id)
    if updated is None:
        raise HTTPException(status_code=404, detail="Message not found")
    return updated


@app.post("/api/emails")
def add_email(email: NewEmail) -> dict:
    """Add a pasted email to the inbox and analyze it."""
    now = datetime.now(timezone.utc)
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
    db.upsert_creators(team.CREATORS)
    db.upsert_messages([record])
    return ai.analyze_and_save(record["id"])