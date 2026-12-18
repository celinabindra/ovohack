# Architecture

The React app starts in `src/frontend/main.tsx`. On page load, `App.tsx`
requests `GET /api/health` and displays the connection status.

During development, Vite forwards requests under `/api` to FastAPI on
port 8000. The route in `src/backend/main.py` returns `{"status": "ok"}`.
The test in `tests/backend/test_health.py` checks that response.

Keep browser requests relative to `/api`. A production host will need to
serve the built files from `dist/` and forward `/api` to the Python service.
