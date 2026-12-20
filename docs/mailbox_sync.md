# Mailbox sync

## Goal

Turn incoming Gmail conversations into the right Deal Desk inquiries without
requiring Gmail labels, duplicating replies, or sharing unrelated mail with a roster.
Keep the existing Action needed, Waiting, Drafts, All and Spam tabs.

## Implementation and acceptance plan

1. **Select and route mail.** Use the existing Gmail thread binding and history
   cursor. Start whole-inbox intake with 30 days of conversations. Keep explicit
   labels available for curated imports. Check a new offer, a follow-up, sent
   mail, an uncertain message, a scam, a newsletter and a duplicate sync.
2. **Respect workspace choices.** Persist automatic sync and hosted sorting
   separately. Let only the mailbox owner enable them. Check that old connections
   remain manual, disconnect stops polling and only consenting users' new inbox
   threads can reach Adaption. Keep terms, recipients, drafts and sending manual.
3. **Run in the background.** Use the API lifespan and the same import path as
   Sync Gmail. Check overlapping requests, workspace isolation, a failed poll,
   an expired history cursor and restart. Preserve the cursor on failure.
4. **Keep decisions reversible.** Show uncertain inquiries in Action needed
   with Needs review. Support restoring Spam and importing a missed conversation
   from Gmail settings. Verify the inbox refreshes without overwriting edits.
5. **Verify the integrated build.** Check generated contracts, the production
   build, backend and frontend suites, and an isolated mailbox walkthrough.
   Record live provider checks separately.

## Verification

- The production build and generated contracts passed. The existing suites
  passed with 109 backend checks and 59 frontend checks.
- With isolated storage and test provider responses, a manager received an
  offer, reviewed an ambiguous inquiry, returned a thread from Spam and
  recovered skipped mail. A creator kept an active reply through a sync and
  found it in Drafts after refresh. A sent Gmail reply moved a thread to Waiting.
- The upgrade preserved a previous cursor with both options off. Repeated
  imports, concurrent claims, disabling intake during a fetch, disconnect,
  workspace isolation, provider errors and expired leases were checked locally.
  An API restart resumed at the saved cursor.
- The remaining live check needs an authorized mailbox and, for hosted
  sorting, Adaption credentials. Follow the [Gmail walkthrough](integration.md#gmail).
  Check real-world sorting quality before enabling it for a shared inbox.

## Rollout

Back up storage and run `dealdesk install` before starting the updated API.
Disable automatic sync and hosted sorting in Settings to return to manual sync.
Disconnecting stops intake and retains imported work. Restore the matching
storage backup if reverting to an older schema.
