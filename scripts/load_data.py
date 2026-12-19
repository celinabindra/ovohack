"""Load the seed data into the local database.

Run from the repo root:  python scripts/load_data.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from backend.loader import load_seed  # noqa: E402

if __name__ == "__main__":
    counts = load_seed()
    print(f"Loaded {counts['creators']} creators and {counts['messages']} messages.")
