CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspaces (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
 personal INTEGER NOT NULL, profile TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
 digest TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS challenges (
 digest TEXT PRIMARY KEY, email TEXT NOT NULL, purpose TEXT NOT NULL,
 expires INTEGER NOT NULL, UNIQUE(email,purpose)
);
CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, until INTEGER NOT NULL, count INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invitations (
 digest TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id), creator TEXT NOT NULL,
 email TEXT NOT NULL, expires INTEGER NOT NULL, UNIQUE(workspace,creator)
);
CREATE TABLE IF NOT EXISTS memberships (
 workspace TEXT NOT NULL REFERENCES workspaces(id), creator TEXT NOT NULL,
 user TEXT NOT NULL REFERENCES users(id), PRIMARY KEY(workspace,creator), UNIQUE(workspace,user)
);
CREATE TABLE IF NOT EXISTS grants (
 workspace TEXT NOT NULL REFERENCES workspaces(id), inquiry TEXT NOT NULL,
 agency TEXT NOT NULL, creator TEXT NOT NULL, send INTEGER NOT NULL,
 PRIMARY KEY(workspace,inquiry,agency),
 FOREIGN KEY(agency,creator) REFERENCES memberships(workspace,creator) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS oauth_states (
 digest TEXT PRIMARY KEY, workspace TEXT NOT NULL, session TEXT NOT NULL REFERENCES sessions(digest) ON DELETE CASCADE,
 verifier TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mailboxes (
 workspace TEXT PRIMARY KEY REFERENCES workspaces(id), address TEXT NOT NULL UNIQUE,
 secret BLOB NOT NULL, label TEXT NOT NULL DEFAULT '', cursor TEXT, synced TEXT
);
CREATE TABLE IF NOT EXISTS starter_configuration (
 id INTEGER PRIMARY KEY CHECK(id=1), layout TEXT NOT NULL, template TEXT NOT NULL
);
