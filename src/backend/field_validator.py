"""Published commercial field constraints, including nested collections."""

import json
import math
import re
from datetime import date
from decimal import Decimal
from itertools import product
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import HTTPException


class FieldValidator:
    currencies = json.loads((Path(__file__).parent / "defaults/currencies.json").read_text())
    units = ("days", "weeks", "months", "years")

    @staticmethod
    def choices(field):
        if field["type"] == "boolean":
            return ["yes", "no"]
        return [o["id"] for o in field.get("options", []) if not o.get("retired")]

    @staticmethod
    def calendar(value):
        try:
            return date.fromisoformat(value).isoformat() == value
        except (ValueError, TypeError):
            return False

    @staticmethod
    def numeric(value, precision, low=0, high=999999999999):
        return (isinstance(value, str) and len(value) <= 320
                and bool(re.fullmatch(r"(0|[1-9][0-9]*)(\.[0-9]+)?", value))
                and len(value.partition(".")[2]) <= precision
                and Decimal(str(low)) <= Decimal(value) <= Decimal(str(high)))

    def valid(self, f, v, *, default=False):
        kind = f["type"]
        low = f.get("min", 0)
        high = f.get("max", 100 if kind == "percentage" else 999999999999)
        if kind in ("number", "percentage"):
            return self.numeric(v, f.get("precision", 2), low, high)
        if kind == "money":
            if not isinstance(v, dict) or "currency" not in v:
                return False
            code = v["currency"]
            if code not in self.currencies or code not in f.get("allowedCurrencies", self.currencies):
                return False
            if not f.get("allowCurrencyChanges", True) and code != f["defaultValue"]["currency"]:
                return False
            return (default and v.get("amount") == "") or self.numeric(
                v.get("amount"), self.currencies[code], low, high
            )
        if kind == "duration":
            return (isinstance(v, dict) and v.get("unit") in f.get("allowedUnits", self.units)
                    and ((default and v.get("count") == "") or self.numeric(v.get("count"), 0, 1, 10000)))
        if kind in ("boolean", "single_select"):
            return v in self.choices(f)
        if kind == "multi_select":
            return (isinstance(v, list) and bool(v) and all(i in self.choices(f) for i in v)
                    and len(set(v)) == len(v))
        if kind == "date":
            return self.calendar(v) and f.get("minDate", v) <= v <= f.get("maxDate", v)
        if kind == "url":
            try:
                return (isinstance(v, str) and len(v) <= 2048 and not re.search(r"\s", v)
                        and urlsplit(v).scheme in ("http", "https") and bool(urlsplit(v).hostname))
            except ValueError:
                return False
        if kind in ("short_text", "long_text"):
            short = kind == "short_text"
            return (isinstance(v, str) and bool(v.strip()) and len(v) <= f.get("max", 160 if short else 10000)
                    and not (short and re.search(r"[\r\n]", v)))
        if kind != "group" or not isinstance(v, list) or not v or (not f.get("repeatable", True) and len(v) != 1):
            return False
        ids = set()
        children = {c["key"]: c for c in f["children"]}
        for row in v:
            if not isinstance(row, dict) or not row.get("id") or row["id"] in ids:
                return False
            ids.add(row["id"])
            values = row.get("values", {})
            if not any(values.values()) or values.keys() - children.keys():
                return False
            for child in self.visible(children, values):
                value = values.get(child["key"])
                if (value or child.get("required")) and not self.valid(child, value):
                    return False
        return True

    def supported_by(self, field, value, quote):
        """Check a validated value against its incoming email excerpt before preview or save."""
        kind = field["type"]
        if kind == "group":
            children = {child["key"]: child for child in field["children"]}
            return all(self.valid(children[key], item) and self.supported_by(children[key], item, quote)
                       for row in value for key, item in row["values"].items())
        if kind in ("short_text", "long_text", "url"):
            return value.strip() in quote
        if kind == "date":
            day = date.fromisoformat(value)
            month = rf"(?:{day:%B}|{day:%b}\.?)"
            number = rf"0?{day.day}(?:st|nd|rd|th)?"
            named = rf"(?:{month}\s+{number}|{number}\s+{month}),?\s+{day.year:04d}"
            return bool(re.search(rf"\b(?:{day.isoformat()}|{named})\b", quote, re.I))
        if kind == "money":
            code = value["currency"]
            aliases = {"EUR": r"€|euros?", "GBP": r"£|pounds?", "USD": r"US\$|US dollars?", "INR": "₹"}
            marker = rf"(?:{code}|{aliases.get(code, code)})"
            amount = r"(\d+(?:,\d{3})*(?:\.\d+)?)"
            pattern = rf"(?<!\w){marker}\s*{amount}(?!\w|[.,]\d)|(?<![\w.,]){amount}\s*{marker}(?!\w)"
            return any(Decimal((prefix or suffix).replace(",", "")) == Decimal(value["amount"])
                       for prefix, suffix in re.findall(pattern, quote, re.I))
        if kind in ("number", "percentage", "duration"):
            number = value["count"] if kind == "duration" else value
            numbers = re.findall(r"\d+(?:\.\d+)?", quote.replace(",", ""))
            return Decimal(number) in map(Decimal, numbers)
        return True

    def visible(self, fields, values):
        cache = {}

        def matches(test):
            key = test["key"]
            if key not in fields or not show(key):
                return False
            if key not in values:
                return test.get("includeUnset", False)
            value = values[key]
            return any(v in test["any"] for v in (value if isinstance(value, list) else [value]))

        def show(key):
            if key not in cache:
                f = fields[key]
                condition = f.get("when", {})
                op = next(iter(condition), "all")
                cache[key] = not f.get("retired") and (all if op == "all" else any)(
                    matches(t) for t in condition.get(op, [])
                )
            return cache[key]

        return [f for key, f in fields.items() if show(key)]

    def validate(self, fields, previous=(), nested=False):
        by_key = {f["key"]: f for f in fields}
        old = {f["key"]: f for f in previous}

        def check(condition, message):
            if not condition:
                raise HTTPException(422, "Invalid field or condition · " + message)

        def identifier(s):
            return s != "constructor" and re.fullmatch("[a-z][a-z0-9_]{0,63}", s)

        def label(s):
            return s and len(s) <= 100 and s == s.strip()

        check(0 < len(fields) <= 100 and len(by_key) == len(fields), "field count or duplicate keys")
        check(not old.keys() - by_key.keys(), "retire fields explicitly")
        check(sum(bool(f.get("isOffer") and not f.get("retired")) for f in fields) <= 1, "multiple offer fields")
        active = [f for f in fields if not f.get("retired")]
        check(sum(bool(f.get("isOfferUpper")) for f in active) <= 1, "multiple upper bounds")
        check(sum(any(o.get("offerFormat") and not o.get("retired") for o in f.get("options", []))
                  for f in active) <= 1, "multiple offer format selectors")
        deps = {}
        for key, f in by_key.items():
            kind = f["type"]
            prior = old.get(key, {})
            check(identifier(key) and label(f["label"]) and prior.get("type", kind) == kind, key)
            check(all(len(f.get(k, "")) <= 1000 for k in ("hint", "description")), key)
            numbers = ("number", "money", "percentage")
            check(all(math.isfinite(f.get(k, 0)) for k in ("min", "max")), key)
            check(0 <= f.get("min", 0) <= f.get("max", math.inf), key)
            check("min" not in f or kind in numbers, key)
            check("max" not in f or kind in (*numbers, "short_text", "long_text"), key)
            check(kind != "percentage" or f.get("max", 100) <= 100, key)
            check("precision" not in f or (kind in ("number", "percentage") and 0 <= f["precision"] <= 6), key)
            check(label(f.get("unit")) if kind == "number" else "unit" not in f, key)
            check("isOffer" not in f or (kind == "money" and not nested), key)
            check("isOfferUpper" not in f or (kind == "money" and not nested and not f.get("isOffer")), key)
            check("dateRole" not in f or kind == "date", key)
            check("itemLabel" not in f or (kind == "group" and label(f["itemLabel"])), key)
            check("offerSuffix" not in f or (kind == "boolean" and not nested and label(f["offerSuffix"])), key)
            for option in f.get("options", []):
                if "offerFormat" in option:
                    fmt = option["offerFormat"]
                    check(kind == "single_select" and not nested and label(fmt), key)
                    tokens = re.findall(r"\{([^{}]*)\}", fmt)
                    check(not re.search(r"[{}]", re.sub(r"\{[^{}]*\}", "", fmt)), key)
                    check(all(t == "_offer" or t in by_key for t in tokens), key)
            if "allowCurrencyChanges" in f:
                check(kind == "money" and (f["allowCurrencyChanges"] or "defaultValue" in f), key)
            for name, expected, allowed in (("allowedCurrencies", "money", self.currencies),
                                             ("allowedUnits", "duration", self.units)):
                if name in f:
                    items = f[name]
                    check(kind == expected and items and len(items) == len(set(items))
                          and all(i in allowed for i in items), key)
            if "inquiryTypes" in f:
                items = f["inquiryTypes"]
                check(not nested and items and all(map(label, items)) and len(items) == len(set(items)), key)
            for name in ("minDate", "maxDate"):
                check(name not in f or (kind == "date" and self.calendar(f[name])), key)
            check(f.get("minDate", "") <= f.get("maxDate", "9999-12-31"), key)
            if kind == "group":
                self.validate(f.get("children", []), prior.get("children", []), True)
                check("titleField" not in f or any(
                    c["key"] == f["titleField"] and c["type"] == "short_text"
                    and not c.get("retired") and not c.get("when") for c in f["children"]), key)
            else:
                check(not {"children", "repeatable", "titleField"}.intersection(f), key)
            if kind in ("single_select", "multi_select"):
                opts = f.get("options", [])
                ids = {o["id"] for o in opts}
                check(self.choices(f) and len(ids) == len(opts) <= 100, key)
                check(all(identifier(o["id"]) and label(o["label"]) for o in opts), key)
                check(all(o["id"] in ids and not (o.get("retired") and o["id"] in self.choices(f))
                          for o in prior.get("options", [])), key)
            else:
                check("options" not in f, key)
            if "defaultValue" in f:
                check(self.valid(f, f["defaultValue"], default=True), key + " default")
            conditions = next(iter(f.get("when", {}).values()), [])
            check("when" not in f or conditions, key)
            deps[key] = set()
            for test in conditions:
                parent = by_key.get(test["key"])
                check(parent and (f.get("retired") or not parent.get("retired")) and test["any"]
                      and set(test["any"]).issubset(self.choices(parent)), key)
                deps[key].add(test["key"])
        for key, parents in deps.items():
            if not parents:
                continue
            refs = set()
            todo = list(parents)
            while todo:
                ref = todo.pop()
                check(ref != key, key + " cycle")
                refs.add(ref)
                todo.extend(deps[ref] - refs)
            if by_key[key].get("retired"):
                continue
            domains = []
            for ref in refs:
                options = self.choices(by_key[ref])
                domains.append([options] if by_key[ref]["type"] == "multi_select" else options)
            for i, combination in enumerate(product(*domains)):
                check(i < 10000, key + " condition too complex")
                relevant = {k: by_key[k] for k in refs | {key}}
                if by_key[key] in self.visible(relevant, dict(zip(refs, combination))):
                    break
            else:
                check(False, key + " unreachable")
