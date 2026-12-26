-- Uploaded card backs that players reported: one row per picture, gone with the picture. Not who reported it.
-- `reviewed_at`: looked at and fine, so it stays off the list. Read with `npm run backs`.
CREATE TABLE back_reports (
  back TEXT PRIMARY KEY REFERENCES card_backs(id) ON DELETE CASCADE,
  count INTEGER NOT NULL,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  reviewed_at INTEGER
);
