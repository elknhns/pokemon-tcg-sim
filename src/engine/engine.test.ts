import { describe, expect, it } from "vitest";
import type { DeckId } from "@/data/card-data";
import { isBasicPokemon, isEnergy, isPokemon } from "./catalog";
import { canPayCost } from "./combat";
import { cardOf, newInPlay } from "./core";
import { applyAction, createGame, eventsFor, legalActions, viewFor, type Action, type GameState, type PlayerId } from "./index";
import { invariants, playRandomGame } from "./simulate";

const DECKS: DeckId[] = ["charizard", "gardevoir", "sharpedo", "dragonite"];

function act(s: GameState, p: PlayerId, a: Action): GameState {
  const r = applyAction(s, p, a);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function reject(s: GameState, p: PlayerId, a: Action): string {
  const r = applyAction(s, p, a);
  if (r.ok) throw new Error(`expected ${a.type} to be rejected`);
  return r.error;
}

/** Drive a fresh game to turn 1 with player 0 going first; each sets its first Basic Active, no bonus draws. */
function toPlaying(seed = 1, decks: [DeckId, DeckId] = ["charizard", "sharpedo"]): GameState {
  let s = createGame({ decks, seed }).state;
  const cf = s.pending[0];
  s = act(s, cf.player, { type: "resolvePrompt", promptId: cf.id, choice: { kind: "chooseFirst", goFirst: cf.player === 0 } });
  for (const p of [0, 1] as PlayerId[]) {
    const basic = s.players[p].hand.find((u) => isBasicPokemon(cardOf(s, u)))!;
    s = act(s, p, { type: "setup", active: basic, bench: [] });
  }
  while (s.pending.length) {
    const pr = s.pending[0];
    s = act(s, pr.player, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "mulliganDraw", count: 0 } });
  }
  return s;
}

/** Put a specific card (by key) from anywhere in p's deck into p's hand. */
function give(s: GameState, p: PlayerId, key: string): string {
  const pl = s.players[p];
  const uid = pl.deck.find((u) => s.cards[u].key === key);
  if (!uid) throw new Error(`no ${key} left in deck`);
  pl.deck.splice(pl.deck.indexOf(uid), 1);
  pl.hand.push(uid);
  return uid;
}

describe("setup", () => {
  it("is deterministic for a seed", () => {
    expect(createGame({ decks: ["charizard", "gardevoir"], seed: 42 }).state)
      .toEqual(createGame({ decks: ["charizard", "gardevoir"], seed: 42 }).state);
  });

  it("asks the coin winner, deals 7 with a Basic, then sets 6 Prizes and starts turn 1", () => {
    const s = toPlaying(7);
    expect(s.phase).toBe("playing");
    expect(s.turn).toBe(1);
    for (const pl of s.players) {
      expect(pl.prizes).toHaveLength(6);
      expect(pl.active).not.toBeNull();
    }
    const first = s.players[s.first!];
    expect(first.hand.length).toBe(7 - 1 + 1); // placed Active, drew for turn
    expect(invariants(s)).toEqual([]);
  });

  it("reveals a mulligan hand by card key to both players, then shuffles it back", () => {
    let s = createGame({ decks: ["charizard", "sharpedo"], seed: 3 }).state;
    const pl = s.players[1];
    const basics = pl.deck.filter((u) => isBasicPokemon(cardOf(s, u)));
    pl.deck = [...pl.deck.filter((u) => !basics.includes(u)), ...basics];
    const cf = s.pending[0];
    const r = applyAction(s, cf.player, { type: "resolvePrompt", promptId: cf.id, choice: { kind: "chooseFirst", goFirst: true } });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    const m = r.events.find((e) => e.t === "mulligan" && e.player === 1);
    if (m?.t !== "mulligan") throw new Error("no mulligan");
    expect(m.keys).toHaveLength(7);
    expect(m.keys.every((k, i) => k === s.cards[m.revealed[i]].key)).toBe(true);
    expect(m.keys.some((k) => isBasicPokemon(cardOf(s, m.revealed[m.keys.indexOf(k)])))).toBe(false);
    expect(r.events[r.events.indexOf(m) + 1]).toEqual({ t: "shuffle", player: 1 });
    // The opponent's copy of the events keeps the keys (the hand was shown face up).
    const forP0 = eventsFor(r.events, 0).find((e) => e.t === "mulligan");
    expect(forP0).toEqual(m);
  });

  it("rejects non-Basic Pokémon during setup", () => {
    let s = createGame({ decks: ["charizard", "sharpedo"], seed: 3 }).state;
    s = act(s, s.pending[0].player, { type: "resolvePrompt", promptId: s.pending[0].id, choice: { kind: "chooseFirst", goFirst: true } });
    const nonBasic = s.players[0].hand.find((u) => !isBasicPokemon(cardOf(s, u)))!;
    expect(reject(s, 0, { type: "setup", active: nonBasic, bench: [] })).toMatch(/Dasar/);
  });

  it("does not mutate the input state", () => {
    const s = toPlaying(5);
    const snapshot = structuredClone(s);
    applyAction(s, s.current, { type: "endTurn" });
    expect(s).toEqual(snapshot);
  });
});

describe("turn rules", () => {
  it("allows one Energy attachment per turn", () => {
    const s = toPlaying(11);
    const p = s.current;
    const e1 = give(s, p, "fire-energy");
    const e2 = give(s, p, "fire-energy");
    const target = s.players[p].active!.id;
    const s2 = act(s, p, { type: "attachEnergy", card: e1, target });
    expect(reject(s2, p, { type: "attachEnergy", card: e2, target })).toMatch(/sudah memasang/);
  });

  it("only lets the turn player act", () => {
    const s = toPlaying(12);
    expect(reject(s, s.current === 0 ? 1 : 0, { type: "endTurn" })).toMatch(/Bukan giliranmu/);
  });

  it("forbids attacking on the first player's first turn", () => {
    const s = toPlaying(13);
    expect(legalActions(s, s.current).some((a) => a.type === "attack")).toBe(false);
    expect(reject(s, s.current, { type: "attack", index: 0 })).toMatch(/giliran pertama/);
  });

  it("forbids evolving on each player's first turn and on a Pokémon played this turn", () => {
    let s = toPlaying(14, ["charizard", "charizard"]);
    const p = s.current;
    const charmeleon = give(s, p, "charmeleon");
    const charmander = give(s, p, "charmander");
    s = act(s, p, { type: "playBasic", card: charmander });
    expect(reject(s, p, { type: "evolve", card: charmeleon, target: charmander })).toMatch(/tidak bisa berevolusi/);
    s = act(s, p, { type: "endTurn" });
    s = act(s, s.current, { type: "endTurn" }); // opponent's first turn
    expect(s.current).toBe(p);
    s = act(s, p, { type: "evolve", card: charmeleon, target: charmander });
    expect(s.players[p].bench.find((m) => m.id === charmander)!.stack).toHaveLength(2);
  });

  it("retreat discards exactly the retreat cost, once per turn", () => {
    let s = toPlaying(15);
    const p = s.current;
    const pl = s.players[p];
    const benchUid = give(s, p, pl.deckId === "charizard" ? "charmander" : "carvanha");
    s = act(s, p, { type: "playBasic", card: benchUid });
    const active = s.players[p].active!;
    const cost = isPokemon(cardOf(s, active.stack[0])) ? (cardOf(s, active.stack[0]) as { retreat: number }).retreat : 0;
    // put enough Energy on the Active directly (test setup)
    for (let i = 0; i < cost; i++) {
      const e = s.players[p].deck.find((u) => isEnergy(cardOf(s, u)))!;
      s.players[p].deck.splice(s.players[p].deck.indexOf(e), 1);
      s.players[p].active!.energy.push(e);
    }
    const energy = s.players[p].active!.energy.slice(0, cost);
    if (cost > 0) expect(reject(s, p, { type: "retreat", benchIndex: 0, energy: energy.slice(1) })).toMatch(/Biaya Mundur/);
    s = act(s, p, { type: "retreat", benchIndex: 0, energy });
    expect(s.players[p].active!.id).toBe(benchUid);
    expect(s.players[p].discard).toEqual(expect.arrayContaining(energy));
    expect(reject(s, p, { type: "retreat", benchIndex: 0, energy: [] })).toMatch(/sudah Mundur/);
  });
});

describe("energy cost", () => {
  it("matches typed symbols first, Colorless with anything", () => {
    expect(canPayCost([["Fire"], ["Fire"]], ["Fire", "Fire"])).toBe(true);
    expect(canPayCost([["Fire"], ["Water"]], ["Fire", "Fire"])).toBe(false);
    expect(canPayCost([["Water"], ["Fire"]], ["Fire", "Colorless"])).toBe(true);
    expect(canPayCost([["Fire"]], ["Fire", "Colorless"])).toBe(false);
    // a multi-type unit must not be wasted: Psychic|Darkness covers D, Psychic covers P
    expect(canPayCost([["Psychic", "Darkness"], ["Psychic"]], ["Psychic", "Darkness"])).toBe(true);
  });
});

describe("combat", () => {
  /** Turn 3 game with p's Active replaced by `attackerKey` carrying `energyKey`s, defender = `defKey`. */
  function duel(attackerKey: string, energy: string[], defKey: string, decks: [DeckId, DeckId]) {
    let s = toPlaying(21, decks);
    s = act(s, s.current, { type: "endTurn" });
    s = act(s, s.current, { type: "endTurn" });
    const p = s.current;
    const o: PlayerId = p === 0 ? 1 : 0;
    /** Take a card by key out of q's deck, hand or prizes (wherever the shuffle put it). */
    const pull = (q: PlayerId, key: string) => {
      const pl = s.players[q];
      for (const zone of [pl.deck, pl.hand, pl.prizes]) {
        const i = zone.findIndex((u) => s.cards[u].key === key);
        if (i < 0) continue;
        const [uid] = zone.splice(i, 1);
        if (zone === pl.prizes) pl.prizes.push(pl.deck.shift()!); // keep 6 Prizes
        return uid;
      }
      throw new Error(`no ${key} available for p${q}`);
    };
    const swapActive = (q: PlayerId, key: string) => {
      const pl = s.players[q];
      const uid = pull(q, key);
      pl.deck.push(...pl.active!.stack, ...pl.active!.energy);
      pl.active = newInPlay(s, uid);
      pl.active.enteredTurn = 0;
      return pl.active;
    };
    const atk = swapActive(p, attackerKey);
    for (const k of energy) atk.energy.push(pull(p, k));
    const def = swapActive(o, defKey);
    return { s, p, o, atk, def };
  }

  it("applies Weakness ×2, takes Prizes and asks for a new Active", () => {
    // Keldeo ex (Water) Sonic Edge 120 vs Charmander (80 HP, weak to Water) → KO, 1 Prize
    const { s, p, o } = duel("keldeo-ex", ["water-energy", "water-energy", "water-energy"], "charmander", ["dragonite", "charizard"]);
    const bench = give(s, o, "charmander");
    s.players[o].hand.splice(s.players[o].hand.indexOf(bench), 1);
    s.players[o].bench.push(newInPlay(s, bench));
    const r = applyAction(s, p, { type: "attack", index: 1 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.events).toContainEqual(expect.objectContaining({ t: "damage", amount: 240, weak: true, parts: [{ k: "base", n: 120 }, { k: "weak" }] }));
    // Prizes are picked by hand: nothing moves until the attacker chooses a slot.
    expect(r.state.players[p].prizes).toHaveLength(6);
    // In order, like the physical game: Prizes first (they may end the game), then the new Active.
    expect(r.state.pending).toEqual([expect.objectContaining({ kind: "takePrize", player: p, count: 1 })]);
    const third = r.state.players[p].prizes[2];
    expect(reject(r.state, p, { type: "resolvePrompt", promptId: r.state.pending[0].id, choice: { kind: "takePrize", slots: [2, 3] } })).toMatch(/Pilih 1/);
    const picked = applyAction(r.state, p, { type: "resolvePrompt", promptId: r.state.pending[0].id, choice: { kind: "takePrize", slots: [2] } });
    expect(picked.ok && picked.events).toContainEqual({ t: "prizeTaken", player: p, count: 1, slots: [2], cards: [third], keys: [picked.ok ? picked.state.cards[third].key : ""] });
    if (!picked.ok) return;
    expect(picked.state.pending).toEqual([expect.objectContaining({ kind: "promote", player: o })]);
    expect(picked.state.players[p].hand).toContain(third);
    expect(viewFor(picked.state, p).players[p].prizeSlots).toEqual([0, 1, 3, 4, 5]);
    const after = act(picked.state, o, { type: "resolvePrompt", promptId: picked.state.pending[0].id, choice: { kind: "promote", benchIndex: 0 } });
    expect(after.current).toBe(o);
    expect(after.players[o].active!.id).toBe(bench);
  });

  it("gives 3 Prizes for a Mega Evolution ex, and wins when the opponent has no Pokémon left", () => {
    const { s, p, o, def } = duel("keldeo-ex", ["water-energy", "water-energy", "water-energy"], "mega-kangaskhan-ex", ["dragonite", "dragonite"]);
    def.damage = 290; // 300 HP
    const r = applyAction(s, p, { type: "attack", index: 1 });
    expect(r.ok && r.state.winner).toBe(p);
    expect(r.ok && r.state.winReason).toBe("noPokemon");
    expect(o).not.toBe(p);
  });

  it("takes the last Prize cards without a pick and shows them to both players", () => {
    const { s, p, o } = duel("keldeo-ex", ["water-energy", "water-energy", "water-energy"], "charmander", ["dragonite", "charizard"]);
    const bench = give(s, o, "charmander");
    s.players[o].hand.splice(s.players[o].hand.indexOf(bench), 1);
    s.players[o].bench.push(newInPlay(s, bench));
    s.players[p].deck.push(...s.players[p].prizes.splice(1)); // 1 Prize left, in slot 0
    s.players[p].prizeHoles = [1, 2, 3, 4, 5];
    const last = s.players[p].prizes[0];
    const r = applyAction(s, p, { type: "attack", index: 1 });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.winner).toBe(p);
    expect(r.state.winReason).toBe("prizes");
    expect(r.state.pending).toEqual([]);
    expect(r.state.players[p].hand).toContain(last);
    const taken = { t: "prizeTaken", player: p, count: 1, slots: [0], cards: [last], keys: [s.cards[last].key] };
    expect(r.events).toContainEqual(taken);
    expect(eventsFor(r.events, o)).toContainEqual(taken);
  });

  it("still asks which Prize cards when more are left than owed", () => {
    const { s, p, o } = duel("keldeo-ex", ["water-energy", "water-energy", "water-energy"], "charmander", ["dragonite", "charizard"]);
    const bench = give(s, o, "charmander");
    s.players[o].hand.splice(s.players[o].hand.indexOf(bench), 1);
    s.players[o].bench.push(newInPlay(s, bench));
    s.players[p].deck.push(...s.players[p].prizes.splice(2)); // 2 Prizes left, a 1-Prize KO
    s.players[p].prizeHoles = [2, 3, 4, 5];
    const r = applyAction(s, p, { type: "attack", index: 1 });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.pending).toEqual([expect.objectContaining({ kind: "takePrize", player: p, count: 1 })]);
    const pr = r.state.pending[0];
    expect(reject(r.state, p, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "takePrize", slots: [3] } })).toMatch(/masih ada/);
  });

  it("refuses an attack without enough Energy", () => {
    const { s, p } = duel("keldeo-ex", ["water-energy"], "charmander", ["dragonite", "charizard"]);
    expect(reject(s, p, { type: "attack", index: 1 })).toMatch(/Energi/);
  });
});

describe("view redaction", () => {
  it("hides the opponent's hand, decks and prizes", () => {
    const s = toPlaying(31);
    const v = viewFor(s, 0);
    expect(v.players[1].hand).toBeNull();
    const hidden = [...s.players[1].hand, ...s.players[0].deck, ...s.players[1].deck, ...s.players[0].prizes, ...s.players[1].prizes];
    for (const u of hidden) expect(v.cards[u]).toBeUndefined();
    for (const u of s.players[0].hand) expect(v.cards[u]).toBe(s.cards[u].key);
  });

  it("keeps the opponent's setup face-down until both are placed", () => {
    let s = createGame({ decks: ["charizard", "sharpedo"], seed: 32 }).state;
    s = act(s, s.pending[0].player, { type: "resolvePrompt", promptId: s.pending[0].id, choice: { kind: "chooseFirst", goFirst: true } });
    const basic = s.players[1].hand.find((u) => isBasicPokemon(cardOf(s, u)))!;
    s = act(s, 1, { type: "setup", active: basic, bench: [] });
    const v = viewFor(s, 0);
    expect(v.players[1].active).toBeNull();
    expect(v.cards[basic]).toBeUndefined();
  });
});

describe("random full games (vanilla rules)", () => {
  const pairs = DECKS.flatMap((a) => DECKS.map((b) => [a, b] as [DeckId, DeckId]));
  it.each(pairs)("%s vs %s finishes with all invariants holding", (a, b) => {
    for (let seed = 1; seed <= 5; seed++) {
      const r = playRandomGame({ decks: [a, b], seed: seed * 101 });
      expect(r.violations).toEqual([]);
      expect(r.state.phase).toBe("finished");
    }
  });
});

describe("coverOf", () => {
  const isMon = (k: string) => k !== "fire-energy";
  it("takes the chosen cover while it's in the deck, else the first Pokémon", async () => {
    const { coverOf } = await import("./deck");
    const cards = [{ key: "fire-energy", qty: 10 }, { key: "charmander", qty: 4 }, { key: "charmeleon", qty: 3 }];
    expect(coverOf({ name: "x", cards, cover: "charmeleon" }, isMon)).toBe("charmeleon");
    expect(coverOf({ name: "x", cards, cover: "pikachu" }, isMon)).toBe("charmander");
    expect(coverOf({ name: "x", cards }, isMon)).toBe("charmander");
  });
});
