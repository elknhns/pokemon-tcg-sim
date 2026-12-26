/** The editor's card filters: any of the picks within a group, and only the kinds of card a group speaks about. */
import type { CardData, EnergyType, PokemonData, TrainerData } from "@/data/card-data";

export interface Filters { stages: PokemonData["stage"][]; trainers: TrainerData["trainerType"][]; types: EnergyType[]; noBeta: boolean }
export const NO_FILTERS: Filters = { stages: [], trainers: [], types: [], noBeta: false };

export const filterCount = (f: Filters) => f.stages.length + f.trainers.length + f.types.length + Number(f.noBeta);

/** Item + Fire shows Items and Fire cards; Stage 2 + Fire shows Fire Stage 2 Pokémon. */
export function matches(d: CardData, f: Filters): boolean {
  const { stages, trainers, types } = f;
  if (!stages.length && !trainers.length && !types.length) return true;
  if (d.category === "Trainer") return trainers.includes(d.trainerType);
  if (d.category === "Energy") return !stages.length && !!d.provides && types.includes(d.provides);
  return (stages.length > 0 || types.length > 0) && (!stages.length || stages.includes(d.stage)) && (!types.length || d.types.some((t) => types.includes(t)));
}
