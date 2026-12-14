/**
 * Read-only selectors describing what the active player may legally do right
 * now. The UI uses these to enable/disable controls; the state machine uses
 * them as transition guards. Keeping legality in one place avoids drift between
 * "is the button enabled" and "will the action succeed".
 */

import type { CardInstance, GameState, InPlayPokemon, PlayerBoard, PokemonCardDef } from "./types";
import { pokemonCanPayCost } from "./rules/energy";
import { canEvolve } from "./rules/evolution";
import { canRetreat as canRetreatRule } from "./rules/retreat";
import { canAttackThroughConditions } from "./rules/conditions";
import { damageAgainst, parseDamage } from "./rules/attack";
import { opponentOf, pokemonDef } from "./helpers";
import { createRng } from "./rng";
import { cardImpl } from "@/legacy/cards/registry";
import { attackBaseDamage } from "./effectRunner";

export function current(game: GameState): PlayerBoard {
  return game.players[game.activePlayer];
}

export function isMainPhase(game: GameState): boolean {
  return game.phase === "main";
}

export function hasPendingChoice(game: GameState): boolean {
  return game.pendingChoice !== null;
}

/** The active player may take a main-phase action right now. */
export function canAct(game: GameState): boolean {
  return (
    isMainPhase(game) &&
    !hasPendingChoice(game) &&
    game.pendingPrizes.length === 0 &&
    game.pendingPromotions.length === 0 &&
    !game.pendingEnergyPlacement
  );
}

export function isGameOver(game: GameState): boolean {
  return game.phase === "game-over";
}

export function canAttachEnergy(game: GameState): boolean {
  return canAct(game) && !current(game).energyAttachedThisTurn;
}

export function canPlaySupporter(game: GameState): boolean {
  // The player going first may not play a Supporter on their first turn.
  return canAct(game) && !game.isFirstTurn && !current(game).supporterPlayedThisTurn;
}

export function canRetreat(game: GameState): boolean {
  return canAct(game) && canRetreatRule(current(game)).ok;
}

export function canEndTurn(game: GameState): boolean {
  return canAct(game);
}

export interface AbilityOption {
  pokemonUid: string;
  abilityName: string;
  cardName: string;
}

/** Activatable Abilities the active player can use right now. */
export function usableAbilities(game: GameState): AbilityOption[] {
  if (!canAct(game)) return [];
  const board = current(game);
  const inPlay = [board.active, ...board.bench].filter(
    (p): p is InPlayPokemon => !!p,
  );
  const out: AbilityOption[] = [];
  for (const p of inPlay) {
    const def = pokemonDef(p);
    const impl = cardImpl(def.id);
    if (!impl?.ability) continue;
    const abilityName = def.abilities[0]?.name ?? "Ability";
    if (p.abilitiesUsedThisTurn.includes(abilityName)) continue;
    if (impl.canUseAbility && !impl.canUseAbility(game, p.uid, board.id)) continue;
    out.push({ pokemonUid: p.uid, abilityName, cardName: def.name });
  }
  return out;
}

export interface AttackOption {
  index: number;
  name: string;
  damage: string;
  affordable: boolean;
}

/** The Active Pokémon's attacks with affordability flags. */
export function attackOptions(game: GameState): AttackOption[] {
  const active = current(game).active;
  if (!active) return [];
  return pokemonDef(active).attacks.map((atk, index) => ({
    index,
    name: atk.name,
    damage: atk.damage,
    affordable: pokemonCanPayCost(active, atk.cost),
  }));
}

export function canAttack(game: GameState, index: number): boolean {
  if (!canAct(game) || game.isFirstTurn) return false;
  const active = current(game).active;
  if (!active || !canAttackThroughConditions(active)) return false;
  if (active.cannotAttackUntilTurnAfter !== null) return false;
  const atk = pokemonDef(active).attacks[index];
  return !!atk && pokemonCanPayCost(active, atk.cost);
}

export function canEvolveWith(
  game: GameState,
  evolutionUid: string,
  targetUid: string,
): boolean {
  if (!canAct(game)) return false;
  const board = current(game);
  const evolutionCard = board.hand.find((c) => c.uid === evolutionUid);
  const target =
    board.active?.uid === targetUid
      ? board.active
      : board.bench.find((p) => p.uid === targetUid);
  if (!evolutionCard || !target) return false;
  return canEvolve(target, evolutionCard).ok;
}

/** Cards in hand the active player could place on the Bench right now. */
export function benchablePokemon(game: GameState): CardInstance[] {
  if (!canAct(game)) return [];
  const board = current(game);
  if (board.bench.length >= 5) return [];
  return board.hand.filter(
    (c) => c.def.supertype === "Pokémon" && (c.def as { stage?: string }).stage === "Basic",
  );
}

/** Whether a specific hand card is playable right now (drives greying-out). */
export function canPlayCard(game: GameState, uid: string): boolean {
  if (!canAct(game)) return false;
  const board = current(game);
  const card = board.hand.find((c) => c.uid === uid);
  if (!card) return false;
  const def = card.def;
  if (def.supertype === "Energy") return !board.energyAttachedThisTurn;
  if (def.supertype === "Pokémon") {
    if ((def as PokemonCardDef).stage === "Basic") return board.bench.length < 5;
    return [board.active, ...board.bench].some(
      (p): p is InPlayPokemon => !!p && canEvolve(p, card).ok,
    );
  }
  // Trainer
  if (def.trainerType === "Supporter" && board.supporterPlayedThisTurn) return false;
  const impl = cardImpl(def.id);
  return impl?.canPlay ? impl.canPlay(game, board.id) : true;
}

export interface DamagePreview {
  /** Final damage after the card's formula and Weakness/Resistance. */
  final: number;
  /** Higher than printed (Weakness or a damage-boosting effect) → show green. */
  increased: boolean;
  /** Lower than printed (Resistance or a reducing effect) → show red. */
  decreased: boolean;
}

/**
 * Preview the damage the active Pokémon's attack would deal to the defending
 * Active. Computed on a throwaway clone so side-effectful attacks (e.g. Photon
 * Blaster) don't mutate real state.
 */
export function attackPreview(game: GameState, index: number): DamagePreview | null {
  const board = current(game);
  const active = board.active;
  if (!active) return null;
  const def = pokemonDef(active);
  const atk = def.attacks[index];
  if (!atk) return null;

  const printed = parseDamage(atk.damage).base;
  const work = structuredClone(game);
  const rng = createRng(game.rngSeed);
  const custom = attackBaseDamage(work, def.id, atk.name, active.uid, game.activePlayer, rng);
  const base = custom ?? printed;

  const opp = game.players[opponentOf(game.activePlayer)].active;
  const final = opp ? damageAgainst(active, opp, base).final : base;
  return { final, increased: final > printed, decreased: final < printed && printed > 0 };
}
