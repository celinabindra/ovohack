from __future__ import annotations

from typing import Literal

from pydantic import MISSING, Field

from .api_base import Strict


class TermDefaults(Strict):
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    durationUnit: str = Field(pattern=r"^(days|weeks|months|years)$")


class Amount(Strict):
    amount: str
    currency: str


class Duration(Strict):
    count: str
    unit: str


type Value = str | list[str] | Amount | Duration | list[Row]


class Row(Strict):
    id: str
    values: dict[str, Value]


class Test(Strict):
    key: str
    any: list[str]
    includeUnset: bool | MISSING = MISSING


class AllConditions(Strict):
    all: list[Test]


class AnyConditions(Strict):
    any: list[Test]


class Option(Strict):
    offerFormat: str | MISSING = MISSING
    paidUsage: bool | MISSING = MISSING
    id: str
    label: str
    retired: bool | MISSING = MISSING


type Kind = Literal[
    "short_text", "long_text", "number", "money", "percentage", "date",
    "duration", "single_select", "multi_select", "boolean", "url", "group",
]


class TermField(Strict):
    key: str
    label: str
    type: Kind
    description: str | MISSING = MISSING
    defaultValue: Value | MISSING = MISSING
    inquiryTypes: list[str] | MISSING = MISSING
    required: bool | MISSING = MISSING
    retired: bool | MISSING = MISSING
    min: float | MISSING = MISSING
    max: float | MISSING = MISSING
    precision: int | MISSING = MISSING
    unit: str | MISSING = MISSING
    allowedCurrencies: list[str] | MISSING = MISSING
    allowCurrencyChanges: bool | MISSING = MISSING
    dateRole: Literal["publication", "delivery"] | MISSING = MISSING
    itemLabel: str | MISSING = MISSING
    isOfferUpper: bool | MISSING = MISSING
    offerSuffix: str | MISSING = MISSING
    isOffer: bool | MISSING = MISSING
    allowedUnits: list[str] | MISSING = MISSING
    minDate: str | MISSING = MISSING
    maxDate: str | MISSING = MISSING
    extraction: bool | MISSING = MISSING
    hint: str | MISSING = MISSING
    options: list[Option] | MISSING = MISSING
    children: list[TermField] | MISSING = MISSING
    repeatable: bool | MISSING = MISSING
    titleField: str | MISSING = MISSING
    when: AllConditions | AnyConditions | MISSING = MISSING


class Template(Strict):
    version: int
    fields: list[TermField]


class MappingEntry(Strict):
    key: str
    value: Value | MISSING = MISSING
