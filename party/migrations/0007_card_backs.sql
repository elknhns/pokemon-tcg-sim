-- Card backs: a deck's choice (a built-in design's id, or "u-<id>" for an uploaded picture; null = the standard one),
-- and the pictures players uploaded (already cropped and scaled down by the page, a JPEG under 200 KB).
ALTER TABLE decks ADD COLUMN back TEXT;

CREATE TABLE card_backs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  image BLOB NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX card_backs_user ON card_backs (user_id, created_at);
