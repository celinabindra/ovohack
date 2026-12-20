# Deal Desk · Architecture

Deal Desk currently supports an in-memory demo and a persistent API workspace.
The [backend migration](mvp_roadmap.md#backend-migration) moves the running
product to a single API-backed workspace. See the [run guide](integration.md)
for current setup and the [product spec](product_spec.md) for user workflows.

## Backend ownership

**Migration target** — FastAPI owns the application data and business rules.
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

### Dependencies to migrate

1. Move the initial term and inquiry definitions loaded by `src/backend/db.py`
   and `src/backend/workflow.py` out of `src/frontend/mocks/data/`. Provision
   these as workspace settings independently of sample records.
2. Move the validation and edit rules called through `scripts/workflow.mjs`
   into the backend. Compare the results for nested terms, assignment,
   approvals and History before removing the Node dependency.
3. Replace the demo roster in `src/backend/team.py` with workspace records.
   Both manual import in `main.py` and Gmail sync in `gmail.py` currently
   insert `team.CREATORS`. Use the workspace's own roster for routing and
   Playbook lookups in `ai.py`. An import must never create sample profiles.
4. Replace the mock exports in `src/frontend/services/workspace.ts` with the
   API client. Let `src/frontend/services/api.ts` return a valid empty roster for onboarding.
   Preserve command IDs, revision checks and recovery of unsaved edits.
5. Replace operator-configured account tokens with user sign-in and workspace
   memberships. Keep server-side authorization checks. Replace manual Gmail
   thread bindings with mailbox connections that track the provider's thread
   and message IDs. Reuse delivery reconciliation for uncertain sends.

The remaining sections describe the current implementation.

## Demo workspace

The React app starts in `src/frontend/main.tsx`. `App.tsx` routes the homepage,
demo profile setup and inbox. `Workspace.tsx` renders synthetic messages and
prewritten drafts. Demo roles are filters, with no authentication or live mailbox.
The mock store in `src/frontend/mocks/session.ts` loads the JSON fixtures once
and keeps workspace data in memory for the lifetime of the page. React reads
and updates the store through `services/workspace.ts`. The homepage preview
uses the original sample data. Reloading the page resets the workspace.

## Closed-loop UX

The [product rule](product_spec.md#closed-loop-ux) applies across components
and routes. Keep the conversation and creator IDs stable through each action.
Read the resulting state from the same session data in the reader, list,
tab counts and role views. Keep temporary UI choices such as an open
popover in the component.

For example, the demo handles a reply through the following steps.

1. `inbox/ReplyComposer.tsx` saves text or attachments as a draft for the
   conversation. The Drafts list and composer read that same draft.
2. A request keeps the same draft in **Waiting** for the manager and
   **Action needed** for the creator. Approval reverses who needs to act.
   Both roles can inspect the unsent version in **Drafts**.
3. A simulated send appends the outgoing message and clears the draft and
   approval in one update. The thread and Drafts count reflect that update together.

`mocks/inbox.ts` derives the inbox view from the inquiry and its edits.
The stable ID joins messages, analysis and edits. A separate display number
lets people find an inquiry such as #1042. The split list and table use the
same filtered results. In `inbox/model.ts`, `workflow` derives the current
viewer's state and next action. `inView` adds the overlapping Drafts and All
views. `priority` orders results only when the user selects that sort.

`mocks/history.ts` records versions at workflow boundaries, grouping typing
into one revision. Each approval identifies a version. Restoring an earlier
reply creates another version. Internal notes live in the activity log with
the author, time and creator at entry. The creator view filters notes by
that identity. Notes never enter the email body or attachments.

Read and star flags, creator assignment, approval, commercial stage and
risk review are separate fields. Sending or approving a reply preserves
the stage. A confirmed reassignment keeps the original recipient and
resets the previous creator’s draft, approval and stage together.

Record who approved the current draft. When the creator changes their
approval requirement, update the saved profile and affected replies
together. Keep unsaved Playbook fields separate by role and creator so
only saved values affect the inbox.

The session owns pending analysis retries. Leaving the reader keeps the
retry running. A successful retry updates the original inquiry’s analysis
and next action without changing the user's current selection.

Navigation and role switches preserve these changes within the current tab.
Reloading resets the demo session.

## Persistent workspace

Opening `/inbox?source=api` loads `/api/workspace` through `ApiSession.tsx`.
The browser keeps an optimistic copy and queues writes with a command ID and
expected revision. FastAPI resolves the viewer and workspace, checks access,
and commits the new inquiry state and command receipt together in SQLite.
Stale edits require reconciliation. A failed connection stays in API mode.

`src/backend/workflow.py` runs `scripts/workflow.mjs` with Node so the server
can validate the same transitions, commercial terms and approvals as the UI.
The workflow derives the next action for each viewer separately. A closed
inquiry remains discoverable under **All → Closed**. Reopening retains History.

## Commercial term definitions and values

`inbox/fields.ts` validates controls and conditions. `inbox/terms.ts` keeps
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

`mocks/data/inquiry.json` seeds shared type choices and summary field order.
The demo keeps changes in memory. The API versions the workspace layout
independently of the field definitions. A layout change only affects display.
The initial definitions live in `mocks/data/terms.json`. Each inquiry
pins a published version. `inbox/template.ts` validates changes and previews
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
serve `index.html` for client routes such as `/demo` and `/login`.
