"""Upgrade an isolated SQLite backup and check it before changing OVOHACK_DB."""

import json
import sqlite3
from contextlib import closing
from pathlib import Path

from backend.config import Settings
from backend.field_validator import FieldValidator
from backend.term_rules import CommercialTerms
from backend.database.upgrade import upgrade_state
from backend.database.setup import starter
from backend import db
from backend.identity_db import IdentityDatabase
from backend.services import inquiry_service


def migrate(source: Path, destination: Path):
    if not source.is_file():
        raise ValueError("Source database not found")
    with destination.open("xb"):
        pass
    with (
        closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as old,
        closing(sqlite3.connect(destination)) as copy,
    ):
        old.backup(copy)
        before_version = copy.execute("PRAGMA user_version").fetchone()[0]
        before = dict(copy.execute("SELECT id,data FROM messages"))
        edits = dict(copy.execute("SELECT id,data FROM edits"))
        upgraded = copy.execute(
            "SELECT count(*) FROM sqlite_master WHERE name='inquiries'"
        ).fetchone()[0]
        existing = (
            dict(copy.execute("SELECT id,data FROM inquiries")) if upgraded else {}
        )
    database = db.Database(Settings(ovohack_db=destination))
    database.init_db()
    with database.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        inquiry_service.pin(conn, CommercialTerms(FieldValidator()))
        after = dict(conn.execute("SELECT id,data FROM messages"))
        saved = dict(conn.execute("SELECT id,data FROM inquiries"))
        def unchanged(key, raw):
            if before_version >= 2:
                return saved[key] == raw
            return json.loads(saved[key]) == upgrade_state(json.loads(raw))

        if (
            before != after
            or saved.keys() != after.keys()
            or any(not unchanged(k, v) for k, v in existing.items())
        ):
            raise ValueError("Source messages or existing history differ")
        reviews = 0
        for uid, text in edits.items():
            if uid in existing:
                continue
            original = json.loads(text)
            draft = original.get("draft")
            state = json.loads(saved[uid])
            if "approval" in state or not state.get("commercial"):
                raise ValueError("Unsafe legacy approval or missing terms")
            if draft and (
                not isinstance(draft, str)
                or state.get("draft", {}).get("text") != draft
            ):
                raise ValueError(
                    "Unsupported legacy draft. Inspect the source before cutover."
                )
            reviews += int(bool(draft))
        if (
            conn.execute("PRAGMA foreign_key_check").fetchone()
            or conn.execute("PRAGMA integrity_check").fetchone()[0] != "ok"
        ):
            raise ValueError("Database integrity check failed")
    return {
        "messages": len(after),
        "unchanged": len(existing),
        "reviewRequired": reviews,
    }


def adopt(copy: Path, email: str):
    """Owner-approved offline cutover to a verified, unused agency workspace."""
    identities = IdentityDatabase(db.database)
    if not identities.path.is_file():
        raise ValueError("Register the agency owner before cutover")
    workspace = identities.one(
        "SELECT w.id FROM workspaces w JOIN users u ON w.owner=u.id WHERE u.email=? AND w.personal=0",
        email.strip().casefold(),
    )
    if not workspace:
        raise ValueError("No verified agency owner with this email")
    wid = workspace["id"]
    if identities.one("SELECT 1 FROM mailboxes WHERE workspace=?", wid):
        raise ValueError("Choose an unused workspace without a mailbox")
    with identities.connect(mode="ro") as conn:
        layout, template = starter(conn)
    target = db.db_path(wid)
    if not target.is_file():
        raise ValueError("Missing destination workspace. Verify your installation.")
    if target.resolve() == copy.resolve():
        raise ValueError("Use a separate migration copy")
    with closing(sqlite3.connect(copy.resolve().as_uri() + "?mode=ro", uri=True)) as source:
        if source.execute("SELECT 1 FROM outbox WHERE status IN ('pending','uncertain')").fetchone():
            raise ValueError("Reconcile pending delivery in the source before cutover")
        with closing(sqlite3.connect(target)) as destination:
            if destination.execute("SELECT 1 FROM sqlite_master WHERE type='table'").fetchone():
                tables = ("messages", "creators", "preferences", "definition_drafts", "migrations")
                if (any(destination.execute(f"SELECT 1 FROM {table}").fetchone() for table in tables)
                        or destination.execute("SELECT count(*) FROM templates").fetchone()[0] != 1
                        or json.loads(destination.execute("SELECT data FROM inquiry_layout").fetchone()[0]) != json.loads(layout)
                        or json.loads(destination.execute("SELECT data FROM templates").fetchone()[0]) != json.loads(template)):
                    raise ValueError("Destination contains workspace data or custom settings")
            source.backup(destination)
    return wid
