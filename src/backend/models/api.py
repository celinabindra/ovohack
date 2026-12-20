from pydantic import BaseModel, ConfigDict


class EditPatch(BaseModel):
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


class ScamCheckResult(BaseModel):
    risk: str
    score: int
    reasons: list[str]

class NewEmail(BaseModel):
    """A pasted email to add to the inbox and analyze."""

    sender: str = ""
    address: str = ""
    subject: str = ""
    message: str
    to: str = ""
    creatorId: str | None = None
