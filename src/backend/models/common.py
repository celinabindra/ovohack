from typing import Literal

from pydantic import MISSING, BaseModel, ConfigDict, Field


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Versioned(Strict):
    commandId: str = Field(min_length=1, max_length=100)
    expectedRevision: int = Field(ge=0)


class Approval(Versioned):
    version: int = Field(ge=1)


class Receipt(Strict):
    revision: int
    replay: bool | MISSING = MISSING


class Health(Strict):
    status: Literal["ok"]
