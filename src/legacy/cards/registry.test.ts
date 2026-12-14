import { describe, expect, it } from "vitest";
import { getCard } from "@/legacy/data/cardDb";
import { cardImpl } from "./registry";
import {
  attack,
  evolve,
  placeEnergy,
  playItem,
  playSupporter,
  resolveChoice,
  useAbility,
} from "@/legacy/engine/actions";
import { canAttack } from "@/legacy/engine/selectors";
import { beginEffects } from "@/legacy/engine/effectRunner";
import { createRng } from "@/legacy/engine/rng";
import { pokemonDef } from "@/legacy/engine/helpers";
import type { CardInstance, GameState, InPlayPokemon, PlayerBoard } from "@/legacy/engine/types";

let counter = 0;
const inst = (id: string, owner: 0 | 1 = 0): CardInstance => ({
  uid: `${id}#${counter++}`,
  def: getCard(id),
  owner,
});

function inPlay(card: CardInstance): InPlayPokemon {
  return {
    uid: card.uid,
    stack: [card],
    attachedEnergy: [],
    attachedTools: [],
    damage: 0,
    conditions: [],
    evolvedThisTurn: false,
    playedThisTurn: false,
    abilitiesUsedThisTurn: [],
    cannotAttackUntilTurnAfter: null,
  };
}

function board(id: 0 | 1, over: Partial<PlayerBoard> = {}): PlayerBoard {
  return {
    id,
    name: `P${id}`,
    hand: [],
    deck: [],
    discard: [],
    prizes: [],
    prizesTaken: 0,
    active: null,
    bench: [],
    energyAttachedThisTurn: false,
    supporterPlayedThisTurn: false,
    retreatedThisTurn: false,
    ...over,
  };
}

function mkState(p0: Partial<PlayerBoard>, p1: Partial<PlayerBoard> = {}): GameState {
  return {
    players: [board(0, p0), board(1, p1)],
    activePlayer: 0,
    turn: 3,
    phase: "main",
    stadium: null,
    isFirstTurn: false,
    setupMulligans: [0, 0],
    pendingChoice: null,
    effectQueue: [],
    pendingPrizes: [],
    pendingPromotions: [],
    pendingEnergyPlacement: null,
    turnEnding: false,
    postCheckup: false,
    winner: null,
    winReason: null,
    rngSeed: 99,
    log: [],
  };
}

const CHARMANDER = "sv3-26";
const CHARMELEON = "sv3-27";
const CHARIZARD_EX = "sv3-125";
const FIRE = "sve-2";
const LIGHTNING = "sve-4";
const MIRAIDON = "sv1-81";
const MAGNEMITE = "sv1-63"; // Basic Lightning
const RARE_CANDY = "sv1-191";
const NEST_BALL = "sv1-181";

describe("Professor's Research", () => {
  it("discards the hand and draws 7", () => {
    const prof = inst("sv4pt5-87");
    const others = Array.from({ length: 4 }, () => inst(FIRE));
    const deck = Array.from({ length: 10 }, () => inst(CHARMANDER));
    const state = mkState({ hand: [prof, ...others], deck });
    const next = playSupporter(state, prof.uid);
    expect(next.players[0].hand).toHaveLength(7);
    expect(next.players[0].discard).toHaveLength(5); // 4 others + Prof's Research
    expect(next.pendingChoice).toBeNull();
  });
});

describe("Nest Ball", () => {
  it("requests a Basic from the deck then benches it", () => {
    const nest = inst("sv1-181");
    const basic = inst(CHARMANDER);
    const filler = Array.from({ length: 5 }, () => inst(FIRE));
    const state = mkState({ hand: [nest], deck: [basic, ...filler] });
    const afterPlay = playItem(state, nest.uid);
    expect(afterPlay.pendingChoice?.zone).toBe("deck");
    expect(afterPlay.pendingChoice?.candidates).toContain(basic.uid);

    const done = resolveChoice(afterPlay, [basic.uid]);
    expect(done.pendingChoice).toBeNull();
    expect(done.players[0].bench.map((p) => p.uid)).toContain(basic.uid);
    expect(done.players[0].deck).toHaveLength(5);
  });
});

describe("Ultra Ball", () => {
  it("discards 2 cards, then searches a Pokémon to hand", () => {
    const ultra = inst("sv1-196");
    const a = inst(FIRE);
    const b = inst(FIRE);
    const target = inst(CHARIZARD_EX);
    const state = mkState({ hand: [ultra, a, b], deck: [target, inst(FIRE)] });

    const afterPlay = playItem(state, ultra.uid);
    expect(afterPlay.pendingChoice?.min).toBe(2);
    expect(afterPlay.pendingChoice?.zone).toBe("hand");

    const afterDiscard = resolveChoice(afterPlay, [a.uid, b.uid]);
    expect(afterDiscard.players[0].discard).toHaveLength(3); // Ultra Ball + 2
    expect(afterDiscard.pendingChoice?.zone).toBe("deck");

    const done = resolveChoice(afterDiscard, [target.uid]);
    expect(done.players[0].hand.map((c) => c.uid)).toContain(target.uid);
    expect(done.pendingChoice).toBeNull();
  });
});

describe("Rare Candy", () => {
  it("evolves a Basic directly into its Stage 2", () => {
    const candy = inst("sv1-191");
    const charmander = inst(CHARMANDER);
    const charizard = inst(CHARIZARD_EX);
    // A Charmeleon anywhere in the game bridges the line (placed in deck).
    const state = mkState({
      hand: [candy, charizard],
      deck: [inst(CHARMELEON), inst(FIRE)],
      active: inPlay(charmander),
    });

    const step1 = playItem(state, candy.uid);
    expect(step1.pendingChoice?.candidates).toContain(charmander.uid);

    const step2 = resolveChoice(step1, [charmander.uid]);
    expect(step2.pendingChoice?.candidates).toContain(charizard.uid);

    const done = resolveChoice(step2, [charizard.uid]);
    expect(pokemonDef(done.players[0].active!).name).toBe("Charizard ex");
    expect(done.players[0].active!.evolvedThisTurn).toBe(true);
  });
});

describe("Squawkabilly ex — Squawk and Seize", () => {
  it("discards hand and draws 6 on the first turn", () => {
    const squawk = inst("sv2-169");
    const hand = Array.from({ length: 3 }, () => inst(FIRE));
    const deck = Array.from({ length: 10 }, () => inst(CHARMANDER));
    const state = { ...mkState({ hand, deck, active: inPlay(squawk) }), turn: 1 };
    const next = useAbility(state, squawk.uid, "Squawk and Seize");
    expect(next.players[0].hand).toHaveLength(6);
    expect(next.players[0].discard).toHaveLength(3);
  });

  it("cannot be used after the first turn", () => {
    const squawk = inst("sv2-169");
    const state = { ...mkState({ hand: [], deck: [], active: inPlay(squawk) }), turn: 5 };
    expect(() => useAbility(state, squawk.uid, "Squawk and Seize")).toThrow();
  });

  it("Motivate attaches chosen Basic Energy from the discard to a Benched Pokémon", () => {
    const squawk = inPlay(inst("sv2-169"));
    const benched = inPlay(inst(CHARMANDER));
    const e1 = inst(LIGHTNING);
    const e2 = inst(FIRE);
    const state = mkState({ active: squawk, bench: [benched], discard: [e1, e2] });

    // Drive the Motivate attack effect through the effect runner (IR interpreter).
    beginEffects(
      state,
      [{ trigger: "attack", attackName: "Motivate", defId: "sv2-169", sourceUid: squawk.uid, player: 0 }],
      createRng(1),
    );
    expect(state.pendingChoice?.zone).toBe("discard");

    const pickTarget = resolveChoice(state, [e1.uid, e2.uid]);
    expect(pickTarget.pendingChoice?.zone).toBe("in-play");

    const done = resolveChoice(pickTarget, [benched.uid]);
    expect(done.pendingChoice).toBeNull();
    expect(done.players[0].bench[0].attachedEnergy).toHaveLength(2);
    expect(done.players[0].discard).toHaveLength(0);
  });
});

describe("Charizard ex", () => {
  it("Burning Darkness scales with the opponent's taken prizes", () => {
    const state = mkState(
      { active: inPlay(inst(CHARIZARD_EX)) },
      { prizesTaken: 3 },
    );
    const dmg = cardImpl(CHARIZARD_EX)!.attacks!["Burning Darkness"].damage!({
      state,
      player: 0,
      attackerUid: state.players[0].active!.uid,
      rng: { next: () => 0, seed: 0 },
    });
    expect(dmg).toBe(180 + 30 * 3);
  });

  it("Infernal Reign attaches Fire Energy from the deck on evolution", () => {
    const charmeleon = inst(CHARMELEON);
    const charizard = inst(CHARIZARD_EX);
    const fireEnergies = Array.from({ length: 4 }, () => inst(FIRE));
    const state = mkState({
      hand: [charizard],
      deck: [...fireEnergies, inst(CHARMANDER)],
      active: inPlay(charmeleon),
    });

    const afterEvolve = evolve(state, charizard.uid, charmeleon.uid);
    expect(pokemonDef(afterEvolve.players[0].active!).name).toBe("Charizard ex");
    // Step 1: choose energies.
    expect(afterEvolve.pendingChoice?.prompt).toMatch(/Infernal Reign/);
    const chosen = afterEvolve.pendingChoice!.candidates.slice(0, 2);

    // Step 2: hands off to drag-to-place.
    const placing = resolveChoice(afterEvolve, chosen);
    expect(placing.pendingChoice).toBeNull();
    expect(placing.pendingEnergyPlacement?.energyUids).toEqual(chosen);
    const activeUid = placing.players[0].active!.uid;

    // Drag both chosen Energy onto the Active Charizard.
    const done = placeEnergy(
      placing,
      chosen.map((uid) => ({ energyUid: uid, targetUid: activeUid })),
    );
    expect(done.pendingEnergyPlacement).toBeNull();
    expect(done.players[0].active!.attachedEnergy).toHaveLength(2);
  });
});

describe("Miraidon ex", () => {
  it("Tandem Unit benches up to 2 Basic Lightning Pokémon", () => {
    const miraidon = inst(MIRAIDON);
    const m1 = inst(MAGNEMITE);
    const m2 = inst(MAGNEMITE);
    const state = mkState({ active: inPlay(miraidon), deck: [m1, m2, inst(FIRE)] });
    const afterUse = useAbility(state, miraidon.uid, "Tandem Unit");
    expect(afterUse.pendingChoice?.prompt).toMatch(/Tandem Unit/);
    const done = resolveChoice(afterUse, [m1.uid, m2.uid]);
    expect(done.players[0].bench).toHaveLength(2);
  });

  it("Photon Blaster prevents attacking afterwards", () => {
    const miraidon = inPlay(inst(MIRAIDON));
    miraidon.attachedEnergy = [inst(LIGHTNING), inst(LIGHTNING), inst(FIRE)];
    const bigTarget = inPlay(inst(CHARIZARD_EX, 1)); // 330 HP, survives 220
    const state = mkState(
      { active: miraidon, deck: [inst(FIRE)] },
      { active: bigTarget, bench: [inPlay(inst(CHARMANDER, 1))], deck: [inst(FIRE)] },
    );
    const after = attack(state, 0); // Photon Blaster (index 0)
    const attacker = after.players[0].active!;
    expect(attacker.cannotAttackUntilTurnAfter).toBe(3);

    // On a later turn it still can't attack while the flag is set.
    const laterTurn = { ...after, activePlayer: 0 as const, turn: 5, phase: "main" as const };
    expect(canAttack(laterTurn, 0)).toBe(false);
  });
});

describe("Rare Candy → onEvolve chaining", () => {
  it("triggers Infernal Reign after a skip-evolution into Charizard ex", () => {
    const candy = inst(RARE_CANDY);
    const charmander = inst(CHARMANDER);
    const charizard = inst(CHARIZARD_EX);
    const state = mkState({
      hand: [candy, charizard],
      deck: [inst(CHARMELEON), inst(FIRE), inst(FIRE)],
      active: inPlay(charmander),
    });
    const pickBasic = playItem(state, candy.uid);
    const pickStage2 = resolveChoice(pickBasic, [charmander.uid]);
    const afterEvolve = resolveChoice(pickStage2, [charizard.uid]);
    expect(pokemonDef(afterEvolve.players[0].active!).name).toBe("Charizard ex");
    // The chained Infernal Reign now prompts for Fire Energy.
    expect(afterEvolve.pendingChoice?.prompt).toMatch(/Infernal Reign/);
  });
});

describe("Attack effects", () => {
  it("Heat Tackle also damages the attacker", () => {
    const charmander = inPlay(inst(CHARMANDER));
    charmander.attachedEnergy = [inst(FIRE)];
    const state = mkState(
      { active: charmander, bench: [inPlay(inst(CHARMANDER))], deck: [inst(FIRE)] },
      { active: inPlay(inst(CHARIZARD_EX, 1)), deck: [inst(FIRE)] }, // 330 HP survives
    );
    const after = attack(state, 0); // Heat Tackle: 30 + 10 to self
    expect(after.players[0].active!.damage).toBe(10);
  });

  it("Magnetic Switch swaps the Active with a chosen Benched Pokémon", () => {
    const magnemite = inPlay(inst(MAGNEMITE));
    magnemite.attachedEnergy = [inst(LIGHTNING)];
    const benched = inPlay(inst(MAGNEMITE));
    const state = mkState(
      { active: magnemite, bench: [benched], deck: [inst(FIRE)] },
      { active: inPlay(inst(CHARMANDER, 1)), deck: [inst(FIRE)] },
    );
    const afterAttack = attack(state, 0); // Magnetic Switch
    expect(afterAttack.pendingChoice?.prompt).toMatch(/Magnetic Switch/);
    const done = resolveChoice(afterAttack, [benched.uid]);
    expect(done.players[0].active!.uid).toBe(benched.uid);
  });
});

describe("Unplayable Trainers (canPlay)", () => {
  it("rejects Nest Ball when the Bench is full (card not wasted)", () => {
    const nest = inst(NEST_BALL);
    const bench = Array.from({ length: 5 }, () => inPlay(inst(CHARMANDER)));
    const state = mkState({ hand: [nest], deck: [inst(CHARMANDER)], active: inPlay(inst(CHARMANDER)), bench });
    expect(() => playItem(state, nest.uid)).toThrow();
    // Still in hand, not discarded.
    expect(state.players[0].hand.map((c) => c.uid)).toContain(nest.uid);
  });
});
