# Pokémon TCG Simulator

A web-based Pokémon Trading Card Game simulator with the rules engine built in
(one Energy per turn, max 5 Bench, prize cards, Weakness/Resistance, special
conditions, evolution timing, retreat, and all three win conditions).

Targets the **2025 Standard format — Regulation G + H** (Scarlet & Violet base
through Shrouded Fable). v1 ships with pre-built decks; booster packs and user
collections are planned.

## Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router) + React 19 |
| Language | TypeScript |
| Game phase logic | XState v5 state machine |
| UI interaction state | Zustand |
| Styling / UI | Tailwind CSS v4 + shadcn/ui (base-ui) |
| Card data | pokemontcg.io API (snapshotted to JSON) |
| Tests | Vitest + fast-check (property-based) |

> **Node:** requires Node ≥ 20.9 (Next 16). An `.nvmrc` pins 20.20.0 — run `nvm use`.

## Architecture

```
src/
  engine/        Pure TypeScript rules engine (no React) — fully unit/property tested
    types.ts       Domain types (CardDef, GameState, InPlayPokemon, …)
    rng.ts         Seeded PRNG (deterministic shuffles / coin flips)
    rules/         Pure rule modules: energy, attack, conditions, evolution, retreat, win
    actions.ts     State transitions (draw, attach, evolve, retreat, attack, end turn)
    setup.ts       Deal, mulligans, starting Pokémon, prizes
    machine.ts     XState v5 machine wrapping the engine
    selectors.ts   "What can the active player legally do" — used by UI + machine guards
  data/
    cards.generated.json   Snapshot of G+H cards (produced by the seed script)
    cardDb.ts / decks.ts / buildDeck.ts   Card lookup + pre-built decklists
  components/game/   Board, Hand, Controls, CardView, PokemonInPlay, GameClient
  store/uiStore.ts   Ephemeral UI selection state (Zustand)
app/
  page.tsx       Deck selection (Server Component)
  play/page.tsx  Resolves decks server-side, renders the game client
```

The engine is the source of truth and is intentionally framework-free, so the
same code can later run authoritatively on a server for multiplayer.

## Getting started

```bash
nvm use                 # Node 20.20.0
npm install
npm run dev             # http://localhost:3000
```

## Card data

Card definitions are snapshotted to `src/data/cards.generated.json` and committed,
so builds are hermetic (no API dependency at build or runtime). To refresh:

```bash
# optional: export POKEMONTCG_API_KEY=... for higher rate limits
npm run seed:cards
```

## Tests

```bash
npm test                # Vitest: engine unit tests + property-based invariants
npm run test:watch
```

## Deploying to Vercel

1. Push to a Git repo and import it into Vercel — the Next.js preset is detected
   automatically (build `next build`, no extra config).
2. Node version comes from `engines.node` (≥ 20.9) in `package.json`.
3. Local hot-seat play needs **no** environment variables (card data is bundled).
   `POKEMONTCG_API_KEY` is only used locally when re-running the seed script.

## Online play (PvP)

Online multiplayer uses **Supabase Realtime** (Broadcast + Presence). It needs a
free Supabase project — no database tables or schema, just the Realtime socket.

1. Create a project at [supabase.com](https://supabase.com).
2. Add its URL and anon key to `.env.local` (and to your Vercel env vars):

   ```bash
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR-ANON-KEY
   ```

3. On the home page, use the **Online (PvP)** panel: enter a name, **Generate** a
   Room ID, and **Create Room**. Share the Room ID; the other player **Joins**
   with the same ID. Inside the room both players choose a deck simultaneously
   and in secret, an interactive coin flip decides who goes first, and then both
   set up their boards at the same time (mulliganing any hand with no Basic).

Without these env vars the Online panel shows as unavailable; local hot-seat
still works. Sync model: **lockstep** — both clients run the deterministic engine
(shared seed) and broadcast only the small game events. The pre-game handshake
(deck choice, coin flip, who-goes-first) rides on Supabase **presence**, so it
survives a dropped packet; each setup mulligan uses an independent per-player rng
stream, keeping the two clients in sync no matter the order they arrive.

## Status & roadmap

- ✅ Rules engine, turn machine, two pre-built decks, card effects, interactive
  setup/prizes/promotion, drag-and-drop, and **online PvP** (Supabase Realtime).
- ⏭️ AI opponent, accounts + collections + booster packs, more card effects,
  reconnection/resync hardening for online play.
