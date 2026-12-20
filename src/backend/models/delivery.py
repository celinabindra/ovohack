from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Literal

from .api_base import Strict
from .creator import Creator
from .reply import Approval

if TYPE_CHECKING:
    from .inquiry import InquiryRecord


type DeliveryStatus = Literal["pending", "uncertain", "failed", "sent"]


class Delivery(Strict):
    creatorId: str
    enabled: bool
    status: DeliveryStatus | None


class DeliveryResult(Strict):
    status: DeliveryStatus


class DeliveryEvent(DeliveryResult):
    at: str
    actor: str


class DeliveryJob(DeliveryResult):
    version: int
    log: list[DeliveryEvent]


class Received(Strict):
    received: int


class Send(Approval):
    expectResponse: bool = True


@dataclass(frozen=True, slots=True, kw_only=True)
class DeliveryContext:
    inquiry: InquiryRecord
    creator: Creator
    config: dict[str, str] = field(repr=False)
