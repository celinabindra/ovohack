"""Global identities. Attach this database to a workspace for atomic roster changes."""
import sqlite3
import time
from contextlib import closing, contextmanager

from .db import Database


SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspaces (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
 personal INTEGER NOT NULL, profile TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
 digest TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS challenges (
 digest TEXT PRIMARY KEY, email TEXT NOT NULL, purpose TEXT NOT NULL,
 expires INTEGER NOT NULL, UNIQUE(email,purpose)
);
CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, until INTEGER NOT NULL, count INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invitations (
 digest TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id), creator TEXT NOT NULL,
 email TEXT NOT NULL, expires INTEGER NOT NULL, UNIQUE(workspace,creator)
);
CREATE TABLE IF NOT EXISTS memberships (
 workspace TEXT NOT NULL REFERENCES workspaces(id), creator TEXT NOT NULL,
 user TEXT NOT NULL REFERENCES users(id), PRIMARY KEY(workspace,creator), UNIQUE(workspace,user)
);
CREATE TABLE IF NOT EXISTS grants (
 workspace TEXT NOT NULL REFERENCES workspaces(id), inquiry TEXT NOT NULL,
 agency TEXT NOT NULL, creator TEXT NOT NULL, send INTEGER NOT NULL,
 PRIMARY KEY(workspace,inquiry,agency),
 FOREIGN KEY(agency,creator) REFERENCES memberships(workspace,creator) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS oauth_states (
 digest TEXT PRIMARY KEY, workspace TEXT NOT NULL, session TEXT NOT NULL REFERENCES sessions(digest) ON DELETE CASCADE,
 verifier TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mailboxes (
 workspace TEXT PRIMARY KEY REFERENCES workspaces(id), address TEXT NOT NULL UNIQUE,
 secret BLOB NOT NULL, label TEXT NOT NULL DEFAULT '', cursor TEXT, synced TEXT
);
"""


class IdentityDatabase:
    def __init__(self, database: Database):
        self.database = database
        base = database.db_path("local")
        self.path = base.with_name(base.name + ".identity.sqlite3")

    def initialize(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as conn:
            conn.executescript(SCHEMA)

    @contextmanager
    def connect(self):
        with closing(sqlite3.connect(self.path, timeout=10)) as conn:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys=ON")
            with conn:
                yield conn

    @contextmanager
    def joint(self):
        # Both databases use SQLite's rollback journal on the same volume.
        with self.database.connect() as conn:
            conn.execute("ATTACH DATABASE ? AS identity", (str(self.path),))
            conn.execute("BEGIN IMMEDIATE")
            yield conn

    def one(self, query, *params):
        with self.connect() as conn:
            return conn.execute(query, params).fetchone()

    def rows(self, query, *params):
        with self.connect() as conn:
            return conn.execute(query, params).fetchall()

    def throttle(self, key, limit, seconds):
        with self.connect() as conn:
            now = int(time.time())
            conn.execute("DELETE FROM attempts WHERE until<=?", (now,))
            row = conn.execute(
                "INSERT INTO attempts VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count",
                (key, now + seconds),
            ).fetchone()
            return row["count"] <= limit
