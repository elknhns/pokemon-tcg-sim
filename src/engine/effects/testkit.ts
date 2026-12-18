/**
 * Test harness shared by the effect tests: build a small board directly, run
 * the real engine through applyAction, and answer its prompts.
 */

import { isBasicPokemon } from "../catalog";
import { cardOf, inPlay, newFlags, newInPlay, topCard } from "../core";
import { applyAction, createGame, type Action, type GameEvent, type GameState, type InPlay, type PlayerId, type Prompt } from "../index";
import { SCRIPTS } from "./cards";
import type { CardScript } from "./types";

// ------------------------------------------------------------ harness

export const E: Record<string, string> = { R: "fire-energy", W: "water-energy", L: "lightning-energy", P: "psychic-energy", D: "darkness-energy" };
export type MonSpec = string | { key: string; energy?: string; damage?: number; tool?: string; under?: string[]; fresh?: boolean };
export interface SideSpec { active?: MonSpec; bench?: MonSpec[]; hand?: string[]; discard?: string[]; deck?: string[]; prizes?: number }

let serial = 0;
export function mk(s: GameState, owner: PlayerId, key: string): string {
  const uid = `t${owner}-${key}-${serial++}`;
  s.cards[uid] = { uid, key, owner };
  return uid;
}
export function mon(s: GameState, owner: PlayerId, spec: MonSpec): InPlay {
  const o = typeof spec === "string" ? { key: spec } : spec;
  const stack = [...(o.under ?? []), o.key].map((k) => mk(s, owner, k));
  const m = newInPlay(s, stack[0]);
  m.stack = stack;
  m.enteredTurn = o.fresh ? s.turn : 0;
  m.energy = [...(o.energy ?? "")].map((ch) => mk(s, owner, E[ch]));
  m.tool = o.tool ? mk(s, owner, o.tool) : null;
  m.damage = o.damage ?? 0;
  return m;
}

/** A playing game on player 0's 2nd turn (turn 3) with exactly these zones. Filler deck = Water Energy. */
export function board(p0: SideSpec, p1: SideSpec = {}, turn = 3): GameState {
  let { state: s } = createGame({ decks: ["charizard", "sharpedo"], seed: 1 });
  s = act(s, s.pending[0].player, { type: "resolvePrompt", promptId: s.pending[0].id, choice: { kind: "chooseFirst", goFirst: s.pending[0].player === 0 } });
  for (const p of [0, 1] as PlayerId[]) {
    const basic = s.players[p].hand.find((u) => isBasicPokemon(cardOf(s, u)))!;
    s = act(s, p, { type: "setup", active: basic, bench: [] });
  }
  while (s.pending.length) s = act(s, s.pending[0].player, { type: "resolvePrompt", promptId: s.pending[0].id, choice: { kind: "mulliganDraw", count: 0 } });
  s.turn = turn;
  s.current = turn % 2 === 1 ? 0 : 1;
  s.flags = newFlags();
  s.effects = [];
  ([p0, p1] as SideSpec[]).forEach((spec, i) => {
    const p = i as PlayerId;
    const pl = s.players[p];
    pl.active = mon(s, p, spec.active ?? "mega-dragonite-ex");
    pl.bench = (spec.bench ?? []).map((b) => mon(s, p, b));
    pl.hand = (spec.hand ?? []).map((k) => mk(s, p, k));
    pl.discard = (spec.discard ?? []).map((k) => mk(s, p, k));
    pl.deck = (spec.deck ?? Array(20).fill("water-energy")).map((k: string) => mk(s, p, k));
    pl.prizes = Array.from({ length: spec.prizes ?? 6 }, () => mk(s, p, "water-energy"));
  });
  return s;
}

export function act(s: GameState, p: PlayerId, a: Action): GameState {
  const r = applyAction(s, p, a);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
export function rejected(s: GameState, p: PlayerId, a: Action): string {
  const r = applyAction(s, p, a);
  if (r.ok) throw new Error(`expected ${a.type} to be rejected`);
  return r.error;
}

export const keyOf = (s: GameState, uid: string) => s.cards[uid].key;
export const keys = (s: GameState, uids: string[]) => uids.map((u) => keyOf(s, u)).sort();
export const handUid = (s: GameState, p: PlayerId, key: string) => {
  const u = s.players[p].hand.find((x) => keyOf(s, x) === key);
  if (!u) throw new Error(`${key} not in hand`);
  return u;
};
export const monOf = (s: GameState, p: PlayerId, key: string) => {
  const m = inPlay(s.players[p]).find((x) => topCard(s, x).key === key);
  if (!m) throw new Error(`${key} not in play`);
  return m;
};
export const top = (s: GameState) => s.pending[0] as Prompt;

/** Answer the pending effectChoose with the options whose card key is listed (or exact uids). */
export function pick(s: GameState, ...want: string[]): GameState {
  const pr = top(s);
  if (pr.kind !== "effectChoose") throw new Error(`expected effectChoose, got ${pr.kind}`);
  const picks: string[] = [];
  for (const w of want) {
    const nameOf = (o: string) => {
      const m = inPlay(s.players[s.cards[o].owner]).find((x) => x.id === o);
      return m ? topCard(s, m).key : keyOf(s, o);
    };
    const u = pr.options.find((o) => !picks.includes(o) && (o === w || nameOf(o) === w));
    if (!u) throw new Error(`option ${w} not offered`);
    picks.push(u);
  }
  return act(s, pr.player, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectChoose", picks } });
}
/** Answer the pending effectDistribute: one entry per damage counter, by card key (or uid); repeats allowed. */
export function spread(s: GameState, ...want: string[]): GameState {
  const pr = top(s);
  if (pr.kind !== "effectDistribute") throw new Error(`expected effectDistribute, got ${pr.kind}`);
  const picks = want.map((w) => {
    const u = pr.options.find((o) => o === w || topCard(s, inPlay(s.players[s.cards[o].owner]).find((x) => x.id === o)!).key === w);
    if (!u) throw new Error(`option ${w} not offered`);
    return u;
  });
  return act(s, pr.player, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectDistribute", picks } });
}
export const confirm = (s: GameState, yes: boolean) =>
  act(s, top(s).player, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "effectConfirm", yes } });
export const number = (s: GameState, value: number) =>
  act(s, top(s).player, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "effectNumber", value } });

export const play = (s: GameState, key: string, p: PlayerId = 0) => act(s, p, { type: "playTrainer", card: handUid(s, p, key) });
export const ability = (s: GameState, key: string, p: PlayerId = 0) => act(s, p, { type: "useAbility", pokemon: monOf(s, p, key).id, ability: 0 });
export const attack = (s: GameState, index: number, p: PlayerId = 0) => act(s, p, { type: "attack", index });
export const oppActive = (s: GameState, p: PlayerId = 1) => s.players[p].active!;

/** Apply an action and keep the events it produced. */
export function run(s: GameState, p: PlayerId, a: Action): { s: GameState; ev: GameEvent[] } {
  const r = applyAction(s, p, a);
  if (!r.ok) throw new Error(r.error);
  return { s: r.state, ev: r.events };
}

// Swap a card's script for one test, so a new primitive runs through the whole engine on a real card.
const savedScripts = new Map<string, CardScript | undefined>();
export function withScript(key: string, sc: CardScript): void {
  if (!savedScripts.has(key)) savedScripts.set(key, SCRIPTS[key]);
  SCRIPTS[key] = sc;
}
/** Put the swapped scripts back (call from afterEach). */
export function restoreScripts(): void {
  for (const [k, v] of savedScripts) {
    if (v) SCRIPTS[k] = v;
    else delete SCRIPTS[k];
  }
  savedScripts.clear();
}
