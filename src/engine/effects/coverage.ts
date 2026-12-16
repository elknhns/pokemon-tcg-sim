/**
 * Which printed card text has a script (plan §4). A card is "implemented"
 * when every piece of text that does something beyond printed damage has a
 * definition (see platform/pool `textUnits`).
 */

import type { CardData } from "@/data/card-data";
import cardsJson from "@/data/generated/cards.json";
import { textUnits, uncoveredUnits } from "../platform/pool";
import { SCRIPTS } from "./cards";

export interface CardCoverage {
  key: string;
  name: string;
  status: "implemented" | "missing" | "vanilla";
  missing: string[];
}

export function coverage(): CardCoverage[] {
  return (Object.values(cardsJson) as unknown as CardData[]).map((c) => {
    const missing = uncoveredUnits(c, SCRIPTS[c.key]);
    const status = !textUnits(c).length ? "vanilla" : missing.length ? "missing" : "implemented";
    return { key: c.key, name: c.nameEn, status, missing };
  });
}
