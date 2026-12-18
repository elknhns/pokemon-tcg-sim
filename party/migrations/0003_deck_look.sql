-- A custom deck's cover card (a card key in it) and the heads design of its coin (COIN_IDS in src/engine/deck.ts).
ALTER TABLE decks ADD COLUMN cover TEXT;
ALTER TABLE decks ADD COLUMN coin TEXT;
