-- One-time tickets that tell a room which account sits in a seat (its socket doesn't get the page's cookie).
CREATE TABLE play_tickets (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

-- Finished games with at least one signed-in player. `summary`: MatchSummary as JSON; `replay`: ReplayData as gzipped JSON.
CREATE TABLE matches (
  id TEXT PRIMARY KEY,
  finished_at INTEGER NOT NULL,
  summary TEXT NOT NULL,
  replay BLOB
);
CREATE TABLE match_players (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seat INTEGER NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  finished_at INTEGER NOT NULL,
  PRIMARY KEY (match_id, seat)
);
CREATE INDEX match_players_user ON match_players(user_id, finished_at);
