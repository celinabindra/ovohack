from __future__ import annotations

from typing import Literal

from pydantic import MISSING, Field

from .api_base import Strict
from .term_fields import Amount, Template, TermField, Value


class CommercialSummary(Strict):
    parts: list[str | Amount]
    flatFee: Amount | None
    publication: str
    delivery: str
    paidUsage: bool
    notApplicable: bool


class ManualEvidence(Strict):
    kind: Literal["manual"]
    reason: str


class EmailEvidence(Strict):
    kind: Literal["email"]
    messageId: str
    quote: str


class Term(Strict):
    status: Literal["suggested", "verified", "rejected", "retired"]
    state: Literal["known", "unknown", "not_applicable"]
    value: Value | MISSING = MISSING
    raw: str | MISSING = MISSING
    source: ManualEvidence | EmailEvidence | MISSING = MISSING
    actor: str | MISSING = MISSING
    at: str | MISSING = MISSING
    revision: int | MISSING = MISSING
    reason: str | MISSING = MISSING


class Revision(Strict):
    revision: int
    entries: dict[str, Term]
    fields: list[TermField]
    version: int
    actor: str
    at: str
    reason: str
    previous: int | MISSING = MISSING


class Commercial(Strict):
    template: Template
    history: list[Revision] = Field(min_length=1)


class Decision(Strict):
    key: str
    entry: Term


class DecideTerms(Strict):
    op: Literal["decide"]
    decisions: list[Decision] = Field(min_length=1)


class RestoreTerm(Strict):
    op: Literal["restore"]
    revision: int
    key: str


type TermsCommand = DecideTerms | RestoreTerm
