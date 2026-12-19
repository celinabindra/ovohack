# Deal Desk · Current architecture

The current app implements the health check below. See the
[product spec](product_spec.md) for the planned inbox and processing flow
and the [MVP roadmap](mvp_roadmap.md) for the weekend scope.

The React app starts in `src/frontend/main.tsx`. On page load, `App.tsx`
requests `GET /api/health` and displays the connection status.

During development, Vite forwards requests under `/api` to FastAPI on
port 8000. The route in `src/backend/main.py` returns `{"status": "ok"}`.
The test in `tests/backend/test_health.py` checks that response.

Keep browser requests relative to `/api`. A production host will need to
serve the built files from `dist/` and forward `/api` to the Python service.
