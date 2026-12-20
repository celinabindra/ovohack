"""Read-only suggestions use the same value and evidence shapes as manual edits."""
from typing import Literal

from pydantic import Field

from .api_base import Strict
from .commercial_terms import EmailEvidence
from .term_fields import Value


class SuggestionRequest(Strict):
    expectedRevision: int = Field(ge=0)
    field: str | None = Field(default=None, pattern=r"^[a-z][a-z0-9_]{0,63}$")


class ReplySuggestionRequest(Strict):
    expectedRevision: int = Field(ge=0)
    intent: Literal["negotiate", "clarify", "interest", "decline"]
    tone: str = Field(default="", max_length=200)
    instructions: str = Field(default="", max_length=1000)


class Suggestion(Strict):
    value: Value | None
    reason: str
    source: EmailEvidence | None = None


class ReplySuggestion(Strict):
    text: str = Field(min_length=1, max_length=5000)
