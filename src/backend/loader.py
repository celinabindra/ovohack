"""Load inbox data into SQLite.

The seed files use the same format as the React mock data:
creators.json, conversations.json and analyses.json. Each conversation is
joined with the analysis that has the same id.
"""

import json
from pathlib import Path

from backend import db

SEED_DIR = db.ROOT / "data" / "seed"


def _read(path: Path) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8"))


def load_seed(seed_dir: Path = SEED_DIR) -> dict[str, int]:
    db.init_db()
    creators = _read(seed_dir / "creators.json")
    conversations = _read(seed_dir / "conversations.json")
    analyses = {a["id"]: a for a in _read(seed_dir / "analyses.json")}
    messages = [{**c, **analyses.get(c["id"], {})} for c in conversations]
    return {
        "creators": db.upsert_creators(creators),
        "messages": db.upsert_messages(messages),
    }


def ensure_seeded() -> None:
    """Fill an empty database with the seed data so the app works on first run."""
    db.init_db()
    if db.count_messages() == 0 and SEED_DIR.exists():
        load_seed()
