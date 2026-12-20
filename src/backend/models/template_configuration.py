from pydantic import MISSING, Field

from .api_base import Strict
from .term_fields import MappingEntry, Template, TermDefaults, TermField


class Layout(Strict):
    defaults: TermDefaults
    version: int = Field(ge=1)
    types: list[str]
    summaries: dict[str, list[str]]


class LayoutUpdate(Layout):
    defaults: TermDefaults | MISSING = MISSING


class Draft(Strict):
    expectedVersion: int = Field(ge=1)
    fields: list[TermField] | None = None
    rollback: int | None = None
    migrate: list[str] = Field(default_factory=list)
    mapping: dict[str, MappingEntry] = Field(default_factory=dict)


class Publish(Strict):
    preview: str
    reason: str = Field(min_length=1, max_length=500)


class Audit(Strict):
    version: int
    actor: str
    reason: str
    at: str | MISSING = MISSING
    workspace: str | MISSING = MISSING
    changes: list[str] | MISSING = MISSING
    affected: list[str] | MISSING = MISSING
    rollback: int | None | MISSING = MISSING


class Configuration(Strict):
    current: Template
    layout: Layout
    draft: Draft | None
    migrations: list[Audit]
    history: list[Audit]


class Preview(Strict):
    template: Template
    preview: str
    changes: list[str]
    affected: list[str]
    conflicts: list[str]
    matches: dict[str, list[str]]


class Cancelled(Strict):
    cancelled: bool
