from typing import Literal

from pydantic import Field, field_validator

from .api_base import Strict


class EmailAddress(Strict):
    email: str = Field(min_length=3, max_length=320, pattern=r"^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$")

    @field_validator("email")
    @classmethod
    def normalize(cls, email):
        return email.casefold()


class Link(Strict):
    token: str = Field(min_length=32, max_length=128, repr=False)


class Login(EmailAddress):
    password: str = Field(min_length=1, max_length=256, repr=False)


class SignupChoice(Strict):
    kind: Literal["personal", "agency"]


class VerifiedSignup(EmailAddress, SignupChoice):
    name: str = Field(min_length=1, max_length=100)


class WorkspaceSetup(VerifiedSignup):
    password: str = Field(min_length=15, max_length=256, repr=False)
    workspaceName: str = Field(default="", max_length=100)


class WorkspaceChoice(Strict):
    id: str
    name: str
    access: Literal["owner", "creator", "delegate"]


class Session(Strict):
    userId: str
    email: str
    name: str
    workspaces: list[WorkspaceChoice]


class Result(Strict):
    message: str


class AddCreator(EmailAddress):
    name: str = Field(min_length=1, max_length=100)
    invite: bool = False


class InvitationLink(Strict):
    invitationUrl: str


class Invitation(Strict):
    agency: str
    creator: str
    workspace: str


class InvitationDecision(Link):
    accept: bool


class ManagerAccess(Strict):
    id: str
    name: str
    agency: str
    shared: bool
    send: bool


class Grant(Strict):
    shared: bool
    send: bool = False


class Intake(Strict):
    label: str = Field(min_length=1, max_length=200)
    automatic: bool = False
    aiSort: bool = False


class MailboxInfo(Strict):
    connected: bool
    email: str = ""
    label: str = ""
    lastSync: str = ""
    labels: dict[str, str] = Field(default_factory=dict)
    configured: bool
    error: str = ""
    automatic: bool = False
    aiSort: bool = False
    aiAvailable: bool = False
    syncError: str = ""
    syncing: bool = False
    skipped: int = 0


class SkippedThread(Strict):
    id: int
    subject: str
    sender: str


class SkippedPage(Strict):
    threads: list[SkippedThread]
    before: int | None = None


class Authorization(Strict):
    url: str
