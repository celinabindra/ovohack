-- Revisit previously skipped threads once, without resetting Gmail history.
ALTER TABLE skipped_threads RENAME TO mail_backfill;
ALTER TABLE mail_backfill DROP COLUMN latest;
UPDATE mailboxes SET next_sync=0, next_active=0
WHERE label='INBOX' AND workspace IN (SELECT workspace FROM mail_backfill);

-- Old consent covered only mail that passed the former relevance filter.
UPDATE mailboxes SET ai_sort=0 WHERE ai_sort=1;
