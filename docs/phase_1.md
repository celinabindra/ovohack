# Phase 1 · Backend data contracts

**Outcome** — A fresh installation shows an empty, authorized workspace. Importing
one email creates one inquiry. React renders the server's data, and a saved edit
survives reload. FastAPI publishes the contract that TypeScript compiles against.

This phase covers the first two rows of the [migration roadmap](mvp_roadmap.md#implementation-order)
and removes the competing demo data path now. Keep the existing SQLite storage,
configured accounts, local development mode and delivery safeguards. The Python
port of the shared workflow rules, self-service accounts, invitations and new
provider integrations remain separate work.

## Ownership and access

| Record | Relationship and authority |
| --- | --- |
| Account and membership | The authenticated account identifies the active workspace, role and creator scope. A creator profile can exist without a login. |
| Creator and Playbook | A workspace owns its roster. A manager can work across permitted profiles. An independent creator who handles their own inbox has one profile. An invited reviewer sees only their linked profile. |
| Mailbox and email | A mailbox is a sending or receiving identity, separate from a login. A binding associates an inquiry with its authorized sender and provider thread. A brand corresponds by email. |
| Inquiry | A stable ID and number identify the record. Messages belong to the thread. Creator assignment may be empty. The handler and the represented creator are distinct. |
| Changes | Drafts, approval versions, terms, notes, history and delivery state belong to the inquiry. The server checks access and revisions when executing commands. |
| Commercial terms | The backend supplies initial definitions, published versions and layout. Each inquiry keeps the definition version used for its values. React chooses controls from field kinds, including nested groups and lists. |

An unrestricted handler can triage unassigned mail and assign a permitted creator.
A scoped manager cannot access another roster. A reviewer may review a requested
version and make permitted corrections. Approval never sends mail. Only an
authorized handler with a valid mailbox binding can send. A missing sender must
leave delivery unavailable. Accept personal and company email addresses,
including plus tags, without domain restrictions.

## Implementation sequence and checks

1. **Inventory and baseline.** Trace the workspace, message, edit, template,
   mailbox and analysis endpoints to their React callers and shared rules.
   Run the current backend and browser-independent frontend tests. Identify
   test-only data separately from configuration needed on a clean install.
2. **Make configuration and roster authoritative.** Move initial term and
   inquiry definitions into packaged backend resources. Read published data
   from SQLite after initialization. Route imports and analysis using the
   current workspace's roster. Leave unknown recipients unassigned and
   reject invalid explicit assignments. Check fresh and populated workspaces,
   repeated imports, restricted access and unchanged pinned definitions.
3. **Publish the contracts.** Use Pydantic for request bodies and success
   responses, including recursive field definitions, term decisions, history,
   linked inquiries, approval and delivery results. Preserve existing URLs,
   ID types and omitted versus nullable properties. Check valid round trips,
   malformed commands, empty lists, stale revisions and scoped responses.
4. **Generate the client types.** Export OpenAPI directly from the app without
   a running server or user data. Commit deterministic TypeScript output.
   Add regeneration and drift checks. Bind API calls and domain aliases to
   that output. Keep presentation fields, browser files and pending UI state local.
   Verify a clean regeneration, a failing stale-output check and a production build.
5. **Remove the competing client store.** Replace fixture-backed startup,
   demo routes, fake identities, sample messages, canned replies and simulated
   delivery with the API session. Preserve autosave, idempotent retries, conflict
   review and explicit send. Keep shared transition code available to the server.
   Move necessary fixtures under tests. Check normal, empty, disconnected,
   unauthorized and failed requests without a sample fallback.
6. **Verify the handoff.** Run both suites, regenerate types, build React,
   inspect runtime imports and the production bundle for fixture data, and
   exercise a temporary database via HTTP. Import mail, load the inquiry,
   edit it, reload and confirm the original ID and saved revision. Check that
   access outside the workspace fails. Do not send external email.

## Compatibility and recovery

Preserve existing records and revision history. Check older imported records
against the response models before enforcing required fields. Exercise migration
on a disposable database. If the contract breaks an existing client, revert
the affected server and generated client changes together and fix the failing
case before releasing. Keep failed edits available for retry or review.
