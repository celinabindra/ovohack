"""SQLite storage for workspace records, versioned definitions and inquiry edits.
"""

import json
import os
import sqlite3
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DB = ROOT / "data" / "ovohack.db"
workspace_id = ContextVar("workspace_id", default="local")

SCHEMA = """
CREATE TABLE IF NOT EXISTS creators (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    creator TEXT,
    received TEXT,
    data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS edits (
    id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS migrations (data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS templates (
    version INTEGER PRIMARY KEY, data TEXT NOT NULL, audit TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS inquiry_layout (
    id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS definition_drafts (
    actor TEXT PRIMARY KEY, data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS inquiries (
    id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    data TEXT NOT NULL, initial_terms TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS receipts (
    actor TEXT, id TEXT, payload TEXT NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY(actor,id)
);
CREATE TABLE IF NOT EXISTS outbox (
    id TEXT PRIMARY KEY, inquiry TEXT NOT NULL REFERENCES messages(id), version INTEGER NOT NULL,
    status TEXT NOT NULL, payload TEXT NOT NULL, log TEXT NOT NULL, UNIQUE(inquiry,version)
);
CREATE TABLE IF NOT EXISTS mail_threads (
    mailbox TEXT, thread TEXT, inquiry TEXT NOT NULL REFERENCES messages(id),
    PRIMARY KEY(mailbox,thread)
);
"""


def db_path() -> Path:
    path = Path(os.environ.get("OVOHACK_DB", DEFAULT_DB))
    name = workspace_id.get()
    return (
        path if name == "local" else path.with_name(f"{path.stem}.{name}{path.suffix}")
    )


@contextmanager
def connect():
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


DEFAULTS = Path(__file__).parent / "defaults"
DEFAULT_LAYOUT = json.loads((DEFAULTS / "inquiry.json").read_text(encoding="utf-8"))


def init_db() -> None:
    with connect() as conn:
        conn.executescript(SCHEMA)
        conn.execute(
            "INSERT OR IGNORE INTO inquiry_layout VALUES(1,?)",
            (json.dumps(DEFAULT_LAYOUT),),
        )
        template = DEFAULTS / "terms.json"
        conn.execute(
            "INSERT OR IGNORE INTO templates VALUES(1,?,?)",
            (
                template.read_text(encoding="utf-8"),
                json.dumps(
                    {"version": 1, "actor": "Deal Desk", "reason": "Default template"}
                ),
            ),
        )


def upsert_creators(creators: list[dict]) -> int:
    with connect() as conn:
        conn.executemany(
            "INSERT INTO creators (id, data) VALUES (?, ?) ON CONFLICT(id) DO NOTHING",
            [(c["id"], json.dumps(c)) for c in creators],
        )
    return len(creators)


def upsert_messages(messages: list[dict]) -> int:
    """Insert new messages without changing reviewed evidence on re-import."""
    with connect() as conn:
        conn.executemany(
            "INSERT INTO messages (id, creator, received, data) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(id) DO NOTHING",
            [
                (
                    m["id"],
                    m.get("creatorId") or m.get("creator"),
                    m.get("received"),
                    json.dumps(m),
                )
                for m in messages
            ],
        )
        from backend.workflow import pin

        pin(conn)
    return len(messages)


def count_messages() -> int:
    with connect() as conn:
        return conn.execute("SELECT COUNT(*) FROM messages").fetchone()[0]


def list_creators() -> list[dict]:
    with connect() as conn:
        rows = conn.execute("SELECT data FROM creators ORDER BY id").fetchall()
    return [json.loads(r["data"]) for r in rows]


def list_messages() -> list[dict]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT data FROM messages ORDER BY received DESC"
        ).fetchall()
    return [json.loads(r["data"]) for r in rows]


def get_message(message_id: str) -> dict | None:
    with connect() as conn:
        row = conn.execute(
            "SELECT data FROM messages WHERE id = ?", (message_id,)
        ).fetchone()
    return json.loads(row["data"]) if row else None
