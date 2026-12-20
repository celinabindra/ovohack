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

Follow the [run guide](docs/integration.md) to configure the transactional
email sender and start both services. Registration, invitations and password
recovery use real email. Both Gmail and company addresses work. The Inbox
uses authenticated FastAPI sessions and SQLite. It opens without sample data.

Open [Deal Desk](http://localhost:5173/inbox). Use **Playbook** to manage
creators, **Inbox** to create and review inquiries and **Settings** to
configure terms or optionally connect Gmail. Manual inquiries support
drafts and approvals. Sending requires an authorized Gmail thread and
explicit confirmation of an approved reply.

## Offline competition tools

The web application runs without AI. Historical model evaluation and
competition export stay separate from live mail and user workspaces.
See [offline evaluation](docs/integration.md#offline-competition-evaluation-and-export).

### Accuracy

`scripts/evaluate.py` scores the AI on held-out test emails from our synthetic
Adaption dataset (1,000 emails). Test emails never appear in the inbox.

| Approach | Category accuracy | High-risk scam flag | Budget extracted |
| --- | --- | --- | --- |
| Rules only | 53% | 83% | 73% |
| AI (`gemma-4-31b-it`) | 90% | 90% | 100% |

Rules were scored on 200 test emails and the AI on 10.

## Checks

Check the API contract and build the frontend.

```powershell
.\.venv\Scripts\Activate.ps1
npm run contracts:check
npm run build
```

## Finishing up

Press `Ctrl+C` in each running server terminal to stop it. In any terminal
where you activated the Python environment, run the following to exit it.

```powershell
deactivate
```
