from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Versioned(Strict):
    commandId: str = Field(min_length=1, max_length=100)
    expectedRevision: int = Field(ge=0)


class Health(Strict):
    status: Literal["ok"]
