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

The editable install puts `dealdesk` in the active virtual environment. Start each command from the same directory. Settings load from the process environment and an optional local `.env` file, with process values taking precedence. Use [the example](../.env.example) as a starting point. Keep credentials out of version control.

| Variable | Purpose |
| --- | --- |
| `DEALDESK_ENVIRONMENT` | Defaults to `development`. Production requires Google verification for sign-up and an HTTPS browser origin. |
| `DEALDESK_LOG_LEVEL` | One of `debug`, `info`, `warning` or `error`. Defaults to `info`. |
| `DEALDESK_SEED_DIR` | Optional directory containing `inquiry.json` and `terms.json` for first installation. Defaults to the packaged definitions. |
| `DEALDESK_ORIGIN` | Browser origin, default `http://localhost:5173`. Use exactly this origin in the browser and Google redirect settings. HTTPS enables the Secure cookie flag. |
| `OVOHACK_DB` | SQLite filename prefix, default `data/ovohack.db`. Keep the directory outside the public web root. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google web application client for sign-up verification and optional Gmail authorization. Configure both together. |
| `DEALDESK_MAIL_KEY` | Required only to connect Gmail. Persistent Fernet key for encrypting refresh tokens. Store separately from database backups. |

Create a [Google web OAuth client](https://developers.google.com/identity/protocols/oauth2/web-server). Register `http://localhost:5173/api/gmail/callback` locally, or the same path on your deployed browser origin. Both flows use this redirect. Add your intended Google accounts as test users while the OAuth app is in testing. Sign-up requests only `openid email profile`. You can skip the Gmail API setup for a manual inbox.

Generate the key once if using Gmail, then retain it securely across restarts.

```powershell
$env:DEALDESK_MAIL_KEY = python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

## Install and run

Development can start without a Google client for offline work. Existing password logins still work. New users need Google verification to register. The API disables access logs to keep OAuth parameters out of logs. Apply the same precaution at any reverse proxy.

**Upgrades** — Back up storage before migrating. Existing Deal Desk passwords and workspace ownership are preserved. After migration, sign in again. Anyone from the Google-only preview without a password can use **Sign up** once with the same Google account to set their first password. This keeps their original workspace. A matching email alone cannot link an account.

```powershell
dealdesk install
dealdesk status
dealdesk run
```

`dealdesk install` combines two steps. You can also run them independently.

| Command | Effect |
| --- | --- |
| `dealdesk migrate` | Apply numbered SQL migrations to the identity database and registered workspace files. Each file tracks its own schema version. |
| `dealdesk seed` | Validate and store the starter layout and template when missing. Complete setup of older workspaces without replacing published definitions, values or preferences. |
| `dealdesk status` | Check storage and print workspace count and provider configuration. This command does no provisioning and makes no network calls. |
| `dealdesk run` | Start the API on `127.0.0.1:8000`. Use `--host` or `--port` to override the binding. Startup checks readiness and stops on missing setup. |

For an upgrade, stop writers, back up the identity file and all workspace databases together, then run `dealdesk install`. Each file commits independently, so rerun the command after fixing a failed step. A schema newer than this build requires a compatible application version. A standalone legacy file requires the explicit backup migration below.

To customize a fresh deployment, copy both files from [defaults](../src/backend/defaults) and set `DEALDESK_SEED_DIR` before the first install. Both definitions must start at version 1. Registration provisions a workspace from the stored configuration and creates a profile only for a personal owner. Later edits to the files have no effect on stored configuration. Use Settings to publish changes inside a workspace.

Run `npm run dev` in a second terminal. Open [Deal Desk](http://localhost:5173/inbox). Vite proxies `/api` to port 8000. Use the configured browser origin for all requests.

## Accounts and access

1. Choose **Get started** or **Sign up**, then **Creator** for a personal workspace or **Talent manager** for an agency. Use **Continue with Google** to verify your personal or company email. Confirm your name, enter a team name if needed and set a Deal Desk password of at least 15 characters. Complete this step within ten minutes of verification.
2. Returning users choose **Log in** with their verified email and Deal Desk password. No SMTP sender or Google app password is needed. Self-service password recovery is currently unavailable. Repeating sign-up cannot replace a password.
3. Managers use **Playbook → Add creator**. Enter the exact email shown by the creator's Google account. Select **Create an invitation link** now or create one on the saved profile later. Use **Copy link** and share it privately. The app shows the URL only when generated. **Replace link** invalidates the previous link. You can cancel an invitation at any time.
4. Open the invitation in the same browser tab throughout login or sign-up and workspace setup. The invited account can accept or decline. If the wrong account is active, use **Switch account**. Links expire after seven days and work once. For tests on one machine, use separate browser profiles. A localhost link only works on the machine running the app.
5. Use **Settings → My account → Workspace** to switch between owned and shared workspaces. A creator can require approval on their linked agency profile. A manager cannot turn off that requirement. **Unlink** ends access and preserves the profile. **Remove creator** also unassigns active inquiries and clears live drafts and approvals. Historical records remain in the agency. Personal records stay in the creator’s workspace.
6. On a personal inquiry, **Manager access** grants a linked manager access to that inquiry, including the conversation, terms and draft. Sending requires a separate selection. Choose **Private** to revoke. Unlinking revokes the corresponding grants.
7. Sign out of Deal Desk from the account menu. Sessions expire after seven days.

The API uses an HttpOnly session cookie and checks membership on each workspace request. The browser sends `X-Account` and `X-Workspace` for the selected account and workspace. Writes require `X-Deal-Desk: 1` and a matching browser origin. Legacy local switches and bearer tokens no longer grant access.

## First inquiry

Use **+** on the Inbox toolbar to enter a real inquiry manually. Select a creator or leave it unassigned until triage. The personal workspace uses its owner automatically. Choose the inquiry type, add terms, write a reply, and review the exact recipients and message. Approval saves a version. Manual inquiries support copying that version for use in an external mailbox.

Sign out and back in. Check **Drafts**, the commercial values and **History**. Editing a draft or its terms invalidates approval. A new message preserves existing terms and prompts review when needed. Resolve revision conflicts under **Review changes**. Copy any unsaved text from **Recovered edits** before leaving the tab. Queued approvals and delivery actions never replay automatically after conflict recovery.

## Gmail

Enable the Gmail API on the same Google project and configure `DEALDESK_MAIL_KEY` before starting the API.

1. The workspace owner opens **Settings → My account → Connect Gmail** and authorizes Gmail read and send scopes. Each workspace can connect one mailbox. A mailbox can be connected to only one workspace at a time.
2. Choose **Entire inbox** or a specific Gmail label. The first entire-inbox scan looks for conversations in Inbox from the past 30 days. A custom label imports matching threads without the date limit or relevance filter. A thread includes earlier messages and future replies, even if archived. Gmail drafts, Trash and Gmail's own Spam folder are excluded. The OAuth permission covers the mailbox. The source controls which new threads Deal Desk reads in full.
3. Choose whether to **Sync automatically every 5 minutes** and click **Save settings**. Existing connections stay manual until enabled. **Sync Gmail** runs immediately. An API worker checks for due mailboxes while the server runs. Later syncs use [Gmail history](https://developers.google.com/workspace/gmail/api/guides/sync) and rescan the selected source and previously imported threads if the cursor expires. Check Settings for last sync and connection errors. Incoming attachments download on demand.
4. An agency inquiry with no unique recipient match stays unassigned. Assign a creator before drafting. The connected mailbox remains the sender. Review To, Cc and Bcc, approve the version and explicitly confirm **Send via Gmail**. Only authorized handlers can send. New mail blocks stale sends.
5. For an uncertain attempt, use the thread’s **Sync Gmail** action to check Gmail for the original Message-ID. Deal Desk keeps the attempt locked if delivery cannot be confirmed. Avoid sending another copy from Gmail until the outcome is known.
6. Disconnect to stop access and retain saved inquiries. Reconnect the same mailbox to resume its threads. A different mailbox cannot send into the saved threads.

### What goes into the inbox

- New offers go to **Action needed**. Unclear mail gets **Needs review**. Assign a creator or move the status out of New after review. High-risk mail goes to **Spam**, where **Not spam** reverses that decision. **All** excludes Spam. Existing replies, draft edits and approvals determine **Waiting** and **Drafts**. Mailbox sync never sends mail.
- Deal Desk skips likely newsletters, receipts and routine personal messages. Only the owner can open **Review skipped conversations** in Gmail settings and **Import** a missed thread. The skipped list stores Gmail identifiers. It loads subject and sender on demand. Disconnecting clears the list and keeps imported inquiries.
- Sorting can make mistakes. Use a dedicated label for a narrower intake. In an agency, a unique recipient match can make a deal visible to that creator. Uncertain and spam imports stay unassigned.
- **Use AI to sort new conversations** is optional and off by default. It requires [Adaption setup](#inbox-suggestions) and **Entire inbox**. After local filtering, Adaption receives up to 300 subject characters and the first 2,000 text characters of the newest incoming message. This may include personal mail. Errors and unrecognized responses go to review. Existing inquiries keep their routing. Disabling automatic sync leaves manually requested sorting settings in effect.

For a live acceptance check use two authorized test mailboxes. Place one genuine inquiry under the selected label, sync twice, verify a single inquiry, confirm an approved send, verify external receipt and reply from the other mailbox. Sync again and confirm the original thread reopens with the saved terms.

## Inbox suggestions

To enable inbox suggestions, run `python -m pip install -e ".[ai]"` in the server environment. Create a key in [Adaption settings](https://adaptionlabs.ai/app/settings?tab=api_keys). In the ignored `.env` for the working directory where you launch Deal Desk, set `ADAPTION_API_KEY` and optionally `ADAPTION_MODEL` (default `gemma-4-31b-it`). Keep credentials server-side. Each hosted request can consume API credits.

- Next to **Type**, click **Suggest** to send the current workspace's type names, the subject and up to five recent incoming message bodies to Adaption. New types are available as soon as you save them under **Settings → Inquiry configuration**. A preview requires an exact type name and a matching quote from the inquiry. If the match is unclear, choose a type manually. The check mark applies the type.
- In **Commercial terms**, add a field, then click the sparkle beside it. Adaption receives that field's definition and up to five recent incoming message bodies. Check the quote on hover or focus. The check mark saves the value and source using the normal term edit. X or Escape discards the preview.
- In the composer, choose **Suggest reply**, select an intent, adjust the tone and optionally add instructions. **Generate** sends up to six recent message bodies, active verified terms and the writing options to Adaption. Message text can contain personal information. The app excludes separate recipient headers, attachments, internal notes, private drafts and profile minimums. It requests `store=false`.
- **Insert** fills an empty draft. **Append** preserves existing text and formatting. Review, approval and sending stay separate. Opening a message and manual edits never trigger hosted inference. Gmail intake can call Adaption only when the owner enables AI sorting.

Both suggestion routes require a signed-in workspace and the current `expectedRevision`. If the inquiry changes, refresh before trying again. If the provider is unavailable, manual editing still works.

## Inquiry configuration

Administrators manage **Settings → Inquiry configuration**. **General** sets workspace defaults, adds reusable type names and orders terms by type. The workspace response includes the layout. `PUT /api/templates/layout` checks the current layout version and preserves existing type names. Reload after a conflicting edit.

Under **Commercial terms**, start with the current version, edit a draft, inspect the preview and supply a publication reason. New records inherit the published definition. Existing records stay pinned unless selected for migration. Resolve incompatible field mappings in the preview. A rollback republishes an earlier definition as a new version. It preserves prior snapshots.

A definition can restrict availability with `inquiryTypes` and prefill an input with `defaultValue`. Groups support nested children and repeat unless `repeatable` is false. A complete default becomes the initial value on add. A currency-only default such as `{"amount":"","currency":"CAD"}` leaves the amount empty. Layout `defaults` supplies the fallback currency and duration unit, initially `USD` and `days`. Existing amounts keep their currency. New inquiries have no commercial entries until the user adds them.

The inbox uses the server's summary for the pinned template. In Settings, choose a top-level Money field as the inbox offer. An optional second Money field can serve as the upper bound. Map date fields to publication or delivery, including within groups. The earliest verified date for each purpose appears in the inbox. A group can name its items. An option can mark paid usage for the creator's Playbook.

For a special offer format, edit the relevant single-select choice in Settings. `{_offer} + {commission}` combines the mapped amount and the field whose key is `commission`. Placeholders refer only to top-level fields and contain no executable code. A blank format uses the mapped amount. Only verified flat amounts in matching currencies qualify for minimum comparisons. A boolean field can append a short suffix when selected.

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
dealdesk migrate data/old.db data/upgrade-check.db
```

Inspect the counts, evidence, terms and history. Legacy text drafts require fresh review. For cutover, register the verified agency owner in a new unused workspace, stop the API and supply the same environment as the server. Use a fresh copy path and the actual owner email.

```powershell
dealdesk migrate data/old.db data/cutover.db --agency-owner $env:AGENCY_OWNER
```

This operator command copies the source into the specified empty agency after validation. It refuses occupied destinations and pending sends. Use only data belonging to that agency. Reissue invitations and connect Gmail separately. The identity database is named `<OVOHACK_DB>.identity.sqlite3`. Each workspace has a sibling file containing its immutable ID. Back up the complete set together while writers are stopped.

## Build checks

Run `npm run contracts` after backend schema changes. Check the result with `npm run contracts:check`, `npm run build` and `python -m compileall -q src/backend`.

## Offline competition evaluation and export

Keep competition files and databases separate from user workspaces. Install the optional model client with `python -m pip install -e ".[offline]"` only for offline model work. The raw dataset lives in `tools/offline/data/raw.json`. Run these commands from the repository root. No running web server is needed.

```powershell
.\.venv\Scripts\Activate.ps1
python tools/offline/arena.py train
python tools/offline/arena.py predict
python tools/offline/arena.py evaluate
python tools/offline/arena.py export
Get-FileHash arena\answers.json
```

- `train` uses labeled `tools/offline/data/adaption/train.jsonl`. `predict` reads the prompt and optional ID from `tools/offline/data/adaption/test.jsonl`. It combines a local text classifier with extraction rules and validates results with `backend.models.analysis.Prediction`. Missing IDs use a stable prompt hash. Reference completions stay out of inference.
- `tools/offline/runs/predictions.json` contains predictions, failures and per-record inference times. Correct invalid records and run `python tools/offline/arena.py retry` for missing predictions. Run `predict` again after changing a previously successful input or model. Use `--input` for a different JSONL file and a separate `--work` directory per run. Use the same inputs and directory for all downstream commands.
- `evaluate` compares available labels and writes `tools/offline/runs/evaluation.json`. `load` imports successful predictions into `inbox.db` in the run directory, independent of `OVOHACK_DB`. Human edits are stored separately. `export` reads the saved predictions independently of the inbox and rejects failures, missing IDs or duplicates. `--output` selects a different destination.
- `arena/answers.json` uses the **provisional local schema**, an array of objects with `id` and the twelve prediction fields. Confirm the official kit, input split, allowed fields, ID rules, packaging and validator before submitting. Treat local matches and inference times separately from Arena scores and human review time.

### Local validation on December 19, 2026

The supplied Adaption split produced 200 predictions with no processing failures. Exact matches out of 200 were 149 for category, 138 for risk, 131 for budget, 125 for brand and 111 for priority. Predictions omitted 83 budgets and four brand names. Compare individual errors in `tools/offline/runs/evaluation.json` before relying on any field. These figures are a development baseline on the examples used to refine the rules.

The median local inference took 0.617 ms per record. In a separate automated browser run with the writing assistant disabled, opening Inbox from Settings, selecting #1195, filling a prepared reply, reviewing and approving it took 1.005 seconds through **API · Saved**. That timing excludes human reading and writing. The approval survived reload. Repeating the import kept 200 records and exporting before and after the edit gave identical files.
