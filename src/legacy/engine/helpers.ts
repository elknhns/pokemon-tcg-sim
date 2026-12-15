/**
 * Pure read-only accessors over engine types. No mutation, no rules logic —
 * just convenient, well-typed lookups shared by the rules modules.
 */

import {
  type CardInstance,
  type EnergyCardDef,
  type EnergyType,
  type GameState,
  type InPlayPokemon,
  type PlayerBoard,
  type PlayerId,
  type PokemonCardDef,
} from "./types";

export function opponentOf(id: PlayerId): PlayerId {
  return id === 0 ? 1 : 0;
}

export function activeBoard(state: GameState): PlayerBoard {
  return state.players[state.activePlayer];
}

export function opponentBoard(state: GameState): PlayerBoard {
  return state.players[opponentOf(state.activePlayer)];
}

/** The Pokémon card currently representing this in-play slot (top of stack). */
export function topCard(pokemon: InPlayPokemon): CardInstance {
  return pokemon.stack[pokemon.stack.length - 1];
}

export function pokemonDef(pokemon: InPlayPokemon): PokemonCardDef {
  return topCard(pokemon).def as PokemonCardDef;
}

export function maxHp(pokemon: InPlayPokemon): number {
  return pokemonDef(pokemon).hp;
}

export function remainingHp(pokemon: InPlayPokemon): number {
  return maxHp(pokemon) - pokemon.damage;
}

export function isKnockedOut(pokemon: InPlayPokemon): boolean {
  return pokemon.damage >= maxHp(pokemon);
}

/** Active + benched Pokémon for a board, skipping empty Active. */
export function allInPlay(board: PlayerBoard): InPlayPokemon[] {
  return board.active ? [board.active, ...board.bench] : [...board.bench];
}

/** Prizes the opponent takes when this Pokémon is knocked out. */
export function prizeValue(pokemon: InPlayPokemon): number {
  return pokemonDef(pokemon).isEx ? 2 : 1;
}

/** All energy types a single attached energy card provides. */
export function energyProvided(card: CardInstance): EnergyType[] {
  if (card.def.supertype !== "Energy") return [];
  return (card.def as EnergyCardDef).provides;
}

/** Flat list of energy types currently attached to a Pokémon. */
export function attachedEnergyTypes(pokemon: InPlayPokemon): EnergyType[] {
  return pokemon.attachedEnergy.flatMap(energyProvided);
}

export function findPokemon(
  state: GameState,
  uid: string,
): { board: PlayerBoard; pokemon: InPlayPokemon; isActive: boolean } | null {
  for (const board of state.players) {
    if (board.active?.uid === uid) {
      return { board, pokemon: board.active, isActive: true };
    }
    const benched = board.bench.find((p) => p.uid === uid);
    if (benched) return { board, pokemon: benched, isActive: false };
  }
  return null;
}
