ALTER TABLE mailboxes DROP COLUMN automatic;
ALTER TABLE mailboxes ADD COLUMN next_active INTEGER NOT NULL DEFAULT 0;
ALTER TABLE mailboxes ADD COLUMN mail_revision TEXT NOT NULL DEFAULT '';

UPDATE mailboxes SET label='INBOX', cursor=NULL, synced=NULL, next_sync=0 WHERE label='';
