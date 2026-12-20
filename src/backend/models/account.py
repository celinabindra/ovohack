from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Account(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1)
    workspace: str = Field(pattern=r"^[a-z0-9_-]{1,50}$")
    role: Literal["admin", "manager", "creator", "integration"]
    creatorId: str | None = None
    creatorIds: list[str] | None = None
    canCorrectTerms: bool = False

    handler: bool = False
    userId: str = ""
    email: str = ""
    personal: bool = False
    delegated: bool = False
    workspaceName: str = ""
    ownerName: str = ""
    grants: dict[str, bool] = Field(default_factory=dict)

    @property
    def key(self):
        return self.userId or self.name
