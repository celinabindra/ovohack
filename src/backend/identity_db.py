"""Global identities. Attach this database to a workspace for atomic roster changes."""
import sqlite3
import time
from contextlib import closing, contextmanager

from .db import Database


class IdentityDatabase:
    def __init__(self, database: Database):
        self.database = database
        base = database.db_path("local")
        self.path = base.with_name(base.name + ".identity.sqlite3")

    def provision(self, conn, wid, profile, name, email):
        from .database.setup import migrate_schema, seed_workspace, starter

        config = starter(conn)
        with self.database.connect(wid, mode="rwc") as workspace:
            migrate_schema(workspace, "workspace")
            seed_workspace(workspace, *config)
            if profile:
                workspace.save_creator(dict(id=profile, name=name, address=email))

    @contextmanager
    def connect(self, *, mode="rw"):
        if mode == "rwc":
            self.path.parent.mkdir(parents=True, exist_ok=True)
        url = self.path.resolve().as_uri() + "?mode=" + mode
        with closing(sqlite3.connect(url, uri=True, timeout=10)) as conn:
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
