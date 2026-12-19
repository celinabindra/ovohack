"""Split the Adaption dataset and load the training rows into the inbox.

Run from the repo root:
    python scripts/load_adaption.py data/raw.jsonl

Replaces whatever is in the inbox. Writes data/adaption/train.jsonl and data/adaption/test.jsonl (80/20, same
split every run), then loads training rows into the database. The test rows
are kept out of the inbox so accuracy can be measured honestly.

By default only the first 80 training emails go into the inbox so the demo
stays readable. Use --inbox 0 to load all of them:
    python scripts/load_adaption.py data/raw.jsonl --inbox 0
"""

import argparse

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from backend import db  # noqa: E402
from backend.adaption import convert_rows, read_rows, split_rows  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "data" / "adaption"


def main(path: str, inbox: int) -> None:
    rows = read_rows(Path(path))
    train, test = split_rows(rows)
    OUT.mkdir(parents=True, exist_ok=True)
    for name, part in (("train", train), ("test", test)):
        with open(OUT / f"{name}.jsonl", "w", encoding="utf-8") as file:
            file.writelines(json.dumps(row) + "\n" for row in part)

    creators, conversations, analyses, errors = convert_rows(train)
    if inbox:
        conversations, analyses = conversations[:inbox], analyses[:inbox]
        used = {c["creatorId"] for c in conversations}
        creators = [c for c in creators if c["id"] in used]
    by_id = {a["id"]: a for a in analyses}
    messages = [{**c, **by_id[c["id"]]} for c in conversations]
    db.init_db()
    db.clear_inbox()
    db.upsert_creators(creators)
    db.upsert_messages(messages)

    print(f"Read {len(rows)} rows: {len(train)} train, {len(test)} test.")
    print(f"Loaded {len(messages)} messages and {len(creators)} creators into the inbox.")
    if errors:
        print(f"Skipped {len(errors)} rows that could not be read:")
        for error in errors[:10]:
            print("  " + error)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("path", help="Adaption export (.json or .jsonl)")
    parser.add_argument("--inbox", type=int, default=80, help="emails to show in the inbox; 0 = all")
    args = parser.parse_args()
    main(args.path, args.inbox)
