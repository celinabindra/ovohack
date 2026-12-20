from typing import Literal

from pydantic import MISSING, Field

from .api_base import Strict, Versioned


class Reply(Strict):
    text: str = Field(max_length=100000)
    html: str | MISSING = Field(default=MISSING, max_length=300000)
    to: str
    cc: str | MISSING = MISSING
    bcc: str | MISSING = MISSING


class ReplyVersion(Strict):
    number: int
    author: str
    at: str
    creatorId: str
    sender: str = Field(alias="from")
    subject: str
    inboundId: str | MISSING = MISSING
    termsRevision: int
    reply: Reply


class SentReply(Reply):
    sender: str = Field(alias="from")
    sentAt: str
    version: int
    id: str
    expectResponse: bool
    provider: bool | MISSING = MISSING
    providerId: str | MISSING = MISSING


class Review(Strict):
    status: Literal["requested", "approved"]
    version: int
    by: Literal["creator", "manager"]
    forManager: bool | MISSING = MISSING
    at: str | MISSING = MISSING
    reviewer: str | MISSING = MISSING


class Approval(Versioned):
    version: int = Field(ge=1)
