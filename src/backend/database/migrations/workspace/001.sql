CREATE TABLE IF NOT EXISTS creators (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    creator TEXT,
    received TEXT,
    data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS edits (
    id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS migrations (data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS templates (
    version INTEGER PRIMARY KEY, data TEXT NOT NULL, audit TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS inquiry_layout (
    id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS definition_drafts (
    actor TEXT PRIMARY KEY, data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS inquiries (
    id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    data TEXT NOT NULL, initial_terms TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS receipts (
    actor TEXT, id TEXT, payload TEXT NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY(actor,id)
);
CREATE TABLE IF NOT EXISTS outbox (
    id TEXT PRIMARY KEY, inquiry TEXT NOT NULL REFERENCES messages(id), version INTEGER NOT NULL,
    status TEXT NOT NULL, payload TEXT NOT NULL, log TEXT NOT NULL, UNIQUE(inquiry,version)
);
CREATE TABLE IF NOT EXISTS mail_threads (
    mailbox TEXT, thread TEXT, inquiry TEXT NOT NULL REFERENCES messages(id),
    PRIMARY KEY(mailbox,thread)
);
CREATE TABLE IF NOT EXISTS preferences(actor TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS messages_creator ON messages(creator, received);
