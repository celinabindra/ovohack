"""SQLite storage for creators, inbox messages and saved edits.

Each record is stored as JSON so the API returns exactly the shape the
React inbox already uses for its mock data.
"""

import json
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DB = ROOT / "data" / "ovohack.db"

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
"""


def db_path() -> Path:
    return Path(os.environ.get("OVOHACK_DB", DEFAULT_DB))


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


def init_db() -> None:
    with connect() as conn:
        conn.executescript(SCHEMA)


def upsert_creators(creators: list[dict]) -> int:
    with connect() as conn:
        conn.executemany(
            "INSERT INTO creators (id, data) VALUES (?, ?) "
            "ON CONFLICT(id) DO UPDATE SET data = excluded.data",
            [(c["id"], json.dumps(c)) for c in creators],
        )
    return len(creators)


def upsert_messages(messages: list[dict]) -> int:
    """Insert or update messages. Running it twice never creates duplicates."""
    with connect() as conn:
        conn.executemany(
            "INSERT INTO messages (id, creator, received, data) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(id) DO UPDATE SET creator = excluded.creator, "
            "received = excluded.received, data = excluded.data",
            [(m["id"], m.get("creatorId") or m.get("creator"), m.get("received"), json.dumps(m)) for m in messages],
        )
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
        rows = conn.execute("SELECT data FROM messages ORDER BY received DESC").fetchall()
    return [json.loads(r["data"]) for r in rows]


def get_message(message_id: str) -> dict | None:
    with connect() as conn:
        row = conn.execute("SELECT data FROM messages WHERE id = ?", (message_id,)).fetchone()
    return json.loads(row["data"]) if row else None


def get_edits() -> dict[str, dict]:
    with connect() as conn:
        rows = conn.execute("SELECT id, data FROM edits").fetchall()
    return {r["id"]: json.loads(r["data"]) for r in rows}


def save_edit(message_id: str, patch: dict) -> dict:
    """Merge a partial edit into what is already saved and return the result."""
    with connect() as conn:
        row = conn.execute("SELECT data FROM edits WHERE id = ?", (message_id,)).fetchone()
        merged = {**(json.loads(row["data"]) if row else {}), **patch}
        conn.execute(
            "INSERT INTO edits (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET "
            "data = excluded.data, updated_at = CURRENT_TIMESTAMP",
            (message_id, json.dumps(merged)),
        )
    return merged


def clear_inbox() -> None:
    """Remove all messages, creators and edits before loading a new dataset."""
    with connect() as conn:
        conn.execute("DELETE FROM edits")
        conn.execute("DELETE FROM messages")
        conn.execute("DELETE FROM creators")
