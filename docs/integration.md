# Running Deal Desk

This build covers the manual Track 1 reply workflow. FastAPI owns workspace records and permissions. The app starts with an empty inbox, no AI calls and no sample data. An agency also starts with an empty roster. An independent creator gets their own profile.

## Local setup

Use Python 3.13+ and Node.js 22.18+ from the repository root.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e .
npm ci
```

Set the following environment variables in the API process. Keep secrets in a local secret store or process environment. This service reads environment variables directly.

| Variable | Purpose |
| --- | --- |
| `DEALDESK_ORIGIN` | Browser origin, default `http://localhost:5173`. Use exactly this origin in the browser and Google redirect settings. HTTPS enables the Secure cookie flag. |
| `OVOHACK_DB` | SQLite filename prefix, default `data/ovohack.db`. Keep the directory outside the public web root. |
| `SMTP_HOST`, `SMTP_FROM` | Required transactional sender for verification, password reset and invitations. |
| `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | STARTTLS on port 587 by default, implicit TLS on 465. Supply credentials when the relay requires them. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Web application OAuth client for the optional Gmail connection. |
| `DEALDESK_MAIL_KEY` | Persistent Fernet key for encrypting refresh tokens. Store separately from database backups. |

Generate the key once if using Gmail, then retain it securely across restarts.

```powershell
$env:DEALDESK_MAIL_KEY = python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Start the backend. Disable URL logging to keep OAuth callback parameters out of logs. Apply the same precaution at any reverse proxy.

```powershell
python -m uvicorn backend.main:app --app-dir src --host 127.0.0.1 --port 8000 --no-access-log
```

Run `npm run dev` in a second terminal. Open [Deal Desk](http://localhost:5173/inbox). Vite proxies `/api` to port 8000. Use the configured browser origin for all requests.

## Accounts and access

1. Choose **Create account**, enter a personal or company email, then open the single-use verification link within 30 minutes. Gmail and plus addresses are supported.
2. Set a name and password of at least 12 characters. Choose **Talent manager** to create an agency or **Creator** to open a personal workspace. A sign-in address identifies the user. Connecting a mailbox is a separate choice.
3. Managers use **Playbook → Add creator**. Leave the invitation unchecked to manage a profile directly. Invite now or later to grant the creator access to their assigned inquiries after acceptance.
4. Open the invitation while signed in with the invited email. New users can register first and reopen the invitation. Invitations expire after seven days. Resending replaces the previous link. Managers can cancel an outstanding invitation.
5. Use **Settings → My account → Workspace** to switch between owned and shared workspaces. A creator can require approval on their linked agency profile. A manager cannot turn off that requirement. **Unlink** ends access and preserves the profile. **Remove creator** also unassigns active inquiries and clears live drafts and approvals. Historical records remain in the agency. Personal records stay in the creator’s workspace.
6. On a personal inquiry, **Manager access** grants a linked manager access to that inquiry, including the conversation, terms and draft. Sending requires a separate selection. Choose **Private** to revoke. Unlinking revokes the corresponding grants.
7. **Forgot password** sends a single-use reset link valid for 30 minutes. A successful reset ends existing sessions. Sessions otherwise expire after seven days. Sign out from the account menu.

The API uses an HttpOnly session cookie and checks membership on each workspace request. The browser sends `X-Account` and `X-Workspace` for the selected account and workspace. Writes require `X-Deal-Desk: 1` and a matching browser origin. Legacy local switches and bearer tokens no longer grant access.

## First inquiry

Use **+** on the Inbox toolbar to enter a real inquiry manually. Select a creator or leave it unassigned until triage. The personal workspace uses its owner automatically. Choose the inquiry type, add terms, write a reply, and review the exact recipients and message. Approval saves a version. Manual inquiries support copying that version for use in an external mailbox.

Sign out and back in. Check **Drafts**, the commercial values and **History**. Editing a draft or its terms invalidates approval. A new message preserves existing terms and prompts review when needed. Resolve revision conflicts under **Review changes**. Copy any unsaved text from **Recovered edits** before leaving the tab. Queued approvals and delivery actions never replay automatically after conflict recovery.

## Gmail

Enable the Gmail API and configure a [Google web OAuth client](https://developers.google.com/identity/protocols/oauth2/web-server). For local development register `http://localhost:5173/api/gmail/callback`. If the Google application is in testing, add the intended Google accounts as test users.

1. The workspace owner opens **Settings → My account → Connect Gmail** and authorizes Gmail read and send scopes. Each workspace can connect one mailbox. A mailbox can be connected to only one workspace at a time.
2. Choose a dedicated Gmail label and **Save source**. Selecting **Entire inbox** imports all matching conversations on sync. Start with a small label for the first run. The OAuth read permission covers the mailbox. The label limits the app’s intake.
3. Choose **Sync Gmail**. The first sync imports matching threads. Later syncs use [Gmail history](https://developers.google.com/workspace/gmail/api/guides/sync), including updates to previously imported conversations. An expired history cursor triggers a rescan. No background sync runs. Incoming attachments download on demand while the original mailbox is connected.
4. An agency inquiry with no unique recipient match stays unassigned. Assign a creator before drafting. The connected mailbox remains the sender. Review To, Cc and Bcc, approve the version and explicitly confirm **Send via Gmail**. Only authorized handlers can send. New mail blocks stale sends.
5. For an uncertain attempt, use the thread’s **Sync Gmail** action to check Gmail for the original Message-ID. Deal Desk keeps the attempt locked if delivery cannot be confirmed. Avoid sending another copy from Gmail until the outcome is known.
6. Disconnect to stop access and retain saved inquiries. Reconnect the same mailbox to resume its threads. A different mailbox cannot send into the saved threads.

For a live acceptance check use two authorized test mailboxes. Place one genuine inquiry under the selected label, sync twice, verify a single inquiry, confirm an approved send, verify external receipt and reply from the other mailbox. Sync again and confirm the original thread reopens with the saved terms.

## Inquiry configuration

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

## Upgrade a copy

Stop writers, back up the database directory and keep the original. A legacy SQLite file is never assigned to the first person to register. For an offline rehearsal, provide a new destination filename.

```powershell
python scripts/migrate.py data/old.db data/upgrade-check.db
```

Inspect the counts, evidence, terms and history. Legacy text drafts require fresh review. For cutover, register the verified agency owner in a new unused workspace, stop the API and supply the same environment as the server. Use a fresh copy path and the actual owner email.

```powershell
python scripts/migrate.py data/old.db data/cutover.db --agency-owner $env:AGENCY_OWNER
```

This operator command copies the source into the specified empty agency after validation. It refuses occupied destinations and pending sends. Use only data belonging to that agency. Reissue invitations and connect Gmail separately. The identity database is named `<OVOHACK_DB>.identity.sqlite3`. Each workspace has a sibling file containing its immutable ID. Back up the complete set together while writers are stopped.

## Build checks

Run `npm run contracts` after backend schema changes. Check the result with `npm run contracts:check`, `npm run build` and `python -m compileall -q src/backend`.

## Offline competition evaluation and export

Keep competition files and databases separate from user workspaces. Install the optional model client with `python -m pip install -e ".[offline]"` only for offline model work. Run these commands after offline training and prediction. No running web server is needed.

```powershell
.\.venv\Scripts\Activate.ps1
python scripts/arena.py evaluate
python scripts/arena.py export
Get-FileHash arena\answers.json
```

- `train` uses labeled `data/adaption/train.jsonl`. `predict` reads the prompt and optional ID from `data/adaption/test.jsonl`. It combines a local text classifier with extraction rules and validates results with `backend.models.analysis.Prediction`. Missing IDs use a stable prompt hash. Reference completions stay out of inference.
- `data/runs/predictions.json` contains predictions, failures and per-record inference times. Correct invalid records and run `python scripts/arena.py retry` for missing predictions. Run `predict` again after changing a previously successful input or model. Use `--input` for a different JSONL file and a separate `--work` directory per run. Use the same inputs and directory for all downstream commands.
- `evaluate` compares available labels and writes `data/runs/evaluation.json`. `load` imports successful predictions into SQLite with sample timestamps and creator addresses. Human edits are stored separately. `export` reads the saved predictions independently of the inbox and rejects failures, missing IDs or duplicates. `--output` selects a different destination.
- `arena/answers.json` uses the **provisional local schema**, an array of objects with `id` and the twelve prediction fields. Confirm the official kit, input split, allowed fields, ID rules, packaging and validator before submitting. Treat local matches and inference times separately from Arena scores and human review time.

### Local validation on December 19, 2026

The supplied Adaption split produced 200 predictions with no processing failures. Exact matches out of 200 were 149 for category, 138 for risk, 131 for budget, 125 for brand and 111 for priority. Predictions omitted 83 budgets and four brand names. Compare individual errors in `data/runs/evaluation.json` before relying on any field. These figures are a development baseline on the examples used to refine the rules.

The median local inference took 0.617 ms per record. In a separate automated browser run with the writing assistant disabled, opening Inbox from Settings, selecting #1195, filling a prepared reply, reviewing and approving it took 1.005 seconds through **API · Saved**. That timing excludes human reading and writing. The approval survived reload. Repeating the import kept 200 records and exporting before and after the edit gave identical files.
