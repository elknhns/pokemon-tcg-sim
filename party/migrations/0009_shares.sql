-- Decks shared by link (/d/<id>). The id comes from the deck itself, so a deck is stored once however often it's shared,
-- and never changes. Not who shared it. `list`: a cleaned-up, legal deck list as JSON.
CREATE TABLE shares (
  id TEXT PRIMARY KEY,
  list TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX shares_created ON shares (created_at);
