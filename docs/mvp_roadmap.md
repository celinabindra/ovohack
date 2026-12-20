# Deal Desk · MVP roadmap

## Backend migration

**Locked MVP · Track 1 · Reply in 5 Minutes**

A manager or independent creator should be able to open a sponsorship inquiry,
record its terms and approve a useful reply in under five minutes. Time the
workflow from opening the inquiry to approving the exact reply. Record any
wait for another reviewer separately. Delivery is an explicit second decision.

This release uses manual review throughout. AI classification, extraction,
writing suggestions, model evaluation and Arena submissions are deferred.
The [original competition brief](#hackathon-scope) is retained as historical
context. Its demo steps and scoring requirements are outside this release.

### Product decisions

- Each person verifies their email once with Google during sign-up, then
  logs in with their email and Deal Desk password. A creator
  profile can exist before its owner joins. Only accepting an invitation with
  the matching verified address grants access to assigned agency inquiries.
- Each owner may connect one Gmail mailbox to their workspace. The mailbox
  supplies the sender and original thread. Signing in, adding a creator or
  accepting an invitation grants no access to anyone else's Gmail account.
- Managers can work on agency inquiries. An independent creator can share
  one personal inquiry with a linked manager and separately allow sending.
  Revoking access leaves the original conversation with its owner.
- People enter the commercial terms. Settings defines available fields,
  nested controls and defaults. Inquiry details holds the values. Status
  tracks the inquiry. Deal stage tracks the commercial relationship.
- Manual intake supports draft, review and copy. Gmail delivery requires
  an authorized sender, an imported thread and a reviewed version.

### Implementation order

| Phase | Scope | Acceptance check |
| --- | --- | --- |
| [1. Domain and contracts](phase_1.md) | Define backend models and generate TypeScript from the API. | Regenerate the contracts and build the frontend. |
| [2. Persistence](phase_2.md) | Keep each workspace's records in SQLite. Save Playbooks, settings, terms, drafts and history on the server. | Restart the API and reopen a draft. Rehearse migration on a copy. |
| 2.5. Product boundaries | Separate login, profile, workspace membership and Gmail authorization. | Register an independent creator and an agency. Confirm their inboxes start empty. |
| 3. Identity and access | Choose a role, verify once with Google, set a password, sign out and log back in. Add, invite by private link, unlink and remove creators. | Exercise an expired or reused link, revoke a grant and check that unrelated inquiries stay private. |
| 4. Manual inbox | Create, assign and triage inquiries. Edit terms, write replies, request review and record approval. | Run the [first milestone](#first-milestone) with Gmail disconnected. |
| 5. Connected mail | Connect a Gmail source, sync conversations, download attachments and send reviewed replies. | Sync twice, check one copy, confirm external receipt and match the next reply to the same inquiry. |
| 6. Release | Check recovery, isolation, upgrade and elapsed time with authorized accounts. | Pass the [release checks](#release-checks) and record the results before claiming live readiness. |

### First milestone

1. Register a manager. Open **Playbook**, add a creator, save their rate
   and optionally invite them. Verify the empty inbox.
2. Use **Inbox → +** to enter a genuine inquiry. Assign the creator,
   record a fee and a deliverable and check the list, details and History.
3. Write a reply. Leave the thread, reload and sign in again. Verify the
   draft, creator, terms and history. Review the saved reply and copy it.
4. Change the terms or reply. Verify the old approval clears. For a linked
   creator requiring review, request approval and resume from their account.
5. Repeat the workflow as an independent creator. Share just one inquiry,
   check the manager's access, revoke it and verify access ends.

### Simulation removal checks

- A fresh installation starts with backend defaults and no sample inquiries,
  fictitious roster entries, prepared replies or role switches.
- An API failure shows the error and preserves pending edits where possible.
  A disconnected mailbox leaves manual drafting available.
- Approval keeps a reply unsent. Only a confirmed provider outcome records
  delivery. An uncertain attempt stays locked while the user reconciles it.

### Release checks

Follow the [run guide](integration.md) for credentials and the two-mailbox
walkthrough. Verify both accounts at sign-up, log back in with passwords, share a creator invitation
link and verify acceptance. Verify Gmail consent, label intake, external delivery, a threaded
response and disconnection. Time the manager and independent creator workflows.
Check that a different account cannot open a private inquiry or its files,
and that stale edits and repeated clicks cannot send an unreviewed second copy.
Keep the live checks open until verified with authorized accounts.

### Local verification record

| Check | Result |
| --- | --- |
| Sign-up, login and invitations | The live sign-up redirect reached Google. An isolated browser run with a local test issuer exercised both roles and email/password login. Repeating verification granted no session. The invitation survived an account switch, rejected the wrong address and blocked reuse after acceptance. |
| Restart and review | Restarting FastAPI preserved the session, rate, assigned creator, fee, nested deliverable, draft and approval. Requiring creator approval put the relevant drafts back in review. The manager saw the creator's decision. |
| Personal workspace | The linked creator started with an empty personal inbox. A single shared inquiry appeared for the manager. Revoking the grant removed access. Changing the work reopened review and preserved the draft. |
| Timing | An automated browser entered a prepared inquiry, fee, deliverable and reply and waited for saved approval in 3.92 seconds as a manager and 3.91 seconds as an independent creator. Copy returned the reviewed text in both cases. These runs exclude human reading and writing time. |
| Delivery logic | With the Gmail network calls intercepted locally, a repeat sync added zero messages. Two concurrent confirmations reached the send operation once. An uncertain attempt stayed locked until reconciliation. An unrelated account could not fetch the attachment. |

**Still open** — Complete real Google verification, password login, Gmail authorization and the
two-mailbox walkthrough. Measure both workflows with people reading a genuine
inquiry and composing their own reply before claiming the five-minute target.

---

## Hackathon scope

> Original brief for reference only. The locked MVP above governs this build.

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
