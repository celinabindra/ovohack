"""Public request and response models for the Deal Desk API."""

from .analysis import AiStatus, ScamCheckResult
from .api_base import Health
from .creator import Creator, ProfileUpdate, Team
from .email import EmailIn, GmailStatus, GmailSync, Message, NewEmail
from .inquiry import EditPatch, MessageDetail, Receipt
from .reply import Approval
from .workspace import Preferences, Workspace

__all__ = [
    "AiStatus", "Approval", "Creator", "EditPatch", "EmailIn", "GmailStatus",
    "GmailSync", "Health", "Message", "MessageDetail", "NewEmail", "Receipt",
    "Preferences", "ProfileUpdate", "ScamCheckResult", "Team", "Workspace",
]
