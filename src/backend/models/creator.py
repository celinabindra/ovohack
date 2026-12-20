from pydantic import MISSING, BaseModel, Field

from .api_base import Strict


class Creator(BaseModel):
    access: str = "Managed"
    id: str
    name: str
    address: str
    minimum: float
    minimumCurrency: str | MISSING = MISSING
    tone: str
    organicOnly: bool
    approvalRequired: bool
    niche: str | MISSING = MISSING
    managedBy: str | None | MISSING = MISSING


class CreatedCreator(Creator):
    invitationUrl: str | MISSING = MISSING


class Manager(Strict):
    name: str
    role: str


class Team(Strict):
    manager: Manager | None
    creators: list[Creator]


class ProfileUpdate(Strict):
    name: str = Field(min_length=1, max_length=120)
    address: str = Field(max_length=320)
    minimum: float = Field(ge=0, allow_inf_nan=False)
    minimumCurrency: str = Field(pattern="^[A-Z]{3}$")
    tone: str = Field(max_length=1000)
    organicOnly: bool
    approvalRequired: bool
