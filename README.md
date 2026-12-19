# Deal Desk

Deal Desk is the planned sponsorship inbox for OVO Hack 48, Track 1.
Start with the [MVP roadmap](docs/mvp_roadmap.md) for scope, acceptance checks
and milestones. The [product spec](docs/product_spec.md) covers the full
workflow, interface and technical design. See the [design system](docs/design_system.md)
for shared React components, visual tokens and accessibility guidance.

The React app lives in `src/frontend/` and the FastAPI service in
`src/backend/`. See [Architecture](docs/architecture.md) for how they connect.

## Local development

Use Python 3.13 and Node.js 22.12 or newer with npm. Vite also supports
Node.js 20.19 or newer in the 20.x series. Run these PowerShell commands
from the repo root.

Install dependencies once after cloning.

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ".[test]"
npm ci
```

Activate the virtual environment in each new PowerShell terminal you use for
Python. If it's already active, skip the activation command.

Start FastAPI in one terminal.

```powershell
.\.venv\Scripts\Activate.ps1
python -m uvicorn backend.main:app --reload --reload-dir src/backend
```

Start React in a second terminal. It doesn't need the Python environment.

```powershell
npm run dev
```

Open the URL printed by Vite (usually [localhost:5173](http://localhost:5173)).
Choose **Explore demo** to open the sample inbox or **Get started** to
choose a sample role and reply style. Sign-in is a local preview. The demo
uses synthetic emails and prewritten replies, saves edits and approvals in
this browser, and never sends mail. It works without FastAPI.

To check the backend separately, open [the proxied health check](http://localhost:5173/api/health)
on your Vite port or [FastAPI docs](http://127.0.0.1:8000/docs).

## Checks

Run the backend tests and build the frontend with TypeScript checks.

```powershell
.\.venv\Scripts\Activate.ps1
python -m pytest
npm run build
```

## Finishing up

Press `Ctrl+C` in each running server terminal to stop it. In any terminal
where you activated the Python environment, run the following to exit it.

```powershell
deactivate
```
