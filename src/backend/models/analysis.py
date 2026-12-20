from typing import Literal

from pydantic import BaseModel, Field

from .api_base import Strict


class ScamCheckResult(BaseModel):
    risk: str
    score: int
    reasons: list[str]


class AiStatus(Strict):
    model: str
    keySet: bool


class Prediction(Strict):
    category: Literal[
        "paid_deal",
        "lowball_offer",
        "gifting_only",
        "scam",
        "spam",
        "follow_up",
        "not_relevant",
    ]
    brand_name: str | None
    budget_usd: float | None = Field(ge=0, allow_inf_nan=False)
    deliverables: list[str]
    deadline: str | None
    usage_rights: str | None
    exclusivity: str | None
    missing_info: list[str]
    scam_risk: Literal["low", "medium", "high"]
    scam_reasons: list[str]
    priority: int = Field(ge=1, le=5)
    suggested_reply: str
