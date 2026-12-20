from pydantic import MISSING, BaseModel

from .common import Strict


class Creator(BaseModel):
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


class Manager(Strict):
    name: str
    role: str


class Team(Strict):
    manager: Manager | None
    creators: list[Creator]
