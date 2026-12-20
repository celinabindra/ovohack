DELETE FROM sessions;
DELETE FROM sign_in_states;
ALTER TABLE sign_in_states ADD COLUMN kind TEXT CHECK(kind IN ('personal', 'agency'));
CREATE TABLE verified_signups (
 digest TEXT PRIMARY KEY, google_sub TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('personal', 'agency')), expires INTEGER NOT NULL
);
