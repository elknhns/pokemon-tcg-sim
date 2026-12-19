/**
 * C6: the cards whose text the source lacked (the Indonesian Mega Evolution printings and Delta Reign).
 * These play the pack's own cards, mostly the ones that needed something new in the engine.
 */

import { beforeAll, describe, expect, it } from "vitest";
import packJson from "@/data/generated/cardpack.json";
import { registerCards } from "../catalog";
import { legalActions, viewFor, type GameState } from "../index";
import type { CardPack } from "../platform/cardpack";
import { attacksOf, energyBlockedReason, maxHp, registerScripts, typesOf } from "./query";
import { ability, act, attack, board, confirm, E, handUid, keys, mk, monOf, number, oppActive, pick, play, rejected, run, spread, top } from "./testkit";

const pack = packJson as unknown as CardPack;
beforeAll(() => {
  const pool = pack.cards.filter((c) => !c.builtin);
  registerCards(pool.map((c) => c.data));
  registerScripts(Object.fromEntries(pool.flatMap((c) => (c.script ? [[c.data.key, c.script]] : []))));
  for (const [ch, n] of [["G", "Grass"], ["F", "Fighting"], ["M", "Metal"]]) E[ch] = find(`Basic ${n} Energy`, "", true) ?? find(`${n} Energy`);
});

function find(nameEn: string, part?: string): string;
function find(nameEn: string, part: string, optional: true): string | undefined;
function find(nameEn: string, part = "", optional?: true): string | undefined {
  const c = pack.cards.find((x) => x.data.nameEn === nameEn && x.data.key.includes(part));
  if (!c && !optional) throw new Error(`${nameEn} is not in the pack`);
  return c?.data.key;
}
/** A card of the pack by the hash at the end of its key. */
const by = (hash: string): string => {
  const c = pack.cards.find((x) => x.data.key.endsWith(hash));
  if (!c) throw new Error(`${hash} is not in the pack`);
  return c.data.key;
};
const BIG = "mega-dragonite-ex";
const damageOf = (s: GameState, key: string, p: 0 | 1 = 1) => monOf(s, p, key).damage;

describe("damage", () => {
  it("Machamp ignores Resistance", () => {
    const resists = pack.cards.find((c) => c.data.category === "Pokemon" && c.data.hp >= 300 && c.data.resistances.some((r) => r.type === "Fighting") && !c.script?.abilities)!.data.key;
    const s = attack(board({ active: { key: by("d02e4c"), energy: "FFFF" } }, { active: resists }), 0);
    expect(oppActive(s).damage).toBe(250);
  });

  it("Blastoise: your Water Pokémon do 30 more to the Bench only, and it doesn't stack", () => {
    const [blast, cryo] = [by("8b1448"), by("22d432")];
    const hit = (bench: string[]) => attack(board({ active: { key: cryo, energy: "WWW" }, bench }, { active: BIG, bench: ["charmander"] }), 0);
    expect(damageOf(hit([]), "charmander")).toBe(20);
    expect(damageOf(hit([blast, blast]), "charmander")).toBe(50);
    expect(oppActive(hit([blast])).damage).toBe(20);
  });

  it("Korrina: 20 more for each Prize card the opponent took, counted when played", () => {
    const key = by("32cc01");
    const s0 = (prizes: number) => board({ active: { key: by("6afddc"), energy: "MM" }, hand: [key] }, { active: BIG, prizes });
    const base = oppActive(attack(s0(4), 0)).damage;
    expect(oppActive(attack(play(s0(4), key), 0)).damage).toBe(base + 40);
    expect(rejected(s0(6), 0, { type: "playTrainer", card: handUid(s0(6), 0, key) })).toBeTruthy();
  });

  it("Togedemaru ex: its attack does 120 less on its next turn only", () => {
    const toge = by("cdc6f9");
    let s = attack(board({ active: { key: toge, energy: "MMM" } }, { active: BIG, bench: ["charmander"] }), 0);
    const first = oppActive(s).damage;
    s = act(s, 1, { type: "endTurn" });
    s = attack(s, 0);
    expect(oppActive(s).damage - first).toBe(first - 120);
  });

  it("Regigigas: 10 more for each card discarded from the deck", () => {
    const s = number(attack(board({ active: { key: by("4b9237"), energy: "WWWWW" } }), 0), 7);
    expect(oppActive(s).damage).toBe(190);
    expect(s.players[0].discard).toHaveLength(7);
  });

  it("Quagsire and Floatzel ex show Crasher Wake's Passion to both players", () => {
    const wake = by("a31901");
    const q = attack(board({ active: { key: by("cf79ed"), energy: "WWW" }, hand: [wake] }), 0);
    const pr = top(q);
    if (pr.kind !== "effectChoose") throw new Error("no choice");
    const { s, ev } = run(q, 0, { type: "resolvePrompt", promptId: pr.id, choice: { kind: "effectChoose", picks: pr.options } });
    expect(ev).toContainEqual(expect.objectContaining({ t: "reveal", player: 0, keys: [wake] }));
    expect(oppActive(s).damage).toBe(140);
    expect(keys(s, s.players[0].hand)).toContain(wake);

    const f = pick(attack(board({ active: { key: by("47e691"), energy: "WWW" }, hand: [wake, wake] }), 0), wake, wake);
    expect(oppActive(f).damage).toBe(240);
    expect(f.players[0].hand).toHaveLength(0);
    expect(keys(f, f.players[0].deck).filter((k) => k === wake)).toHaveLength(2);
  });
});

describe("Prize cards", () => {
  it("Ninetales: none while its owner holds exactly 5 cards", () => {
    const nine = by("11b22b");
    const ko = (n: number) => attack(board({ active: { key: by("d02e4c"), energy: "FFFF" } }, { active: nine, bench: ["charmander"], hand: Array(n).fill("water-energy") }), 0);
    expect(ko(5).pending.some((p) => p.kind === "takePrize")).toBe(false);
    expect(ko(4).pending.some((p) => p.kind === "takePrize")).toBe(true);
  });
});

describe("attack costs and types", () => {
  it("Hawlucha: only Gutsy Fight costs less, for all your Pokémon", () => {
    const [haw, champ] = [by("d09989"), by("d02e4c")];
    const cost = (bench: string[], key: string, i: number) => {
      const s = board({ active: key, bench });
      return attacksOf(s, s.players[0].active!)[i].data.cost.length;
    };
    const top = by("b2421b");
    expect(cost([haw], champ, 0)).toBe(cost([], champ, 0) - 1);
    expect(cost([haw], top, 1)).toBe(cost([], top, 1) - 1);
    expect(cost([haw], top, 0)).toBe(cost([], top, 0));
  });

  it("Kecleon also has the types of its Bench, two-type Pokémon included", () => {
    const kec = by("c7d4ae");
    const s = board({ active: kec, bench: ["charmander", by("cdc6f9")] });
    expect([...typesOf(s, s.players[0].active!)].sort()).toEqual(["Colorless", "Fire", "Lightning", "Metal"]);
    const two = board({ active: kec, bench: [kec] });
    expect(typesOf(two, two.players[0].active!)).toEqual(["Colorless"]);
  });
});

describe("healing", () => {
  it("Legendary Trench doubles it; Grisham heals both sides", () => {
    const key = by("ba65ce");
    const side = () => board({ active: { key: BIG, damage: 200 }, hand: [key] }, { active: { key: BIG, damage: 200 } });
    expect(play(side(), key).players[0].active!.damage).toBe(150);
    const s = side();
    s.stadium = mk(s, 0, by("ef0ea8"));
    const after = play(s, key);
    expect([after.players[0].active!.damage, after.players[1].active!.damage]).toEqual([100, 100]);
  });
});

describe("Trainers", () => {
  it("Tate & Liza come back to the hand with a Legendary Stadium in play", () => {
    const key = by("264bf5");
    const s = board({ hand: [key] });
    expect(play(s, key).players[0].hand).toHaveLength(2);
    s.stadium = mk(s, 0, by("3bf301"));
    const after = play(s, key);
    expect(after.players[0].hand).toHaveLength(3);
    expect(keys(after, after.players[0].hand)).toContain(key);
    expect(keys(after, after.players[0].discard)).not.toContain(key);
  });

  it("Zinnia's Trust moves one Energy to the new Active Pokémon", () => {
    const key = by("c0416e");
    const s = pick(play(board({ active: { key: BIG, energy: "WL" }, bench: ["charmander"], hand: [key] }), key), "water-energy");
    expect(s.players[0].active!.energy.map((u) => s.cards[u].key)).toEqual(["water-energy"]);
    expect(monOf(s, 0, BIG).energy).toHaveLength(1);
  });

  it("Crasher Wake's Passion shuffles a Water Pokémon and its cards into the deck", () => {
    const key = by("a31901");
    const s0 = board({ active: BIG, bench: [{ key: by("22d432"), energy: "WW", damage: 30 }], hand: [key] });
    let s = play(s0, key);
    if (s.pending.length) s = pick(s, by("22d432"));
    expect(s.players[0].bench).toHaveLength(0);
    expect(s.players[0].deck).toHaveLength(s0.players[0].deck.length + 3);
  });
});

describe("Abilities", () => {
  it("Vibrava: discards itself from the hand, even with a full Bench, and only its owner sees the card", () => {
    const vib = by("9503df");
    const s0 = board({ hand: [vib], bench: Array(5).fill("charmander") });
    const a = { type: "useHandAbility" as const, card: handUid(s0, 0, vib), ability: 0, discards: true as const };
    expect(legalActions(s0, 0)).toContainEqual(a);
    const { s, ev } = run(s0, 0, a);
    expect(keys(s, s.players[0].discard)).toEqual([vib]);
    expect(ev).toContainEqual(expect.objectContaining({ t: "ability", pokemon: "", key: vib }));
    expect(top(s)).toMatchObject({ kind: "effectChoose", player: 0, min: 0, max: 0 });
    const done = pick(s);
    expect(done.pending).toHaveLength(0);
    expect(done.players[0].deck).toEqual(s0.players[0].deck);
  });

  it("Xatu: the Energy comes from the opponent's hand and isn't their attachment", () => {
    const [xatu, natu, magearna] = [by("993c81"), by("a3e4d4"), find("Magearna", "c33d6f")];
    const s0 = board({ active: BIG, bench: [natu], hand: [xatu] }, { active: magearna, bench: [{ key: "charmander", damage: 50 }], hand: ["fire-energy"] });
    let s = act(s0, 0, { type: "evolve", card: handUid(s0, 0, xatu), target: monOf(s0, 0, natu).id });
    s = pick(pick(confirm(s, true), "fire-energy"), "charmander");
    expect(monOf(s, 1, "charmander")).toMatchObject({ damage: 50 });
    expect(monOf(s, 1, "charmander").energy).toHaveLength(1);
    expect(s.players[1].hand).toHaveLength(0);
  });

  it("Persian needs two Pokémon with Pay Day", () => {
    const [persian, meowth] = [by("4c0049"), by("c22047")];
    const one = board({ active: persian, bench: [meowth] });
    expect(rejected(one, 0, { type: "useAbility", pokemon: monOf(one, 0, persian).id, ability: 0 })).toMatch(/belum bisa/);
    expect(ability(board({ active: persian, bench: [meowth, meowth] }), persian).players[0].hand).toHaveLength(2);
  });

  it("Falinks: each Benched Falinks gets a Fighting Energy", () => {
    const fal = by("934c5e");
    let s = ability(board({ active: fal, bench: [fal, fal, "charmander"], deck: [E.F, E.F, "water-energy"] }), fal);
    s = pick(pick(s, E.F), E.F);
    expect(s.players[0].bench.map((m) => m.energy.length)).toEqual([1, 1, 0]);
  });

  it("Victreebel needs a Stadium you played", () => {
    const vic = by("30b12b");
    const s = board({ active: vic });
    s.stadium = mk(s, 1, by("3bf301"));
    expect(rejected(s, 0, { type: "useAbility", pokemon: monOf(s, 0, vic).id, ability: 0 })).toMatch(/belum bisa/);
    s.stadium = mk(s, 0, by("3bf301"));
    expect(oppActive(ability(s, vic)).conditions).toBeTruthy();
  });
});

describe("attack effects", () => {
  it("Mega Absol Z ex locks Special Energy and Stadiums, not Basic Energy", () => {
    const special = pack.cards.find((c) => c.data.category === "Energy" && c.data.energyType === "Special")!.data.key;
    const s = attack(board({ active: { key: by("d0ffe7"), energy: "PPP" } }, { active: BIG, hand: [special, "fire-energy", by("3bf301")] }), 0);
    const target = s.players[1].active!;
    expect(energyBlockedReason(s, handUid(s, 1, special), target)).toBeTruthy();
    expect(energyBlockedReason(s, handUid(s, 1, "fire-energy"), target)).toBeFalsy();
    const uids = legalActions(s, 1).flatMap((a) => ("card" in a ? [s.cards[a.card].key] : []));
    expect(uids).toContain("fire-energy");
    expect(uids).not.toContain(special);
    expect(uids).not.toContain(by("3bf301"));
  });

  it("Medicham spreads 3 damage counters", () => {
    const s = spread(attack(board({ active: { key: by("070ced"), energy: "P" } }, { active: BIG, bench: ["charmander"] }), 0), BIG, "charmander", "charmander");
    expect([oppActive(s).damage, damageOf(s, "charmander")]).toEqual([10, 20]);
  });

  it("Mega Glimmora ex leaves both Pokémon with 60 HP, and doesn't heal one below that", () => {
    const s0 = attack(board({ active: { key: by("abbeb3"), energy: "DD" } }, { active: BIG, bench: [{ key: "charmander", damage: 40 }] }), 0);
    const s = s0.pending.length ? pick(s0, BIG, "charmander") : s0;
    expect(damageOf(s, "charmander")).toBe(40);
    expect(maxHp(s, oppActive(s)) - oppActive(s).damage).toBe(60);
  });

  it("Hatterene: 100 more for each Trainer discarded from the two decks", () => {
    const go = (mine: string, theirs: string) => oppActive(attack(board({ active: { key: by("3e6571"), energy: "PPP" }, deck: [mine, "water-energy"] }, { active: BIG, deck: [theirs, "water-energy"] }), 1)).damage;
    expect(go("water-energy", "water-energy")).toBe(100);
    expect(go("switch", "switch")).toBe(300);
  });

  it("Munchlax only finds Pokémon with a Retreat Cost of 4", () => {
    const pr = top(attack(board({ active: { key: by("c886c5"), energy: "WW" }, deck: ["charmander", by("4b9237"), "water-energy"] }), 0));
    expect(pr.kind === "effectChoose" && pr.options).toHaveLength(1);
  });

  it("Orthworm: attaches the Metal Energy to itself on the Bench", () => {
    const orth = by("99bd6c");
    let s = attack(board({ active: { key: orth, energy: "MM" }, bench: ["charmander"], discard: [E.M] }), 0);
    while (s.pending.length && top(s).player === 0) s = pick(s, top(s).kind === "effectChoose" && s.players[0].active!.stack.some((u) => s.cards[u].key === orth) ? "charmander" : E.M);
    expect(s.players[0].bench[0].energy).toHaveLength(3);
  });

  it("Sigilyph ex takes no damage from Mega Evolution Pokémon", () => {
    const sig = by("a27b0b");
    expect(oppActive(attack(board({ active: { key: by("6afddc"), energy: "MM" } }, { active: sig }), 0)).damage).toBe(0);
    expect(oppActive(attack(board({ active: { key: by("22d432"), energy: "WWW" } }, { active: sig }), 0)).damage).toBe(20);
  });
});

describe("damage previews", () => {
  const same = (key: string, energy: string, i: number, damage: number, oppDamage = 0) => {
    const s = board({ active: { key, energy, damage } }, { active: { key: BIG, damage: oppDamage } });
    const shown = viewFor(s, 0).attackPreview[s.players[0].active!.id]![i]!;
    expect(shown.more).toBe(false);
    expect(oppActive(attack(s, i)).damage - oppDamage).toBe(shown.damage);
    return shown.damage;
  };

  it("damage by damage counters is exact, on this Pokémon or the opponent's", () => {
    expect(same(find("Carnivine", "1b34dc"), "GGG", 1, 30)).toBe(100);
    expect(same(find("Feebas", "a7e724"), "WWW", 0, 20)).toBe(20);
    expect(same(find("Bloodmoon Ursaluna", "f02889"), "FFFF", 0, 0, 20)).toBe(160);
  });

  it("Ting-Lu: less for the opponent's Retreat Cost", () => {
    const shown = same(by("e576e8"), "DDDDD", 1, 0);
    expect(shown).toBeLessThan(250);
  });
});
