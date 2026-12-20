"""One-time conversion of presentation rules used by pre-v2 workspaces."""

import json
import re
from pathlib import Path

ROLES = json.loads((Path(__file__).parent / "migrations/002.json").read_text(encoding="utf-8"))


def upgrade_fields(fields, roles=ROLES):
    keys = {f["key"] for f in fields}
    mapped = any("isOffer" in f for f in fields)
    for field in fields:
        spec = roles.get(field["key"], {})
        if field["type"] != spec.get("type"):
            continue
        for name, value in spec.items():
            if name == "options":
                for option in field.get(name, []):
                    for flag, setting in value.get(option["id"], {}).items():
                        if flag == "offerFormat" and set(re.findall(r"\{(\w+)\}", setting)) - keys - {"_offer"}:
                            continue
                        option.setdefault(flag, setting)
            elif name == "children":
                upgrade_fields(field[name], value)
            elif name != "isOffer" or not mapped:
                field.setdefault(name, value)


def upgrade_state(state):
    record = state.get("commercial", state)
    if "template" in record:
        upgrade_fields(record["template"]["fields"])
        for revision in record["history"]:
            upgrade_fields(revision["fields"])
    return state


def upgrade_definitions(conn):
    for table in ("templates", "definition_drafts"):
        for key, text in conn.execute(f"SELECT rowid,data FROM {table}").fetchall():
            data = json.loads(text)
            if data.get("fields"):
                upgrade_fields(data["fields"])
                conn.execute(f"UPDATE {table} SET data=? WHERE rowid=?", (json.dumps(data), key))
    for row in conn.inquiries():
        state = upgrade_state(json.loads(row["data"]))
        initial = upgrade_state(json.loads(row["initial_terms"]))
        conn.replace_initial(json.dumps(state), json.dumps(initial), row["id"])
