from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Reply(Strict):
    text: str = Field(max_length=100000)
    html: str | None = Field(default=None, max_length=300000)
    to: str
    cc: str | None = None
    bcc: str | None = None


class Versioned(Strict):
    commandId: str = Field(min_length=1, max_length=100)
    expectedRevision: int = Field(ge=0)


class Approval(Versioned):
    version: int = Field(ge=1)


class InquiryAttributes(Strict):
    brand: str | None = Field(default=None, min_length=1, max_length=120)
    contact: str | None = Field(default=None, min_length=1, max_length=120)
    type: str | None = Field(default=None, min_length=1, max_length=60)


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
    terms: dict | None = None
    stage: str | None = None
    creatorId: str | None = None
    close: (
        Literal[
            "Completed",
            "Declined",
            "No response",
            "Cancelled",
            "No further action",
            "Duplicate",
        ]
        | None
    ) = None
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
