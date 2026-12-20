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

Define request and response models in Pydantic. Run `npm run contracts` to
generate [api.generated.ts](../src/frontend/models/api.generated.ts) from
FastAPI's OpenAPI document and the supported currency registry.
The generated types describe the supported field shapes. Each workspace's
published configuration supplies the actual term names, options and defaults.
Adding a term that uses an existing control should require no frontend changes.

## Finding a model

Look in [backend/models](../src/backend/models) for Pydantic schemas and
internal dataclasses. [frontend/models](../src/frontend/models) holds the
generated API types and the browser's view of each record. Component props
stay with their React components.

| Looking for | Backend | Frontend |
| --- | --- | --- |
| Inquiry state, edits and activity | [inquiry.py](../src/backend/models/inquiry.py) | [inquiry.ts](../src/frontend/models/inquiry.ts) |
| Messages and recipients | [email.py](../src/backend/models/email.py) | [email.ts](../src/frontend/models/email.ts) |
| Drafts, versions and approval | [reply.py](../src/backend/models/reply.py) | [reply.ts](../src/frontend/models/reply.ts) |
| Creators and assignment | [creator.py](../src/backend/models/creator.py) | [creator.ts](../src/frontend/models/creator.ts) |
| Field definitions, options and value types | [term_fields.py](../src/backend/models/term_fields.py) | [termFields.ts](../src/frontend/models/termFields.ts) |
| Commercial terms, evidence and revisions | [commercial_terms.py](../src/backend/models/commercial_terms.py) | [commercialTerms.ts](../src/frontend/models/commercialTerms.ts) |
| Layout and template publication | [template_configuration.py](../src/backend/models/template_configuration.py) | [templateConfiguration.ts](../src/frontend/models/templateConfiguration.ts) |
| Workspace and pane preferences | [workspace.py](../src/backend/models/workspace.py) | [workspace.ts](../src/frontend/models/workspace.ts) |

The backend also defines [account access](../src/backend/models/account.py),
[analysis results](../src/backend/models/analysis.py) and
[delivery records](../src/backend/models/delivery.py). The browser uses the
generated types directly for these API fields.

For a saved edit, follow [workspaceStore.ts](../src/frontend/services/workspaceStore.ts)
through [editQueue.ts](../src/frontend/services/editQueue.ts) and
[apiClient.ts](../src/frontend/services/apiClient.ts) to the FastAPI route in
[main.py](../src/backend/main.py). [InquiryService](../src/backend/services/inquiry_service.py)
checks access and persists the result of [WorkflowEngine](../src/backend/workflow_engine.py).
[buildInbox.ts](../src/frontend/inbox/buildInbox.ts) builds the rows and
[inquiryWorkflow.ts](../src/frontend/inbox/inquiryWorkflow.ts) chooses the next action.

## Startup and request flow

[The CLI](../src/backend/cli.py) loads [typed deployment settings](../src/backend/config.py).
`dealdesk install` applies [versioned migrations](../src/backend/database/migrations)
and stores a validated starter configuration in the identity database.
A verified owner registration provisions one workspace with its own copy.
The API checks storage at startup. Normal requests open existing files and
load published settings from SQLite.

FastAPI's lifespan in `src/backend/main.py` creates `app.state.services`.
Follow the constructors in [services/graph.py](../src/backend/services/graph.py) to trace dependencies.

```text
Database → Repository per workspace transaction
Database → IdentityDatabase → SessionService + AuthenticationService
SessionService + IdentityDatabase → AccessPolicy → MailboxService
FieldValidator → CommercialTerms → WorkflowEngine
Database + AccessPolicy + WorkflowEngine + MailboxService → InquiryService
InquiryService + browser origin → ManagementService
InquiryService + FieldValidator → SettingsService
InquiryService + CommercialTerms → ConfigurationService
InquiryService + RosterService + MailboxService → MailService
InquiryService + GmailAdapter + MailService → DeliveryService
```

Google verification at sign-up and optional Gmail authorization share the registered callback at `/api/gmail/callback`. Each flow has separate single-use state, a PKCE verifier and a browser binding. The server records the selected role before sending the user to Google. After checking the ID token, nonce and verified email, it issues a single-use registration cookie valid for ten minutes. Google verification alone grants no workspace access and cannot replace an existing password.

Finishing registration consumes that cookie, stores an Argon2id password hash, provisions the workspace and starts a Deal Desk session. Returning users log in with their verified email and Deal Desk password. Only an explicit mailbox connection requests Gmail scopes.

A server session identifies the viewer. Middleware resolves current access to the selected workspace before opening its SQLite file. The identity database contains users, workspace ownership, memberships, invitation digests, sharing grants and encrypted mailbox credentials. Membership and roster changes use a joint SQLite transaction where both files must change together. Preferences and read flags use immutable account IDs. Creator profiles and Playbooks live in the workspace database.

## Persistent workspace

Opening `/inbox` loads `/api/workspace` through `ApiSession.tsx`.
The browser keeps an optimistic copy and queues writes with a command ID and
expected revision. FastAPI resolves the viewer and workspace, checks access,
and commits the new inquiry state and command receipt together in SQLite.
Stale edits require reconciliation. A failed connection stays in API mode.

`src/backend/workflow_engine.py` applies commands in Python. The receipt includes
the saved state of affected inquiries, filtered for the viewer.
The workflow derives the next action for each viewer separately. A closed
inquiry remains discoverable under **All → Closed**. Reopening retains History.

## Commercial term definitions and values

`backend/field_validator.py` validates controls and conditions. `backend/term_rules.py` keeps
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
checks. The backend derives offer parts, dates and paid usage from verified
entries in the pinned template. React formats money and renders the result.
Only verified flat amounts qualify for ranking and rate comparisons.

`backend/defaults/inquiry.json` seeds shared type choices and summary field order.
The API versions the workspace layout
independently of the field definitions. A layout change only affects display.
The initial definitions live in `backend/defaults/terms.json`. Each inquiry
pins a published version. `backend/term_rules.py` validates changes and previews
migrations. The template API checks the publication fingerprint inside the
write transaction and retains earlier definitions and revision snapshots.

## Import and delivery

Manual intake and Gmail sync run deterministic sender checks. Every eligible incoming Gmail thread enters the inbox. Sender checks and optional Adaption review can flag mail for a human decision. Only a user can move imported mail to Spam. Inquiry suggestions, draft generation, approval and delivery remain separate user actions.

The API lifespan starts a polling worker. A per-mailbox SQLite lease serializes the visible inbox heartbeat, manual sync and background sync across workers. Each poll resolves the workspace owner and sets the same workspace context used by HTTP requests. Changes to the source or permissions invalidate the lease. A failed run retains its previous cursor so retry can resume using the thread and message identifiers.

An owner authorizes one Gmail mailbox and selects Inbox or a specific Gmail label. The server records a history cursor after a successful sync and binds one inquiry to each mailbox and thread pair. It checks provider message IDs on re-import. The original mailbox supplies the sender identity. Delivery requires an explicit send command for the current revision and draft version. The assigned creator’s policy determines whether the linked creator must approve that version first. The outbox records the attempt before the provider request. Automatic sync checks unresolved attempts against the original mailbox, thread and sent Message-ID. Unconfirmed attempts stay locked.

## Development server

During development, Vite forwards requests under `/api` to FastAPI on
port 8000. The `/api/health` route in `src/backend/main.py` returns `{"status": "ok"}`.
The test in `tests/backend/test_health.py` checks that response.

Keep browser requests relative to `/api`. A production host will need to
serve built assets from `dist/`, forward `/api` to the Python service and
serve `index.html` for client routes such as `/inbox`.
