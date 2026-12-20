from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

from backend import db
from backend import models as schema
from backend.scam_rules import check_email
from backend.services.configuration_service import router as configuration
from backend.services.delivery_service import router as delivery
from backend.services.auth_service import router as auth
from backend.services.management_service import router as management
from backend.services.graph import Services
from backend.services.mailbox_service import router as gmail
from backend.services.mail_service import router as files


@asynccontextmanager
async def lifespan(app: FastAPI):
    services = Services(db.Database())
    services.identities.initialize()
    app.state.services = services
    yield


app = FastAPI(title="ovohack", lifespan=lifespan, separate_input_output_schemas=False)


app.include_router(auth)
app.include_router(gmail)
app.include_router(files)
app.include_router(management)
app.include_router(configuration)
app.include_router(delivery)


@app.middleware("http")
async def membership(request: Request, call_next):
    path = request.url.path
    if not path.startswith("/api/"):
        return await call_next(request)
    services = request.app.state.services
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        if (request.headers.get("x-deal-desk") != "1"
                or request.headers.get("origin", services.notifications.origin) != services.notifications.origin):
            return JSONResponse({"detail": "Invalid request origin."}, status_code=403)
    if path.startswith("/api/auth/") or path in ("/api/health", "/api/scam-check", "/api/gmail/callback"):
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response
    try:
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


@app.post("/api/emails", response_model=schema.Message, response_model_exclude_unset=True)
def add_email(request: Request, email: schema.NewEmail) -> dict:
    """Create a manual inquiry."""
    return request.app.state.services.mail.add_email(request.state.user, email)


@app.put("/api/preferences", response_model=schema.Preferences)
def preferences(request: Request, body: schema.Preferences):
    return request.app.state.services.settings.preferences(request.state.user, body)


@app.put("/api/creators/{creator_id}", response_model=schema.Creator)
def save_profile(request: Request, creator_id: str, body: schema.ProfileUpdate):
    return request.app.state.services.settings.save_profile(request.state.user, creator_id, body)
