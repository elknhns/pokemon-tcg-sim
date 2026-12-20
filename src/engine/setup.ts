/**
 * Pre-game: who goes first → opening hands & mulligans → simultaneous
 * Active/Bench placement → Prize cards → mulligan bonus draws → turn 1.
 */

import { isBasicPokemon } from "./catalog";
import { scriptOf } from "./effects/query";
import { assert, BENCH_SIZE, cardOf, draw, newInPlay, OPENING_HAND, PRIZE_COUNT, pushPrompt, removeFromHand, type Ctx } from "./core";
import { shuffle } from "./rng";
import { startTurn } from "./turn";
import { other, type GameState, type PlayerId } from "./types";

export function chooseFirst(ctx: Ctx, chooser: PlayerId, goFirst: boolean): void {
  const s = ctx.s;
  s.first = goFirst ? chooser : other(chooser);
  s.current = s.first;
  ctx.ev.push({ t: "firstPlayer", player: s.first });
}

/** Not a Basic, but "you may put it face down in the Active Spot" during setup (Cinderace's Explosiveness). */
const startsActive = (s: GameState, uid: string) => !!scriptOf(s.cards[uid].key)?.abilities?.some((a) => a.kind === "setup");
/** Can this card be your Active Pokémon when the game starts? */
export const canStartActive = (s: GameState, uid: string) => isBasicPokemon(cardOf(s, uid)) || startsActive(s, uid);

/** Show the hand, shuffle it back, and draw a new one. */
function mulligan(ctx: Ctx, p: PlayerId): void {
  const s = ctx.s;
  const pl = s.players[p];
  ctx.ev.push({ t: "mulligan", player: p, revealed: [...pl.hand], keys: pl.hand.map((u) => s.cards[u].key) });
  ctx.ev.push({ t: "shuffle", player: p });
  pl.deck.push(...pl.hand.splice(0));
  shuffle(s, pl.deck);
  pl.mulligans++;
  assert(pl.mulligans < 100, "Deck tidak punya Pokémon Dasar");
}

/** The answer for a hand with no Basic, but with a Pokémon that may start in the Active Spot. */
export function keepHand(ctx: Ctx, p: PlayerId, keep: boolean): void {
  if (keep) ctx.s.players[p].handKept = true;
  else mulligan(ctx, p);
  ctx.s.continuation = "dealAfterChoice"; // go on dealing
}

/**
 * Deal 7 and mulligan (reveal, shuffle back, redraw) until a Basic is in hand. Stops to ask when there's none but
 * the player may start with another card; dealing then goes on from here (a hand already dealt is kept).
 */
export function dealOpeningHands(ctx: Ctx): void {
  const s = ctx.s;
  for (const p of [0, 1] as PlayerId[]) {
    const pl = s.players[p];
    while (!pl.handKept) {
      draw(ctx, p, OPENING_HAND);
      if (pl.hand.some((u) => isBasicPokemon(cardOf(s, u)))) break;
      if (pl.hand.some((u) => startsActive(s, u))) {
        pushPrompt(ctx, { kind: "keepHand", player: p });
        return;
      }
      mulligan(ctx, p);
    }
    pl.handKept = true;
  }
  s.phase = "setup";
}

export function placeSetup(ctx: Ctx, p: PlayerId, activeUid: string, benchUids: string[]): void {
  const s = ctx.s;
  const pl = s.players[p];
  assert(!pl.setupDone, "Persiapan sudah dikonfirmasi");
  const all = [activeUid, ...benchUids];
  assert(new Set(all).size === all.length, "Kartu yang sama dipilih dua kali");
  assert(benchUids.length <= BENCH_SIZE, `Bangku maksimal ${BENCH_SIZE} Pokémon`);
  for (const uid of all) {
    assert(pl.hand.includes(uid), "Kartu itu tidak ada di tanganmu");
    assert(uid === activeUid ? canStartActive(s, uid) : isBasicPokemon(cardOf(s, uid)), "Hanya Pokémon Dasar yang bisa ditaruh saat persiapan");
  }
  removeFromHand(pl, activeUid);
  pl.active = newInPlay(s, activeUid);
  for (const uid of benchUids) {
    removeFromHand(pl, uid);
    pl.bench.push(newInPlay(s, uid));
  }
  pl.setupDone = true;
  ctx.ev.push({ t: "setup", player: p });

  if (s.players.every((x) => x.setupDone)) {
    for (const x of s.players) {
      x.prizes = x.deck.splice(0, PRIZE_COUNT);
      x.prizeHoles = [];
    }
    ctx.ev.push({ t: "prizesSet" });
    // Each player may draw 1 card per extra mulligan their opponent took.
    for (const q of [0, 1] as PlayerId[]) {
      const bonus = s.players[other(q)].mulligans - s.players[q].mulligans;
      if (bonus > 0) pushPrompt(ctx, { kind: "mulliganDraw", player: q, max: bonus });
    }
    s.continuation = "startGame";
  }
}

export function mulliganDraw(ctx: Ctx, p: PlayerId, count: number, max: number): void {
  assert(Number.isInteger(count) && count >= 0 && count <= max, `Ambil antara 0 dan ${max} kartu`);
  draw(ctx, p, count);
}

export function startGame(ctx: Ctx): void {
  const s = ctx.s;
  s.phase = "playing";
  s.turn = 1;
  s.current = s.first!;
  startTurn(ctx);
}
