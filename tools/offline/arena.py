"""Train, predict, evaluate and export separately. See docs/integration.md."""

import argparse
import json
import sys
import time
from collections import Counter
from pathlib import Path

OFFLINE = Path(__file__).resolve().parent
ROOT = OFFLINE.parents[1]
RUNS = OFFLINE / "runs"
sys.path.insert(0, str(ROOT / "src"))

from backend.adaption import COMPLETION_KEYS, _first, parse_completion, read_rows
from backend.config import Settings
from backend.db import Database
from backend.models.analysis import Prediction
from backend.prediction import predict, raw, save_json, to_inbox, train


def inputs(path):
    """Keep valid JSONL records when one line is damaged. Fail closed at export."""
    if path.suffix.lower() != ".jsonl":
        return read_rows(path)
    rows = []
    with path.open(encoding="utf-8-sig") as file:
        for line in file:
            if not line.strip():
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError:
                rows.append(None)
    return rows


def batch(rows, model, previous=None):
    results, errors, times = {}, {}, {}
    for index, row in enumerate(rows, 1):
        uid = f"row {index}"
        try:
            uid, prompt = raw(row)
            if uid in results or uid in errors:
                raise ValueError("Duplicate input ID")
            if uid in model["ids"]:
                raise ValueError("Training example in evaluation input")
            start = time.perf_counter()
            output = (
                predict(prompt, model if model.get("classes") else None)
                if not previous or uid not in previous
                else Prediction.model_validate(previous[uid])
            )
            results[uid] = output.model_dump()
            times[uid] = round((time.perf_counter() - start) * 1000, 3)
        except (ValueError, TypeError, OverflowError, AttributeError) as error:
            errors[uid] = str(error)
    return {"predictions": results, "errors": errors, "inference_ms": times}


def export(rows, predictions):
    ids = [raw(row)[0] for row in rows]
    if not ids or len(set(ids)) != len(ids) or set(ids) != set(predictions):
        raise ValueError("Export requires one unique prediction per input")
    return [
        {"id": uid, **Prediction.model_validate(predictions[uid]).model_dump()}
        for uid in ids
    ]


def evaluate(rows, predictions):
    total, hits, missing, misses = Counter(), Counter(), Counter(), {}
    for row in rows:
        try:
            uid, _ = raw(row)
        except (ValueError, TypeError):
            continue
        if uid not in predictions or not _first(row, COMPLETION_KEYS):
            continue
        expected = parse_completion(_first(row, COMPLETION_KEYS))
        for key in ("category", "scam_risk", "budget_usd", "priority", "brand_name"):
            if key not in expected:
                continue
            total[key] += 1
            value = predictions[uid][key]
            if value is None:
                missing[key] += 1
            if value == expected[key]:
                hits[key] += 1
            else:
                misses.setdefault(uid, []).append(key)
    return {
        "matches": {key: [hits[key], n] for key, n in total.items()},
        "missing": missing,
        "errors": misses,
    }


def load(rows, predictions, work=RUNS):
    from backend.services.graph import Services

    database = Database(Settings(ovohack_db=work / "inbox.db"))
    database.init_db()
    messages, creators = [], {}
    for index, row in enumerate(rows, 1):
        try:
            uid, prompt = raw(row)
            if uid not in predictions:
                continue
            creator, message = to_inbox(
                uid, prompt, Prediction.model_validate(predictions[uid]), index
            )
            creators[creator["id"]] = creator
            messages.append(message)
        except (ValueError, TypeError, AttributeError) as exc:
            print(f"Skipped row {index}: {exc}")
    database.upsert_creators(list(creators.values()))
    return Services(database).inquiries.import_messages(messages)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "action", choices=["train", "predict", "retry", "evaluate", "export", "load"]
    )
    parser.add_argument("--input", type=Path)
    parser.add_argument("--work", type=Path, default=RUNS)
    parser.add_argument("--output", type=Path, default=ROOT / "arena" / "answers.json")
    args = parser.parse_args()
    training = args.action == "train"
    rows = inputs(
        args.input
        or OFFLINE / "data" / "adaption" / ("train.jsonl" if training else "test.jsonl")
    )
    weights, saved = args.work / "model.json", args.work / "predictions.json"
    if training:
        save_json(weights, train(rows))
    elif args.action in ("predict", "retry"):
        old = (
            json.loads(saved.read_text(encoding="utf-8"))["predictions"]
            if args.action == "retry"
            else None
        )
        result = batch(rows, json.loads(weights.read_text(encoding="utf-8")), old)
        save_json(saved, result)
        print(
            len(result["predictions"]), "predictions.", len(result["errors"]), "errors."
        )
        if result["errors"]:
            print(list(result["errors"].items())[:3])
            sys.exit(1)
    else:
        run = json.loads(saved.read_text(encoding="utf-8"))
        preds = run["predictions"]
        if args.action == "load":
            print(load(rows, preds, args.work), "inquiries loaded.")
        elif args.action == "evaluate":
            report = evaluate(rows, preds)
            save_json(args.work / "evaluation.json", report)
            print(
                "Local exact matches",
                report["matches"],
                "missing",
                dict(report["missing"]),
            )
        else:
            if run["errors"]:
                sys.exit("Resolve prediction errors before exporting")
            save_json(args.output, export(rows, preds))
            print("Validated against the local Adaption schema:", args.output)
