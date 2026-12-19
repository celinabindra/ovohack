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

During development, Vite forwards requests under `/api` to FastAPI on
port 8000. The route in `src/backend/main.py` returns `{"status": "ok"}`.
The test in `tests/backend/test_health.py` checks that response.

Keep browser requests relative to `/api`. A production host will need to
serve built assets from `dist/`, forward `/api` to the Python service and
serve `index.html` for client routes such as `/demo` and `/login`.
