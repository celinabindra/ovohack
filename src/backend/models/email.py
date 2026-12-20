from pydantic import MISSING, BaseModel, Field

from .api_base import Strict
from .delivery import Delivery


class EmailIn(BaseModel):
    address: str
    subject: str = ""
    message: str


class NewEmail(Strict):
    """A manual inquiry, independent from Gmail."""

    address: str = Field(max_length=320, pattern=r"^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$")
    sender: str = Field(default="", max_length=200)
    brand: str = Field(default="", max_length=120)
    subject: str = Field(default="", max_length=1000)
    message: str = Field(min_length=1, max_length=200000)
    to: str = ""
    creatorId: str | None = None


class MailFile(Strict):
    name: str
    size: int
    messageId: str
    attachmentId: str


class Inbound(Strict):
    files: list[MailFile] | MISSING = MISSING
    sender: str | MISSING = MISSING
    address: str | MISSING = MISSING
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
    mailbox: str | MISSING = MISSING
    files: list[MailFile] | MISSING = MISSING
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
    kind: str | MISSING = MISSING
    missing: list[str] | MISSING = MISSING
    priority: int | None | MISSING = MISSING
    risk: str | MISSING = MISSING
    riskReasons: list[str] | MISSING = MISSING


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
