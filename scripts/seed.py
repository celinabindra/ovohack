"""Fill the local database with the sample inbox data in data/seed/.

Run from the repo root:  python scripts/seed.py
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from backend import db  # noqa: E402

SEED_DIR = ROOT / "data" / "seed"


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


if __name__ == "__main__":
    counts = load_seed()
    print(f"Loaded {counts['creators']} creators and {counts['messages']} messages.")