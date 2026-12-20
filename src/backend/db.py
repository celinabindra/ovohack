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


class Repository(sqlite3.Connection):
    """Workspace queries on a single transaction-scoped connection."""

    def preferences(self, actor):
        row = self.execute("SELECT data FROM preferences WHERE actor=?", (actor,)).fetchone()
        return json.loads(row[0]) if row else {}

    def save_preferences(self, actor, data):
        self.execute("INSERT OR REPLACE INTO preferences VALUES(?,?)", (actor, json.dumps(data)))

    def save_creator(self, profile):
        self.execute(
            "INSERT INTO creators(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
            (profile["id"], json.dumps(profile)),
        )

    def assigned_creator(self, uid):
        return self.execute(
            "SELECT json_extract(data, '$.creatorId') FROM inquiries WHERE id=?", (uid,)
        ).fetchone()

    def bind_thread(self, mailbox, thread, uid):
        return self.execute(
            "INSERT OR IGNORE INTO mail_threads VALUES(?,?,?)", (mailbox, thread, uid)
        )

    def thread_owner(self, mailbox, thread):
        return self.execute(
            "SELECT inquiry FROM mail_threads WHERE mailbox=? AND thread=?", (mailbox, thread)
        )

    def job(self, command):
        return self.execute(
            "SELECT * FROM outbox WHERE id=?", (command,)
        )

    def update_job(self, status, log, command):
        return self.execute(
            "UPDATE outbox SET status=?,log=? WHERE id=?", (status, log, command)
        )

    def version_job(self, uid, version):
        return self.execute(
            "SELECT * FROM outbox WHERE inquiry=? AND version=?", (uid, version)
        )

    def conflicting_job(self, command, uid):
        return self.execute(
            "SELECT 1 FROM outbox WHERE id=? OR (inquiry=? AND status IN ('pending','uncertain'))", (command, uid)
        )

    def save_job(self, command, uid, version, status, payload, log):
        return self.execute(
            "INSERT OR REPLACE INTO outbox VALUES(?,?,?,?,?,?)", (command, uid, version, status, payload, log)
        )

    def jobs(self, uid):
        return self.execute(
            "SELECT * FROM outbox WHERE inquiry=? ORDER BY version", (uid,)
        )

    def unresolved_job(self, uid):
        return self.execute(
            "SELECT * FROM outbox WHERE inquiry=? AND status IN ('pending','uncertain')", (uid,)
        )

    def inquiries(self):
        return self.execute(
            "SELECT * FROM inquiries"
        )

    def pending_jobs(self):
        return self.execute(
            "SELECT inquiry FROM outbox WHERE status IN ('pending','uncertain')"
        )

    def save_layout(self, data):
        return self.execute(
            "INSERT OR REPLACE INTO inquiry_layout VALUES(1,?)", (data,)
        )

    def migrations(self):
        return self.execute(
            "SELECT data FROM migrations ORDER BY rowid DESC"
        )

    def versions(self):
        return self.execute(
            "SELECT audit FROM templates ORDER BY version DESC"
        )

    def save_draft(self, actor, data):
        return self.execute(
            "INSERT OR REPLACE INTO definition_drafts VALUES(?,?)", (actor, data)
        )

    def definition_draft(self, actor):
        return self.execute(
            "SELECT data FROM definition_drafts WHERE actor=?", (actor,)
        )

    def save_migration(self, audit):
        return self.execute(
            "INSERT INTO migrations(data) VALUES(?)", (audit,)
        )

    def publish_template(self, version, data, audit):
        return self.execute(
            "INSERT INTO templates VALUES(?,?,?)", (version, data, audit)
        )

    def delete_draft(self, actor):
        return self.execute(
            "DELETE FROM definition_drafts WHERE actor=?", (actor,)
        )

    def layout(self):
        return self.execute(
            "SELECT data FROM inquiry_layout WHERE id=1"
        )

    def template(self, version):
        return self.execute(
            "SELECT data FROM templates WHERE version=COALESCE(?,(SELECT max(version) FROM "
            "templates))", (version,)
        )

    def uninitialized(self):
        return self.execute(
            "SELECT rowid,* FROM messages WHERE id NOT IN (SELECT id FROM inquiries)"
        )

    def legacy_edit(self, uid):
        return self.execute(
            "SELECT data FROM edits WHERE id=?", (uid,)
        )

    def insert_inquiry(self, uid, state, initial):
        return self.execute(
            "INSERT INTO inquiries VALUES(?,?,?)", (uid, state, initial)
        )

    def replace_initial(self, state, initial, uid):
        return self.execute(
            "UPDATE inquiries SET data=?, initial_terms=? WHERE id=?", (state, initial, uid)
        )

    def update_message(self, message, uid):
        return self.execute(
            "UPDATE messages SET data=? WHERE id=?", (message, uid)
        )

    def creators(self):
        return self.execute(
            "SELECT id,data FROM creators ORDER BY id"
        )

    def message(self, uid):
        return self.execute(
            "SELECT rowid,* FROM messages WHERE id=?", (uid,)
        )

    def inquiry(self, uid):
        return self.execute(
            "SELECT * FROM inquiries WHERE id=?", (uid,)
        )

    def update_inquiry(self, state, uid):
        return self.execute(
            "UPDATE inquiries SET data=? WHERE id=?", (state, uid)
        )

    def pending_reviews(self):
        return self.execute(
            "SELECT i.id,i.data,m.creator FROM inquiries i JOIN messages m ON m.id=i.id WHERE "
            "(json_extract(i.data,'$.approval.status')='requested' OR "
            "json_extract(i.data,'$.approval.by')='creator' OR "
            "json_extract(i.data,'$.reviewerLost')=1) AND NOT EXISTS(SELECT 1 FROM outbox WHERE "
            "inquiry=i.id AND status IN ('pending','uncertain'))"
        )

    def references(self):
        return self.execute(
            "SELECT id,COALESCE(json_extract(data,'$.number'),rowid+1000) AS number FROM messages "
            "ORDER BY rowid"
        )

    def workspace_rows(self):
        return self.execute(
            "SELECT m.rowid,m.*,i.data AS state FROM messages m JOIN inquiries i ON i.id=m.id ORDER"
            " BY received DESC,m.id"
        )

    def latest_job(self, uid):
        return self.execute(
            "SELECT status,version FROM outbox WHERE inquiry=? ORDER BY version DESC LIMIT 1", (uid,)
        )

    def delivery_pending(self, uid):
        return self.execute(
            "SELECT 1 FROM outbox WHERE inquiry=? AND status IN ('pending','uncertain')", (uid,)
        )

    def receipt(self, actor, command):
        return self.execute(
            "SELECT * FROM receipts WHERE actor=? AND id=?", (actor, command)
        )

    def save_receipt(self, actor, command, payload, revision):
        return self.execute(
            "INSERT INTO receipts VALUES(?,?,?,?)", (actor, command, payload, revision)
        )


DEFAULTS = Path(__file__).parent / "defaults"
DEFAULT_LAYOUT = json.loads((DEFAULTS / "inquiry.json").read_text(encoding="utf-8"))


class Database:
    """Resolve the workspace from the current request for each transaction."""

    def db_path(self, workspace=None) -> Path:
        path = Path(os.environ.get("OVOHACK_DB", DEFAULT_DB))
        name = workspace or workspace_id.get()
        return (
            path if name == "local" else path.with_name(f"{path.stem}.{name}{path.suffix}")
        )

    @contextmanager
    def connect(self):
        path = self.db_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(path, factory=Repository)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    def init_db(self) -> None:
        with self.connect() as conn:
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            if version == 1:
                return
            if version > 1:
                raise RuntimeError("The database was upgraded by a newer Deal Desk version")
            conn.executescript("BEGIN IMMEDIATE;\n" + SCHEMA)
            conn.execute("CREATE TABLE IF NOT EXISTS preferences(actor TEXT PRIMARY KEY, data TEXT NOT NULL)")
            conn.execute("CREATE INDEX IF NOT EXISTS messages_creator ON messages(creator, received)")
            conn.execute("PRAGMA user_version=1")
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

    def upsert_creators(self, creators: list[dict]) -> int:
        with self.connect() as conn:
            conn.executemany(
                "INSERT INTO creators (id, data) VALUES (?, ?) ON CONFLICT(id) DO NOTHING",
                [(c["id"], json.dumps(c)) for c in creators],
            )
        return len(creators)

    def upsert_messages(self, messages: list[dict], pin) -> int:
        """Insert new messages without changing reviewed evidence on re-import."""
        with self.connect() as conn:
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
            pin(conn)
        return len(messages)

    def count_messages(self) -> int:
        with self.connect() as conn:
            return conn.execute("SELECT COUNT(*) FROM messages").fetchone()[0]

    def list_creators(self) -> list[dict]:
        with self.connect() as conn:
            rows = conn.execute("SELECT data FROM creators ORDER BY id").fetchall()
        return [json.loads(r["data"]) for r in rows]

    def list_messages(self) -> list[dict]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT data FROM messages ORDER BY received DESC"
            ).fetchall()
        return [json.loads(r["data"]) for r in rows]

    def get_message(self, message_id: str) -> dict | None:
        with self.connect() as conn:
            row = conn.execute(
                "SELECT data FROM messages WHERE id = ?", (message_id,)
            ).fetchone()
        return json.loads(row["data"]) if row else None


# Offline importers use the same database and pinning code as the application.
database = Database()
db_path = database.db_path
connect = database.connect
init_db = database.init_db
upsert_creators = database.upsert_creators
count_messages = database.count_messages
list_creators = database.list_creators
list_messages = database.list_messages
get_message = database.get_message


def upsert_messages(messages):
    from backend.services.graph import Services

    return Services(database).inquiries.import_messages(messages)
