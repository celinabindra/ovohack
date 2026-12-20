# Running Deal Desk

The [architecture](architecture.md) describes the shared workflow. The [roadmap](mvp_roadmap.md) lists the submission checks. Use separate databases for sample data, imports and migration rehearsals.

## Start the frontend

From the repository root, use Node 22.18+ with built-in TypeScript stripping (tested with Node 26) and Python 3.13+.

```powershell
npm ci
npm run dev
```

Open [the demo inbox](http://localhost:5173/inbox). The demo reads fixtures once. Switching views or roles keeps edits, and reloading resets them. **Send · Demo** only adds a message to the thread.

Try Northline #1042 as Taylor. Check the quoted fee and confirm the currency only when known. Set the stage to Negotiating. Switch to Ava, require approval in Playbook and return to Taylor. Write a counter, request approval and check Waiting. As Ava, review the exact recipients and text, then approve or request changes. Back as Taylor, change a recipient and verify the reply needs fresh approval. After a simulated send, inspect the outgoing message and History. A new proposal needs a separate review before it can change agreed terms.

## Start the persistent workspace

In a second PowerShell window from the same root, create a virtual environment once. **Activate it in each new Python terminal.** The API also needs Node on PATH for the shared workflow rules.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ".[test]"
$env:OVOHACK_DB = Join-Path $PWD "data\local-review.db"
$env:OVOHACK_LOCAL = "1"
python scripts/arena.py train
python scripts/arena.py predict
python scripts/arena.py load
python -m uvicorn backend.main:app --app-dir src --host 127.0.0.1 --port 8000
```

For a shorter walkthrough with synthetic records, use `python scripts/seed.py` in place of the three Arena commands and choose a different database path. Re-importing an existing ID preserves the original message, analysis and human edits. To inspect a new prediction run in the UI, load it into a fresh database.

Open [the API inbox](http://localhost:5173/inbox?source=api). Check for **API · Saved**. Type a reply with the assistant disabled, switch inquiries and return. Preview a suggestion with assistance enabled and dismiss it. Review and approve the manual version. Reload, edit it, wait for Saved and reload again. The draft should remain editable with its earlier approval invalidated. To link a duplicate, close it with **Duplicate** and choose the original inquiry for that creator. Open the original from the closed inquiry or select **Unlink and reopen**. Both histories record the change. The server checks the revision of each record before linking.

Retry a failed connection or interrupted save. A revision conflict pauses the write queue. Choose **Review changes** to compare pending edits with the latest server state. **Use server version** refreshes the workspace and keeps accessible text under **Recovered edits** for the current session. Copy the text into a fresh draft and review it again. No queued approvals or other actions replay. **Discard and reload** drops all unsaved changes and recovered copies.

The local switch grants a single administrator access on this development server. Keep it on loopback. API mode uses server accounts and disables simulated sending, demo role switches, Playbook edits and local attachment uploads. The browser holds credentials in memory. A reload may require reauthentication.

## Evaluate and export

Run these commands after training and prediction. No running web server is needed.

```powershell
.\.venv\Scripts\Activate.ps1
python scripts/arena.py evaluate
python scripts/arena.py export
Get-FileHash arena\answers.json
```

- `train` uses labeled `data/adaption/train.jsonl`. `predict` reads the prompt and optional ID from `data/adaption/test.jsonl`. It combines a local text classifier with extraction rules and validates results with `backend.prediction.Prediction`. Missing IDs use a stable prompt hash. Reference completions stay out of inference.
- `data/runs/predictions.json` contains predictions, failures and per-record inference times. Correct invalid records and run `python scripts/arena.py retry` for missing predictions. Run `predict` again after changing a previously successful input or model. Use `--input` for a different JSONL file and a separate `--work` directory per run. Use the same inputs and directory for all downstream commands.
- `evaluate` compares available labels and writes `data/runs/evaluation.json`. `load` imports successful predictions into SQLite with sample timestamps and creator addresses. Human edits are stored separately. `export` reads the saved predictions independently of the inbox and rejects failures, missing IDs or duplicates. `--output` selects a different destination.
- `arena/answers.json` uses the **provisional local schema**, an array of objects with `id` and the twelve prediction fields. Confirm the official kit, input split, allowed fields, ID rules, packaging and validator before submitting. Treat local matches and inference times separately from Arena scores and human review time.

### Local validation on December 19, 2026

The supplied Adaption split produced 200 predictions with no processing failures. Exact matches out of 200 were 149 for category, 138 for risk, 131 for budget, 125 for brand and 111 for priority. Predictions omitted 83 budgets and four brand names. Compare individual errors in `data/runs/evaluation.json` before relying on any field. These figures are a development baseline on the examples used to refine the rules.

The median local inference took 0.617 ms per record. In a separate automated browser run with the writing assistant disabled, opening Inbox from Settings, selecting #1195, filling a prepared reply, reviewing and approving it took 1.005 seconds through **API · Saved**. That timing excludes human reading and writing. The approval survived reload. Repeating the import kept 200 records and exporting before and after the edit gave identical files.

## Accounts and configuration

For a private deployment unset `OVOHACK_LOCAL` and inject `OVOHACK_ACCOUNTS` through the server environment. It maps the lower-case SHA-256 hex digest of each random bearer token to an account. Use distinct high-entropy tokens, HTTPS and a secret store. Keep raw tokens out of URLs, fixture files and Git. A schematic entry for an account that can manage both inquiries and definitions is shown below.

```json
{
  "<token digest>": {
    "workspace": "local",
    "name": "Taylor Morgan",
    "role": "admin",
    "handler": true
  }
}
```

The `local` workspace uses `OVOHACK_DB` directly. Other workspace slugs use sibling files such as `local-review.team.db`. When importing data for one of these workspaces, point the import command to that file and restore the base path before starting the API.

| Role | Access |
| --- | --- |
| `manager` | Handles inquiries. Optional `creatorIds` limits the roster. |
| `creator` | Reads assigned records and reviews requests for its `creatorId`. Optional `canCorrectTerms: true` allows adding and correcting term values. This defaults to off in the API. Ava has this grant in the local demo. Only handlers can remove and restore terms or change stages. |
| `admin` | Configures terms. Requires explicit `handler: true` for inbox access. |
| `integration` | Uses the template API. |

Use unique account names, one handler per workspace and one reviewer login per creator. Removing reviewer access invalidates a pending request and preserves the draft. The server checks scope and expected revision before accepting edits. Use a new command ID per action and reuse it only when retrying that action.

Administrators manage **Settings → Inquiry configuration**. **General** sets workspace defaults, adds reusable type names and orders terms by type. The workspace response includes the layout. `PUT /api/templates/layout` checks the current layout version and preserves existing type names. Reload after a conflicting edit.

Under **Commercial terms**, start with the current version, edit a draft, inspect the preview and supply a publication reason. New records inherit the published definition. Existing records stay pinned unless selected for migration. Resolve incompatible field mappings in the preview. A rollback republishes an earlier definition as a new version. It preserves prior snapshots.

A definition can restrict availability with `inquiryTypes` and prefill an input with `defaultValue`. Groups support nested children and repeat unless `repeatable` is false. A complete default becomes the initial value on add. A currency-only default such as `{"amount":"","currency":"CAD"}` leaves the amount empty. Layout `defaults` supplies the fallback currency and duration unit, initially `USD` and `days`. Existing amounts keep their currency. An ambiguous email quote stays unresolved until the user chooses a currency.

Use a `terms` command with `op: "decide"` and a list of `decisions`. Each references a published field by `key` and supplies its `entry`. An added term can start with state `unknown`. Known values must validate against the pinned definition. Manual edits require no source or reason. The API rejects inline `field` definitions.

Removing a term sets its entry status to `retired`. Undo sends `op: "restore"`, the field key and its pre-removal revision. This restores just that entry. Incoming mail preserves current values. The separate `stage` edit accepts a deal stage or `No deal yet` to clear it.

| API route | Purpose |
| --- | --- |
| `GET /api/templates` | Inspect the active definition, draft, publication history and migrations. |
| `PUT /api/templates/draft` | Preview `expectedVersion` with `fields` or a `rollback` version. Submit `migrate` IDs and `mapping` separately against the published version. |
| `DELETE /api/templates/draft` | Discard this account’s draft. |
| `POST /api/templates/publish` | Submit the current `preview` fingerprint and `reason`. Refresh and preview again after a conflict. |

### Upgrade a copy

Stop writers first. The migration command requires a new destination file.

```powershell
.\.venv\Scripts\Activate.ps1
python scripts/migrate.py data/ovohack.db data/upgrade-check.db
```

Check the reported counts, review legacy drafts, compare source messages, evidence and activity, then point `OVOHACK_DB` at the verified copy. Text-only legacy approvals require fresh review. Retain the original file. For rollback, stop writers and delivery, reconcile pending sends, preserve the newer database and switch back to the original with the matching application version.

### Optional Gmail delivery

Delivery is off by default. The connector requires explicit accounts and an operator-supplied `OVOHACK_GMAIL` JSON mapping from workspace to inquiry ID to `{mailbox, thread, original, token}`. Use a real creator address matching the mailbox, the Gmail thread and original message IDs, and an OAuth access token for that mailbox. Token provisioning and renewal are external. Sample addresses are unsuitable for live delivery.

**Sync** retrieves new plain-text replies from the original sender on the bound thread. The server checks mailbox, sender, subject and original message. Review missing text and unexpected senders directly in Gmail. Only enable `OVOHACK_DELIVERY=gmail` after validating the mapping and permissions on a controlled mailbox. A send requires a separate explicit action on the approved version.

Inspect `GET /api/messages/{id}/delivery` for the log. A definitive failure retains the draft. For pending or uncertain outcomes, sync to reconcile the outgoing Message-ID before any retry. An inconclusive lookup keeps delivery blocked. To disable new sends, remove `OVOHACK_DELIVERY` and restart, keeping the binding for reconciliation.

## Checks

```powershell
.\.venv\Scripts\Activate.ps1
node --test tests/frontend/*.test.mjs
npm run build
python -m pytest -q tests/backend
```

The tests simulate provider responses. A live mailbox test, official kit validation, an uncoached teammate walkthrough and the [release checklist](mvp_roadmap.md) remain separate release steps.
