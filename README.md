# Pokémon TCG Simulator — Mega Evolution Tactics Decks

Play the four **Deck Taktik Evolusi Mega** (Mega Evolution Tactics) decks against a friend in the browser: real rules, every card effect, online rooms, and a board built for both phone and desktop.

**▶ Play: [pokemon-tcg-sim-id.vercel.app](https://pokemon-tcg-sim-id.vercel.app)** — create a room, send the code to a friend, pick a deck.

<p>
  <img src="docs/screenshots/board-desktop.jpg" alt="Desktop board: Mega Gardevoir ex in the Active Spot, details panel with its ability and attack on the right" width="68%">
  <img src="docs/screenshots/board-mobile.jpg" alt="Phone board: Mega Charizard X ex versus Mega Gardevoir ex" width="28%">
</p>

The UI and card text are in **Indonesian**, matching the official Indonesian release (31 July 2026).

| Deck | Mega Pokémon |
|---|---|
| Charizard | Mega Charizard X ex |
| Gardevoir | Mega Gardevoir ex |
| Sharpedo | Mega Sharpedo ex |
| Dragonite | Mega Dragonite ex |

Each deck is the official 60-card list, unmodified.

## Highlights

- **Server-authoritative online play.** The rules engine runs inside a Cloudflare Durable Object per room. Clients only send intents; each player receives a view with hidden information removed (the opponent's hand, the deck order, face-down Prize cards). Refreshing or reconnecting puts you back into the same game, log included.
- **Card effects as data, not code.** All 64 distinct cards are described in a small effect DSL (`choose`, `move`, `mainDamage`, `draw`, `gust`, …) run by one interpreter. There are **0 card-specific functions**.
- **Every legal move comes from the engine.** The UI never decides what's allowed: cards light up, drop targets glow and attacks enable from `legalActions()`, so the client can't offer an illegal move.
- **Damage preview after Weakness, Resistance and effects.** The engine computes each attack's damage against the current defender before you commit: green if it beats the printed number, red if it falls short, `200+` when coin flips can add more.
- **Tested hard.** 220 unit and property tests, plus a simulator that plays thousands of random games (`npm run sim -- 200` = 3,200 games across all 4×4 matchups) and checks invariants after every action: no card lost or duplicated, 60 cards per player, no hidden info leaking into views.

<p>
  <img src="docs/screenshots/energy-pick-desktop.jpg" alt="Inferno X prompt: every Pokémon with its Fire Energy, drag Energy into the discard tray" width="49%">
  <img src="docs/screenshots/prize-desktop.jpg" alt="Knock Out prompt: pick one of six face-down Prize cards" width="49%">
</p>

<p align="center">
  <img src="docs/screenshots/wishes-mobile.jpg" alt="Overflowing Wishes on a phone: the prompt shows which Benched Pokémon the Energy is for" width="30%">
</p>

## What's in the game

- **Full turn flow:** coin flip, setup with mulligans (shown to both players), draw, one Energy attachment and one Supporter per turn, evolving, Mega Evolution ex (3 Prizes), retreat, special conditions and checkup, and all three win conditions.
- **Prize cards picked by hand** from six face-down slots, like the real game.
- **Prompts for every decision:** search the deck, choose targets, Energy per Pokémon (Mega Gardevoir's *Overflowing Wishes* shows which Pokémon each Energy goes to), Energy to discard (Mega Charizard X's *Inferno X* lets you drag Energy pips off each Pokémon), number pickers.
- **Animation instead of blinking:** cards fly between hand, deck, Bench, Prizes and Trash; Knock Outs, coin flips, the setup reveal (face-down cards flip together once both players are ready), and a glow on the active player's half of the mat.
- **Board details:** max HP including Tools (Hero's Cape), Tool thumbnails, buff chips for effects that last the turn, and a full card zoom with ability buttons.
- **Rematch, forfeit, a 5-minute reconnect grace period,** and a "new version available" screen when a deploy makes an open tab out of date.

## Architecture

```
            Browser (Next.js on Vercel)                    Cloudflare Worker
 ┌──────────────────────────────────────────┐      ┌────────────────────────────────┐
 │ React UI  ← PlayerView + events          │ WS   │ GameRoom (Durable Object)      │
 │   dnd-kit drag · motion animation        │◄────►│   applyAction(state, p, a)     │
 │   zustand local UI state                 │      │   viewFor(state, p) per seat   │
 │ RoomClient (PartySocket, reconnect)      │      │   history (last 200 events)    │
 └──────────────────────────────────────────┘      └────────────────────────────────┘
                          ▲                                     ▲
                          └──────── src/engine (pure TS) ───────┘
                                    shared by both sides
```

The engine is a deterministic reducer with no framework code:

```ts
applyAction(state, player, action) → { state, events } | { error }
legalActions(state, player)        → Action[]      // drives the UI and server validation
viewFor(state, player)             → PlayerView    // hidden info removed
```

Every decision an effect needs (choose a target, search the deck, take a Prize, promote a new Active) pushes a **prompt** onto `state.pending`. The only legal action is then answering that prompt, so the server always knows exactly whose input it's waiting for.

### Card effects

Card definitions are JSON-like data in [`src/engine/effects/cards.ts`](src/engine/effects/cards.ts). Names, costs and base damage come from the card data; the effect only describes behaviour. For example (simplified):

```ts
// Mega Charizard X ex — Inferno X: discard any Fire Energy from your Pokémon, 90 damage for each
{ op: "choose", as: "d", from: { attachedTo: "myAll", energy: "Fire" }, min: 0, max: 99 },
{ op: "move", cards: { var: "d" }, to: "discard" },
{ op: "mainDamage", amount: { times: [90, { count: "d" }] } },

// Boss's Orders: switch in one of your opponent's Benched Pokémon
{ op: "choose", as: "t", from: { pokemon: "oppBench" }, min: 1, max: 1 },
{ op: "gust", target: { var: "t" } },
```

`npm run coverage:cards` lists every card as implemented, vanilla or missing, and fails if anything is missing.

### Project layout

```
src/engine/            Rules engine: turn flow, combat, legal moves, views, seeded RNG
src/engine/effects/    Effect DSL types, interpreter, queries, card scripts, card tests
src/server/            Room logic (seats, reconnect, rematch, history) + wire protocol
party/                 Cloudflare Worker entry (PartyServer) and wrangler config
src/client/net/        RoomClient: socket, hello/welcome handshake, message queue
src/client/ui/         Lobby, game board, prompts, animation, Indonesian card text
src/client/dev/        /dev/sandbox scenarios for testing a board state in one click
src/data/generated/    Card data and decklists (committed, so builds are hermetic)
scripts/               Data pipeline, simulator, coverage report, end-to-end room test
docs/PLAN-rebuild.md   Design notes, decisions and milestone log (Indonesian)
```

### Card data pipeline

`npm run build:decks` merges two sources into committed JSON:

1. **Mechanics** from the [TCGdex](https://tcgdex.dev) API: HP, types, attacks, abilities, Weakness/Resistance, Retreat.
2. **Indonesian text and images** from the official deck pages on asia.pokemon-card.com. Cards are matched by number and checked against HP and attack damage.

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript |
| Styling | Tailwind CSS v4, shadcn/ui (Base UI) |
| Interaction | dnd-kit (mouse + touch), motion, zustand |
| Realtime | PartyServer / PartySocket on Cloudflare Durable Objects |
| Hosting | Vercel (web), Cloudflare Workers (rooms) |
| Testing | Vitest, fast-check, Testing Library, random-game simulator |

## Running locally

Requires Node ≥ 22.12 (`.nvmrc` pins 24.22.2).

```bash
nvm use
npm install
```

Start the room server (port 8799):

```bash
npm run party:dev
```

In a second terminal, start the web app (port 3000):

```bash
npm run dev
```

Open two browser windows at http://localhost:3000, create a room in one and join with the code in the other.

To look at a board state without playing up to it, open `/dev/sandbox?s=<scenario>`, for example `charizard`, `gardevoir`, `tatsugiri`, `ko`, `mulligan` or `cape`. The sandbox switches seats to whoever acts next.

## Testing

```bash
npm test                    # 220 unit + property tests
npm run sim -- 200          # 200 random games per matchup, invariant checks
npm run coverage:cards      # every card has an effect script (or is vanilla)
npm run e2e:room            # two simulated clients play a room (needs party:dev)
```

## Deploying

The web app deploys from `main` on Vercel. Set `NEXT_PUBLIC_PARTY_HOST` to the Worker's host.

The room server is deployed separately; deploy it **before** a web release that changes the protocol:

```bash
npm run party:deploy
```

## Status

Milestones M0–M4 are done: data pipeline, engine, effect DSL, online rooms, and the responsive board. M5 (polish) is nearly finished; what's left is human playtesting of all four decks. See [`docs/PLAN-rebuild.md`](docs/PLAN-rebuild.md) for the full log.

## Disclaimer

This is a non-commercial fan project for learning and portfolio purposes. It is not affiliated with, endorsed by or sponsored by Nintendo, Creatures, GAME FREAK or The Pokémon Company. Pokémon and all card names, text and artwork are trademarks and © of their respective owners.
