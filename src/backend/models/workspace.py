from pydantic import MISSING, Field

from .account import Account
from .api_base import Strict
from .creator import Creator
from .email import Message
from .inquiry import ConversationState
from .template_configuration import Layout


class RecordRef(Strict):
    id: str
    number: int


class Widths(Strict):
    list: int | MISSING = Field(default=MISSING, ge=280, le=560)
    details: int | MISSING = Field(default=MISSING, ge=320, le=560)


class Panes(Strict):
    defaults: Widths
    current: Widths


class Preferences(Strict):
    assistant: bool = True
    panes: Panes | MISSING = MISSING


class Workspace(Strict):
    preferences: Preferences | MISSING = MISSING
    account: Account
    handler: str | None | MISSING = MISSING
    profiles: list[Creator]
    messages: list[Message]
    edits: dict[str, ConversationState]
    reviewers: list[str]
    templateVersion: int
    layout: Layout
    configurationRecords: list[RecordRef] | MISSING = MISSING
