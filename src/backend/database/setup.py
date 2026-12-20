"""Install and upgrade storage separately from API startup."""

import json
import sqlite3
from pathlib import Path

from backend.field_validator import FieldValidator
from backend.models.template_configuration import Layout
from backend.models.term_fields import Template
from backend.term_rules import CommercialTerms

MIGRATIONS = Path(__file__).parent / "migrations"


def scripts(kind):
    return sorted((MIGRATIONS / kind).glob("[0-9][0-9][0-9].sql"))


def version(conn):
    return conn.execute("PRAGMA user_version").fetchone()[0]


def migrate_schema(conn, kind):
    files = scripts(kind)
    if not files or [int(f.stem) for f in files] != list(range(1, len(files) + 1)):
        raise RuntimeError(f"Missing {kind} migrations")
    conn.execute("BEGIN IMMEDIATE")
    current = version(conn)
    if current > len(files):
        raise RuntimeError("Database requires a newer Deal Desk version")
    for file in files[current:]:
        statement = ""
        for line in file.read_text(encoding="utf-8").splitlines(True):
            statement += line
            if sqlite3.complete_statement(statement):
                conn.execute(statement)
                statement = ""
        if statement.strip():
            raise RuntimeError(f"Incomplete SQL in {file.name}")
        if kind == "identity" and file.stem == "003":
            # Databases installed during the Google-only preview lack this column.
            if not any(row[1] == "password_hash" for row in conn.execute("PRAGMA table_info(users)")):
                conn.execute("ALTER TABLE users ADD COLUMN password_hash TEXT")
        if kind == "workspace" and file.stem == "002":
            from .upgrade import upgrade_definitions

            upgrade_definitions(conn)
        conn.execute(f"PRAGMA user_version={int(file.stem)}")


def read_starter(settings):
    directory = settings.dealdesk_seed_dir
    layout = Layout.model_validate_json((directory / "inquiry.json").read_bytes())
    template = Template.model_validate_json((directory / "terms.json").read_bytes())
    validator = FieldValidator()
    fields = template.model_dump()["fields"]
    validator.validate(fields)
    if template.version != 1 or layout.version != 1:
        raise ValueError("Starter definitions must begin at version 1")
    if not layout.defaults or layout.defaults.currency not in validator.currencies:
        raise ValueError("Set valid starter defaults in inquiry.json")
    types = layout.types
    if (not types or len({t.casefold() for t in types}) != len(types)
            or any(not t.isprintable() or t.strip() != t or len(t) > 60 or not t for t in types)):
        raise ValueError("Provide unique inquiry types up to 60 characters")
    if any(set(f.get("inquiryTypes", [])) - set(types) for f in fields):
        raise ValueError("Unknown inquiry type in terms.json")
    keys = {f["key"] for f in fields if not f.get("retired")}
    for name, summary in layout.summaries.items():
        if name not in types or len(summary) != len(set(summary)) or set(summary) - keys:
            raise ValueError("Check the summary fields in inquiry.json")
    return layout.model_dump_json(), template.model_dump_json()


def starter(conn):
    row = conn.execute("SELECT layout,template FROM starter_configuration WHERE id=1").fetchone()
    if not row:
        raise RuntimeError("Missing starter configuration. Run dealdesk seed.")
    return tuple(row)


def seed_workspace(conn, layout, template):
    conn.execute("INSERT OR IGNORE INTO inquiry_layout VALUES(1,?)", (layout,))
    conn.execute("""
        INSERT INTO templates SELECT 1,?,? WHERE NOT EXISTS (SELECT 1 FROM templates)
    """, (template, json.dumps({"version": 1, "actor": "Deal Desk", "reason": "Default template"})))
    saved = json.loads(conn.layout().fetchone()[0])
    initial = json.loads(layout)
    if initial.keys() - saved.keys():
        conn.save_layout(json.dumps({**initial, **saved}))


def owners(conn):
    return conn.execute("""
        SELECT w.id,w.profile,u.name,u.email FROM workspaces w JOIN users u ON w.owner=u.id
    """).fetchall()


def migrate_all(identities):
    with identities.connect(mode="rwc") as conn:
        legacy = version(conn) == 0
        migrate_schema(conn, "identity")
        for owner in owners(conn):
            wid = owner["id"]
            # Before explicit provisioning, unopened workspaces had no file.
            if not legacy and not identities.database.db_path(wid).is_file():
                raise RuntimeError(f"Missing workspace {wid}. Restore its database before upgrading.")
            with identities.database.connect(wid, mode="rwc" if legacy else "rw") as workspace:
                migrate_schema(workspace, "workspace")


def require_current(conn, kind):
    current = version(conn)
    if not current or current != len(scripts(kind)):
        raise RuntimeError(f"Unexpected {kind} schema version. Run dealdesk migrate or check the installed version.")


def seed_all(identities):
    from backend.services.inquiry_service import pin

    with identities.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        require_current(conn, "identity")
        if not conn.execute("SELECT 1 FROM starter_configuration").fetchone():
            conn.execute("INSERT INTO starter_configuration VALUES(1,?,?)", read_starter(identities.database.settings))
        config = starter(conn)
        terms = CommercialTerms(FieldValidator())
        for owner in owners(conn):
            with identities.database.connect(owner["id"]) as workspace:
                workspace.execute("BEGIN IMMEDIATE")
                require_current(workspace, "workspace")
                seed_workspace(workspace, *config)
                if owner["profile"] and not workspace.execute(
                    "SELECT 1 FROM creators WHERE id=?", (owner["profile"],)
                ).fetchone():
                    workspace.save_creator(dict(id=owner["profile"], name=owner["name"], address=owner["email"]))
                pin(workspace, terms)


def check_ready(identities):
    if not identities.path.is_file():
        raise RuntimeError("Storage is not installed. Run dealdesk install.")
    with identities.connect(mode="ro") as conn:
        require_current(conn, "identity")
        starter(conn)
        workspaces = owners(conn)
        for owner in workspaces:
            wid = owner["id"]
            if not identities.database.db_path(wid).is_file():
                raise RuntimeError(f"Missing workspace {wid}. Restore its database.")
            with identities.database.connect(wid, mode="ro") as workspace:
                require_current(workspace, "workspace")
                if not workspace.layout().fetchone() or not workspace.template(None).fetchone():
                    raise RuntimeError("Missing workspace configuration. Run dealdesk seed.")
                if workspace.uninitialized().fetchone():
                    raise RuntimeError("Uninitialized inquiries. Run dealdesk seed.")
        return len(workspaces)
