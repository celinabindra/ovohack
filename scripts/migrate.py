"""Upgrade an isolated SQLite backup and check it before changing OVOHACK_DB."""

import argparse
import json
import os
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from backend import db
from backend.services import inquiry_service


def migrate(source: Path, destination: Path):
    if not source.is_file():
        raise ValueError("Source database not found")
    with destination.open("xb"):
        pass
    with (
        sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True) as old,
        sqlite3.connect(destination) as copy,
    ):
        old.backup(copy)
        before = dict(copy.execute("SELECT id,data FROM messages"))
        edits = dict(copy.execute("SELECT id,data FROM edits"))
        upgraded = copy.execute(
            "SELECT count(*) FROM sqlite_master WHERE name='inquiries'"
        ).fetchone()[0]
        existing = (
            dict(copy.execute("SELECT id,data FROM inquiries")) if upgraded else {}
        )
    old.close()
    copy.close()
    previous = os.getenv("OVOHACK_DB")
    os.environ["OVOHACK_DB"] = str(destination)
    try:
        db.init_db()
        with db.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            inquiry_service.pin(conn)
            after = dict(conn.execute("SELECT id,data FROM messages"))
            saved = dict(conn.execute("SELECT id,data FROM inquiries"))
            if (
                before != after
                or saved.keys() != after.keys()
                or any(saved[k] != v for k, v in existing.items())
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
    finally:
        if previous is None:
            os.environ.pop("OVOHACK_DB", None)
        else:
            os.environ["OVOHACK_DB"] = previous


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    print(migrate(args.source, args.destination))
