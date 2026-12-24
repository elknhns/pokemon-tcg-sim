/**
 * Rules found wrong while reading every card of the pack against its text (C7), and the wording of
 * every prompt (C8). These play the pack's own cards, not test scripts.
 */

import { beforeAll, describe, expect, it } from "vitest";
import packJson from "@/data/generated/cardpack.json";
import { registerCards } from "../catalog";
import { applyAction, viewFor, type GameState } from "../index";
import { abilitiesOffText } from "@/client/ui/describe";
import { offChips } from "@/client/ui/game/Buffs";
import type { CardPack } from "../platform/cardpack";
import { SCRIPTS } from "./cards";
import { registerScripts } from "./query";
import { ability, act, attack, board, handUid, keys, mk, monOf, oppActive, pick, play, rejected, top } from "./testkit";

const pack = packJson as unknown as CardPack;
beforeAll(() => {
  const pool = pack.cards.filter((c) => !c.builtin);
  registerCards(pool.map((c) => c.data));
  registerScripts(Object.fromEntries(pool.flatMap((c) => (c.script ? [[c.data.key, c.script]] : []))));
});

const find = (nameEn: string, part = ""): string => {
  const c = pack.cards.find((x) => x.data.nameEn === nameEn && x.data.key.includes(part));
  if (!c) throw new Error(`${nameEn} is not in the pack`);
  return c.data.key;
};
const attachTo = (s: GameState, key: string, target: string) =>
  act(s, 0, { type: "attachEnergy", card: handUid(s, 0, key), target: monOf(s, 0, target).id });

describe("Energy attached from the hand by an effect", () => {
  it("counts as attaching from the hand: Magearna heals after Emboar's Ability", () => {
    const [emboar, magearna] = [find("Emboar", "c23d0d"), find("Magearna", "c33d6f")];
    const s = board({ active: magearna, bench: [emboar, { key: "charmander", damage: 50 }], hand: ["fire-energy"] });
    const after = pick(ability(s, emboar), "charmander");
    expect(monOf(after, 0, "charmander").energy).toHaveLength(1);
    expect(monOf(after, 0, "charmander").damage).toBe(0);
    // The turn's own attachment does the same.
    expect(monOf(attachTo(s, "fire-energy", "charmander"), 0, "charmander").damage).toBe(0);
  });

  it("from the discard pile it doesn't", () => {
    const [pawmot, magearna] = [find("Pawmot", "b06a56"), find("Magearna", "c33d6f")];
    const s = board({ active: magearna, bench: [pawmot, { key: "charmander", damage: 50 }], discard: ["lightning-energy"] });
    expect(monOf(pick(ability(s, pawmot), "charmander"), 0, "charmander").damage).toBe(50);
  });
});

describe("Abilities and Trainers that need something", () => {
  it("an Ability can't be used without its cost", () => {
    const phantump = find("Phantump", "81d18c");
    const s = board({ active: phantump });
    expect(rejected(s, 0, { type: "useAbility", pokemon: monOf(s, 0, phantump).id, ability: 0 })).toMatch(/belum bisa dipakai/);
  });

  it("the opponent's hand stays secret: Energy Swatter is playable while they hold cards, whatever they are", () => {
    const swatter = find("Energy Swatter");
    const side = (hand: string[]) => board({ hand: [swatter] }, { hand });
    expect(() => play(side(["switch"]), swatter)).not.toThrow();
    const empty = side([]);
    expect(rejected(empty, 0, { type: "playTrainer", card: handUid(empty, 0, swatter) })).toBeTruthy();
  });

  it("healing Trainers need a damaged Pokémon", () => {
    const fennel = find("Fennel");
    const s = (damage: number) => board({ active: { key: "charmander", damage }, hand: [fennel] });
    expect(applyAction(s(0), 0, { type: "playTrainer", card: handUid(s(0), 0, fennel) }).ok).toBe(false);
    expect(play(s(50), fennel).players[0].active!.damage).toBe(10);
  });
});

describe("Abilities turned off by another card", () => {
  it("Team Rocket's Watchtower: Meowth ex gets no prompt, and the view names the Stadium", () => {
    const tower = find("Team Rocket's Watchtower");
    const start = board({ active: "munkidori", hand: [tower, "meowth-ex"], deck: ["dawn", "switch"] });
    const bench = (s: GameState) => act(s, 0, { type: "playBasic", card: handUid(s, 0, "meowth-ex") });

    const on = bench(start);
    expect(top(on).kind).toBe("effectConfirm");
    expect(viewFor(on, 0).abilitiesOff).toBeUndefined();
    expect(viewFor(start, 0).handAbilitiesOff).toBeUndefined();
    expect(viewFor(start, 0).abilityLock).toBeUndefined();

    // Still in the hand: its owner is warned before playing it, the opponent learns nothing about the hand.
    const down = play(start, tower);
    expect(viewFor(down, 0).handAbilitiesOff).toEqual({ [handUid(down, 0, "meowth-ex")]: tower });
    expect(viewFor(down, 1).handAbilitiesOff).toBeUndefined();
    expect(viewFor(down, "spectator").handAbilitiesOff).toBeUndefined();
    expect(offChips(viewFor(down, 1))).toMatchObject([{ title: "Ability mati", sub: "semua Pokémon Bening" }]);

    const s = bench(play(start, tower));
    const meowth = monOf(s, 0, "meowth-ex");
    expect(s.pending).toEqual([]);
    for (const seat of [0, 1] as const) expect(viewFor(s, seat).abilitiesOff).toEqual({ [meowth.id]: tower }); // not Munkidori: Psychic
    expect(abilitiesOffText(viewFor(s, 0), meowth.stack[0])).toBe("Tangkapan Pemungkas tidak berfungsi: dimatikan oleh Menara Pemantau Tim Roket");
    expect(abilitiesOffText(viewFor(s, 0), s.players[0].active!.stack[0])).toBeNull();
  });

  it("a Pokémon turning Abilities off is named with those it reaches, and not marked on cards it wouldn't reach", () => {
    // Flutter Mane: only the opponent's Active Pokémon, so a card in the opponent's hand isn't marked.
    const s = board({ active: find("Flutter Mane") }, { active: "munkidori", hand: ["meowth-ex"] });
    const v = viewFor(s, 1);
    expect(v.abilityLock).toBeUndefined();
    expect(v.handAbilitiesOff).toBeUndefined();
    expect(offChips(v)).toMatchObject([{ title: "Ability mati", sub: "Munkidori · oleh Flutter Mane" }]);
  });
});

describe("an attack's damage shown before it's used is what it does", () => {
  /** The preview of attack `i` of the Active, checked against really using it. */
  const shown = (s: GameState, i: number) => {
    const pv = viewFor(s, 0).attackPreview[s.players[0].active!.id][i]!;
    expect(oppActive(attack(s, i)).damage).toBe(pv.damage);
    return pv;
  };
  const foe = "mega-kangaskhan-ex"; // 300 HP, Colorless: no Weakness to these

  it("extra Energy beyond the cost: Mega Excadrill ex's Maximum Drilling", () => {
    const drill = find("Mega Excadrill ex");
    const metal = "metal-energy";
    const s = (n: number) => {
      const g = board({ active: drill }, { active: foe });
      for (let i = 0; i < n; i++) g.players[0].active!.energy.push(mk(g, 0, metal));
      return g;
    };
    expect(shown(s(3), 1)).toMatchObject({ damage: 200, more: false });
    expect(shown(s(4), 1).damage).toBe(200);
    const five = s(5); // Knocks it Out, so only the preview is left to read
    expect(viewFor(five, 0).attackPreview[five.players[0].active!.id][1]).toEqual({ damage: 330, base: 330, more: false });
  });

  it("\"this attack does nothing\" shows 0: Malamar without a Confused opponent", () => {
    const malamar = find("Malamar", "b613e7");
    const s = board({ active: { key: malamar, energy: "PPP" } }, { active: foe });
    const id = s.players[0].active!.id;
    expect(viewFor(s, 0).attackPreview[id][1]).toMatchObject({ damage: 0 });
    s.players[1].active!.conditions = ["Confused"];
    expect(viewFor(s, 0).attackPreview[id][1]!.damage).toBeGreaterThan(0);
  });

  it("Melmetal needs a Tool to discard", () => {
    const melmetal = find("Melmetal", "7b0fcb");
    const s = (tool?: string) => board({ active: { key: melmetal, ...(tool ? { tool } : {}) } }, { active: foe });
    const pv = (g: GameState) => viewFor(g, 0).attackPreview[g.players[0].active!.id][1]!;
    expect(pv(s()).damage).toBe(0);
    expect(pv(s("air-balloon")).damage).toBe(250);
  });
});

describe("cards that did the wrong thing", () => {
  it("Full Metal Lab: 30 less from the opponent's attacks, nothing off a Pokémon's damage to itself", () => {
    const metal = pack.cards.find((c) => c.data.category === "Pokemon" && c.data.types.includes("Metal") && !c.script && c.data.hp >= 100)!.data.key;
    const s = board({ active: { key: "dratini", energy: "WL" } }, { active: metal });
    const plain = oppActive(attack(s, 0)).damage;
    s.stadium = "lab";
    s.cards.lab = { uid: "lab", key: find("Full Metal Lab"), owner: 1 };
    expect(oppActive(attack(s, 0)).damage).toBe(Math.max(0, plain - 30));
    const lab = pack.cards.find((c) => c.data.key === find("Full Metal Lab"))!;
    expect(JSON.stringify(lab.script)).toContain('"oppOnly":true');
  });

  it("Grimsley's Move can put a Stage 1 Pokémon onto the Bench", () => {
    const grimsley = find("Grimsley's Move");
    const stage1 = pack.cards.find((c) => c.data.category === "Pokemon" && c.data.stage === "Stage1" && c.data.types.includes("Darkness"))!.data.key;
    const s = play(board({ hand: [grimsley], deck: [stage1, ...Array(10).fill("water-energy")] }), grimsley);
    expect(pick(s, stage1).players[0].bench).toHaveLength(1);
  });

  it("Farfetch'd attaches the Tool it finds as a Tool", () => {
    const [bird, tool] = [find("Farfetch'd", "361a09"), pack.cards.find((c) => c.data.category === "Trainer" && c.data.trainerType === "Tool")!.data.key];
    const s = board({ hand: [bird], deck: [tool, "water-energy"] });
    let after = act(s, 0, { type: "playBasic", card: handUid(s, 0, bird) });
    if (top(after)?.kind === "effectConfirm") after = act(after, 0, { type: "resolvePrompt", promptId: top(after).id, choice: { kind: "effectConfirm", yes: true } });
    after = pick(after, tool);
    const m = monOf(after, 0, bird);
    expect(m.tool && after.cards[m.tool].key).toBe(tool);
    expect(m.energy).toEqual([]);
  });

  it("Magneton's Overvolt Discharge: one target per Energy, then it is Knocked Out", () => {
    const magneton = find("Magneton", "dcf6e0");
    const other = find("Pawmot", "b06a56");
    const s0 = board({ active: "charmander", bench: [magneton, other], discard: ["fire-energy", "water-energy"] });
    const s1 = pick(ability(s0, magneton), "fire-energy", "water-energy");
    const s = pick(pick(s1, other), other);
    expect(keys(s, monOf(s, 0, other).energy)).toEqual(["fire-energy", "water-energy"]);
    expect(s.players[0].bench).toHaveLength(1);
  });
});

describe("prompts are in Indonesian, with the same words everywhere", () => {
  const labels = new Map<string, string>();
  const walk = (x: unknown, from: string): void => {
    if (Array.isArray(x)) x.forEach((y) => walk(y, from));
    else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) {
      if (k === "label" && typeof v === "string") labels.set(v, from);
      else walk(v, from);
    }
  };
  for (const c of pack.cards) walk(c.script, c.data.key);
  for (const [k, sc] of Object.entries(SCRIPTS)) walk(sc, k);

  it("no English words, symbols or older terms", () => {
    const banned = /\b(Active|Aktif|Bench|discard|damage|Item|Tool|Stadium|Pendukung|Petir|Bertarung|Fire|Water|Grass|Lightning|Psychic|Fighting|Darkness|Metal|Dragon|Colorless|Rule Box|Tera|Ancient|Kuno|Future|Team Rocket|Technical Machine|Mega Evolution|Arven|Larry|Iono|tumpukan|dek|dekmu|deckmu|decknya|Bangkumu)\b|\{[A-Z]\}|'s\b/;
    expect(labels.size).toBeGreaterThan(300);
    expect([...labels].filter(([l]) => banned.test(l))).toEqual([]);
  });
});
