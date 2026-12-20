from dataclasses import dataclass
from typing import Literal

from pydantic import MISSING, Field, JsonValue, model_validator

from .commercial_terms import Commercial, TermsCommand
from .common import Strict, Versioned
from .email import Inbound, Message, Reply, ReplyVersion, SentReply


class InquiryAttributes(Strict):
    brand: str | MISSING = Field(default=MISSING, min_length=1, max_length=120)
    contact: str | MISSING = Field(default=MISSING, min_length=1, max_length=120)
    type: str | MISSING = Field(default=MISSING, min_length=1, max_length=60)


type DealStage = Literal["Proposed", "Negotiating", "Confirmed", "Delivered", "Paid", "Declined"]
type Closure = Literal["Completed", "Declined", "No response", "Duplicate", "Cancelled", "No further action"]
type Lifecycle = Literal["New", "Open", "Waiting", "Closed"]


class Note(Strict):
    text: str
    creatorId: str | MISSING = MISSING


class Activity(Strict):
    id: str | MISSING = MISSING
    actor: str
    scope: str | MISSING = MISSING
    status: Lifecycle | MISSING = MISSING
    at: str
    action: str
    version: int | MISSING = MISSING
    note: Note | MISSING = MISSING


class ViewerFlags(Strict):
    read: bool | MISSING = MISSING
    star: bool | MISSING = MISSING


class Review(Strict):
    status: Literal["requested", "approved"]
    version: int
    by: Literal["creator", "manager"]
    forManager: bool | MISSING = MISSING
    at: str | MISSING = MISSING
    reviewer: str | MISSING = MISSING


class ConversationState(ViewerFlags):
    attributes: InquiryAttributes | MISSING = MISSING
    creatorId: str | MISSING = MISSING
    stage: DealStage | MISSING = MISSING
    junk: bool | MISSING = MISSING
    riskReviewedBy: str | MISSING = MISSING
    retry: Literal["pending", "complete"] | MISSING = MISSING
    commercial: Commercial | MISSING = MISSING
    revision: int | MISSING = MISSING
    lifecycle: Lifecycle | MISSING = MISSING
    waitingFor: Literal["creator", "brand"] | MISSING = MISSING
    closedReason: Closure | MISSING = MISSING
    duplicateOf: str | MISSING = MISSING
    duplicates: list[str] | MISSING = MISSING
    inbound: list[Inbound] | MISSING = MISSING
    reviewedInbound: str | MISSING = MISSING
    change: str | MISSING = MISSING
    feedback: str | MISSING = MISSING
    termRevision: int | MISSING = MISSING
    restoreWait: bool | MISSING = MISSING
    viewerFlags: dict[str, ViewerFlags] | MISSING = MISSING
    draftOwner: Literal["creator", "manager"] | MISSING = MISSING
    checkpoint: int | MISSING = MISSING
    reviewerLost: bool | MISSING = MISSING
    delivered: bool | MISSING = MISSING
    paid: bool | MISSING = MISSING
    draft: Reply | MISSING = MISSING
    draftAuthor: str | MISSING = MISSING
    versions: list[ReplyVersion] | MISSING = MISSING
    activity: list[Activity] | MISSING = MISSING
    approval: Review | MISSING = MISSING
    sent: list[SentReply] | MISSING = MISSING


class MessageDetail(Message):
    edit: ConversationState


class EditPatch(Versioned):
    attributes: InquiryAttributes | None = None
    draft: Reply | None = None
    star: bool | None = None
    read: bool | None = None
    action: (
        Literal[
            "approve",
            "edit",
            "discard",
            "checkpoint",
            "request",
            "changes",
            "withdraw",
            "handoff",
            "reopen",
            "start",
            "wait",
            "open",
            "resume",
            "acknowledge",
        ]
        | None
    ) = None
    note: str | None = Field(default=None, max_length=10000)
    riskReviewedBy: str | None = None
    junk: bool | None = None
    terms: TermsCommand | None = None
    stage: DealStage | Literal["No deal yet"] | None = None
    creatorId: str | None = None
    close: Closure | None = None
    duplicateOf: str | None = Field(default=None, min_length=1)
    relatedRevision: int | None = Field(default=None, ge=0)
    discardWork: bool | None = None
    confirmed: bool | None = None
    version: int | None = Field(default=None, ge=1)
    restore: int | None = Field(default=None, ge=1)
    reason: str | None = None
    retry: Literal["complete"] | None = None

    @model_validator(mode="after")
    def one_command(self):
        commands = (
            "attributes",
            "draft",
            "action",
            "note",
            "riskReviewedBy",
            "junk",
            "terms",
            "stage",
            "creatorId",
            "close",
            "restore",
            "retry",
        )
        count = sum(getattr(self, key) is not None for key in commands)
        if count > 1 or (not count and self.read is None and self.star is None):
            raise ValueError("Expected one inquiry command")
        if self.action in ("approve", "changes") and not self.version:
            raise ValueError("Specify the reviewed reply version")
        if (self.close == "Duplicate") != bool(self.duplicateOf):
            raise ValueError("Choose an original inquiry for a duplicate")
        if (
            self.relatedRevision is not None
            and not self.duplicateOf
            and self.action != "reopen"
        ):
            raise ValueError("Unexpected linked revision")
        return self


@dataclass(frozen=True, slots=True, kw_only=True)
class InquiryRecord:
    """Keep the stored JSON intact when forwarding records to the workflow engine."""

    message: dict[str, JsonValue]
    state: dict[str, JsonValue]
    creator_id: str | None
    initial_terms: dict[str, JsonValue]


class Receipt(Strict):
    revision: int
    replay: bool | MISSING = MISSING
    edits: dict[str, ConversationState] | MISSING = MISSING
