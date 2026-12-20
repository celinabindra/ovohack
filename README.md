# Deal Desk

Deal Desk is the planned sponsorship inbox for OVO Hack 48, Track 1.
Start with the [MVP roadmap](docs/mvp_roadmap.md) for scope, acceptance checks
and milestones. The [product spec](docs/product_spec.md) covers the full
workflow, interface and technical design. See the [design system](docs/design_system.md)
for shared React components, visual tokens and accessibility guidance.

The React app lives in `src/frontend/` and the FastAPI service in
`src/backend/`. See [Architecture](docs/architecture.md) for how they connect.

## Local development

Use Python 3.13+ and Node.js 22.18+ from the repository root. In PowerShell, install the dependencies once.

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e .
npm ci
```

Configure Google verification for sign-up using the [run guide](docs/integration.md).
You can copy [.env.example](.env.example) to a local `.env` and fill in your settings.
Run the following with the virtual environment active.

```powershell
dealdesk install
dealdesk status
dealdesk run
```

Run `npm run dev` in a second terminal. On later starts, activate the
environment and use `dealdesk run`. Run `dealdesk install` again after upgrades
to apply migrations and fill missing configuration. It creates no accounts,
inquiries or demo records. By default, `dealdesk install` creates the local
database under `data/`, which Git ignores. Use `dealdesk --help` for all commands.

Choose [Get started](http://localhost:5173/register), pick **Creator** or
**Talent manager**, verify your email once with Google and set a Deal Desk
password. [Log in](http://localhost:5173/login) with that email and password
on return. Managers can copy private
invitation links from Playbook. No SMTP sender or app password is needed.

Open [Deal Desk](http://localhost:5173/inbox). Use **Playbook** to manage
creators, **Inbox** to create and review inquiries and **Settings** to
configure terms or optionally connect Gmail. Manual inquiries support
drafts and copying replies. On authorized Gmail threads, select **Reply**,
write your message and select **Send**. If the creator requires approval,
select **Request approval** first.

**Settings → My account → Connect Gmail** starts [mailbox sync](docs/integration.md#gmail)
with the last 30 days of your inbox. Deal Desk checks for changes every five
seconds while the owner's inbox is visible and every five minutes in the
background. All incoming conversations from the source appear in **Inbox → All**.
Use **No action needed** to clear a new conversation from your queue. You can
switch to a Gmail label or enable optional AI review in Settings.

## Optional inbox suggestions

Use **Suggest** next to Type to choose from your workspace's current inquiry
types. See [Adaption setup](docs/integration.md#inbox-suggestions) to enable
classification, commercial term extraction and reply drafting.
You review every proposal before it changes the inquiry or draft.

## Offline competition tools

The web application runs without AI. Historical model evaluation and
competition export stay separate from live mail and user workspaces.
Git tracks the input datasets in `tools/offline/data/` and ignores local runs
in `tools/offline/runs/`. See [offline evaluation](docs/integration.md#offline-competition-evaluation-and-export).

### Accuracy

`tools/offline/evaluate.py` scores the AI on held-out test emails from our synthetic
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
