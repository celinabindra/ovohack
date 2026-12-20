from pydantic import MISSING

from .account import Account
from .common import Strict
from .configuration import Layout
from .creator import Creator
from .email import Message
from .inquiry import ConversationState


class RecordRef(Strict):
    id: str
    number: int


class Workspace(Strict):
    account: Account
    handler: str | None | MISSING = MISSING
    profiles: list[Creator]
    messages: list[Message]
    edits: dict[str, ConversationState]
    reviewers: list[str]
    templateVersion: int
    layout: Layout
    configurationRecords: list[RecordRef] | MISSING = MISSING
