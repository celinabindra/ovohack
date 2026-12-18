# ovohack
36 hours, to build the AI teammate for the creator economy

The React app lives in `src/frontend/` and the FastAPI service in
`src/backend/`. See [Architecture](docs/architecture.md) for how they connect.

## Local development

Use Python 3.13 and Node.js with npm. Run these PowerShell commands from the repo root.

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

Open [the frontend](http://localhost:5173). The page shows “API connected” when
Vite forwards `/api/health` to FastAPI on port 8000. Refresh after restarting
the backend. Explore endpoints in [FastAPI docs](http://127.0.0.1:8000/docs).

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
