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
2. **Respect workspace choices.** Start sync on connection. Keep the owner's
   existing label when reconnecting. Check that disconnect stops polling and
   only consenting users' new inbox threads can reach Adaption. Keep terms,
   recipients, drafts and sending manual.
3. **Run in the background.** Share one mailbox lease between the visible
   inbox's five-second heartbeat and the API's five-minute background checks.
   Check overlapping requests, workspace isolation, a failed poll,
   an expired history cursor and restart. Preserve the cursor on failure.
4. **Keep decisions reversible.** Import every eligible incoming conversation.
   Show warnings in the inbox. Verify **No action needed**, **Reopen**,
   **Mark as spam** and **Not spam**. Refresh without overwriting edits.
5. **Verify the integrated build.** Check generated contracts, the production
   build, backend and frontend suites, and an isolated mailbox walkthrough.
   Record live provider checks separately.

## Verification

- The production build and generated contracts passed. The existing suites
  passed with 109 backend checks and 59 frontend checks.
- With isolated storage, alerts, newsletters, ambiguous messages and suspicious
  offers remained visible. Gmail drafts, spam, trash and sent-only conversations
  were excluded. Closing and reopening a conversation preserved its history.
- Repeated imports, concurrent claims, changing intake during a fetch, disconnect,
  workspace isolation, provider errors and expired leases were checked locally.
  An API restart resumed at the saved cursor.
- The live mailbox upgrade recovered four previously skipped conversations
  alongside one existing inquiry. Hosted review was off. Follow the
  [Gmail walkthrough](integration.md#gmail) to check a shared inbox.

## Rollout

Back up storage and run `dealdesk install` before starting the updated API.
The upgrade enables sync for every connected mailbox. Connections without a
saved source start with the last 30 days of Inbox. Existing labels stay in place.
The next Inbox sync checks previously skipped threads once, without sending
them to Adaption. Owners must opt into AI review again because the set of
eligible messages has expanded. Disconnecting stops intake and retains imported
work. Restore the matching storage backup if reverting to an older schema.
