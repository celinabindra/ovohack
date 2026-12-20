"""Legacy inbox fixture for backend tests only."""

import json
from pathlib import Path

from backend import db
from backend.database.setup import migrate_all, seed_all
from backend.identity_db import IdentityDatabase

SEED_DIR = Path(__file__).parent / "fixtures"


def install_storage(tmp_path, monkeypatch):
    monkeypatch.setenv("OVOHACK_DB", str(tmp_path / "test.db"))
    identities = IdentityDatabase(db.database)
    migrate_all(identities)
    seed_all(identities)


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
