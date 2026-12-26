-- Decks marked as a favourite: listed first in the deck list and the deck pick.
ALTER TABLE decks ADD COLUMN fav INTEGER NOT NULL DEFAULT 0;
