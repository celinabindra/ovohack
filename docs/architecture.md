# Deal Desk · Current architecture

The current app includes a local inbox prototype and a separate API health check. See the
[product spec](product_spec.md) for the planned inbox and processing flow
and the [MVP roadmap](mvp_roadmap.md) for the weekend scope.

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
2. An approval request keeps the draft and changes its status to Needs review.
   Switching to the assigned creator in the same tab exposes the saved reply.
3. A simulated send appends the outgoing message, clears the draft and sets
   the status to Sent in one update. The thread and Drafts count reflect
   that update together.

Record who approved the current draft. When the creator changes their
approval requirement, update the saved profile and affected replies
together. Keep unsaved Playbook fields separate by role and creator so
only saved values affect the inbox.

The session owns pending analysis retries. Leaving the reader keeps the
retry running. A successful retry updates the original conversation in
Priority without changing the user's current selection.

Navigation and role switches preserve these changes within the current tab.
Reloading resets the session. Test the demo by leaving and reopening the
conversation before reloading.

## Development server

During development, Vite forwards requests under `/api` to FastAPI on
port 8000. The route in `src/backend/main.py` returns `{"status": "ok"}`.
The test in `tests/backend/test_health.py` checks that response.

Keep browser requests relative to `/api`. A production host will need to
serve built assets from `dist/`, forward `/api` to the Python service and
serve `index.html` for client routes such as `/demo` and `/login`.
