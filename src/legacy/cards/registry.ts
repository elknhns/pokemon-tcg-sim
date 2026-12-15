/**
 * Per-card effect implementations, keyed by pokemontcg.io card id.
 *
 * Each entry is a `CardImpl` (see effects.ts). Effects mutate the (already
 * cloned) GameState and either complete or request a player choice. Search
 * effects expose `displayCandidates` (the whole deck) so the UI can show every
 * card with the ineligible ones greyed out. `canPlay` gates Trainers that would
 * otherwise be wasted (e.g. Nest Ball with a full Bench).
 */

import type {
  CardDef,
  GameState,
  InPlayPokemon,
  PlayerId,
  PokemonCardDef,
} from "@/legacy/engine/types";
import {
  type CardImpl,
  type EffectContext,
  type EffectResult,
  basicEnergyOfType,
  board,
  deckToBench,
  deckToHand,
  deckUidsWhere,
  findInPlay,
  inPlayUids,
  isItemDef,
  isPokemonDef,
  isToolDef,
  shuffleDeck,
} from "@/legacy/engine/effects";
import {
  ANY_POKEMON,
  BASIC_ENERGY,
  BASIC_POKEMON,
  abilityGate,
  attachStored,
  benchNotFull,
  card,
  chooseBench,
  chooseFromDiscard,
  discardFromHand,
  discardHand,
  draw,
  handSizeAtLeast,
  reshuffle,
  searchToBench,
  searchToHand,
  stopUnlessBench,
  stopUnlessChosen,
} from "./dsl";
import { pokemonDef } from "@/legacy/engine/helpers";
import { clearConditions } from "@/legacy/engine/rules/conditions";
import { flipCoin, shuffle } from "@/legacy/engine/rng";

const DONE: EffectResult = { done: true };

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** Every CardDef present anywhere in the game (used to resolve evolution lines). */
function allDefsInGame(state: GameState): CardDef[] {
  const defs: CardDef[] = [];
  for (const b of state.players) {
    for (const zone of [b.hand, b.deck, b.discard, b.prizes]) {
      for (const c of zone) defs.push(c.def);
    }
    for (const p of [b.active, ...b.bench]) {
      if (p) for (const c of p.stack) defs.push(c.def);
    }
  }
  return defs;
}

const allDeckUids = (b: { deck: { uid: string }[] }) => b.deck.map((c) => c.uid);

const isBasic = (d: CardDef) => d.supertype === "Pokémon" && (d as PokemonCardDef).stage === "Basic";

/** Rare Candy: Basic in-play uids that have a matching Stage 2 in hand. */
function rareCandyTargets(state: GameState, player: PlayerId): string[] {
  const b = board(state, player);
  const stage1Defs = allDefsInGame(state).filter(
    (d) => isPokemonDef(d) && d.stage === "Stage 1",
  ) as PokemonCardDef[];
  const stage2sInHand = b.hand.filter(
    (c) => isPokemonDef(c.def) && (c.def as PokemonCardDef).stage === "Stage 2",
  );
  const bridges = (basicName: string) =>
    stage2sInHand.some((s) =>
      stage1Defs.some(
        (x) => x.name === (s.def as PokemonCardDef).evolvesFrom && x.evolvesFrom === basicName,
      ),
    );
  return [b.active, ...b.bench]
    .filter((p): p is InPlayPokemon => !!p && pokemonDef(p).stage === "Basic" && !p.playedThisTurn)
    .filter((p) => bridges(pokemonDef(p).name))
    .map((p) => p.uid);
}

// ---------------------------------------------------------------------------
// Trainers
// ---------------------------------------------------------------------------

// Declarative (IR): discard your hand, then draw 7.
const professorsResearch = card({
  onPlay: [discardHand(), draw(7)],
});

const iono: CardImpl = {
  onPlay: ({ state, rng }) => {
    for (const b of state.players) {
      const hand = b.hand;
      b.hand = [];
      b.deck = [...b.deck, ...shuffle(rng, hand)];
      state.log.push({ turn: state.turn, player: b.id, message: `${b.name} shuffled their hand into the deck.` });
    }
    for (const b of state.players) {
      const n = b.prizes.length;
      for (let i = 0; i < n && b.deck.length > 0; i++) b.hand.push(b.deck.shift()!);
    }
    return DONE;
  },
};

// Declarative (IR): search the deck for a Basic, bench it, then shuffle.
const nestBall = card({
  canPlay: benchNotFull(),
  onPlay: [
    searchToBench(BASIC_POKEMON, { min: 0, max: 1 }, "Nest Ball: choose a Basic Pokémon for your Bench"),
    reshuffle(),
  ],
});

const buddyBuddyPoffin: CardImpl = {
  canPlay: (state, player) => board(state, player).bench.length < 5,
  onPlay: (ctx: EffectContext): EffectResult => {
    const b = board(ctx.state, ctx.player);
    if (ctx.step === 0) {
      const candidates = deckUidsWhere(
        b,
        (d) => isBasic(d) && (d as PokemonCardDef).hp <= 70,
      );
      const room = 5 - b.bench.length;
      return {
        choice: {
          prompt: "Buddy-Buddy Poffin: choose up to 2 Basic Pokémon (≤70 HP)",
          zone: "deck",
          candidates,
          displayCandidates: allDeckUids(b),
          min: 0,
          max: Math.min(2, room),
        },
      };
    }
    for (const uid of ctx.selection) deckToBench(b, uid);
    shuffleDeck(ctx.state, ctx.player, ctx.rng);
    return DONE;
  },
};

// Declarative (IR): discard 2 (the Ultra Ball itself is already in the discard),
// then search the deck for any Pokémon to hand, then shuffle.
const ultraBall = card({
  canPlay: handSizeAtLeast(3),
  onPlay: [
    discardFromHand({ min: 2, max: 2 }, "Ultra Ball: discard 2 cards"),
    searchToHand(ANY_POKEMON, { min: 0, max: 1 }, "Ultra Ball: choose a Pokémon for your hand"),
    reshuffle(),
  ],
});

const arven: CardImpl = {
  onPlay: (ctx: EffectContext): EffectResult => {
    const b = board(ctx.state, ctx.player);
    if (ctx.step === 0) {
      return {
        choice: {
          prompt: "Arven: choose an Item",
          zone: "deck",
          candidates: deckUidsWhere(b, isItemDef),
          displayCandidates: allDeckUids(b),
          min: 0,
          max: 1,
        },
      };
    }
    if (ctx.step === 1) {
      if (ctx.selection[0]) deckToHand(b, ctx.selection[0]);
      const tools = deckUidsWhere(b, isToolDef);
      return {
        choice: {
          prompt: "Arven: choose a Pokémon Tool",
          zone: "deck",
          candidates: tools,
          displayCandidates: allDeckUids(b),
          min: 0,
          max: 1,
        },
      };
    }
    if (ctx.selection[0]) deckToHand(b, ctx.selection[0]);
    shuffleDeck(ctx.state, ctx.player, ctx.rng);
    return DONE;
  },
};

/**
 * Rare Candy — evolve a Basic directly into its Stage 2, skipping Stage 1, then
 * trigger the Stage 2's onEvolve Ability (e.g. Charizard ex's Infernal Reign).
 */
const rareCandy: CardImpl = {
  canPlay: (state, player) => !state.isFirstTurn && rareCandyTargets(state, player).length > 0,
  onPlay: (ctx: EffectContext): EffectResult => {
    const b = board(ctx.state, ctx.player);
    const stage1Defs = allDefsInGame(ctx.state).filter(
      (d) => isPokemonDef(d) && d.stage === "Stage 1",
    ) as PokemonCardDef[];
    const matchingStage2 = (basicName: string) =>
      b.hand
        .filter(
          (c) =>
            isPokemonDef(c.def) &&
            (c.def as PokemonCardDef).stage === "Stage 2" &&
            stage1Defs.some(
              (x) => x.name === (c.def as PokemonCardDef).evolvesFrom && x.evolvesFrom === basicName,
            ),
        )
        .map((c) => c.uid);

    if (ctx.step === 0) {
      const candidates = rareCandyTargets(ctx.state, ctx.player);
      if (candidates.length === 0) return DONE;
      return {
        choice: { prompt: "Rare Candy: choose a Basic to evolve", zone: "in-play", candidates, min: 1, max: 1 },
      };
    }
    if (ctx.step === 1) {
      const basicUid = ctx.selection[0];
      const target = findInPlay(b, basicUid);
      if (!target) return DONE;
      return {
        choice: {
          prompt: "Rare Candy: choose the Stage 2 to evolve into",
          zone: "hand",
          candidates: matchingStage2(pokemonDef(target).name),
          min: 1,
          max: 1,
          payload: { basicUid },
        },
      };
    }
    const basicUid = ctx.payload.basicUid as string;
    const target = findInPlay(b, basicUid);
    const idx = b.hand.findIndex((c) => c.uid === ctx.selection[0]);
    if (target && idx !== -1) {
      const card = b.hand.splice(idx, 1)[0];
      target.stack.push(card);
      target.evolvedThisTurn = true;
      clearConditions(target);
      ctx.state.log.push({
        turn: ctx.state.turn,
        player: ctx.player,
        message: `Rare Candy evolved into ${card.def.name}.`,
      });
      // Trigger the evolved Pokémon's onEvolve Ability.
      ctx.state.effectQueue.push({
        trigger: "evolve",
        sourceUid: target.uid,
        defId: card.def.id,
        player: ctx.player,
      });
    }
    return DONE;
  },
};

/**
 * Electric Generator — look at the top 5 cards; choose up to 2 Basic Lightning
 * Energy found there, then drag them onto your Benched Lightning Pokémon in any
 * way you like. The rest are shuffled back when the placement is confirmed.
 */
const electricGenerator: CardImpl = {
  canPlay: (state, player) =>
    board(state, player).bench.some((p) => pokemonDef(p).types.includes("Lightning")),
  onPlay: (ctx: EffectContext): EffectResult => {
    const b = board(ctx.state, ctx.player);
    if (ctx.step === 0) {
      const top5 = b.deck.slice(0, 5).map((c) => c.uid);
      const candidates = deckUidsWhere(b, basicEnergyOfType("Lightning")).filter((u) =>
        top5.includes(u),
      );
      return {
        choice: {
          prompt: "Electric Generator: choose up to 2 Basic Lightning Energy from the top 5",
          zone: "deck",
          candidates,
          displayCandidates: top5,
          min: 0,
          max: 2,
        },
      };
    }
    const benched = b.bench
      .filter((p) => pokemonDef(p).types.includes("Lightning"))
      .map((p) => p.uid);
    if (ctx.selection.length === 0 || benched.length === 0) {
      shuffleDeck(ctx.state, ctx.player, ctx.rng);
      return DONE;
    }
    // Hand off to drag-to-place; the action shuffles the deck afterwards.
    ctx.state.pendingEnergyPlacement = {
      player: ctx.player,
      energyUids: ctx.selection,
      targetUids: benched,
    };
    return DONE;
  },
};

// ---------------------------------------------------------------------------
// Pokémon: abilities & attacks
// ---------------------------------------------------------------------------

// Declarative (IR). Ability "Squawk and Seize": (first turn only, once) discard
// your hand and draw 6. Attack "Motivate": attach up to 2 Basic Energy from the
// discard to 1 Benched Pokémon — stopping early if there's no Bench/no Energy.
const squawkabillyEx = card({
  canUseAbility: abilityGate({ oncePerTurn: "Squawk and Seize", firstTurnOnly: true }),
  ability: [discardHand(), draw(6)],
  attacks: {
    Motivate: {
      effect: [
        stopUnlessBench(),
        chooseFromDiscard(
          BASIC_ENERGY,
          { min: 0, max: 2 },
          "energies",
          "Motivate: choose up to 2 Basic Energy from your discard",
        ),
        stopUnlessChosen("energies"),
        chooseBench("target", "Motivate: choose a Benched Pokémon to attach to"),
        attachStored("energies", "target"),
      ],
    },
  },
});

/** Miraidon ex — Tandem Unit (search 2 Basic Lightning to Bench) + Photon Blaster. */
const miraidonEx: CardImpl = {
  ability: (ctx: EffectContext): EffectResult => {
    const b = board(ctx.state, ctx.player);
    if (ctx.step === 0) {
      const candidates = deckUidsWhere(
        b,
        (d) => isBasic(d) && (d as PokemonCardDef).types.includes("Lightning"),
      );
      const room = 5 - b.bench.length;
      return {
        choice: {
          prompt: "Tandem Unit: choose up to 2 Basic Lightning Pokémon for your Bench",
          zone: "deck",
          candidates,
          displayCandidates: allDeckUids(b),
          min: 0,
          max: Math.max(0, Math.min(2, room)),
        },
      };
    }
    for (const uid of ctx.selection) deckToBench(b, uid);
    shuffleDeck(ctx.state, ctx.player, ctx.rng);
    return DONE;
  },
  attacks: {
    "Photon Blaster": {
      damage: ({ state, player, attackerUid }) => {
        const p = findInPlay(board(state, player), attackerUid);
        if (p) p.cannotAttackUntilTurnAfter = state.turn;
        return 220;
      },
    },
  },
};

// ---------------------------------------------------------------------------
// Pokémon attack effects (self-damage, coin flips, switching, accel)
// ---------------------------------------------------------------------------

/** Charmander / Charmeleon — Heat Tackle: also does damage to itself. */
const charmander: CardImpl = {
  attacks: {
    "Heat Tackle": {
      damage: ({ state, player, attackerUid }) => {
        const p = findInPlay(board(state, player), attackerUid);
        if (p) p.damage += 10;
        return 30;
      },
    },
  },
};

const charmeleon: CardImpl = {
  attacks: {
    "Heat Tackle": {
      damage: ({ state, player, attackerUid }) => {
        const p = findInPlay(board(state, player), attackerUid);
        if (p) p.damage += 20;
        return 70;
      },
    },
  },
};

/** Magneton — Explosion: 90 damage, also 90 to itself. */
const magneton: CardImpl = {
  attacks: {
    Explosion: {
      damage: ({ state, player, attackerUid }) => {
        const p = findInPlay(board(state, player), attackerUid);
        if (p) p.damage += 90;
        return 90;
      },
    },
  },
};

/** Magnemite — Magnetic Switch: switch this Pokémon with a chosen Benched one. */
const magnemite: CardImpl = {
  attacks: {
    "Magnetic Switch": {
      effect: (ctx: EffectContext): EffectResult => {
        const b = board(ctx.state, ctx.player);
        if (ctx.step === 0) {
          const candidates = b.bench.map((p) => p.uid);
          if (candidates.length === 0 || !b.active) return DONE;
          return {
            choice: {
              prompt: "Magnetic Switch: choose a Benched Pokémon to switch in",
              zone: "in-play",
              candidates,
              min: 1,
              max: 1,
            },
          };
        }
        const idx = b.bench.findIndex((p) => p.uid === ctx.selection[0]);
        if (idx !== -1 && b.active) {
          const incoming = b.bench.splice(idx, 1)[0];
          clearConditions(b.active);
          b.bench.push(b.active);
          b.active = incoming;
          ctx.state.log.push({
            turn: ctx.state.turn,
            player: ctx.player,
            message: `Switched to ${pokemonDef(incoming).name}.`,
          });
        }
        return DONE;
      },
    },
  },
};

/** Pikachu ex — Dynamic Bolt: 220, flip a coin; tails discards all its Energy. */
const pikachuEx: CardImpl = {
  attacks: {
    "Dynamic Bolt": {
      damage: ({ state, player, attackerUid, rng }) => {
        if (flipCoin(rng) === "tails") {
          const b = board(state, player);
          const p = findInPlay(b, attackerUid);
          if (p && p.attachedEnergy.length > 0) {
            b.discard.push(...p.attachedEnergy);
            p.attachedEnergy = [];
            state.log.push({
              turn: state.turn,
              player,
              message: `${pokemonDef(p).name}'s Energy was discarded (tails).`,
            });
          }
        }
        return 220;
      },
    },
  },
};

/** Pidgeot ex — Quick Search: once per turn, search your deck for any 1 card. */
const pidgeotEx: CardImpl = {
  canUseAbility: (state, uid, player) => {
    const p = findInPlay(board(state, player), uid);
    return !!p && !p.abilitiesUsedThisTurn.includes("Quick Search");
  },
  ability: (ctx: EffectContext): EffectResult => {
    const b = board(ctx.state, ctx.player);
    if (ctx.step === 0) {
      const all = allDeckUids(b);
      return {
        choice: {
          prompt: "Quick Search: choose any card from your deck",
          zone: "deck",
          candidates: all,
          displayCandidates: all,
          min: 0,
          max: 1,
        },
      };
    }
    if (ctx.selection[0]) deckToHand(b, ctx.selection[0]);
    shuffleDeck(ctx.state, ctx.player, ctx.rng);
    return DONE;
  },
};

/**
 * Charizard ex — Infernal Reign: on evolving into it you MAY search up to 3
 * Basic Fire Energy and attach them to your Pokémon (decline with "Take none").
 * Burning Darkness: 180 + 30 per Prize the opponent has taken.
 */
// Burning Darkness is declarative (scaling damage); Infernal Reign stays an
// imperative escape hatch because it uses the drag-to-place energy mechanism,
// which the IR doesn't model yet.
const charizardEx = card({
  onEvolve: (ctx: EffectContext): EffectResult => {
    const b = board(ctx.state, ctx.player);
    if (ctx.step === 0) {
      const candidates = deckUidsWhere(b, basicEnergyOfType("Fire"));
      if (candidates.length === 0) return DONE;
      return {
        choice: {
          prompt: "Infernal Reign (optional): choose up to 3 Basic Fire Energy — or Take none",
          zone: "deck",
          candidates,
          displayCandidates: allDeckUids(b),
          min: 0,
          max: 3,
        },
      };
    }
    if (ctx.selection.length === 0) {
      shuffleDeck(ctx.state, ctx.player, ctx.rng);
      return DONE;
    }
    // Drag the chosen Energy onto any of your Pokémon; the action shuffles after.
    ctx.state.pendingEnergyPlacement = {
      player: ctx.player,
      energyUids: ctx.selection,
      targetUids: inPlayUids(b),
    };
    return DONE;
  },
  attacks: {
    // 180 + 30 per Prize the opponent has already taken.
    "Burning Darkness": {
      damage: { base: 180, plus: { per: "opponentPrizesTaken", times: 30 } },
    },
  },
});

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const CARD_IMPL: Record<string, CardImpl> = {
  "sv4pt5-87": professorsResearch,
  "sv4pt5-88": professorsResearch,
  "sv2-185": iono,
  "sv1-181": nestBall,
  "sv1-255": nestBall,
  "sv4pt5-84": nestBall,
  "sv5-144": buddyBuddyPoffin,
  "sv6-223": buddyBuddyPoffin,
  "sv1-196": ultraBall,
  "sv4pt5-91": ultraBall,
  "sv1-166": arven,
  "sv1-191": rareCandy,
  "sv1-256": rareCandy,
  "sv4pt5-89": rareCandy,
  "sv1-170": electricGenerator,
  "sv4pt5-79": electricGenerator,
  "sv2-169": squawkabillyEx,
  "sv2-247": squawkabillyEx,
  "sv2-264": squawkabillyEx,
  "sv4pt5-75": squawkabillyEx,
  "sv1-81": miraidonEx,
  "sv1-227": miraidonEx,
  "sv1-244": miraidonEx,
  "sv1-253": miraidonEx,
  "sv3-79": miraidonEx,
  "sv3-164": pidgeotEx,
  "sv3-217": pidgeotEx,
  "sv3-225": pidgeotEx,
  "sv3-125": charizardEx,
  "sv3-215": charizardEx,
  "sv3-228": charizardEx,
  "sv3-223": charizardEx,
  // Attack effects (self-damage, coin flips, switching)
  "sv3-26": charmander,
  "sv3-27": charmeleon,
  "sv1-64": magneton,
  "sv1-63": magnemite,
  "sv2-63": pikachuEx,
};

export function cardImpl(defId: string): CardImpl | undefined {
  return CARD_IMPL[defId];
}
