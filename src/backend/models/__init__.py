"""Public request and response models for the Deal Desk API."""

from .analysis import AiStatus, ScamCheckResult
from .common import Approval, Health, Receipt
from .creator import Creator, Team
from .email import EmailIn, GmailStatus, GmailSync, Message, NewEmail
from .inquiry import EditPatch, MessageDetail
from .workspace import Workspace

__all__ = [
    "AiStatus", "Approval", "Creator", "EditPatch", "EmailIn", "GmailStatus",
    "GmailSync", "Health", "Message", "MessageDetail", "NewEmail", "Receipt",
    "ScamCheckResult", "Team", "Workspace",
]
