"""Commercial terms and explicit template migrations."""

import re
from datetime import UTC, datetime
from decimal import Decimal

from fastapi import HTTPException

from .field_validator import FieldValidator


class CommercialTerms:
    def __init__(self, validator: FieldValidator):
        self.validator = validator

    def offer(self, fields):
        return next((f["key"] for f in fields if f["type"] == "money" and not f.get("retired")
                     and f.get("isOffer")), None)

    def initial(self, template, messages):
        fields = template["fields"]
        self.validator.validate(fields)
        return {m["id"]: {"template": template, "history": [{
            "actor": "Deal Desk", "at": m["received"], "reason": "Original inquiry",
            "revision": 0, "entries": {},
            "fields": fields, "version": template["version"],
        }]} for m in messages}

    def active(self, revision, kind):
        values = {k: t.get("value") for k, t in revision["entries"].items()
                  if t["state"] == "known" and t["status"] in ("verified", "suggested")}
        fields = {f["key"]: f for f in revision["fields"]
                  if kind is None or "inquiryTypes" not in f or kind in f["inquiryTypes"]}
        return {f["key"] for f in self.validator.visible(fields, values)}

    def describe(self, field, value):
        if isinstance(value, str):
            options = {o["id"]: o["label"] for o in field.get("options", [])}
            unit = "%" if field["type"] == "percentage" else (" " + field.get("unit", "")).rstrip()
            return options.get(value, value + unit)
        if isinstance(value, list):
            return " / ".join(self.describe(field, v) if isinstance(v, str) else " · ".join(
                self.describe(c, v["values"][c["key"]]) for c in field.get("children", [])
                if c["key"] in v["values"]) for v in value)
        if isinstance(value, dict):
            if "amount" in value:
                return value["amount"] + " " + (value["currency"] or "· currency unknown")
            return value["count"] + " " + value["unit"]
        return "Unknown"

    def summary(self, record, kind):
        """Project only verified values from the pinned definition into the inbox."""
        current = record["history"][-1]
        entries = current["entries"]
        values = {k: t["value"] for k, t in entries.items()
                  if t["state"] == "known" and t["status"] == "verified" and "value" in t}
        fields = {f["key"]: f for f in current["fields"]
                  if "inquiryTypes" not in f or kind in f["inquiryTypes"]}
        active = {f["key"]: f for f in self.validator.visible(fields, values)}
        key = self.offer(current["fields"])
        base = values.get(key) if key in active else None
        dates = {"publication": [], "delivery": []}
        paid = False

        def collect(fields, data):
            nonlocal paid
            for f in fields:
                v = data.get(f["key"])
                if not v:
                    continue
                if f.get("dateRole"):
                    dates[f["dateRole"]].append(v)
                for option in f.get("options", []):
                    if option.get("paidUsage") and option["id"] in (v if isinstance(v, list) else [v]):
                        paid = True
                if f["type"] == "group":
                    children = {c["key"]: c for c in f["children"]}
                    for row in v:
                        collect(self.validator.visible(children, row["values"]), row["values"])

        collect(active.values(), values)
        fmt = None
        applicable = key in active and entries.get(key, {}).get("state") != "not_applicable"
        for name, f in active.items():
            for option in f.get("options", []):
                if not option.get("offerFormat") or option.get("retired"):
                    continue
                if entries.get(name, {}).get("state") == "not_applicable":
                    applicable = False
                if option["id"] == values.get(name):
                    fmt = option["offerFormat"]
        parts = self.format_offer(fmt or "{_offer}", key, active, values) if applicable or fmt else []
        if parts:
            for name, f in active.items():
                if f.get("offerSuffix") and values.get(name) == "yes":
                    parts.append(" " + f["offerSuffix"])
        return dict(parts=parts, flatFee=base if applicable and not fmt else None,
                    publication=min(dates["publication"], default=""),
                    delivery=min(dates["delivery"], default=""),
                    paidUsage=paid, notApplicable=not applicable and not fmt)

    def format_offer(self, fmt, offer_key, fields, values):
        parts = []
        currencies = set()
        for i, part in enumerate(re.split(r"\{(\w+)\}", fmt)):
            if i % 2 == 0:
                if part:
                    parts.append(part)
                continue
            key = offer_key if part == "_offer" else part
            if key not in fields or key not in values:
                return []
            field, value = fields[key], values[key]
            if field["type"] == "money":
                if not value.get("currency"):
                    return []
                currencies.add(value["currency"])
                parts.append(value)
            elif field["type"] == "number":
                parts.append(value)
            else:
                parts.append(self.describe(field, value)[:42])
        return ["Multiple currencies"] if len(currencies) > 1 else parts

    def revise(self, record, command, actor, sources, at, kind):
        history = record["history"]
        old = history[-1]
        entries = old["entries"].copy()
        fields = {f["key"]: f for f in old["fields"] if not f.get("retired")}
        stamp = dict(actor=actor, at=at, revision=len(history))
        revision = {**old, **stamp, "previous": old["revision"], "entries": entries}
        changes = []
        seen = set()
        if command["op"] == "restore":
            key = command["key"]
            item = next((r for r in history if r["revision"] == command["revision"]), None)
            prior = item and item["entries"].get(key)
            if (not prior or key not in fields or prior["status"] == "retired"
                    or entries.get(key, {}).get("status") != "retired" or item["version"] != old["version"]
                    or (prior["status"] == "verified" and prior["state"] == "known"
                        and not self.validator.valid(fields[key], prior.get("value")))):
                raise HTTPException(422, "This value cannot be restored.")
            entries[key] = {**prior, **stamp}
            seen.add(key)
            changes.append("Restored " + fields[key]["label"])
        for decision in command.get("decisions", []):
            key, entry = decision["key"], decision["entry"]
            if key in seen or key not in fields:
                raise HTTPException(422, "Choose a unique published term.")
            seen.add(key)
            f = fields[key]
            before = entries.get(key, {})
            status = entry["status"]
            if status in ("retired", "rejected") and before and before["status"] != "retired":
                entries[key] = dict(status=status, state="unknown", **stamp)
                changes.append("Removed " + f["label"])
                continue
            if status != "verified":
                raise HTTPException(422, "Choose an existing term to remove.")
            source = entry.get("source")
            if source and source["kind"] == "email":
                if not source["quote"].strip() or not any(
                    m["id"] == source["messageId"] and not m.get("outgoing")
                    and source["quote"] in m["message"] for m in sources
                ):
                    raise HTTPException(422, "The quote does not match the message.")
            updated = dict(status=status, state=entry["state"], **stamp)
            if source:
                updated["source"] = source
            if entry["state"] == "known":
                if not self.validator.valid(f, entry.get("value")):
                    raise HTTPException(422, "Invalid value for " + f["label"])
                if source and source["kind"] == "email" and not self.validator.supported_by(
                    f, entry["value"], source["quote"]
                ):
                    raise HTTPException(422, "The email quote does not support this value. Review the term.")
                updated["value"] = entry["value"]
            if all(before.get(k) == updated.get(k) for k in ("state", "status", "value")):
                continue
            entries[key] = updated
            added = before.get("status") in (None, "retired", "rejected")
            text = self.describe(f, updated.get("value")) if "value" in updated else entry["state"].replace("_", " ")
            if not added:
                text = (before.get("raw") or self.describe(f, before.get("value"))) + " → " + text
            changes.append(("Added " if added else "Updated ") + f["label"] + " · " + text)
        active = self.active(revision, kind)
        if not changes or seen - active:
            raise HTTPException(422, "Choose changed terms available for this inquiry.")
        values = {k: t.get("value") for k, t in entries.items() if k in active and t["status"] == "verified"}
        low = values.get(self.offer(old["fields"]))
        high = next((values.get(k) for k, f in fields.items() if f.get("isOfferUpper")), None)
        if (isinstance(low, dict) and isinstance(high, dict)
                and low.get("currency") and low["currency"] == high.get("currency")
                and Decimal(low["amount"]) > Decimal(high["amount"])):
            raise HTTPException(422, "The upper bound is below the lower bound.")
        revision["reason"] = ", ".join(changes)
        return {**record, "history": [*history, revision]}

    def preview(self, *, previous, template, records, mapping, rollback, actor, reason, migrate):
        fields = template["fields"]
        prior = previous["fields"]
        self.validator.validate(fields, () if rollback else prior)
        changes = [f["key"] for i, f in enumerate(fields) if i >= len(prior) or prior[i] != f]
        targets = {f["key"]: f for f in fields}
        changes.extend(f["key"] for f in prior if f["key"] not in targets)
        result = dict(changes=changes, affected=[], conflicts=[], matches={}, migrated={})
        at = datetime.now(UTC).isoformat()
        for uid, state in records.items():
            record = state["commercial"]
            version = record["template"]["version"]
            if version == template["version"]:
                continue
            result["affected"].append(uid)
            history = record["history"]
            old = history[-1]
            source = {f["key"]: f["type"] for f in old["fields"]}
            entries = {}
            for key, term in old["entries"].items():
                if term["status"] in ("retired", "rejected"):
                    continue
                remap = mapping.get(uid + "." + key, mapping.get(key, {}))
                name = remap.get("key", key)
                field = targets.get(name)
                value = remap.get("value", term.get("value"))
                validate = "value" in remap or (term["status"] == "verified" and term["state"] == "known")
                if (not field or field.get("retired") or name in entries
                        or (not remap and source.get(key) != field["type"])
                        or (validate and not self.validator.valid(field, value))):
                    result["conflicts"].append(uid + " · " + key)
                    continue
                if remap:
                    term = dict(term, status="suggested", state="known" if value is not None else "unknown",
                                actor=actor, at=at, reason=reason)
                    term.pop("raw", None)
                    if value is not None:
                        term["value"] = value
                entries[name] = term
            rev = dict(old, fields=fields, entries=entries, previous=old["revision"], revision=len(history),
                       actor=actor, at=at, reason=reason, version=template["version"])
            active = self.active(rev, state.get("attributes", {}).get("type"))
            result["matches"][uid] = [k for k in changes if k in active]
            if not migrate:
                continue
            new = dict(state, commercial=dict(template=template, history=[*history, rev]),
                       revision=state.get("revision", 0) + 1, termRevision=len(history))
            action = f"Template v{version} → v{template['version']} · {reason}"
            if new.pop("approval", None):
                action += " · Approval invalidated"
            if new.get("waitingFor") == "creator":
                new.pop("waitingFor")
                new["lifecycle"] = "Open"
            new.pop("checkpoint", None)
            if new.get("draft"):
                new["change"] = "Terms migrated. Review the draft again."
            new["activity"] = [*state.get("activity", []), dict(actor=actor, at=at, action=action)]
            result["migrated"][uid] = new
        return result
