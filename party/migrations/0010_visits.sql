-- How many people play. `visitor`: a random number their browser made up, tied to no account, name or address.
-- One row per visitor, day and kind (src/server/visits.ts); `day`: days since 1970 in Jakarta. Dropped after 90 days.
CREATE TABLE visits (
  day INTEGER NOT NULL,
  visitor TEXT NOT NULL,
  kind TEXT NOT NULL,
  PRIMARY KEY (day, visitor, kind)
) WITHOUT ROWID;
-- How many of each there were that day: kept for good.
CREATE TABLE visit_days (
  day INTEGER NOT NULL,
  kind TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, kind)
) WITHOUT ROWID;
-- Online games as they start and end, guests' too. Not who played or in which room.
CREATE TABLE games (
  id TEXT PRIMARY KEY,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  how TEXT,
  turns INTEGER
) WITHOUT ROWID;
CREATE INDEX games_started ON games (started_at);
