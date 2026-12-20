from pydantic import MISSING, BaseModel, JsonValue

from .api_base import Strict
from .delivery import Delivery


class EmailIn(BaseModel):
    address: str
    subject: str = ""
    message: str


class NewEmail(BaseModel):
    """A pasted email to add to the inbox and analyze."""

    sender: str = ""
    address: str = ""
    subject: str = ""
    message: str
    to: str = ""
    creatorId: str | None = None


class Inbound(Strict):
    id: str
    message: str
    sentAt: str
    risk: str | MISSING = MISSING
    recipient: str | MISSING = MISSING
    cc: str | MISSING = MISSING


class ThreadMessage(Inbound):
    outgoing: bool
    sender: str
    address: str
    recipient: str
    attachment: str | MISSING = MISSING
    brief: str | MISSING = MISSING


class Message(BaseModel):
    id: str
    number: int
    brand: str
    sender: str
    address: str
    creatorId: str | None
    subject: str
    message: str
    received: str
    greeting: str | MISSING = MISSING
    signature: str | MISSING = MISSING
    unread: bool
    to: str | MISSING = MISSING
    recipient: str | MISSING = MISSING
    cc: str | MISSING = MISSING
    history: list[ThreadMessage] | MISSING = MISSING
    attachment: str | MISSING = MISSING
    brief: str | MISSING = MISSING
    source: str | MISSING = MISSING
    managed: bool | MISSING = MISSING
    delivery: Delivery | MISSING = MISSING
    fee: str | MISSING = MISSING
    work: str | MISSING = MISSING
    date: str | MISSING = MISSING
    rights: str | MISSING = MISSING
    exclusive: str | MISSING = MISSING
    payment: str | MISSING = MISSING
    status: str | MISSING = MISSING
    reply: str | MISSING = MISSING
    kind: str | MISSING = MISSING
    missing: list[str] | MISSING = MISSING
    priority: int | None | MISSING = MISSING
    analysis: dict[str, JsonValue] | MISSING = MISSING
    analyzedFor: str | None | MISSING = MISSING
    analyzed: bool | MISSING = MISSING
    aiSource: str | MISSING = MISSING
    risk: str | MISSING = MISSING
    riskReasons: list[str] | MISSING = MISSING
    failed: bool | MISSING = MISSING


class GmailStatus(Strict):
    connected: bool
    email: str | None
    error: str | MISSING = MISSING


class GmailSync(Strict):
    imported: int
    skipped: int
    ids: list[str]
    query: str
    analyzed: int | MISSING = MISSING
    usedAI: int | MISSING = MISSING
