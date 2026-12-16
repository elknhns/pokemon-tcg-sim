-- Failed logins per username (lowercase key), for the lockout in src/server/accounts.ts.
CREATE TABLE login_failures (
  key TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX login_failures_key ON login_failures(key, at);
