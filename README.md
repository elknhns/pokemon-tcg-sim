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
- **Card effects as data, not code.** All of the roughly 2,100 cards are described in a small effect DSL (`choose`, `move`, `mainDamage`, `draw`, `gust`, …) run by one interpreter. There are **0 card-specific functions**.
- **Every legal move comes from the engine.** The UI never decides what's allowed: cards light up, drop targets glow and attacks enable from `legalActions()`, so the client can't offer an illegal move.
- **Damage preview after Weakness, Resistance and effects.** The engine computes each attack's damage against the current defender before you commit: green if it beats the printed number, red if it falls short, `200+` when coin flips can add more.
- **Chat and emotes.** Eight quick emotes and short text messages pop up as bubbles on the sender's side of the board; the room keeps the last 50 lines for reconnects, and the opponent can be muted.
- **Tested hard.** More than 580 unit tests, plus a simulator that plays thousands of random games (`npm run sim -- 200` = 3,200 games across all 4×4 matchups) and checks invariants after every action: no card lost or duplicated, 60 cards per player, no hidden info leaking into views.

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
- **Drag to retreat:** drag your Active Pokémon onto a Benched one. You're only asked which Energy to discard when it actually makes a difference.
- **Prompts for every decision:** search the deck, choose targets, Energy per Pokémon (Mega Gardevoir's *Overflowing Wishes* shows which Pokémon each Energy goes to), Energy to discard (Mega Charizard X's *Inferno X* lets you drag Energy pips off each Pokémon), number pickers.
- **Animation instead of blinking:** cards fly between hand, deck, Bench, Prizes and Trash; Knock Outs, coin flips, the setup reveal (face-down cards flip together once both players are ready), and a glow on the active player's half of the mat.
- **Board details:** max HP including Tools (Hero's Cape), Tool thumbnails, buff chips for effects that last the turn, and a full card zoom with ability buttons.
- **Play the computer** at `/latihan`, on one of three levels: the whole room runs in your browser, and the bot never sees your hand or either deck's order.
- **Problems report themselves:** when a card's script, the bot or a page fails, the game goes on where it can, and the board and the action land in the database (never a name, account or room code). `npm run reports -- replay <n>` plays that exact move again on the current code.
- **Match history and replays** at `/riwayat` for signed-in players: play, pause, jump by turn, or watch from the other seat.
- **Deck statistics** at `/statistik`: how often each deck wins and against what, in your games or everyone's.
- **Rematch, forfeit, a 5-minute reconnect grace period,** and a "new version available" screen when a deploy makes an open tab out of date.

## System design

### Goals

1. **Cheating must be impossible, not just hard.** A player's browser must never hold the opponent's hand, the deck order or face-down Prizes.
2. **Rules live in one place.** Whether a move is legal, what an effect does and what each player may see all come from one engine. The UI never re-implements a rule.
3. **A dropped connection is normal.** Phones lock, Wi-Fi switches, tabs refresh. A game must survive all of that without either player noticing more than a short pause.
4. **Adding a card is adding data.** New cards should be described, not programmed.

### Overview

```
            Browser (Next.js on Vercel)                     Cloudflare Worker
 ┌──────────────────────────────────────────┐      ┌─────────────────────────────────┐
 │ RoomScreen / GameScreen                  │      │ GameRoom (one Durable Object    │
 │   renders PlayerView, animates events    │      │           per room code)        │
 │   offers only actions from `legal`      │ WSS  │                                 │
 │ RoomClient (PartySocket)                 │◄────►│  room.ts   seats · lobby ·      │
 │   hello/welcome, reconnect, send queue   │ JSON │            rematch · history    │
 │ zustand: selection, drag, zoom (local)   │      │  engine    applyAction · legal  │
 └──────────────────────────────────────────┘      │            viewFor · eventsFor  │
                                                   │  storage   RoomState (SQLite)   │
                                                   └─────────────────────────────────┘
```

There are three layers, each testable without the one above it:

| Layer | Where | Knows about |
|---|---|---|
| **Engine** (`src/engine`) | Pure TypeScript, no I/O | Cards, rules, prompts, views. Nothing about sockets or rooms. |
| **Room** (`src/server/room.ts`) | Plain functions over `RoomState` | Seats, tokens, lobby, timers, which message goes to whom. Time and randomness are passed in (`RoomEnv`), so Vitest runs it without Cloudflare. |
| **Transport** (`party/server.ts`) | Durable Object | Storing `RoomState`, mapping sockets to seats, alarms. About 100 lines. |

Online, the engine runs only on the server, and the browser imports its types and small pure helpers. Games against the computer and the dev sandbox run the full engine locally.

### The life of one action

```mermaid
sequenceDiagram
    participant A as Player A (browser)
    participant R as GameRoom (Durable Object)
    participant B as Player B (browser)
    A->>R: { t: "action", seq: 7, action: attachEnergy }
    R->>R: applyAction(state, A, action)
    alt illegal
        R-->>A: { t: "error", reason: "Kamu sudah memasang Energi giliran ini", seq: 7 }
    else legal
        R->>R: save RoomState, append events to history
        R-->>A: { t: "game", version, view for A, events for A, legal for A, seq: 7 }
        R-->>B: { t: "game", version, view for B, events for B, legal for B }
    end
```

- **No optimistic updates.** The client waits for the server's answer (about 25 ms to the deployed Worker in the end-to-end test). Card games don't need instant feedback the way an action game does, and skipping prediction removes a whole class of rollback bugs.
- **`legal` comes with every update.** The UI lights up cards and drop targets from that list, so it can't offer a move the server would refuse. The engine still checks every action, because a client can send anything.
- **Each player gets their own events.** `eventsFor` removes what that player may not see (the opponent drew *a* card, not *which* card), and the client animates from those events: card flights, damage numbers, coin flips, Knock Outs.

### Engine: one reducer and a decision stack

```ts
applyAction(state, player, action) → { ok: true, state, events } | { ok: false, error }
legalActions(state, player)        → Action[]
viewFor(state, player)             → PlayerView
```

`applyAction` copies the state (`structuredClone`), applies the action, and either returns a new state with events or a `RuleError` message. A rejected action never changes anything.

Card text often needs a player's input halfway through: *search your deck for a card*, *choose a Benched Pokémon*, *take a Prize*. Instead of callbacks or a state-machine library, the engine keeps three pieces of state:

- **`frames`**: card effects being resolved, innermost last. A frame holds the effect's remaining steps and its variables (`vars.t` = the chosen target).
- **`pending`**: prompts waiting for an answer: `{ id, player, kind, options, min, max }`. While anything is pending, the only legal action is `resolvePrompt` from that player.
- **`continuation`**: what happens once everything settles (deal hands, start the game, next turn).

After every action a small loop drains this:

```mermaid
flowchart LR
    A[action] --> D{pending prompt?}
    D -- yes --> W[stop: wait for that player]
    D -- no --> F{effect frames left?}
    F -- yes --> R[run steps until one needs a choice] --> D
    F -- no --> C{continuation?}
    C -- yes --> N[deal / start game / next turn] --> D
    C -- no --> E[stop: current player acts]
```

Because a prompt is just data in the state, it is saved, reconnected and redacted like everything else. A player who refreshes in the middle of *Ultra Ball* gets the same choice back.

### Hidden information

Every card has an opaque id (`d1-41`). `GameState.cards` maps ids to real cards, but `PlayerView.cards` contains **only the ids this player may see**: your hand, both discard piles, cards in play, and the options of your own prompts (for example the top six cards Tatsugiri shows). The opponent's hand arrives as a count, your deck as a count, face-down Prizes as empty slots.

The same filter applies to everything that leaves the room:

- **Events:** a `prizeTaken` event shows the opponent's card as `?`.
- **Prompt details:** cards an effect shows to one player (`shown`) are removed from the other player's copy.
- **Reconnect history:** the last 200 events are stored unredacted and filtered per seat when sent.
- **Setup:** during setup the opponent's board stays face down until both players are ready, and the client turns that moment into the flip animation.

### Determinism

All randomness (shuffles, coin flips, who goes first) comes from a mulberry32 generator whose whole state is one number in `GameState.rng`. The same seed and the same actions always produce the same game. That makes three things possible:

- **Replayable bug reports.** The simulator prints the seed of a failing game.
- **Exact tests.** A test can fix the seed and know exactly how the deck is shuffled and how each coin lands.
- **A complete game state.** Saving the state also saves the random generator, so a restarted Durable Object continues exactly where it stopped.

`GameState.version` goes up by one per accepted action. Each `game` message carries it, and history entries are tagged with the version that produced them.

### Rooms, reconnects and timers

```mermaid
stateDiagram-v2
    [*] --> lobby: first hello
    lobby --> playing: both seats ready
    playing --> finished: win, concede or forfeit
    finished --> lobby: both vote rematch (same decks)
```

- **One Durable Object per room code.** All messages for a room go through one single-threaded object, so there are no races between two players acting at once, and no database transactions are needed.
- **Seat tokens.** `welcome` hands each player a random token, kept in `sessionStorage`. Sending it in `hello` reclaims the seat after a refresh or a dropped connection. Two tabs in one browser are still two different players.
- **Messages sent before the seat is confirmed are held.** PartySocket replays its queue as soon as it reconnects, before our `hello`. `RoomClient` holds actions until `welcome` arrives, so a click made during a reconnect isn't lost.
- **Slow and flaky links are expected.** A ping goes out every 10 seconds; if the previous one got no answer, the socket is treated as dead and reconnected, since a phone that sleeps or switches networks often leaves a socket that looks open but delivers nothing. Only one action is in flight at a time: a second tap while the first is on its way is dropped instead of reaching the server after the board changed. "Mengirim…" appears if the answer takes longer than 300 ms. On reconnect the server's recent history fills in whatever the tab's log missed. Picking and locking a deck in the lobby show at once and the server's answer catches up.
- **Timers are alarms, not intervals.** A disconnected player forfeits after 5 minutes; an abandoned lobby seat opens up after 2; an empty room deletes its storage after 24 hours. The Durable Object stores the next deadline as an alarm and hibernates in between. Keep-alive pings are answered by Cloudflare without waking it.

### Protocol and versioning

| Client → room | Room → client |
|---|---|
| `hello {name, token?}` | `welcome {seat, token, protocol}` |
| `pickDeck {deck}` | `room {phase, seats, rematch, forfeitAt}` |
| `ready {ready}` | `game {version, view, events, legal, seq?, history?}` |
| `action {seq, action}` | `error {reason, seq?}` |
| `rematch` | |

The web app (Vercel) and the room server (Cloudflare) deploy separately, so for a while an open tab can be older than the server. The server sends its `PROTOCOL` number in `welcome`; a page that sees a newer number shows "Versi baru tersedia" with a reload button instead of a board it can't fully draw. The Worker is always deployed first, and the page reads new view fields as optional (`v.maxHp?.[id] ?? printed HP`), so a newer page also works with an older server.

### Why this design

The first version of this project used **lockstep**: both browsers ran the engine with a shared seed and broadcast actions over Supabase Realtime. It was simple, but each browser knew both decks' order and both hands, a single desync broke the game with no way back, and reconnecting meant replaying everything. Moving the engine to a server fixed all three at once.

Durable Objects fit a 1-vs-1 room closely: one object per room, state kept with the code, WebSockets that sleep while players think, and a free tier that covers it. The alternative, Supabase, only relays messages; it would have needed a function call per action, the state in Postgres, and a private channel per player for redaction.

The old version also used XState for turn phases. A state machine handles a fixed set of phases well, but card effects nest unpredictably (an Ability can search the deck, which can shuffle, which can trigger another effect). A plain stack of frames and prompts expressed that more directly, and it serialises for free.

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
| Testing | Vitest, random-game simulator with invariant checks |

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
npm test                    # unit tests
npm run sim -- 200          # 200 random games per matchup, invariant checks
npm run coverage:cards      # every card has an effect script (or is vanilla)
npm run reports             # problems players ran into; "-- show <n>", "-- replay <n>"
npx tsx scripts/arena.ts '{"tries":300}' '{"tries":30}'   # two bot settings against each other
npm run e2e:room            # two simulated clients play a room (needs party:dev); add two tournament deck ids to play those
FOE_BOT=/path/old/bot.ts DECKS=festival npx tsx scripts/arena.ts '{"tries":30}' '{"tries":30}'   # this bot against an older copy, on one deck
npx tsx scripts/bot-decks.ts 55 medium   # the computer plays every tournament deck: wins, attacks, stuck games
npm run meta -- --write     # rebuild the ready-made tournament decks from cards/meta (after a card pack change)
```

To try a slow network, put `scripts/slow-proxy.ts` between a tab and the room server. In dev builds `?party=` points one tab at it, so the other tab stays fast:

```bash
npx tsx scripts/slow-proxy.ts 8800 localhost:8799 400 150   # 400 ± 150 ms each way
```

Then open `http://localhost:3000/r/ABCDEF?party=localhost:8800`. `curl localhost:8800/stall?ms=30000` freezes traffic (a dead link that still looks open), and `/drop` cuts every connection. `npx tsx scripts/e2e-room.ts http://localhost:8800` runs the room test through it.

## Deploying

The web app deploys from `main` on Vercel. Set `NEXT_PUBLIC_PARTY_HOST` to the Worker's host.

The room server is deployed separately; deploy it **before** a web release that changes the protocol:

```bash
npm run party:deploy
```

## Status

Milestones M0–M4 are done: data pipeline, engine, effect DSL, online rooms, and the responsive board. M5 (polish) is done too, and so is the card platform (C1–C9): all 2,101 Standard (H/I/J) cards printed in Indonesia are playable in the deck builder. See [`docs/PLAN-rebuild.md`](docs/PLAN-rebuild.md) for the full log.

## Disclaimer

This is a non-commercial fan project for learning and portfolio purposes. It is not affiliated with, endorsed by or sponsored by Nintendo, Creatures, GAME FREAK or The Pokémon Company. Pokémon and all card names, text and artwork are trademarks and © of their respective owners.
