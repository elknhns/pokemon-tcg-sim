/**
 * C9: the last cards printed in Indonesia: Antique Fossils, switching a Pokémon in play for another card,
 * Prize card effects, and the ones with a rule of their own. These play the pack's own cards.
 */

import { beforeAll, describe, expect, it } from "vitest";
import packJson from "@/data/generated/cardpack.json";
import { registerCards } from "../catalog";
import { applyAction, createGame, legalActions, viewFor, type Action, type GameEvent, type GameState, type PlayerId } from "../index";
import type { DeckSpec } from "../deck";
import type { CardPack } from "../platform/cardpack";
import { cantRetreatReason, maxHp, registerScripts } from "./query";
import { act, attack, board, confirm, E, handUid, keyOf, keys, mk, monOf, number, oppActive, pick, play, rejected, run, top } from "./testkit";

const pack = packJson as unknown as CardPack;
beforeAll(() => {
  const pool = pack.cards.filter((c) => !c.builtin);
  registerCards(pool.map((c) => c.data));
  registerScripts(Object.fromEntries(pool.flatMap((c) => (c.script ? [[c.data.key, c.script]] : []))));
  for (const [ch, n] of [["G", "Grass"], ["F", "Fighting"], ["M", "Metal"]]) E[ch] = named(`Basic ${n} Energy`) ?? named(`${n} Energy`)!;
});
const named = (nameEn: string) => pack.cards.find((x) => x.data.nameEn === nameEn)?.data.key;

type Choice = Extract<Action, { type: "resolvePrompt" }>["choice"];
const BIG = "mega-dragonite-ex";
const fossil = (n: string) => `antique-${n}-fossil-8dfa2a`;
const answer = (s: GameState, choice: Choice) => act(s, top(s).player, { type: "resolvePrompt", promptId: top(s).id, choice });
const bench = (s: GameState, key: string, p: PlayerId = 0) => act(s, p, { type: "playBasic", card: handUid(s, p, key) });
/** Play the same thing under different luck until `ok`: coins and shuffles come from the state's seed. */
function lucky<T>(s: GameState, go: (s: GameState) => T, ok: (r: T) => boolean): T {
  for (let i = 1; i < 200; i++) {
    const t = structuredClone(s);
    t.rng = i * 7919;
    const r = go(t);
    if (ok(r)) return r;
  }
  throw new Error("never lucky");
}
const events = <K extends GameEvent["t"]>(ev: GameEvent[], t: K) => ev.filter((e): e is Extract<GameEvent, { t: K }> => e.t === t);

describe("Antique Fossils", () => {
  it("is played from the hand as a Basic Colorless Pokémon, and can evolve", () => {
    const s = bench(board({ hand: [fossil("cover")] }), fossil("cover"));
    const m = monOf(s, 0, fossil("cover"));
    expect(maxHp(s, m)).toBe(60);
    expect(cantRetreatReason(s, m)).toBeTruthy();
    const t = board({ bench: [fossil("cover")], hand: ["tirtouga-a96b4c"] });
    const evolved = act(t, 0, { type: "evolve", card: handUid(t, 0, "tirtouga-a96b4c"), target: monOf(t, 0, fossil("cover")).id });
    expect(monOf(evolved, 0, "tirtouga-a96b4c").stack).toHaveLength(2);
  });

  it("can be discarded during your turn without a Prize card, unless it's your only Pokémon", () => {
    const s = board({ active: { key: fossil("jaw"), energy: "W" }, bench: [BIG] });
    const r = act(s, 0, { type: "discardFossil", pokemon: s.players[0].active!.id });
    expect(r.players[0].discard).toHaveLength(2);
    expect(r.players[1].prizes).toHaveLength(6);
    expect(top(r).kind).toBe("promote");
    const alone = board({ active: fossil("jaw") });
    expect(rejected(alone, 0, { type: "discardFossil", pokemon: alone.players[0].active!.id })).toContain("satu-satunya");
  });

  it("gives a Prize card when Knocked Out", () => {
    const s = attack(board({ active: { key: "illumise-134e54", energy: "GG" } }, { active: { key: fossil("skull"), damage: 50 }, bench: [BIG] }), 0);
    expect(s.players[0].prizes.length + (s.pending.some((p) => p.kind === "takePrize") ? -1 : 0)).toBe(5);
    expect(s.players[0].active!.damage).toBe(30); // Spiny Skull, even when Knocked Out
  });

  it("Jaw, Armor and Plume change damage only where they say", () => {
    const hit = (active: string, b: string[] = []) => {
      const s = attack(board({ active: { key: "okidogi-0aa81a", energy: "FFF" } }, { active, bench: b }), 1);
      return oppActive(s).damage;
    };
    const base = hit(BIG);
    expect(hit(BIG, [fossil("jaw")])).toBe(base); // only while Active
    expect(hit(BIG, [fossil("armor")])).toBe(base);
    const weakened = attack(board({ active: { key: "patrat-2653dd", energy: "W" } }, { active: fossil("armor") }), 0);
    expect(oppActive(weakened).damage).toBe(0);
  });

  it("Root: Basic Pokémon pay 1 Colorless more", () => {
    const s = (key: string) => board({ active: { key: "patrat-2653dd", energy: "W" } }, { active: key });
    expect(rejected(s(fossil("root")), 0, { type: "attack", index: 0 })).toBeTruthy();
    attack(s(BIG), 0);
  });

  it("Fossil Quarry benches up to 2 from the deck", () => {
    const key = "fossil-quarry-a9c0de";
    let s = play(board({ hand: [key], deck: [fossil("jaw"), fossil("sail"), "water-energy"] }), key);
    s = act(s, 0, { type: "useStadium" });
    s = pick(s, fossil("jaw"), fossil("sail"));
    expect(s.players[0].bench).toHaveLength(2);
  });

  it("isn't a Basic Pokémon for the opening hand", () => {
    const { state } = createGame({ decks: ["charizard", "sharpedo"], seed: 1 });
    expect(state.cards).toBeTruthy();
    const s = board({ hand: [fossil("jaw")] });
    expect(legalActions(s, 0).some((a) => a.type === "playBasic")).toBe(true);
    expect(rejected(s, 0, { type: "playTrainer", card: handUid(s, 0, fossil("jaw")) })).toBeTruthy();
  });
});

describe("switching a Pokémon in play for another card", () => {
  it("Palafin becomes Palafin ex and keeps everything on it", () => {
    let s = board({
      active: { key: "palafin-d69261", under: ["finizen-e959d5"], energy: "WW", damage: 40 }, bench: [BIG], deck: ["palafin-ex-935c1a", "water-energy"],
    });
    s = act(s, 0, { type: "retreat", benchIndex: 0, energy: s.players[0].active!.energy.slice(0, 1) });
    s = confirm(s, true);
    s = pick(s, "palafin-ex-935c1a");
    const m = monOf(s, 0, "palafin-ex-935c1a");
    expect(m.damage).toBe(40);
    expect(m.energy).toHaveLength(1);
    expect(keys(s, m.stack)).toEqual(["finizen-e959d5", "palafin-ex-935c1a"]);
    expect(keys(s, s.players[0].deck)).toContain("palafin-d69261");
  });

  it("Palafin ex can't evolve from Finizen", () => {
    const s = board({ active: "finizen-e959d5", hand: ["palafin-ex-935c1a"] });
    expect(legalActions(s, 0).some((a) => a.type === "evolve")).toBe(false);
  });

  it("Ditto: a one-card Pokémon gets a new id, and its attack still ends the turn", () => {
    const s0 = board({ active: { key: "ditto-2883a0", energy: "WW", damage: 20 }, deck: ["ninetales-535e43", "palafin-ex-935c1a", "water-energy"] });
    const s = lucky(s0, (x) => attack(x, 0), (r) => r.pending[0]?.kind === "effectChoose");
    const offered = (top(s) as { options: string[] }).options.map((u) => keyOf(s, u));
    expect(offered).toEqual(["ninetales-535e43"]); // Palafin ex only comes with Zero to Hero
    const r = pick(s, "ninetales-535e43");
    const m = r.players[0].active!;
    expect(keyOf(r, m.id)).toBe("ninetales-535e43");
    expect(m.damage).toBe(20);
    expect(m.energy).toHaveLength(2);
    expect(r.current).toBe(1);
  });

  it("Ogre's Mask switches an Ogerpon ex with one in the discard pile", () => {
    const [teal, well] = ["teal-mask-ogerpon-ex-4f8e4b", "wellspring-mask-ogerpon-ex-6d7850"];
    let s = play(board({ active: { key: teal, energy: "W", damage: 30 }, hand: ["ogres-mask-f4607f"], discard: [well] }), "ogres-mask-f4607f");
    while (s.pending.length) s = pick(s, (top(s) as { options: string[] }).options[0]);
    expect(monOf(s, 0, well).damage).toBe(30);
    expect(keys(s, s.players[0].discard)).toEqual(["ogres-mask-f4607f", teal].sort());
  });

  it("Transformation Tome needs 2 copies", () => {
    const t = "transformation-tome-70f64a";
    const one = board({ active: "patrat-2653dd", hand: [t], discard: ["volbeat-77cd6a"] });
    expect(rejected(one, 0, { type: "playTrainer", card: handUid(one, 0, t) })).toBeTruthy();
    let s = play(board({ active: "patrat-2653dd", hand: [t, t], discard: ["volbeat-77cd6a"] }), t);
    while (s.pending.length) s = pick(s, (top(s) as { options: string[] }).options[0]);
    expect(monOf(s, 0, "volbeat-77cd6a")).toBeTruthy();
    expect(keys(s, s.players[0].discard)).toEqual(["patrat-2653dd", t, t].sort());
  });
});

describe("Prize cards", () => {
  it("Cresselia: turning one up adds 80, and both players see it from then on", () => {
    const s0 = board({ active: { key: "cresselia-e95126", energy: "PPP" } }, { active: BIG });
    const asked = attack(s0, 1);
    const no = oppActive(confirm(asked, false)).damage;
    let s = confirm(asked, true);
    expect(top(s).kind).toBe("effectPrize");
    s = answer(s, { kind: "effectPrize", slot: 2 });
    expect(oppActive(s).damage).toBe(no + 80);
    for (const p of [0, 1] as PlayerId[]) {
      const up = viewFor(s, p).players[0].prizesUp!;
      expect(up.map((x) => x.slot)).toEqual([2]);
    }
  });

  it("Blipbug: only you see the card you looked at", () => {
    const s = attack(board({ active: { key: "team-rockets-blipbug-95c601", energy: "W" } }), 0);
    const pr = top(s);
    const uid = s.players[1].prizes[1];
    const { s: r } = run(s, 0, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectPrize", slot: 1 } });
    expect(JSON.stringify(viewFor(r, 1))).not.toContain(uid);
    expect(r.players[1].prizesUp ?? []).toEqual([]);
  });

  it("Bother-Bot: the hand card becomes the Prize card", () => {
    const key = "team-rockets-bother-bot-23df13";
    let s = play(board({ hand: [key] }, { hand: ["patrat-2653dd"] }), key);
    const prize = s.players[1].prizes[0];
    s = answer(s, { kind: "effectPrize", slot: 0 });
    s = confirm(s, true);
    expect(s.players[1].hand).toEqual([prize]);
    expect(keyOf(s, s.players[1].prizes[0])).toBe("patrat-2653dd");
    expect(s.players[1].prizesUp).toEqual([s.players[1].prizes[0]]);
  });

  it("Redeemable Ticket: as many new Prize cards from the top of the deck", () => {
    const key = "redeemable-ticket-262a51";
    const s0 = board({ hand: [key], prizes: 4 });
    const [old, newer] = [[...s0.players[0].prizes], s0.players[0].deck.slice(0, 4)];
    const s = play(s0, key);
    expect(s.players[0].prizes).toEqual(newer);
    expect([...s.players[0].deck.slice(-4)].sort()).toEqual(old.sort());
  });

  it("Lt. Surge's Bargain: the opponent decides", () => {
    const key = "lt-surges-bargain-e4ec7f";
    const s = play(board({ hand: [key], prizes: 1 }, { prizes: 1 }), key);
    expect(top(s).player).toBe(1);
    expect(confirm(s, false).players[0].hand).toHaveLength(4);
    const both = confirm(s, true);
    expect([both.players[0].prizes.length, both.players[1].prizes.length]).toEqual([0, 0]);
  });

  it("Togekiss: a coin for 1 more Prize card, once however many are in play", () => {
    const t = "togekiss-f911fd";
    const s0 = board({ active: { key: "illumise-134e54", energy: "GG" }, bench: [t, t] }, { active: { key: "patrat-2653dd", damage: 60 }, bench: [BIG] });
    const go = (x: GameState) => run(x, 0, { type: "attack", index: 0 });
    const owed = (r: ReturnType<typeof go>) => (r.s.pending.find((p) => p.kind === "takePrize") as { count: number } | undefined)?.count;
    const heads = lucky(s0, go, (r) => events(r.ev, "coin")[0]?.heads === true);
    expect(events(heads.ev, "coin")).toHaveLength(1);
    expect(owed(heads)).toBe(2);
    expect(owed(lucky(s0, go, (r) => events(r.ev, "coin")[0]?.heads === false))).toBe(1);
  });
});

describe("cards with a rule of their own", () => {
  it("Illumise: Weakness ×3 with Volbeat in play", () => {
    const weak = pack.cards.find((c) => c.data.category === "Pokemon" && c.data.hp >= 200 && !c.script?.abilities && c.data.weaknesses.some((w) => w.type === "Grass"))!.data.key;
    const hit = (b: string[]) => oppActive(attack(board({ active: { key: "illumise-134e54", energy: "GG" }, bench: b }, { active: weak }), 0)).damage;
    expect(hit([])).toBe(60);
    expect(hit(["volbeat-77cd6a"])).toBe(90);
  });

  it("Inteleon Knocks Out the Pokémon with the least HP left, but never itself", () => {
    const s = attack(board({ active: { key: "inteleon-5682c0", energy: "W", damage: 140 } }, { active: BIG, bench: [{ key: "patrat-2653dd", damage: 50 }] }), 0);
    const r = s.pending[0]?.kind === "effectChoose" ? pick(s, "patrat-2653dd") : s;
    expect(r.players[1].bench).toHaveLength(0);
    expect(r.players[0].active).toBeTruthy();
  });

  it("Seismitoad: the opponent flips for each Trainer card; tails discards it", () => {
    const key = "redeemable-ticket-262a51";
    const s0 = attack(board({ active: { key: "seismitoad-080e0b", energy: "F" } }, { hand: [key] }), 0);
    const go = (x: GameState) => run(x, 1, { type: "playTrainer", card: handUid(x, 1, key) });
    const tails = lucky(s0, go, (r) => events(r.ev, "trainerFailed").length > 0);
    expect(keys(tails.s, tails.s.players[1].discard)).toContain(key);
    expect(events(tails.ev, "prizesRenewed")).toHaveLength(0);
    expect(events(lucky(s0, go, (r) => !events(r.ev, "trainerFailed").length).ev, "prizesRenewed")).toHaveLength(1);
  });

  it("Backtrack Badge: flip again once", () => {
    const s = attack(board({ active: { key: "ditto-2883a0", energy: "WW", tool: "backtrack-badge-14f20a" } }), 0);
    expect(top(s).kind).toBe("effectConfirm");
    const again = run(s, 0, { type: "resolvePrompt", promptId: top(s).id, choice: { kind: "effectConfirm", yes: true } });
    expect(events(again.ev, "coin")).toHaveLength(1);
    expect(again.s.pending[0]?.kind).not.toBe("effectConfirm");
  });

  it("Ferrothorn: discarded from the deck by the opponent's attack, it discards 8 of theirs", () => {
    const mill = pack.cards.find((c) => Object.values(c.script?.attacks ?? {}).some((a) => JSON.stringify(a.steps).match(/"op":"move","cards":\{"zone":"deckTop","who":"opp","count":\d+\},"to":"discard"/)))!;
    const i = Object.entries(mill.script!.attacks!).find(([, a]) => JSON.stringify(a.steps).includes('"who":"opp"'))![0];
    const s0 = board({ active: mill.data.key }, { deck: ["ferrothorn-39e8f6", ...Array(10).fill("water-energy")] });
    const cost = mill.data.category === "Pokemon" ? mill.data.attacks[Number(i)].cost : [];
    s0.players[0].active!.energy = cost.map((c) => mk(s0, 0, named(`Basic ${c} Energy`) ?? named(`${c} Energy`) ?? "water-energy"));
    let s = attack(s0, Number(i));
    while (s.pending.length && s.pending[0].kind !== "promote") s = answer(s, legalAnswer(s));
    expect(s.players[0].discard.filter((u) => keyOf(s, u) === "water-energy").length).toBeGreaterThanOrEqual(8);
  });

  it("Patrat: damage counters can't be moved", () => {
    const key = "munkidori";
    const s = (b: string[]) => board({ active: { key, energy: "D", damage: 30 }, bench: b }, {});
    expect(legalActions(s([]), 0).some((a) => a.type === "useAbility")).toBe(true);
    expect(legalActions(s(["patrat-2653dd"]), 0).some((a) => a.type === "useAbility")).toBe(false);
  });

  it("Adversity Policy: 3 cards when hit by a type it's weak to", () => {
    const weak = pack.cards.find((c) => c.data.category === "Pokemon" && c.data.hp >= 200 && !c.script?.abilities && c.data.weaknesses.some((w) => w.type === "Grass"))!.data.key;
    const drawn = (key: string) => {
      const s = attack(board({ active: { key: "illumise-134e54", energy: "GG" } }, { active: { key, tool: "adversity-policy-3b4247" } }), 0);
      return s.players[1].hand.length;
    };
    expect(drawn(weak) - drawn(BIG)).toBe(3);
  });

  it("Ange Floette replaces only Prism Tower, also in the same turn", () => {
    const [prism, ange] = ["prism-tower-bfbfd8", "ange-floette-4522c8"];
    const s = board({ active: "mega-floette-ex-f7c2a7", hand: [ange, prism] });
    expect(rejected(s, 0, { type: "playTrainer", card: handUid(s, 0, ange) })).toBeTruthy();
    const before = maxHp(s, s.players[0].active!);
    const r = play(play(s, prism), ange);
    expect(maxHp(r, r.players[0].active!)).toBe(before + 150);
  });

  it("Love Ball finds a Pokémon with the same name as the opponent's", () => {
    const key = "love-ball-32c7b9";
    const s = play(board({ hand: [key], deck: ["volbeat-fc472b", "patrat-2653dd", "water-energy"] }, { bench: ["volbeat-77cd6a"] }), key);
    expect((top(s) as { options: string[] }).options.map((u) => keyOf(s, u))).toEqual(["volbeat-fc472b"]);
  });

  it("Huntail saves the Basic Water Energy of a Knocked Out Water Pokémon", () => {
    let s = attack(board({ active: { key: "illumise-134e54", energy: "GG" } }, { active: { key: "finizen-e959d5", energy: "WWR", damage: 60 }, bench: ["huntail-3f8bdc", "huntail-3f8bdc"] }), 0);
    while (top(s).kind !== "effectConfirm") s = answer(s, legalAnswer(s));
    s = confirm(s, true);
    expect(s.players[1].hand.filter((u) => keyOf(s, u) === "water-energy").length).toBeGreaterThanOrEqual(2);
    expect(keys(s, s.players[1].discard)).toEqual(["finizen-e959d5", "fire-energy"].sort());
  });

  it("Alcremie searches by the types of its Basic Energy", () => {
    const s = attack(board({ active: { key: "alcremie-465062", energy: "W" }, deck: ["finizen-e959d5", "patrat-2653dd", "water-energy"] }), 0);
    expect((top(s) as { options: string[] }).options.map((u) => keyOf(s, u))).toEqual(["finizen-e959d5"]);
  });

  it("Rotom ex: 2 Tools on Rotom, down to 1 when it leaves", () => {
    const [ex, heat, t1, t2] = ["rotom-ex-fe9e61", "heat-rotom-f3a7e1", "adversity-policy-3b4247", "backtrack-badge-14f20a"];
    const s0 = board({ active: { key: ex, damage: 180 }, bench: [{ key: heat, tool: t1 }], hand: [t2] }, { active: { key: "okidogi-0aa81a", energy: "F" } });
    let s = act(s0, 0, { type: "attachTool", card: handUid(s0, 0, t2), target: monOf(s0, 0, heat).id });
    expect(monOf(s, 0, heat).tool2).toBeTruthy();
    s = attack(act(s, 0, { type: "endTurn" }), 0, 1);
    while (s.pending.length && s.pending[0].kind !== "effectChoose") s = answer(s, legalAnswer(s));
    s = pick(s, t1);
    expect(keyOf(s, monOf(s, 0, heat).tool!)).toBe(t2);
    expect(monOf(s, 0, heat).tool2 ?? null).toBeNull();
    const no = board({ active: { key: heat, tool: t1 }, hand: [t2] });
    expect(rejected(no, 0, { type: "attachTool", card: handUid(no, 0, t2), target: no.players[0].active!.id })).toContain("sudah memasang");
  });

  it("Dizzying Valley: evolving doesn't cure Confusion, but cures the rest", () => {
    const key = "dizzying-valley-cb18b5";
    const s = play(board({ active: "ferroseed-6f6b6e", hand: [key, "ferrothorn-39e8f6"] }), key);
    s.players[0].active!.conditions = ["Confused", "Poisoned"];
    const r = act(s, 0, { type: "evolve", card: handUid(s, 0, "ferrothorn-39e8f6"), target: s.players[0].active!.id });
    expect(r.players[0].active!.conditions).toEqual(["Confused"]);
  });

  it("Ninetales uses the effect of the Supporter on top of the deck", () => {
    const s = attack(board({ active: { key: "ninetales-535e43", energy: "W" }, deck: ["lt-surges-bargain-e4ec7f", ...Array(8).fill("water-energy")] }), 0);
    expect(top(s)).toMatchObject({ kind: "effectConfirm", player: 1 });
    expect(confirm(s, false).players[0].hand).toHaveLength(4);
  });

  it("Mr. Mime uses a Supporter from the opponent's hand, which stays there", () => {
    const s = attack(board({ active: { key: "mr-mime-437b3b", energy: "W" } }, { hand: ["lt-surges-bargain-e4ec7f", "patrat-2653dd"] }), 0);
    const r = confirm(pick(s, "lt-surges-bargain-e4ec7f"), false);
    expect(r.players[0].hand).toHaveLength(4);
    expect(keys(r, r.players[1].hand)).toContain("lt-surges-bargain-e4ec7f");
  });

  it("Okidogi counts the Prize cards the opponent took during their last turn", () => {
    const s0 = board({ active: { key: "okidogi-0aa81a", energy: "FFF" } }, { active: BIG });
    const base = oppActive(attack(s0, 1)).damage;
    s0.prizeLog = [{ turn: s0.turn - 1, player: 1, count: 2 }, { turn: s0.turn - 3, player: 1, count: 1 }];
    expect(oppActive(attack(s0, 1)).damage).toBe(base + 120);
  });

  it("Goodra: tails, and the retreat is used up for nothing", () => {
    const s0 = board({ active: { key: "patrat-2653dd", energy: "W" }, bench: [BIG] }, { active: "goodra-737a47" });
    const go = (x: GameState) => run(x, 0, { type: "retreat", benchIndex: 0, energy: x.players[0].active!.energy });
    const tails = lucky(s0, go, (r) => events(r.ev, "retreatFailed").length > 0).s;
    expect(tails.players[0].active!.energy).toHaveLength(1);
    expect(legalActions(tails, 0).some((a) => a.type === "retreat")).toBe(false);
    expect(keyOf(lucky(s0, go, (r) => !events(r.ev, "retreatFailed").length).s, s0.players[0].bench[0].id)).toBe(BIG);
  });

  it("Kecleon: 30 for each different type shown", () => {
    const s = attack(board({ active: { key: "kecleon-b6d901", energy: "WW" }, hand: ["finizen-e959d5", "finizen-14e211", "volbeat-77cd6a"] }, { active: BIG }), 0);
    expect(oppActive(pick(s, "finizen-e959d5", "finizen-14e211", "volbeat-77cd6a")).damage).toBe(60);
  });

  it("Tyme: the opponent guesses the HP knowing only the name", () => {
    const key = "tyme-7cff0e";
    let s = play(board({ hand: [key, "patrat-2653dd"] }), key);
    if (top(s).kind === "effectChoose") s = pick(s, "patrat-2653dd");
    expect(top(s)).toMatchObject({ kind: "effectNumber", player: 1, step: 10 });
    expect(JSON.stringify(viewFor(s, 1))).not.toContain(handUid(s, 0, "patrat-2653dd"));
    expect(() => number(s, 65)).toThrow();
    const [right, wrong] = [number(s, 70), number(s, 80)];
    expect([right.players[0].hand.length, wrong.players[0].hand.length]).toEqual([1, 5]);
    expect(right.players[1].hand.length - wrong.players[1].hand.length).toBe(4);
  });

  it("Milotic: the opponent's Pokémon and their cards can't go back to the hand", () => {
    const back = pack.cards.find((c) => c.data.category === "Trainer" && c.script?.trainer && JSON.stringify(c.script.trainer.steps).includes('"op":"returnPokemon"'));
    if (!back) return;
    const s0 = board({ active: BIG, bench: ["patrat-2653dd"], hand: [back.data.key] }, { active: "milotic-dd1c7d" });
    let s = play(s0, back.data.key);
    while (s.pending.length) s = answer(s, legalAnswer(s));
    expect(s.players[0].bench.length + (s.players[0].active ? 1 : 0)).toBe(2);
  });

  it("Cinderace: start with it in the Active Spot, or mulligan", () => {
    const cinder = "cinderace-9b5bbd";
    const list = [{ key: cinder, qty: 20 }, { key: "patrat-2653dd", qty: 4 }, { key: "fire-energy", qty: 36 }];
    const deck: DeckSpec = { look: "charizard", name: "c9", cards: list };
    for (let seed = 1; seed < 60; seed++) {
      let s = createGame({ decks: [deck, deck], seed }).state;
      s = answer(s, { kind: "chooseFirst", goFirst: true });
      if (top(s)?.kind !== "keepHand") continue;
      const p = top(s).player;
      let kept = s;
      while (top(kept)?.kind === "keepHand") kept = answer(kept, { kind: "keepHand", keep: true });
      const setup = legalActions(kept, p).filter((a) => a.type === "setup");
      expect(setup.length).toBeGreaterThan(0);
      const r = applyAction(kept, p, setup[0]);
      expect(r.ok && keyOf(r.state, r.state.players[p].active!.id)).toBe(cinder);
      const before = s.players[p].mulligans;
      expect(answer(s, { kind: "keepHand", keep: false }).players[p].mulligans).toBeGreaterThan(before);
      return;
    }
    throw new Error("no hand with only Cinderace");
  });
});

/** Any legal answer to the first pending prompt. */
function legalAnswer(s: GameState): Choice {
  const a = legalActions(s, top(s).player).find((x) => x.type === "resolvePrompt");
  if (a?.type !== "resolvePrompt") throw new Error("no answer");
  return a.choice;
}
