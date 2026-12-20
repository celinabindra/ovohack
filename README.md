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

## Backend

The FastAPI service in `src/backend/` stores the inbox in SQLite
(`data/ovohack.db`), imports emails through the Gmail API, and uses Adaption AI
to analyze each brand email.

### What the AI does

For each email, Adaption reads the creator's profile and the email, extracts
the information, then returns the following:

- **Category**: paid deal, lowball offer, gifting only, scam, spam, follow-up or not relevant
- **Deal details**: brand, cash budget, deliverables, deadline, usage rights and exclusivity
- **Missing info** the creator should ask about
- **Scam risk** (low, medium or high) with justification
- **Priority** rating from 1 to 5
- **A draft reply** (counter-offers lowballs based on the creator's rate, declines scams)

Rule-based scam checks (`scam_rules.py`) run on every email. They can raise the
risk level but never lower it, so a scam is put under **Needs review**. If the
model is unavailable, the same rules fill in what they can so the inbox never
shows blanks.

### Accuracy

`scripts/evaluate.py` scores the AI on held-out test emails from our synthetic
Adaption dataset (1,000 emails). Test emails never appear in the inbox.

| Approach | Category accuracy | High-risk scam flag | Budget extracted |
| --- | --- | --- | --- |
| Rules only | 53% | 83% | 73% |
| AI (`gemma-4-31b-it`) | 90% | 90% | 100% |

Rules were scored on 200 test emails and the AI on 10.

### Demo inboxes

All brand emails arrive in one test Gmail inbox. The `+tag` in the To address
decides which creator an email belongs to:

| Send to | Creator | Managed by |
| --- | --- | --- |
| `<inbox>+ava@gmail.com` | Ava Chen, lifestyle & travel | Taylor Morgan |
| `<inbox>+leo@gmail.com` | Leo Park, design & technology | Taylor Morgan |
| `<inbox>+jordan@gmail.com` | Jordan Lee, fitness & wellness | Independent |

An email without a tag goes to the creator it greets by name ("Hi Leo"). If
there's no match, it stays unassigned for the talent manager. The manager sees
every creator's emails, and each creator sees only their own.

### Setup

1. Create an Adaption API key and put it in a `.env` file at the repo root.
   `.env` is gitignored.

   ```
   ADAPTION_API_KEY=your-key
   ```

2. Load the sample emails from the Adaption dataset.

   ```
   python scripts/load_adaption.py data/raw.json
   ```

3. Optional: connect a **test** Gmail account (read-only). In Google Cloud,
   enable the Gmail API, add the account as a test user and create a
   **Desktop app** OAuth client. Save its JSON as `data/gmail_credentials.json`,
   then run:

   ```
   python scripts/gmail_connect.py
   ```

   This saves `data/gmail_token.json`. Only use an account created for the demo
   that holds made-up brand emails.

On macOS, start the server with:

```
python -m uvicorn backend.main:app --app-dir src --reload --reload-dir src/backend
```

Interactive API docs are at [127.0.0.1:8000/docs](http://127.0.0.1:8000/docs).

### API

| Method | Endpoint | What it does |
| --- | --- | --- |
| GET | `/api/health` | Health check |
| GET | `/api/workspace` | Creators, messages and saved edits in one call. Add `?creatorId=` for one creator's view |
| GET | `/api/team` | The talent manager and creators, and who is managed |
| GET | `/api/creators` | Creator profiles |
| GET | `/api/messages` | All messages, newest first. Add `?creatorId=` to filter |
| GET | `/api/messages/{id}` | One message with its saved edit |
| PATCH | `/api/messages/{id}/edit` | Save a draft, status, star or other edit |
| POST | `/api/messages/{id}/approve` | Approve the reviewed reply. Nothing is sent |
| POST | `/api/messages/{id}/analyze` | Run the AI on one email and save the result |
| POST | `/api/emails` | Add a pasted email and analyze it |
| POST | `/api/scam-check` | Rule-based scam check for any email |
| GET | `/api/ai/status` | Model name and whether the API key is set |
| GET | `/api/gmail/status` | Whether Gmail is connected, and which account |
| POST | `/api/gmail/sync` | Import recent Gmail emails and analyze new ones |

Gmail sync is safe to run repeatedly: emails that were already analyzed are
skipped, so edits and AI results are kept and credits aren't spent twice. Use
`?refresh=true` to re-import and re-analyze them.

### Privacy and safety

- Gmail access is read-only (`gmail.readonly`). Deal Desk never sends email;
  approving a reply only saves it.
- API keys and OAuth files stay out of the repo (`.env`, `data/gmail_*.json`).
- All demo data is synthetic. No real creator or brand emails are used.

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
