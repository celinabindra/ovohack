# Deal Desk · Hackathon roadmap

**OVO Hack 48 · Track 1 · Reply in 5 Minutes**

**Build window** · Friday, December 18, 2026 at 7 PM through Sunday, December 20 at 7 AM ET

**Feature freeze** · Saturday at 6 PM ET · **Submission target** · Sunday at 5 AM ET

**Goal** — A talent manager opens a starter kit inquiry, sees what the brand is offering, reviews a reply written for the right creator, and approves it without leaving the inbox. The same analysis produces the Arena submission.

Use this roadmap to decide what ships this weekend. The [product spec](product_spec.md) describes the intended experience. Where its “Build first” list differs, the priorities below govern the hackathon build. The starter kit README governs the exact labels, fields and export format.

## P0 · Required for the demo

Build one complete workflow first. Keep demo access to one click, use the supplied synthetic data, and save approvals locally. No account or live mailbox is required.

| Work | Done when |
| --- | --- |
| Data import and API | FastAPI imports starter records into SQLite. Running the import twice creates no duplicates. List and detail responses use stable IDs. |
| Classification and extraction | A validated result contains the required classification and deal terms. Unknown values stay unknown. One failed record does not stop the batch. |
| Personalized drafts | A reply uses the correct creator and inquiry, asks for essential missing information and avoids inventing prices or availability. Failed analysis goes to review. |
| Inbox | The three panes show conversations, original email with editable reply, and deal details. Horizontal tabs show Priority, All, Needs review, Approved and Junk. Creator and search filters update the results and counts. |
| Creator identity | The active creator is visible beside the reply. Switching inquiries never carries over another creator's text or signature. Use a basic profile, with manual selection if the creator is unknown. |
| Review and approval | Users can edit, save and approve a draft. The exact approved text survives refresh. The UI says “Approved locally” and sends nothing. Failed records remain readable and can be retried. |
| Arena export | A repeatable command produces `arena/answers.json` from model results in the required format. Check IDs, record coverage and schema against the kit. Exclude manual demo edits. |
| Evaluation | Record a baseline, inspect errors and rerun after changes. Report accuracy only where labels exist. Keep manual checks separate from official Arena scores. |

### First integration checkpoint

Pick one supplied inquiry together. Agree on its ID, creator, source text, classification, extracted terms, draft and processing state. Use that example as a shared fixture while integrating the UI, API and model. Replace the example with the live response before polishing the UI.

**Friday's test** — Open that inquiry in React, compare the terms with the original, edit the draft, approve it, reload and confirm the saved text. Verify the same record appears in the generated Arena output. If any step fails, fix that path before adding features.

## P1 · Differentiators

Start these only after P0 works on the starter kit. Deliver them in order and stop at feature freeze.

| Order | Feature | Smallest useful version |
| --- | --- | --- |
| 1 | Evidence highlighting | Select an amount or deliverable to highlight its exact source phrase. Show “Unverified” if the quote cannot be matched. |
| 2 | Missing information | Mark missing budget or usage terms. **Ask in reply** inserts one relevant question without replacing edits or duplicating an existing question. |
| 3 | Creator playbook | A drawer saves tone, signature and one commercial preference per creator. Generate a fresh draft to demonstrate the difference. Preserve existing edits. |

## P2 · Stretch only

If P0 and P1 pass with time remaining, choose **at most one** improvement. Prefer a single commitment check that flags an unconfirmed publication date. Alternatives are a negotiation strategy selector, an explainable scam warning, or a synthetic inbox simulator.

Gmail is the last stretch option. Consider it only with organizer confirmation and isolated synthetic accounts. Keep the starter kit workflow fully functional without credentials. Skip Gmail if setup competes with testing or recording.

**Deferred** — Production sign-in and registration, Outlook, live synchronization, real email delivery, workspace permissions, advanced pricing, analytics and a full deal pipeline.

## Milestones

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

**If behind schedule** — Drop all stretch work first. Cut the playbook editor next, then the missing-term action, then highlighting. If P0 is incomplete at 2 PM Saturday, use the remaining build time for P0. Protect the export, clean-install check and demo recording.

## Release checklist

- [ ] Verify a clean clone runs from the README. Run backend tests and check the public repository for secrets or private data.
- [ ] Run the frontend build and repeat the approval workflow using the actual API. Check the empty inbox, failed analysis and creator switch.
- [ ] Regenerate and validate `arena/answers.json` from the final pipeline. Confirm the file is included in the public repository.
- [ ] Publish a public 2–3 minute YouTube or Vimeo demo showing the problem, one complete inquiry, the strongest working differentiator and what comes next.
- [ ] Commit from individual GitHub accounts, credit paired work with `Co-authored-by` trailers, and document AI tools and reused code.
- [ ] Submit the Devpost page with the public repository, video, implementation summary and disclosures. Confirm the team members and submission status before the deadline.

See the [OVO Hack 48 brief and judging criteria](https://ovo-hack-48.devpost.com/) for submission requirements. Check the [organizer rules](https://ovo-hack-48.devpost.com/rules) for final updates before submission.
