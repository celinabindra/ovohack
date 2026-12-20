"""Measure how accurate the AI is on held-out Adaption test emails.

Run from the repo root:
    python scripts/evaluate.py            # 30 test emails with the AI
    python scripts/evaluate.py -n 100     # more emails
    python scripts/evaluate.py --rules    # the rules-only backup, no API calls

Uses the test split (data/adaption/test.jsonl) that never goes into the inbox,
so the score is honest. Writes every prediction to data/adaption/eval_results.json.
"""

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from backend.services import analysis_service as ai  # noqa: E402
from backend.adaption import (  # noqa: E402
    COMPLETION_KEYS, PROMPT_KEYS, _first, parse_completion, parse_creator, parse_email, read_rows, split_rows,
)

TEST_FILE = ROOT / "data" / "adaption" / "test.jsonl"
RAW_FILE = ROOT / "data" / "raw.json"
OUT = ROOT / "data" / "adaption" / "eval_results.json"


def test_rows() -> list[dict]:
    if TEST_FILE.exists():
        return read_rows(TEST_FILE)
    return split_rows(read_rows(RAW_FILE))[1]


def budget_matches(expected, predicted) -> bool:
    if not expected:
        return not predicted
    return bool(predicted) and abs(float(predicted) - float(expected)) <= max(1.0, 0.01 * float(expected))


def main(count: int, rules_only: bool) -> None:
    rows = test_rows()[:count]
    if not rules_only:
        print(f"Using model {ai.model_name()}. Each email takes a few seconds...", flush=True)
    client = None if rules_only else ai.make_client()
    results, scores = [], {"category": 0, "scam": 0, "budget": 0}
    for number, row in enumerate(rows, start=1):
        prompt = str(_first(row, PROMPT_KEYS) or "")
        expected = parse_completion(_first(row, COMPLETION_KEYS))
        email, creator = parse_email(prompt), parse_creator(prompt)
        if rules_only:
            predicted, source = ai.rules_analysis(email, creator), "rules"
        else:
            predicted, source = ai.analyze_email(email, creator, client)
        checks = {
            "category": str(predicted.get("category")).lower() == str(expected.get("category")).lower(),
            "scam": (str(predicted.get("scam_risk")).lower() == "high")
            == (str(expected.get("scam_risk")).lower() == "high"),
            "budget": budget_matches(expected.get("budget_usd"), predicted.get("budget_usd")),
        }
        for key, ok in checks.items():
            scores[key] += ok
        results.append({"subject": email["subject"], "source": source, "checks": checks,
                        "expected": expected, "predicted": predicted})
        mark = "ok " if checks["category"] else "MISS"
        print(f"[{number:>3}/{len(rows)}] {mark} {source:5} expected={expected.get('category')!s:14} "
              f"got={predicted.get('category')}", flush=True)
        if predicted.get("fallback_reason"):
            print(f"        AI failed: {predicted['fallback_reason']}", flush=True)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(results, indent=2), encoding="utf-8")
    total = len(rows) or 1
    print()
    print(f"Category accuracy:   {scores['category'] / total:.0%}")
    print(f"High-risk scam flag: {scores['scam'] / total:.0%}")
    print(f"Budget extracted:    {scores['budget'] / total:.0%}")
    print(f"Used the AI on {sum(r['source'] == 'ai' for r in results)} of {len(rows)} emails.")
    print(f"Details saved to {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("-n", type=int, default=30, help="how many test emails to score")
    parser.add_argument("--rules", action="store_true", help="score the rules-only backup without API calls")
    args = parser.parse_args()
    main(args.n, args.rules)
