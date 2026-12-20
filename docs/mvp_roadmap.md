# Deal Desk · MVP roadmap

## Backend migration

**Next milestone** — A new user can create an empty workspace, bring in one
real email and return after signing out to find the same inquiry and draft.
Keep the existing Inbox, Playbook and Settings workflows. Freeze unrelated UI
enhancements while moving them onto the API.

The [product spec](product_spec.md#how-creator-access-works) defines who can
work on each inquiry. The [architecture](architecture.md#backend-ownership)
describes the handoff from React to FastAPI. The [hackathon scope](#hackathon-scope)
below records the separate competition requirements.

### Implementation order

The [Phase 1 implementation plan](phase_1.md) combines the domain and API
contract work below. It brings forward removal of runtime fixtures so the
frontend has one data source from the first integration.

| Phase | Work | Verification |
| --- | --- | --- |
| 1. Domain model | Map accounts, memberships, creator access, mailboxes and inquiry records. Define who can assign, edit, approve and send. | Walk through an independent creator, a manager with two creators and an invited creator. An unassigned inquiry stays with the manager. |
| 2. API contracts | Define Pydantic request and response models. Generate TypeScript types from FastAPI's OpenAPI schema. | Regenerate the types and build the frontend. Check for contract drift in CI. |
| [3. Persistence](phase_2.md) | Build on SQLite and the existing edit API. Migrate workspace settings, Playbooks, term definitions and workflow rules to the backend. | Rehearse upgrades on a database copy. Verify existing IDs, term versions, drafts, approvals and History survive. Run the API without frontend files or Node. |
| 4. Accounts and access | Add email registration, sign-in, sign-out, workspace creation, roster management and invitations. Enforce membership and creator access on the server. | An empty workspace opens without an import. Accepting an invitation links the existing profile. Another creator cannot read or change its inquiries. |
| 5. Frontend migration | Replace mock services with API reads and writes. Keep autosave, retries and conflict recovery. | Complete the [first milestone](#first-milestone) with no demo data or mailbox credentials. |
| 6. Remove simulation | Finish removing the demo paths as each real workflow takes over. | Run the [simulation removal checks](#simulation-removal-checks) against a fresh installation. |
| 7. Connected email | Connect one Gmail mailbox per workspace. Sync inbound threads first, then enable explicit sending for authorized users. | Sync the same email twice and get one message. Send one reviewed reply, verify receipt in the external inbox and match the response to the original inquiry. |
| 8. AI assistance | Connect classification, extraction, risk checks, Playbook assessment and optional writing suggestions to real inquiries. | A failed analysis leaves the original email and manual composer usable. Suggestions preserve user edits until accepted. |
| 9. Release checks | Exercise permissions, retries, failure recovery, logging and deployment. | Verify a clean install and an upgrade. Check denied access, a stale edit, a disconnected mailbox and an uncertain send without losing work or sending twice. |

### First milestone

Use a fresh database and an actual test email. This checks persistence and
access before adding mailbox synchronization.

1. Register a talent manager with an email address and create a workspace.
2. Confirm the roster and inbox are empty. Add a creator and save their Playbook.
3. Import the test email through `POST /api/emails`. Open it in Inbox and assign the creator. Verify the roster still contains only the creator you added.
4. Edit a commercial term inline. Check the inquiry summary and History.
5. Type a manual reply, wait for autosave and leave the inquiry without sending.
6. Reload, sign out and sign back in. Reopen the same inquiry from Drafts.
   Verify the assignment, Playbook, term value, history and unsent text.
7. Try the same inquiry with an account outside its allowed scope. Verify both
   the UI and direct API requests prevent access.

### Simulation removal checks

Remove each mock dependency when its replacement passes the same workflow.
Keep synthetic fixtures isolated to tests and offline evaluation.

- [ ] A new workspace contains no sample users, creators, inquiries, analyses or replies.
- [ ] The homepage, sign-in and onboarding use real accounts. Remove demo entry points, sample previews, role switches and reset controls.
- [ ] Remove simulated incoming mail, demo copies, prewritten suggestions and fake send results. Keep delivery unavailable until the mailbox and sender are authorized.
- [ ] Empty results, failed requests and disconnected mailboxes each show the actual state and a way to proceed. An API failure never loads sample data.
- [ ] The application starts without fixture files. Workspace defaults come from backend configuration. A user's saved data survives a restart.

---

## Hackathon scope

**OVO Hack 48 · Track 1 · Reply in 5 Minutes**

**Build window** · Friday, December 18, 2026 at 7 PM through Sunday, December 20 at 7 AM ET

**Feature freeze** · Saturday at 6 PM ET · **Submission target** · Sunday at 5 AM ET

**Goal** — A talent manager opens a starter kit inquiry, sees what the brand is offering, writes or reviews a reply for the right creator, and approves it without leaving the inbox. The same analysis produces the Arena submission.

See the [run guide](integration.md) for setup, local evaluation and the current export format. The following sections describe the weekend scope and deadlines. The [product spec](product_spec.md) describes the full design. The starter kit README governs exact labels, fields and export format.

### Closed-loop UX

Apply the [product rule](product_spec.md#closed-loop-ux) to every visible
control at each priority level. Before shipping, have a teammate try the
action without coaching. Record the role, starting view, observed feedback,
where they found the result and how they continued or recovered.

| Check | Pass condition |
| --- | --- |
| Leave and return | Type a reply, switch conversations and reopen it from Drafts. Cancel discard and verify the text remains. Confirm discard and verify it leaves Drafts. |
| Hand off work | Request approval as the manager. Check Waiting as the manager and Action needed as the creator. Approve the exact version. Switch back and find it in Drafts under the Approved filter. |
| Correct a decision | Edit an approved reply. Verify the old approval clears and the changed text can be reviewed again. |
| Finish an action | Simulate sending, leave the thread and reopen it from **All → Filter inquiries → Sent**. Verify one new outgoing message, no remaining draft and no real delivery. |
| Recover from an empty list | Apply a filter with no matches. Verify the reader clears. Clear the filter and confirm conversations return with the original tab counts. |
| Check related views | Change one creator’s minimum rate, revisit their Playbook and inspect a priced offer. Verify another creator’s rate and existing drafts stay unchanged. |

#### Demo regression checks

- Double-click **Approve reply** and repeat with Enter. Verify the reply stays unsent. Change **To**, cancel sending and check that the draft survives.
- Require creator approval after the manager approves a reply. Check the same text in Action needed. Disable the requirement and resume it from Drafts.
- Reassign Waypoint before sending. Cancel once, then confirm and check the new sender, empty composer and initial deal stage.
- Leave Playbook with an unsaved edit. Return to the same profile, discard it and check that the saved rate still applies.
- Retry Orchard and open another thread. Find Orchard in Action needed when analysis finishes. Clear and reopen the Moss Supply warning and verify replies are blocked again.
- Search for #1042, switch to table view, open Northline and return to the same results. Clear search and return to split view.
- Add an internal note. Verify the assigned creator can read it, the email omits it and History identifies the author.
- Restore a previous reply from History. Verify it opens as a new draft without approval and leaves the sent message unchanged.
- Search for an attachment-only draft by filename. Clear search and check that the selected creator remains. Open a notification and match the campaign and review reason to the thread.
- Change a deal from Proposed to Delivered. Verify the recommendation moves from evaluating the offer to following up on payment.

If a check fails, fix the missing step or remove the control from the demo.
For required work, keep the milestone open until the full journey passes.

### P0 · Required for the demo

Build one complete workflow first. Keep demo access to one click, use the supplied synthetic data, and save approvals locally. No account or live mailbox is required.

| Work | Done when |
| --- | --- |
| Data import and API | FastAPI imports starter records into SQLite. Running the import twice creates no duplicates. List and detail responses use stable IDs. |
| Classification and extraction | A validated result contains the required classification and deal terms. Unknown values stay unknown. One failed record does not stop the batch. |
| Thread reader | Show every message in the selected conversation in full, oldest first. Show who wrote to whom and when. |
| Manual replies | Reply starts blank and shows From, To and subject. Autosave, resume, discard and review work without AI. |
| Optional suggestions | Choose intent and tone on request. Preview, copy, regenerate or dismiss without touching the draft. Insert or append explicitly. Use the correct Playbook and avoid inventing prices or availability. |
| Inbox | Use a single numbered inquiry across the list, conversation and deal details. Horizontal tabs show Action needed, Waiting, Drafts, All and Spam. All includes closed inquiries. Spam has its own results and count. Creator and search filters update the results and counts. |
| Creator identity | Show the active creator beside the draft. Managers assign unknown inquiries in Action needed before drafting. Never carry another creator's text, pricing or signature across inquiries. |
| Commercial terms | Publish a term in Settings and migrate one existing inquiry. Check defaults, edit a nested value inline, remove the term and undo. Check History and verify new mail leaves the values intact. |
| Review and approval | Approval preserves the exact reviewed text and keeps the conversation open. Show “Approved · Not sent”. Editing the reply clears approval. Route suspicious classifications and failed records to Action needed. Allow retries after failures. The integrated build must retain saved edits after reload. |
| Arena export | A repeatable command produces `arena/answers.json` from model results in the required format. Check IDs, record coverage and schema against the kit. Exclude manual demo edits. |
| Evaluation | Record a baseline, inspect errors and rerun after changes. Report accuracy only where labels exist. Keep manual checks separate from official Arena scores. |

#### Frontend checkpoint · shared demo session

Keep **Inbox**, **Playbook** and **Settings** as the only sidebar destinations.
The manager can filter the roster and edit one creator at a time. A creator sees
only their own inbox and opens their Playbook directly. Manage the stage of a
priced offer in Inquiry details. Approval does not change the stage.

Use this synthetic example to check the UI before connecting the starter data.

1. Open **Explore demo** as Taylor. Read both earlier messages in Northline's summer campaign without expanding anything. Its winter campaign must remain separate.
2. Select **Reply**. Check the addresses and type a draft from scratch. Switch conversations and return. Preview and dismiss a suggestion. Verify the manual draft is unchanged.
3. Review and approve without using a suggestion. Stay on Northline. Edit the approved reply, confirm approval clears, then review and approve the new version.
4. In **Playbook**, set Ava Chen's minimum to $6,000 and tone to Formal. Open **Inbox → Action needed → Waypoint**. In **Inquiry details → Creator**, select Ava. Check that the list shows **Creator · Ava Chen**, the received email still says **to Taylor Morgan**, and Reply opens a blank draft from Ava.
5. Inspect the source for the $4,200 offer. Only confirm the currency if known. Choose **Reply → Writing assistant → Negotiate compensation**. Generate a preview with a formal greeting, a $6,000 request and Ava’s signature. Insert it, edit it and set the deal stage to Negotiating.
6. Review and approve. In the account menu select **Switch to Ava Chen**. Verify the exact text, unsent status, stage and Playbook. Confirm other creators’ inquiries are absent.
7. In Ava’s Playbook, require approval. As Taylor, write a reply for Ava, resume it in **Drafts**, select **Review reply** and request approval. Check **Waiting** as Taylor. As Ava, approve in **Action needed**. Switch back to Taylor, find **Review and send** and simulate sending. Verify **Waiting** names the brand.
8. Choose a creator who allows manager approval. Review the reply, approve it and select **Send · Demo**. Verify the draft clears, the thread stays open and no email leaves the browser. Refresh to restore the seed data.

These controls simulate both roles within one tab. They do not authenticate
users, authorize mailbox access or synchronize separate sessions.

#### First integration checkpoint

Pick one supplied inquiry together. Agree on its ID, creator, source text, classification, extracted terms, draft and processing state. Use that example as a shared fixture while integrating the UI, API and model. Replace the example with the live response before polishing the UI.

**Friday's test** — Open that inquiry in React, compare the terms with the original, edit the draft, approve it, reload and confirm the saved text. Verify the same record appears in the generated Arena output. If any step fails, fix that path before adding features.

### P1 · Differentiators

Start these only after P0 works on the starter kit. Deliver them in order and stop at feature freeze.

| Order | Feature | Smallest useful version |
| --- | --- | --- |
| 1 | Evidence highlighting | Select an amount or deliverable to highlight its exact source phrase. Show “Unverified” if the quote cannot be matched. |
| 2 | Missing information | Mark missing budget or usage terms. **Ask in reply** inserts one relevant question without replacing edits or duplicating an existing question. |
| 3 | Playbook integration | Apply the existing minimum rate, organic-only preference and reply tone to fresh suggestions for the selected profile. Preserve edits and approved text. |

The frontend simulates sending replies and supports local formatting, attachments and approval requests. Test **Reply** on Northline and **Reply all** on Forma. Change Cc after approval and verify that the revised draft requires a fresh review. New outbound email and Forward are follow-ups.

### P2 · Stretch only

If P0 and P1 pass with time remaining, choose **at most one** improvement. Prefer a single commitment check that flags an unconfirmed publication date. Alternatives are a comparison of negotiation options, an explainable scam warning, or a synthetic inbox simulator.

Use the supplied synthetic inbox for the entire demo. Keep the starter kit workflow fully functional without mailbox credentials.

**Deferred** — Production accounts and sign-in, invitations, account linking,
adding and removing roster members, server-enforced permissions, multi-user
synchronization, live inbox connections, real delivery, rich text, outgoing attachments, approval requests between users, advanced pricing, analytics
and a separate Deals pipeline.

### Milestones

All times are Eastern. Only the event start and deadline are fixed by the organizers. The intermediate checkpoints are team targets.

| Time | Team checkpoint |
| --- | --- |
| Friday before 7 PM | Review the kit and rules. Confirm which pre-event scaffolding may be reused and how to disclose it. Agree on the sample record and expected output. |
| Friday 7–9 PM | Import the sample, validate the first model result, expose it through FastAPI and display it in the inbox. |
| Friday 9 PM–midnight | Pass Friday's integration test. Run the batch and validate the first export. Submit a baseline if Arena permits resubmission. |
| Saturday midnight–9 AM | Stagger rest. Record reproducible failures and hand off remaining integration work. Avoid starting features that depend on an offline teammate. |
| Saturday 9 AM–2 PM | Complete P0. Exercise a normal offer, missing terms, a failed analysis and a creator switch. Rerun the export and evaluation. |
| Saturday 2–6 PM | Add P1 features in order if P0 passes. Rehearse the demo. **Freeze features at 6 PM.** |
| Saturday 6–10 PM | Fix defects, validate the final export, test setup from a clean clone, finish the README and prepare the Devpost description. |
| Saturday 10 PM–Sunday 2 AM | Record and publish the demo. Verify the video and repository links while signed out. |
| Sunday 2–5 AM | Submit, verify the recorded submission and confirm team attribution. Keep 5–7 AM for submission problems only. |

**If behind schedule** — Drop all stretch work first. Cut advanced Playbook integration next, then the missing-term action, then highlighting. If P0 is incomplete at 2 PM Saturday, use the remaining build time for P0. Protect the export, clean-install check and demo recording.

### Release checklist

- [ ] Run the [closed-loop UX checks](#closed-loop-ux) with both demo roles. Verify each control’s outcome and next step, including recovery when applicable.
- [ ] Verify a clean clone runs from the README. Run backend tests and check the public repository for secrets or private data.
- [ ] Run the frontend build and repeat the approval workflow using the actual API. Check the empty inbox, failed analysis and creator switch.
- [ ] Regenerate and validate `arena/answers.json` from the final pipeline. Confirm the file is included in the public repository.
- [ ] Publish a public 2–3 minute YouTube or Vimeo demo showing the problem, one complete inquiry, the strongest working differentiator and what comes next.
- [ ] Commit from individual GitHub accounts, credit paired work with `Co-authored-by` trailers, and document AI tools and reused code.
- [ ] Submit the Devpost page with the public repository, video, implementation summary and disclosures. Confirm the team members and submission status before the deadline.

See the [OVO Hack 48 brief and judging criteria](https://ovo-hack-48.devpost.com/) for submission requirements. Check the [organizer rules](https://ovo-hack-48.devpost.com/rules) for final updates before submission.
