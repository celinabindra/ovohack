# Phase 2 · Persistence and backend services

An operator should be able to trace every request from FastAPI startup to its
dependencies. A handler can import an inquiry, edit a profile and its Playbook,
save a draft and return after a restart. The Python application must work with
only its installed backend package and database.

## Storage decision

Keep the existing SQLite file per workspace. This preserves isolation and lets
us upgrade existing files in place. PostgreSQL becomes useful when multiple
application hosts or concurrent writers need a shared database. Introducing it
now would require a second deployment and a cross-database migration.

Use relational keys for identity, ownership, command receipts and versions.
Keep versioned term definitions, recursive values, drafts and history as JSON.
Adding a term should require a configuration update alone. Keep profile and
Playbook values together per creator. Store appearance preferences per account.

## Execution order

1. Centralize storage in the backend database layer. Version the schema and
   add profile and preference writes. Preserve existing IDs, pinned terms and
   outbox records. Check a disposable legacy database and a second startup.
2. Build a service graph at startup. Inject storage, access policy, commercial
   terms and workflow into inquiry, configuration, import and delivery services.
   Keep requests and transactions scoped to their workspace. Expose the graph
   through application state and verify imports do not open a database.
3. Replace the Node bridge with Python validation, definition previews,
   mapping, revision history, assignment, approvals and delivery transitions.
   Preserve access rules, stale-write checks and command replay. Verify that
   backend startup and inquiry edits work without frontend files or Node.
4. Return authoritative edits to React. Keep only temporary input state,
   pending changes and presentation logic in the live UI. Persist preferences
   and creator Playbooks through generated API contracts. Check the generated
   types, production build and runtime imports.
5. Review the dependency graph and migration instructions. Compile Python and
   inspect the working diff. Keep test files unchanged and avoid live delivery.

Back up each database before upgrading. Stop writers before reverting the
backend and frontend together and restoring the corresponding database copy.
Account provisioning and new mail providers remain later phases.
