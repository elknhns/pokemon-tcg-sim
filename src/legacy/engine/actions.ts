/**
 * Game state transitions.
 *
 * Convention: every exported action takes a GameState and returns a *new*
 * GameState (clone-then-mutate). Pure rule checks live in `rules/`; this module
 * orchestrates them into legal state changes. Illegal actions throw — callers
 * (the XState machine / UI) should gate them with the matching `can*` guard.
 *
 * v1 simplification: knock-out promotion auto-selects the first Benched Pokémon
 * (`autoPromoteAll`). `promoteActive` is exported for future interactive choice.
 */

import {
  MAX_BENCH,
  type CardInstance,
  type GameState,
  type InPlayPokemon,
  type PlayerBoard,
  type PlayerId,
  type PokemonCardDef,
} from "./types";
import { createRng, flipCoin, type Rng } from "./rng";
import {
  activeBoard,
  isKnockedOut,
  opponentOf,
  pokemonDef,
  prizeValue,
} from "./helpers";
import { pokemonCanPayCost } from "./rules/energy";
import { canEvolve } from "./rules/evolution";
import { canRetreat } from "./rules/retreat";
import {
  applyCondition,
  canAttackThroughConditions,
  clearConditions,
  hasCondition,
  runCheckup,
} from "./rules/conditions";
import { damageAgainst, parseDamage } from "./rules/attack";
import { evaluateWin, prizesWinner } from "./rules/win";
import { attackBaseDamage, beginEffects, hasAttackEffect, resolvePending } from "./effectRunner";
import { shuffleDeck } from "./effects";
import { cardImpl } from "@/legacy/cards/registry";

const clone = (s: GameState): GameState => structuredClone(s);

function log(state: GameState, player: PlayerId, message: string): void {
  state.log.push({ turn: state.turn, player, message });
}

function inPlayFromCard(card: CardInstance): InPlayPokemon {
  return {
    uid: card.uid,
    stack: [card],
    attachedEnergy: [],
    attachedTools: [],
    damage: 0,
    conditions: [],
    evolvedThisTurn: false,
    playedThisTurn: true,
    abilitiesUsedThisTurn: [],
    cannotAttackUntilTurnAfter: null,
  };
}

function takeFromHand(board: PlayerBoard, uid: string): CardInstance {
  const idx = board.hand.findIndex((c) => c.uid === uid);
  if (idx === -1) throw new Error(`Card ${uid} not in hand`);
  return board.hand.splice(idx, 1)[0];
}

function findInPlay(board: PlayerBoard, uid: string): InPlayPokemon | null {
  if (board.active?.uid === uid) return board.active;
  return board.bench.find((p) => p.uid === uid) ?? null;
}

// ---------------------------------------------------------------------------
// Turn lifecycle
// ---------------------------------------------------------------------------

/** Begin the active player's turn: reset per-turn flags and draw one card. */
export function startTurn(state: GameState): GameState {
  const next = clone(state);
  beginTurn(next);
  return next;
}

/** Play a Basic Pokémon from hand onto the Bench. */
export function playBasicToBench(state: GameState, uid: string): GameState {
  if (state.pendingChoice) throw new Error("Resolve the pending choice first");
  const next = clone(state);
  const board = activeBoard(next);
  if (board.bench.length >= MAX_BENCH) {
    throw new Error(`Bench is full (max ${MAX_BENCH})`);
  }
  const card = board.hand.find((c) => c.uid === uid);
  if (
    !card ||
    card.def.supertype !== "Pokémon" ||
    (card.def as PokemonCardDef).stage !== "Basic"
  ) {
    throw new Error("Card is not a Basic Pokémon in hand");
  }
  takeFromHand(board, uid);
  board.bench.push(inPlayFromCard(card));
  log(next, board.id, `Played ${card.def.name} to the Bench.`);
  return next;
}

/** Attach one Energy from hand to a Pokémon (once per turn). */
export function attachEnergy(
  state: GameState,
  energyUid: string,
  targetUid: string,
): GameState {
  if (state.pendingChoice) throw new Error("Resolve the pending choice first");
  const next = clone(state);
  const board = activeBoard(next);
  if (board.energyAttachedThisTurn) {
    throw new Error("Already attached an Energy this turn");
  }
  const energy = board.hand.find((c) => c.uid === energyUid);
  if (!energy || energy.def.supertype !== "Energy") {
    throw new Error("Card is not an Energy in hand");
  }
  const target = findInPlay(board, targetUid);
  if (!target) throw new Error("Target Pokémon not in play");
  takeFromHand(board, energyUid);
  target.attachedEnergy.push(energy);
  board.energyAttachedThisTurn = true;
  log(next, board.id, `Attached ${energy.def.name} to ${pokemonDef(target).name}.`);
  return next;
}

/** Evolve a Pokémon in play with an evolution card from hand. */
export function evolve(
  state: GameState,
  evolutionUid: string,
  targetUid: string,
): GameState {
  if (state.pendingChoice) throw new Error("Resolve the pending choice first");
  const next = clone(state);
  const board = activeBoard(next);
  const evolutionCard = board.hand.find((c) => c.uid === evolutionUid);
  if (!evolutionCard) throw new Error("Evolution card not in hand");
  const target = findInPlay(board, targetUid);
  if (!target) throw new Error("Target Pokémon not in play");

  const check = canEvolve(target, evolutionCard);
  if (!check.ok) throw new Error(check.reason);

  takeFromHand(board, evolutionUid);
  const fromName = pokemonDef(target).name;
  const evolvedId = evolutionCard.def.id;
  target.stack.push(evolutionCard);
  target.evolvedThisTurn = true;
  clearConditions(target); // evolving heals Special Conditions
  log(next, board.id, `Evolved ${fromName} into ${evolutionCard.def.name}.`);
  // Fire any "when you evolve into this" Ability (e.g. Charizard ex Infernal Reign).
  return runCardEffect(next, "evolve", target.uid, evolvedId, board.id);
}

/** Play a Supporter (once per turn), then resolve its effect from the registry. */
export function playSupporter(state: GameState, uid: string): GameState {
  if (state.pendingChoice) throw new Error("Resolve the pending choice first");
  const next = clone(state);
  const board = activeBoard(next);
  if (next.isFirstTurn) {
    throw new Error("The player going first cannot play a Supporter on the first turn");
  }
  if (board.supporterPlayedThisTurn) {
    throw new Error("Already played a Supporter this turn");
  }
  const card = board.hand.find((c) => c.uid === uid);
  if (!card) throw new Error("Card not in hand");
  const impl = cardImpl(card.def.id);
  if (impl?.canPlay && !impl.canPlay(next, board.id)) {
    throw new Error("This card can't be played right now");
  }
  takeFromHand(board, uid);
  board.supporterPlayedThisTurn = true;
  board.discard.push(card);
  log(next, board.id, `Played Supporter ${card.def.name}.`);
  return runCardEffect(next, "play", card.uid, card.def.id, board.id);
}

/** Play an Item (unlimited per turn), then resolve its effect from the registry. */
export function playItem(state: GameState, uid: string): GameState {
  if (state.pendingChoice) throw new Error("Resolve the pending choice first");
  const next = clone(state);
  const board = activeBoard(next);
  const card = board.hand.find((c) => c.uid === uid);
  if (!card) throw new Error("Card not in hand");
  const impl = cardImpl(card.def.id);
  if (impl?.canPlay && !impl.canPlay(next, board.id)) {
    throw new Error("This card can't be played right now");
  }
  takeFromHand(board, uid);
  board.discard.push(card);
  log(next, board.id, `Played Item ${card.def.name}.`);
  return runCardEffect(next, "play", card.uid, card.def.id, board.id);
}

/** Run a card effect step (mutating a cloned state) and persist the rng seed. */
function runCardEffect(
  next: GameState,
  trigger: "play" | "ability" | "evolve",
  sourceUid: string,
  defId: string,
  player: PlayerId,
): GameState {
  const rng = createRng(next.rngSeed);
  beginEffects(next, [{ trigger, sourceUid, defId, player }], rng);
  next.rngSeed = rng.seed;
  return next;
}

/** Activate a Pokémon's Ability (e.g. Squawkabilly ex's Squawk and Seize). */
export function useAbility(
  state: GameState,
  pokemonUid: string,
  abilityName: string,
): GameState {
  if (state.pendingChoice) throw new Error("Resolve the pending choice first");
  const next = clone(state);
  const board = activeBoard(next);
  const pokemon = findInPlay(board, pokemonUid);
  if (!pokemon) throw new Error("Pokémon not in play");
  const impl = cardImpl(pokemonDef(pokemon).id);
  if (!impl?.ability) throw new Error("This Pokémon has no usable Ability");
  if (pokemon.abilitiesUsedThisTurn.includes(abilityName)) {
    throw new Error("Ability already used this turn");
  }
  if (impl.canUseAbility && !impl.canUseAbility(next, pokemonUid, board.id)) {
    throw new Error("Ability cannot be used right now");
  }
  pokemon.abilitiesUsedThisTurn.push(abilityName);
  log(next, board.id, `${pokemonDef(pokemon).name} used ${abilityName}.`);
  return runCardEffect(next, "ability", pokemonUid, pokemonDef(pokemon).id, board.id);
}

/** Resolve the current pending choice with the player's selected uids. */
export function resolveChoice(state: GameState, selection: string[]): GameState {
  const pending = state.pendingChoice;
  if (!pending) throw new Error("No pending choice");
  const valid = selection.every((u) => pending.candidates.includes(u));
  if (!valid) throw new Error("Selection includes an invalid card");
  if (selection.length < pending.min || selection.length > pending.max) {
    throw new Error(`Choose between ${pending.min} and ${pending.max} cards`);
  }
  const next = clone(state);
  const rng = createRng(next.rngSeed);
  resolvePending(next, selection, rng);
  // Resume the turn pipeline (no-op unless the turn is ending, e.g. an
  // attack-triggered effect just finished).
  continueTurnResolution(next, rng);
  next.rngSeed = rng.seed;
  return next;
}

/** Manually retreat the Active Pokémon, switching with a Benched Pokémon. */
export function retreat(
  state: GameState,
  newActiveUid: string,
  energyToDiscard?: string[],
): GameState {
  if (state.pendingChoice) throw new Error("Resolve the pending choice first");
  const next = clone(state);
  const board = activeBoard(next);
  const check = canRetreat(board);
  if (!check.ok) throw new Error(check.reason);

  const active = board.active!;
  const cost = check.cost!;

  // Discard energy to pay the cost (caller-specified, else first N).
  const discardUids =
    energyToDiscard ?? active.attachedEnergy.slice(0, cost).map((e) => e.uid);
  if (discardUids.length < cost) throw new Error("Not enough energy specified");
  for (const uid of discardUids.slice(0, cost)) {
    const i = active.attachedEnergy.findIndex((e) => e.uid === uid);
    if (i === -1) throw new Error(`Energy ${uid} not attached`);
    board.discard.push(active.attachedEnergy.splice(i, 1)[0]);
  }

  const benchIdx = board.bench.findIndex((p) => p.uid === newActiveUid);
  if (benchIdx === -1) throw new Error("Chosen Pokémon not on the Bench");

  clearConditions(active); // moving to the Bench removes Special Conditions
  const newActive = board.bench.splice(benchIdx, 1)[0];
  board.bench.push(active);
  board.active = newActive;
  board.retreatedThisTurn = true;
  log(next, board.id, `Retreated to ${pokemonDef(newActive).name}.`);
  return next;
}

// ---------------------------------------------------------------------------
// Attacking
// ---------------------------------------------------------------------------

/**
 * Declare an attack with the Active Pokémon. Resolves printed damage (with the
 * card's custom formula if any) and Weakness/Resistance, handles Confusion,
 * then runs the turn-end resolution pipeline (knock-outs → prize picks →
 * checkup → pass turn). Attacking always ends the turn.
 */
export function attack(state: GameState, attackIndex: number): GameState {
  if (state.pendingChoice) throw new Error("Resolve the pending choice first");
  if (state.pendingPrizes.length) throw new Error("Resolve prizes first");
  const next = clone(state);
  const board = activeBoard(next);
  const oppBoard = next.players[opponentOf(board.id)];
  const attacker = board.active;
  if (!attacker) throw new Error("No Active Pokémon to attack with");

  if (next.isFirstTurn) {
    throw new Error("The player going first cannot attack on the first turn");
  }
  if (!canAttackThroughConditions(attacker)) {
    throw new Error("Active Pokémon cannot attack (Asleep or Paralyzed)");
  }
  if (attacker.cannotAttackUntilTurnAfter !== null) {
    throw new Error("This Pokémon can't attack this turn");
  }

  const def = pokemonDef(attacker);
  const atk = def.attacks[attackIndex];
  if (!atk) throw new Error(`No attack at index ${attackIndex}`);
  if (!pokemonCanPayCost(attacker, atk.cost)) {
    throw new Error(`Not enough Energy for ${atk.name}`);
  }

  const rng = createRng(next.rngSeed);
  let confusedFail = false;
  if (hasCondition(attacker, "Confused") && flipCoin(rng) === "tails") {
    attacker.damage += 30;
    confusedFail = true;
    log(next, board.id, `${def.name} is Confused — attack failed (30 to self).`);
  }

  if (!confusedFail) {
    // The custom AttackFn may also apply side effects (e.g. Photon Blaster).
    const custom = attackBaseDamage(next, def.id, atk.name, attacker.uid, board.id, rng);
    const baseDamage = custom ?? parseDamage(atk.damage).base;
    const target = oppBoard.active;
    if (target) {
      const result = damageAgainst(attacker, target, baseDamage);
      target.damage += result.final;
      log(
        next,
        board.id,
        `${def.name} used ${atk.name}${result.final > 0 ? ` for ${result.final}` : ""}${
          result.weaknessApplied ? " (Weakness)" : ""
        }${result.resistanceApplied ? " (Resistance)" : ""}.`,
      );
    } else {
      log(next, board.id, `${def.name} used ${atk.name}.`);
    }
  }

  next.turnEnding = true;
  // Follow-up attack effects that may need input (e.g. Magnemite's switch).
  if (!confusedFail && hasAttackEffect(def.id, atk.name)) {
    beginEffects(
      next,
      [{ trigger: "attack", attackName: atk.name, sourceUid: attacker.uid, defId: def.id, player: board.id }],
      rng,
    );
  }
  continueTurnResolution(next, rng);
  next.rngSeed = rng.seed;
  return next;
}

// ---------------------------------------------------------------------------
// Knock-outs, prizes, promotion, turn-end pipeline
// ---------------------------------------------------------------------------

function addPrizeAward(state: GameState, player: PlayerId, count: number): void {
  const existing = state.pendingPrizes.find((p) => p.player === player);
  if (existing) existing.count += count;
  else state.pendingPrizes.push({ player, count });
}

/** Discard knocked-out Pokémon and record prize awards (not yet taken). */
function collectKnockouts(state: GameState): void {
  for (const board of state.players) {
    const takerId = opponentOf(board.id);
    const knockOut = (p: InPlayPokemon) => {
      board.discard.push(...p.stack, ...p.attachedEnergy, ...p.attachedTools);
      log(state, board.id, `${pokemonDef(p).name} was Knocked Out.`);
      addPrizeAward(state, takerId, prizeValue(p));
    };
    if (board.active && isKnockedOut(board.active)) {
      knockOut(board.active);
      board.active = null;
    }
    const surviving: InPlayPokemon[] = [];
    for (const p of board.bench) {
      if (isKnockedOut(p)) knockOut(p);
      else surviving.push(p);
    }
    board.bench = surviving;
  }
  // Resolve the active player's prizes first.
  state.pendingPrizes.sort((a, b) => (a.player === state.activePlayer ? -1 : 1));
}

/** Player interactively promotes a Benched Pokémon to their empty Active slot. */
export function promoteActive(
  state: GameState,
  player: PlayerId,
  benchUid: string,
): GameState {
  if (!state.pendingPromotions.includes(player)) {
    throw new Error("No promotion required for this player");
  }
  const next = clone(state);
  const board = next.players[player];
  const idx = board.bench.findIndex((p) => p.uid === benchUid);
  if (idx === -1) throw new Error("Chosen Pokémon not on the Bench");
  board.active = board.bench.splice(idx, 1)[0];
  next.pendingPromotions = next.pendingPromotions.filter((p) => p !== player);
  log(next, player, `Promoted ${pokemonDef(board.active).name} to Active.`);
  const rng = createRng(next.rngSeed);
  continueTurnResolution(next, rng);
  next.rngSeed = rng.seed;
  return next;
}

/** Flag any player whose Active is empty but who has a Bench to promote from. */
function setPromotions(state: GameState): void {
  for (const board of state.players) {
    const needs = !board.active && board.bench.length > 0;
    const queued = state.pendingPromotions.includes(board.id);
    if (needs && !queued) state.pendingPromotions.push(board.id);
    else if (!needs && queued) {
      state.pendingPromotions = state.pendingPromotions.filter((p) => p !== board.id);
    }
  }
  // The active player chooses first.
  state.pendingPromotions.sort((a) => (a === state.activePlayer ? -1 : 1));
}

function endGame(state: GameState, winner: PlayerId | null, reason: GameState["winReason"]): void {
  state.phase = "game-over";
  state.winner = winner;
  state.winReason = reason;
  state.pendingPrizes = [];
  state.pendingPromotions = [];
  state.turnEnding = false;
  log(
    state,
    winner ?? 0,
    winner === null ? "Game ends in a draw." : `Player ${winner} wins (${reason}).`,
  );
}

/**
 * Drive turn resolution to the next pause point or to the next turn. Pauses for
 * any input it needs: a card effect (pendingChoice), a prize pick
 * (pendingPrizes), an energy placement, or a Bench promotion.
 */
function continueTurnResolution(state: GameState, rng: Rng): void {
  if (state.phase === "game-over") return;

  collectKnockouts(state); // discard newly KO'd, queue prize awards

  const pw = prizesWinner(state);
  if (pw !== null) return endGame(state, pw, "prizes");

  if (state.pendingChoice) return; // a card effect needs input
  if (state.pendingEnergyPlacement) return; // energy to place by dragging
  if (state.pendingPrizes.length > 0) return; // a prize pick is owed

  setPromotions(state);
  if (state.pendingPromotions.length > 0) return; // choose a Pokémon to promote

  const outcome = evaluateWin(state);
  if (outcome) return endGame(state, outcome.winner, outcome.reason);

  if (!state.turnEnding) return;

  if (!state.postCheckup) {
    state.postCheckup = true;
    runCheckup(state, rng, state.activePlayer);
    return continueTurnResolution(state, rng);
  }

  finishAdvance(state, rng);
}

/** Reset the ending player's flags, pass the turn, and draw for the new turn. */
function finishAdvance(state: GameState, rng: Rng): void {
  const ending = state.activePlayer;
  for (const p of [state.players[ending].active, ...state.players[ending].bench]) {
    if (!p) continue;
    p.playedThisTurn = false;
    p.evolvedThisTurn = false;
    p.abilitiesUsedThisTurn = [];
    // Clear an expired "can't attack next turn" restriction.
    if (p.cannotAttackUntilTurnAfter !== null && p.cannotAttackUntilTurnAfter < state.turn) {
      p.cannotAttackUntilTurnAfter = null;
    }
  }
  state.activePlayer = opponentOf(ending);
  state.turn += 1;
  state.isFirstTurn = false;
  state.turnEnding = false;
  state.postCheckup = false;
  beginTurn(state);
  void rng;
}

/** Begin the active player's turn in place: reset flags and draw a card. */
function beginTurn(state: GameState): void {
  const board = state.players[state.activePlayer];
  board.energyAttachedThisTurn = false;
  board.supporterPlayedThisTurn = false;
  board.retreatedThisTurn = false;
  if (board.deck.length === 0) {
    state.phase = "game-over";
    state.winner = opponentOf(board.id);
    state.winReason = "deck-out";
    log(state, board.id, "Decked out — cannot draw.");
    return;
  }
  board.hand.push(board.deck.shift()!);
  log(state, board.id, `${board.name} drew for turn.`);
  state.phase = "main";
}

/** Take the chosen face-down Prize cards (revealing them) for the owed pick. */
export function takePrizes(state: GameState, prizeUids: string[]): GameState {
  const req = state.pendingPrizes[0];
  if (!req) throw new Error("No prizes to take");
  const next = clone(state);
  const board = next.players[req.player];
  const needed = Math.min(req.count, board.prizes.length);
  if (prizeUids.length !== needed) throw new Error(`Pick exactly ${needed} Prize card(s)`);
  for (const uid of prizeUids) {
    const i = board.prizes.findIndex((c) => c.uid === uid);
    if (i === -1) throw new Error("Invalid prize selection");
    const card = board.prizes.splice(i, 1)[0];
    board.hand.push(card);
    board.prizesTaken += 1;
    log(next, req.player, `${board.name} took a Prize: ${card.def.name}.`);
  }
  next.pendingPrizes.shift();
  const rng = createRng(next.rngSeed);
  continueTurnResolution(next, rng);
  next.rngSeed = rng.seed;
  return next;
}

/**
 * Place the energy chosen by an "attach in any way" effect (Infernal Reign,
 * Electric Generator). `assignments` maps each chosen Energy uid to the target
 * Pokémon the player dragged it onto. Moves them from the deck, then shuffles.
 */
export function placeEnergy(
  state: GameState,
  assignments: { energyUid: string; targetUid: string }[],
): GameState {
  const pep = state.pendingEnergyPlacement;
  if (!pep) throw new Error("No energy to place");
  if (assignments.length !== pep.energyUids.length) {
    throw new Error("Place every chosen Energy");
  }
  const next = clone(state);
  const plan = next.pendingEnergyPlacement!;
  const board = next.players[plan.player];
  for (const a of assignments) {
    if (!plan.energyUids.includes(a.energyUid)) throw new Error("Invalid Energy");
    if (!plan.targetUids.includes(a.targetUid)) throw new Error("Invalid target");
    const i = board.deck.findIndex((c) => c.uid === a.energyUid);
    const target = findInPlay(board, a.targetUid);
    if (i !== -1 && target) {
      const card = board.deck.splice(i, 1)[0];
      target.attachedEnergy.push(card);
      log(next, plan.player, `Attached ${card.def.name} to ${pokemonDef(target).name}.`);
    }
  }
  next.pendingEnergyPlacement = null;
  const rng = createRng(next.rngSeed);
  shuffleDeck(next, plan.player, rng);
  continueTurnResolution(next, rng);
  next.rngSeed = rng.seed;
  return next;
}

/** End the active player's turn (no attack) and run the resolution pipeline. */
export function endTurn(state: GameState): GameState {
  if (state.pendingChoice) throw new Error("Resolve the pending choice first");
  if (state.pendingPrizes.length) throw new Error("Resolve prizes first");
  const next = clone(state);
  next.turnEnding = true;
  const rng = createRng(next.rngSeed);
  continueTurnResolution(next, rng);
  next.rngSeed = rng.seed;
  return next;
}

/** Helper used by special conditions: apply a condition to a target by uid. */
export function inflictCondition(
  state: GameState,
  targetUid: string,
  condition: Parameters<typeof applyCondition>[1],
): GameState {
  const next = clone(state);
  for (const board of next.players) {
    const p = findInPlay(board, targetUid);
    if (p) {
      applyCondition(p, condition);
      return next;
    }
  }
  throw new Error("Target not in play");
}
