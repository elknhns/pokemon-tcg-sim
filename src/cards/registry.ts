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
} from "@/engine/types";
import {
  type CardImpl,
  type EffectContext,
  type EffectResult,
  attachEnergyFromDeck,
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
} from "@/engine/effects";
import { pokemonDef } from "@/engine/helpers";
import { clearConditions } from "@/engine/rules/conditions";
import { shuffle } from "@/engine/rng";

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

function drawN(state: GameState, player: PlayerId, n: number): void {
  const b = board(state, player);
  for (let i = 0; i < n && b.deck.length > 0; i++) b.hand.push(b.deck.shift()!);
}

function discardWholeHand(state: GameState, player: PlayerId): void {
  const b = board(state, player);
  b.discard.push(...b.hand);
  b.hand = [];
}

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

const professorsResearch: CardImpl = {
  onPlay: ({ state, player }) => {
    discardWholeHand(state, player);
    drawN(state, player, 7);
    return DONE;
  },
};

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

const nestBall: CardImpl = {
  canPlay: (state, player) => board(state, player).bench.length < 5,
  onPlay: (ctx: EffectContext): EffectResult => {
    const b = board(ctx.state, ctx.player);
    if (ctx.step === 0) {
      const candidates = deckUidsWhere(b, isBasic);
      return {
        choice: {
          prompt: "Nest Ball: choose a Basic Pokémon for your Bench",
          zone: "deck",
          candidates,
          displayCandidates: allDeckUids(b),
          min: 0,
          max: 1,
        },
      };
    }
    if (ctx.selection[0]) deckToBench(b, ctx.selection[0]);
    shuffleDeck(ctx.state, ctx.player, ctx.rng);
    return DONE;
  },
};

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

const ultraBall: CardImpl = {
  // Needs 2 other cards in hand to discard (the Ultra Ball itself is the 3rd).
  canPlay: (state, player) => board(state, player).hand.length >= 3,
  onPlay: (ctx: EffectContext): EffectResult => {
    const b = board(ctx.state, ctx.player);
    if (ctx.step === 0) {
      return {
        choice: {
          prompt: "Ultra Ball: discard 2 cards",
          zone: "hand",
          candidates: b.hand.map((c) => c.uid),
          min: 2,
          max: 2,
        },
      };
    }
    if (ctx.step === 1) {
      for (const uid of ctx.selection) {
        const i = b.hand.findIndex((c) => c.uid === uid);
        if (i !== -1) b.discard.push(b.hand.splice(i, 1)[0]);
      }
      return {
        choice: {
          prompt: "Ultra Ball: choose a Pokémon for your hand",
          zone: "deck",
          candidates: deckUidsWhere(b, isPokemonDef),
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
 * Electric Generator — look at the top 5 cards; attach up to 2 Basic Lightning
 * Energy found there to your Benched Lightning Pokémon, one at a time (you
 * choose each target). Shuffle the rest back.
 */
const electricGenerator: CardImpl = {
  canPlay: (state, player) =>
    board(state, player).bench.some((p) => pokemonDef(p).types.includes("Lightning")),
  onPlay: (ctx: EffectContext): EffectResult => {
    const b = board(ctx.state, ctx.player);
    const benchedLightning = () =>
      b.bench.filter((p) => pokemonDef(p).types.includes("Lightning")).map((p) => p.uid);

    if (!ctx.payload.phase) {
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
          payload: { phase: "pick" },
        },
      };
    }
    if (ctx.payload.phase === "pick") {
      const energies = ctx.selection;
      if (energies.length === 0 || benchedLightning().length === 0) {
        shuffleDeck(ctx.state, ctx.player, ctx.rng);
        return DONE;
      }
      return attachTarget(energies, 0);
    }
    // phase "attach": attach payload.energies[idx] to the chosen target.
    const energies = ctx.payload.energies as string[];
    const idx = ctx.payload.idx as number;
    attachEnergyFromDeck(b, energies[idx], ctx.selection[0]);
    const next = idx + 1;
    if (next >= energies.length) {
      shuffleDeck(ctx.state, ctx.player, ctx.rng);
      return DONE;
    }
    return attachTarget(energies, next);

    function attachTarget(energies: string[], idx: number): EffectResult {
      return {
        choice: {
          prompt: `Electric Generator: attach Energy ${idx + 1}/${energies.length} to a Benched Lightning Pokémon`,
          zone: "in-play",
          candidates: benchedLightning(),
          min: 1,
          max: 1,
          payload: { phase: "attach", energies, idx },
        },
      };
    }
  },
};

// ---------------------------------------------------------------------------
// Pokémon: abilities & attacks
// ---------------------------------------------------------------------------

const squawkabillyEx: CardImpl = {
  canUseAbility: (state, uid, player) => {
    const p = findInPlay(board(state, player), uid);
    if (!p || p.abilitiesUsedThisTurn.includes("Squawk and Seize")) return false;
    return state.activePlayer === player && state.turn <= 2; // your first turn
  },
  ability: ({ state, player }) => {
    discardWholeHand(state, player);
    drawN(state, player, 6);
    return DONE;
  },
};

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
    "Photon Blaster": ({ state, player, attackerUid }) => {
      const p = findInPlay(board(state, player), attackerUid);
      if (p) p.cannotAttackUntilTurnAfter = state.turn;
      return 220;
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
const charizardEx: CardImpl = {
  onEvolve: (ctx: EffectContext): EffectResult => {
    const b = board(ctx.state, ctx.player);
    if (!ctx.payload.phase) {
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
          payload: { phase: "pick-energy" },
        },
      };
    }
    if (ctx.payload.phase === "pick-energy") {
      const energies = ctx.selection;
      if (energies.length === 0) {
        shuffleDeck(ctx.state, ctx.player, ctx.rng);
        return DONE;
      }
      return attachTarget(energies, 0);
    }
    const energies = ctx.payload.energies as string[];
    const idx = ctx.payload.idx as number;
    attachEnergyFromDeck(b, energies[idx], ctx.selection[0]);
    const next = idx + 1;
    if (next >= energies.length) {
      shuffleDeck(ctx.state, ctx.player, ctx.rng);
      return DONE;
    }
    return attachTarget(energies, next);

    function attachTarget(energies: string[], idx: number): EffectResult {
      return {
        choice: {
          prompt: `Infernal Reign: attach Fire Energy ${idx + 1}/${energies.length} to one of your Pokémon`,
          zone: "in-play",
          candidates: inPlayUids(b),
          min: 1,
          max: 1,
          payload: { phase: "attach", energies, idx },
        },
      };
    }
  },
  attacks: {
    "Burning Darkness": ({ state, player }) => {
      const opp = state.players[player === 0 ? 1 : 0];
      return 180 + 30 * opp.prizesTaken;
    },
  },
};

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
};

export function cardImpl(defId: string): CardImpl | undefined {
  return CARD_IMPL[defId];
}
