from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

from backend import db
from backend import models as schema
from backend.scam_rules import check_email
from backend.services.configuration_service import router as configuration
from backend.services.delivery_service import router as delivery
from backend.services.graph import Services


@asynccontextmanager
async def lifespan(app: FastAPI):
    services = Services(db.Database())
    services.database.init_db()
    app.state.services = services
    yield


app = FastAPI(title="ovohack", lifespan=lifespan, separate_input_output_schemas=False)


app.include_router(configuration)
app.include_router(delivery)


@app.middleware("http")
async def membership(request: Request, call_next):
    if request.url.path in ("/api/health", "/api/scam-check"):
        return await call_next(request)
    try:
        services = request.app.state.services
        user = services.access.authenticate(request)
    except HTTPException as exc:
        return JSONResponse({"detail": exc.detail}, status_code=exc.status_code)
    token = db.workspace_id.set(user.workspace)
    try:
        request.state.user = user
        services.inquiries.initialize(user)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response
    finally:
        db.workspace_id.reset(token)


@app.get("/api/health", response_model=schema.Health, response_model_exclude_unset=True)
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/workspace", response_model=schema.Workspace, response_model_exclude_unset=True)
def workspace(request: Request, creatorId: str | None = None) -> dict:
    return request.app.state.services.inquiries.workspace(request.state.user, creatorId)


@app.get("/api/team", response_model=schema.Team, response_model_exclude_unset=True)
def get_team(request: Request) -> dict:
    page = workspace(request)
    manager = page.get("handler")
    return {
        "manager": {"name": manager, "role": "Talent manager"} if manager else None,
        "creators": page["profiles"],
    }


@app.get("/api/creators", response_model=list[schema.Creator], response_model_exclude_unset=True)
def creators(request: Request) -> list[dict]:
    return workspace(request)["profiles"]


@app.get("/api/messages", response_model=list[schema.Message], response_model_exclude_unset=True)
def messages(request: Request, creatorId: str | None = None) -> list[dict]:
    return workspace(request, creatorId)["messages"]


@app.get("/api/messages/{message_id}", response_model=schema.MessageDetail, response_model_exclude_unset=True)
def message(request: Request, message_id: str) -> dict:
    return request.app.state.services.inquiries.detail(message_id, request.state.user)


@app.patch("/api/messages/{message_id}/edit", response_model=schema.Receipt, response_model_exclude_unset=True)
def save_edit(request: Request, message_id: str, patch: schema.EditPatch) -> dict:
    return request.app.state.services.inquiries.edit(
        message_id, patch.model_dump(exclude_none=True), request.state.user
    )


@app.post("/api/messages/{message_id}/approve", response_model=schema.Receipt, response_model_exclude_unset=True)
def approve(request: Request, message_id: str, approval: schema.Approval) -> dict:
    return save_edit(
        request, message_id, schema.EditPatch(**approval.model_dump(), action="approve")
    )


@app.post("/api/scam-check")
def scam_check(email: schema.EmailIn) -> schema.ScamCheckResult:
    return check_email(email.address, email.subject, email.message)


@app.get("/api/gmail/status", response_model=schema.GmailStatus, response_model_exclude_unset=True)
def gmail_status(request: Request) -> dict:
    """Whether a Gmail account is connected, and which one."""
    return request.app.state.services.mail.gmail_status(request.state.user)


@app.post("/api/gmail/sync", response_model=schema.GmailSync, response_model_exclude_unset=True)
def gmail_sync(request: Request, max_results: int = 20, analyze: bool = True, refresh: bool = False) -> dict:
    """Pull recent emails from the connected Gmail account into the inbox, then analyze the new ones.

    refresh=true re-imports and re-analyzes emails that were already synced.
    """
    return request.app.state.services.mail.gmail_sync(request.state.user, max_results, analyze, refresh)


@app.get("/api/ai/status", response_model=schema.AiStatus, response_model_exclude_unset=True)
def ai_status(request: Request) -> dict:
    """Which model is used and whether the Adaption API key is set."""
    return request.app.state.services.analysis.status()


@app.post("/api/messages/{message_id}/analyze", response_model=schema.Message, response_model_exclude_unset=True)
def analyze(request: Request, message_id: str) -> dict:
    """Run the AI on one email: deal details, scam risk and a draft reply. Saves the result."""
    return request.app.state.services.mail.analyze(request.state.user, message_id)


@app.post("/api/emails", response_model=schema.Message, response_model_exclude_unset=True)
def add_email(request: Request, email: schema.NewEmail) -> dict:
    """Add a pasted email to the inbox and analyze it."""
    return request.app.state.services.mail.add_email(request.state.user, email)


@app.put("/api/preferences", response_model=schema.Preferences)
def preferences(request: Request, body: schema.Preferences):
    return request.app.state.services.settings.preferences(request.state.user, body)


@app.put("/api/creators/{creator_id}", response_model=schema.Creator)
def save_profile(request: Request, creator_id: str, body: schema.ProfileUpdate):
    return request.app.state.services.settings.save_profile(request.state.user, creator_id, body)
