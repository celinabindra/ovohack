# Deal Desk · Architecture

Deal Desk uses one API-backed workspace. See the [persistence plan](phase_2.md),
[run guide](integration.md) and [product spec](product_spec.md).

## Backend ownership

FastAPI owns the application data and business rules.
React can render a cached response immediately and track edits while a save
is pending. The server confirms what was saved and who may access it.

| React and TypeScript | FastAPI and the database |
| --- | --- |
| Active tab, selected inquiry, search, filters and open menus | Workspace membership, permissions, creator profiles and Playbooks |
| Temporary input, pending saves, loading and recovery states | Inquiries, messages, attachments, notes, drafts, approvals and History |
| Rendering fields from published definitions and showing validation feedback | Term definitions, defaults, validation, revisions and values |
| Temporary pane sizes and cached API responses | Saved preferences, mailbox authorization, sync progress and delivery records |

Define request and response models in Pydantic. Generate the frontend types
from FastAPI's OpenAPI document and use them in `src/frontend/services/`.
The generated types describe the supported field shapes. Each workspace's
published configuration supplies the actual term names, options and defaults.
Adding a term that uses an existing control should require no frontend changes.

## Startup and request flow

FastAPI's lifespan in `src/backend/main.py` creates `app.state.services`.
Follow the constructors in `src/backend/services.py` to trace dependencies.

```text
Database → Repository per transaction
Database → RosterService
Database + RosterService → GmailAdapter (mailbox)
FieldValidator → CommercialTerms → WorkflowEngine
Database + AccessPolicy + WorkflowEngine + mailbox → InquiryService
InquiryService + FieldValidator → SettingsService
InquiryService + CommercialTerms → ConfigurationService
Model client factory → EmailAnalyzer
InquiryService + RosterService + EmailAnalyzer → AnalysisService
InquiryService + RosterService + AnalysisService + mailbox → MailService
InquiryService + mailbox → DeliveryService
```

Middleware authenticates the account and selects the workspace database for
the duration of each request. SQLite upgrades a version 0 file on first use.
The repository stores creator profiles and Playbooks together. Preferences
are keyed by the unique account name within the workspace.

## Persistent workspace

Opening `/inbox` loads `/api/workspace` through `ApiSession.tsx`.
The browser keeps an optimistic copy and queues writes with a command ID and
expected revision. FastAPI resolves the viewer and workspace, checks access,
and commits the new inquiry state and command receipt together in SQLite.
Stale edits require reconciliation. A failed connection stays in API mode.

`src/backend/transitions.py` applies commands in Python. The receipt includes
the saved state of affected inquiries, filtered for the viewer.
The workflow derives the next action for each viewer separately. A closed
inquiry remains discoverable under **All → Closed**. Reopening retains History.

## Commercial term definitions and values

`backend/fields.py` validates controls and conditions. `backend/terms.py` keeps
one set of commercial terms per inquiry. The list and reader derive the offer
from the same record. Settings owns field definitions and defaults. An inquiry
stores values against its published version. A complete term default takes
precedence over workspace defaults when adding a term. Unit and currency
defaults alone leave the quantity empty. Inline edits and removals create
revisions in History. Undo restores the removed entry without reverting other
fields. New mail leaves the terms intact until a user updates them.

Each field defines its own limits, choices and defaults, including fields
inside groups. A Money field can restrict allowed currencies or lock its
default currency. Settings separately chooses which top-level Money field
supplies the inbox offer. Offer sorting uses flat fees in the workspace
currency. Playbook comparisons use flat fees in the creator's rate currency.
Neither performs currency conversion.

Approval covers the reviewed reply and relevant commercial revision. A material
edit invalidates the approval. Stage, lifecycle and delivery remain independent.

The inquiry lifecycle, reply status, mailbox and commercial stage are separate.
The reader header displays the read-only contact. The composer stores To, Cc and
Bcc on each draft version. Suggestions use visible participants in the thread.
Reply all uses only the latest incoming sender, To and Cc, excluding the
current and original mailboxes and prior sending identities.
The original sender and message remain the source for correspondence and risk
checks. Quoted amounts and dates are display hints. Only verified offers are
eligible for ranking and rate comparisons.

`backend/defaults/inquiry.json` seeds shared type choices and summary field order.
The API versions the workspace layout
independently of the field definitions. A layout change only affects display.
The initial definitions live in `backend/defaults/terms.json`. Each inquiry
pins a published version. `backend/terms.py` validates changes and previews
migrations. The template API checks the publication fingerprint inside the
write transaction and retains earlier definitions and revision snapshots.

## Import and delivery

`scripts/arena.py` separates training, prediction, evaluation, import and export.
Only import writes to the inbox. Human drafts and corrections never become
prediction inputs. Email delivery is disabled by default. The optional Gmail
adapter records send intent before contacting the provider. Incoming mail and
delivery reconciliation are explicit operations on a bound thread.

## Development server

During development, Vite forwards requests under `/api` to FastAPI on
port 8000. The `/api/health` route in `src/backend/main.py` returns `{"status": "ok"}`.
The test in `tests/backend/test_health.py` checks that response.

Keep browser requests relative to `/api`. A production host will need to
serve built assets from `dist/`, forward `/api` to the Python service and
serve `index.html` for client routes such as `/inbox`.
