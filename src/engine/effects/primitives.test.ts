/**
 * C1 (DESIGN-card-platform §13.5): the primitive registry (schema +
 * describe), the general Trainer playability rule, and the primitives added
 * for it — bench damage, coin flips, lasting damage shields.
 *
 * New primitives are tried on real cards by swapping in a test script for
 * the duration of a test (`withScript`), so the whole engine runs.
 */

import { afterEach, describe, expect, it } from "vitest";
import { leaveActiveEffects } from "../core";
import { applyAction, legalActions, viewFor, type Action, type GameEvent, type GameState, type PlayerId } from "../index";
import { SCRIPTS } from "./cards";
import { missingRequiredChoice } from "./playability";
import { AMOUNTS, CONDS, MODIFIERS, STEPS, TIMED, cardScriptSchema, describeCard, describeScript, describeStep, validateScript, type Primitive } from "./registry";
import { validate } from "./schema";
import { act, attack, board, handUid, oppActive, pick, rejected } from "./testkit";
import type { Amount, CardScript, Cond, Modifier, Step, TimedEffect } from "./types";

const saved = new Map<string, CardScript | undefined>();
function withScript(key: string, sc: CardScript): void {
  if (!saved.has(key)) saved.set(key, SCRIPTS[key]);
  SCRIPTS[key] = sc;
}
afterEach(() => {
  for (const [k, v] of saved) {
    if (v) SCRIPTS[k] = v;
    else delete SCRIPTS[k];
  }
  saved.clear();
});

const atk = (...steps: Step[]): CardScript => ({ attacks: { 0: { steps } } });
const coins = (evs: GameEvent[]) => evs.filter((e): e is Extract<GameEvent, { t: "coin" }> => e.t === "coin");

/** Apply an action and keep the events it produced. */
function run(s: GameState, p: PlayerId, a: Action): { s: GameState; ev: GameEvent[] } {
  const r = applyAction(s, p, a);
  if (!r.ok) throw new Error(r.error);
  return { s: r.state, ev: r.events };
}
const attackWithEvents = (s: GameState) => run(s, 0, { type: "attack", index: 0 });

// ----------------------------------------------------------------- registry

describe("primitive registry", () => {
  const schema = cardScriptSchema();
  type Reg = Record<string, Primitive<unknown>>;
  /** Each kind of primitive, with a way to render one inside a step. */
  const registries: [string, Reg, (x: never) => string][] = [
    ["Step", STEPS as Reg, (x: Step) => describeStep(x)],
    ["Amount", AMOUNTS as Reg, (x: Amount) => describeStep({ op: "draw", n: x })],
    ["Cond", CONDS as Reg, (x: Cond) => describeStep({ op: "if", cond: x, then: [{ op: "stop" }] })],
    ["TimedEffect", TIMED as Reg, (x: TimedEffect) => describeStep({ op: "addEffect", effect: x })],
    ["Modifier", MODIFIERS as Reg, (x: Modifier) => describeScript({ tool: { modifiers: [x] } }).join()],
  ];

  for (const [name, reg, render] of registries) {
    it(`every ${name} primitive's example fits the schema and describes itself`, () => {
      for (const [tag, p] of Object.entries(reg)) {
        if (tag === "markUsed") continue; // engine-internal: not part of the drafting schema
        expect(validate({ ...schema, $ref: `#/$defs/${name}` }, p.example), `${name} ${tag}`).toEqual([]);
        expect(validate({ ...p.schema, $defs: schema.$defs }, p.example), `${name} ${tag} (own schema)`).toEqual([]);
        expect(render(p.example as never), `${name} ${tag}`).toMatch(/\w{3,}/);
      }
    });
  }

  it("every scripted card fits the schema and renders back to text", () => {
    for (const [key, sc] of Object.entries(SCRIPTS)) {
      expect(validateScript(sc), key).toEqual([]);
      const text = describeScript(sc);
      expect(text.length, key).toBeGreaterThan(0);
      expect(text.join(" "), key).not.toMatch(/\[\w+\]|undefined/); // every variable reference resolved
    }
  });

  it("rejects drafts outside the DSL, with a path to the problem", () => {
    expect(validateScript({ trainer: { steps: [{ op: "nuke" }] } })).not.toEqual([]);
    expect(validateScript({ trainer: { steps: [{ op: "draw" }] } })).toEqual(['$.trainer.steps[0]: missing "n"']);
    expect(validateScript({ trainer: { steps: [{ op: "draw", n: "two" }] } })[0]).toMatch(/^\$\.trainer\.steps\[0\]\.n/);
    expect(validateScript({ trainer: { steps: [{ op: "draw", n: 2, extra: 1 }] } })).toEqual(['$.trainer.steps[0]: unknown key "extra"']);
    expect(validateScript({ attacks: { first: { steps: [] } } })).toEqual(['$.attacks: key "first" is not an attack index']);
    expect(validateScript({ attacks: { 0: { steps: [{ op: "mainDamage", amount: { flips: 3 } }] } } })[0]).toMatch(/^\$\.attacks\.0\.steps\[0\]\.amount/);
    expect(validateScript({ abilities: [{ name: "X", kind: "passive", modifiers: [{ mod: "hp" }] }] })).toEqual(['$.abilities[0].modifiers[0]: missing "amount"']);
    // The engine-internal step isn't offered to drafts.
    expect(validateScript({ trainer: { steps: [{ op: "markUsed", keys: [] }] } })).not.toEqual([]);
  });

  it("the schema is plain JSON", () => {
    expect(JSON.parse(JSON.stringify(schema))).toEqual(schema);
  });

  it("renders cards back to card-like text (L2)", () => {
    expect(describeCard("switch")).toEqual(["Trainer: Choose 1 of your Benched Pokémon. Switch your Active Pokémon with the chosen Benched Pokémon."]);
    expect(describeCard("mega-kangaskhan-ex")[1]).toBe("Attack 1: This attack does 200 + 50 × the number of heads (flip a coin until you get tails) damage.");
    expect(describeCard("punk-helmet")[0]).toMatch(/put 4 damage counters on the Attacking Pokémon/);
  });

  it("renders the new primitives", () => {
    expect(describeStep({ op: "benchDamage", targets: "oppBench", amount: 20 }))
      .toBe("This attack also does 20 damage to each of your opponent's Benched Pokémon. (Don't apply Weakness and Resistance for Benched Pokémon.)");
    expect(describeScript(atk(
      { op: "flip", as: "c" },
      { op: "if", cond: { heads: "c", eq: 0 }, then: [{ op: "stop" }] },
      { op: "mainDamage", amount: 50 },
      { op: "addEffect", effect: { kind: "damageShield", from: { stage: "Basic" }, duration: "oppNextTurn" } },
    ))).toEqual([
      "Attack 1: Flip a coin. If tails: nothing else happens. This attack does 50 damage. " +
      "During your opponent's next turn, prevent all damage done to this Pokémon by attacks from your opponent's Basic Pokémon.",
    ]);
    expect(describeScript(atk({ op: "flip", as: "c", count: 3 }, { op: "mainDamage", amount: { times: [40, { heads: "c" }] } })))
      .toEqual(["Attack 1: Flip 3 coins. This attack does 40 × the number of heads damage."]);
    expect(describeStep({ op: "addEffect", effect: { kind: "damageShield", amount: 30, duration: "oppNextTurn" } }))
      .toBe("During your opponent's next turn, this Pokémon takes 30 less damage from attacks (after applying Weakness and Resistance).");
  });
});

// -------------------------------------------------------------- playability

describe("general Trainer playability rule", () => {
  const choose = (from: Extract<Step, { op: "choose" }>["from"], min = 1, max: Extract<Step, { op: "choose" }>["max"] = 1): Step =>
    ({ op: "choose", as: "x", from, min, max, label: "pick" });

  it("blocks when a leading required choice has no options", () => {
    const empty = board({});
    const benched = board({}, { bench: ["dratini"] });
    expect(missingRequiredChoice(empty, 0, [choose({ pokemon: "oppBench" })], "none")).toBe("pick");
    expect(missingRequiredChoice(benched, 0, [choose({ pokemon: "oppBench" })], "none")).toBeNull();
    // Optional choices ("up to") never block.
    expect(missingRequiredChoice(empty, 0, [choose({ pokemon: "oppBench" }, 0)], "none")).toBeNull();
  });

  it("checks every leading choice, but stops at the first step that changes the game", () => {
    const s = board({ discard: ["psychic-energy"] });
    const patch = [choose({ zone: "discard", filter: { basicEnergy: "Psychic" } }), choose({ pokemon: "myBench", filter: { type: "Psychic" } })];
    expect(missingRequiredChoice(s, 0, patch, "none")).toBe("pick"); // the energy is there, the Bench target isn't
    expect(missingRequiredChoice(s, 0, [{ op: "draw", n: 1 }, choose({ pokemon: "oppBench" })], "none")).toBeNull();
    // A choice built from an earlier pick can't be known ahead.
    expect(missingRequiredChoice(s, 0, [choose({ var: "y" })], "none")).toBeNull();
  });

  it("needs `min` options, and the card being played is not one of them", () => {
    const s = board({ hand: ["ultra-ball", "dawn"] });
    const ball = handUid(s, 0, "ultra-ball");
    expect(missingRequiredChoice(s, 0, [choose({ zone: "hand" }, 2, 2)], ball)).toBe("pick");
    const two = board({ hand: ["ultra-ball", "dawn", "switch"] });
    expect(missingRequiredChoice(two, 0, [choose({ zone: "hand" }, 2, 2)], handUid(two, 0, "ultra-ball"))).toBeNull();
    // A max that can't reach min (no Bench space) blocks too.
    const full = board({ bench: ["dratini", "dratini", "dratini", "dratini", "dratini"] });
    expect(missingRequiredChoice(full, 0, [choose({ zone: "deck" }, 1, { benchSpace: "self" })], "none")).toBe("pick");
  });

  it("applies to every Trainer without a hand-written condition", () => {
    // Energy Retrieval, Night Stretcher, Rare Candy… no longer carry a `cond` of their own.
    for (const key of ["energy-retrieval", "night-stretcher", "rare-candy", "switch", "bosss-orders", "wondrous-patch", "iriss-fighting-spirit"]) {
      expect(SCRIPTS[key].trainer?.cond, key).toBeUndefined();
      const s = board({ hand: [key] });
      expect(rejected(s, 0, { type: "playTrainer", card: handUid(s, 0, key) }), key).toMatch(/belum bisa dipakai/);
      expect(legalActions(s, 0).some((a) => a.type === "playTrainer"), key).toBe(false);
    }
    const ok = board({ hand: ["energy-retrieval"], discard: ["fire-energy"] });
    expect(legalActions(ok, 0).some((a) => a.type === "playTrainer")).toBe(true);
  });
});

// ------------------------------------------------------------- bench damage

describe("benchDamage", () => {
  it("hits each opposing Benched Pokémon: no Weakness or attacker boosts, defender effects apply", () => {
    withScript("keldeo-ex", atk({ op: "mainDamage", amount: 30 }, { op: "benchDamage", targets: "oppBench", amount: 30 }));
    const s0 = board(
      { active: { key: "keldeo-ex", energy: "WW", tool: "maximum-belt" } },
      { active: "dratini", bench: [{ key: "charmeleon", under: ["charmander"] }, "mega-diancie-ex", "dratini"] },
    );
    const s = attack(s0, 0);
    const [charmeleon, diancie, dratini] = s.players[1].bench;
    expect(oppActive(s).damage).toBe(30);
    expect(charmeleon.damage).toBe(30); // weak to Water, but Weakness isn't applied on the Bench
    expect(diancie.damage).toBe(0); // Diamond Coat −30; Maximum Belt's +50 vs ex is for the Active only
    expect(dratini.damage).toBe(30);
  });

  it("hits chosen targets, skipping one that is in the Active Spot", () => {
    withScript("keldeo-ex", atk(
      { op: "choose", as: "t", from: { pokemon: "oppAll" }, min: 2, max: 2, label: "Pick 2" },
      { op: "benchDamage", targets: { var: "t" }, amount: 50 },
    ));
    let s = board({ active: { key: "keldeo-ex", energy: "WW" } }, { active: "ralts", bench: ["dratini", "tynamo"] });
    s = attack(s, 0);
    s = pick(s, "ralts", "dratini");
    expect(oppActive(s).damage).toBe(0);
    expect(s.players[1].bench.map((m) => m.damage)).toEqual([50, 0]);
  });

  it("can hit your own Bench", () => {
    withScript("keldeo-ex", atk({ op: "benchDamage", targets: "myBench", amount: 10 }));
    const s = attack(board({ active: { key: "keldeo-ex", energy: "WW" }, bench: ["dratini"] }), 0);
    expect(s.players[0].bench[0].damage).toBe(10);
  });
});

// --------------------------------------------------------------- coin flips

describe("flip", () => {
  /** Try several RNG states so both outcomes of a coin are exercised. */
  const seeds = Array.from({ length: 24 }, (_, i) => 1000 + i * 7919);

  it("N coins: damage per heads matches the coins shown", () => {
    withScript("keldeo-ex", atk({ op: "flip", as: "c", count: 3 }, { op: "mainDamage", amount: { times: [40, { heads: "c" }] } }));
    const seen = new Set<number>();
    for (const rng of seeds) {
      const s0 = board({ active: { key: "keldeo-ex", energy: "WW" } }, { active: "dratini" });
      s0.rng = rng;
      const { s, ev } = attackWithEvents(s0);
      const flips = coins(ev);
      expect(flips).toHaveLength(3);
      const heads = flips.filter((c) => c.heads).length;
      seen.add(heads);
      expect(s.players[1].active?.damage ?? 80).toBe(heads * 40 >= 80 ? 80 : heads * 40); // 120 KOs Dratini (80 HP)
    }
    expect(seen.size).toBeGreaterThan(2);
  });

  it("until tails: the last coin is tails and every earlier one heads", () => {
    withScript("keldeo-ex", atk({ op: "flip", as: "c", untilTails: true }, { op: "mainDamage", amount: { times: [10, { heads: "c" }] } }));
    let longest = 0;
    for (const rng of seeds) {
      const s0 = board({ active: { key: "keldeo-ex", energy: "WW" } }, { active: "mega-dragonite-ex" });
      s0.rng = rng;
      const { s, ev } = attackWithEvents(s0);
      const flips = coins(ev);
      expect(flips.at(-1)?.heads).toBe(false);
      expect(flips.slice(0, -1).every((c) => c.heads)).toBe(true);
      expect(oppActive(s).damage).toBe((flips.length - 1) * 10);
      longest = Math.max(longest, flips.length);
    }
    expect(longest).toBeGreaterThan(1);
  });

  it("if heads / if tails branches follow the coin", () => {
    withScript("keldeo-ex", atk(
      { op: "flip", as: "c" },
      { op: "if", cond: { heads: "c", eq: 0 }, then: [{ op: "stop" }] },
      { op: "mainDamage", amount: 30 },
      { op: "if", cond: { heads: "c", gte: 1 }, then: [{ op: "condition", target: "oppActive", condition: "Paralyzed" }] },
    ));
    const outcomes = new Set<boolean>();
    for (const rng of seeds) {
      const s0 = board({ active: { key: "keldeo-ex", energy: "WW" } }, { active: "mega-dragonite-ex" });
      s0.rng = rng;
      const { s, ev } = attackWithEvents(s0);
      const heads = coins(ev)[0].heads;
      outcomes.add(heads);
      expect(oppActive(s).damage).toBe(heads ? 30 : 0);
      expect(oppActive(s).conditions.includes("Paralyzed")).toBe(heads);
    }
    expect(outcomes).toEqual(new Set([true, false]));
  });

  it("the preview can't know the flips: \"N+\" or unknown", () => {
    withScript("keldeo-ex", { attacks: {
      0: { steps: [{ op: "flip", as: "c", count: 2 }, { op: "mainDamage", amount: { plus: [30, { times: [30, { heads: "c" }] }] } }] },
    } });
    const s = board({ active: { key: "keldeo-ex", energy: "WW" } }, { active: "mega-dragonite-ex" });
    expect(viewFor(s, 0).attackPreview[s.players[0].active!.id][0]).toMatchObject({ base: 30, more: true });
  });
});

// ------------------------------------------------------------ damage shields

describe("damageShield", () => {
  /** Player 0's Dratini uses a shielding attack; then it's player 1's turn (turn 4). */
  function shielded(effect: Extract<Step, { op: "addEffect" }>["effect"], oppActiveSpec: NonNullable<Parameters<typeof board>[1]>["active"]): GameState {
    withScript("dratini", atk({ op: "mainDamage", amount: 10 }, { op: "addEffect", effect }));
    const s = attack(board({ active: { key: "dratini", energy: "WL" } }, { active: oppActiveSpec }), 0);
    expect(s.current).toBe(1);
    return s;
  }

  it("reduces damage from attacks during the opponent's next turn, after Weakness", () => {
    const s = shielded({ kind: "damageShield", amount: 30, duration: "oppNextTurn" }, { key: "charmeleon", under: ["charmander"], energy: "R" });
    const me = s.players[0].active!;
    // The attacker's preview already includes the shield.
    expect(viewFor(s, 1).attackPreview[s.players[1].active!.id][0]).toMatchObject({ damage: 10, base: 40 });
    const { s: after, ev } = run(s, 1, { type: "attack", index: 0 });
    expect(after.players[0].active!.damage).toBe(10);
    const hit = ev.find((e) => e.t === "damage" && e.target === me.id);
    expect(hit).toMatchObject({ amount: 10, parts: [{ k: "base", n: 40 }, { k: "minus", n: 30, card: "dratini" }] });
  });

  it("prevents all damage, optionally only from matching attackers", () => {
    const fromBasic = { kind: "damageShield" as const, from: { stage: "Basic" as const }, duration: "oppNextTurn" as const };
    const basic = shielded(fromBasic, { key: "carvanha", energy: "D" });
    expect(act(basic, 1, { type: "attack", index: 0 }).players[0].active!.damage).toBe(0);
    const stage1 = shielded(fromBasic, { key: "charmeleon", under: ["charmander"], energy: "R" });
    expect(act(stage1, 1, { type: "attack", index: 0 }).players[0].active!.damage).toBe(40);
  });

  it("lasts only for the opponent's next turn", () => {
    const s = shielded({ kind: "damageShield", duration: "oppNextTurn" }, { key: "carvanha", energy: "D" });
    const later = { ...s, turn: s.turn + 2 };
    expect(viewFor(later, 1).attackPreview[s.players[1].active!.id][0]).toMatchObject({ damage: 30 });
  });

  it("ends when the Pokémon leaves the Active Spot or evolves", () => {
    const s = board({ active: { key: "ralts", energy: "P" }, bench: ["dratini"] });
    const ralts = s.players[0].active!;
    s.effects.push({ kind: "damageShield", player: 0, turn: 4, mon: ralts.id, source: "ralts" });
    const retreated = act(s, 0, { type: "retreat", benchIndex: 0, energy: [...ralts.energy] });
    expect(retreated.effects).toEqual([]);
    leaveActiveEffects(s, "someone-else");
    expect(s.effects).toHaveLength(1);
  });
});
