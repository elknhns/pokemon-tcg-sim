/**
 * Which printed card text has a script (plan §4). A card is "implemented"
 * when every piece of text that does something beyond printed damage has a
 * definition: each Ability, each attack with effect text or a +/× damage,
 * the Trainer / Tool text, and a Special Energy's text.
 */

import type { CardData } from "@/data/card-data";
import cardsJson from "@/data/generated/cards.json";
import { SCRIPTS } from "./cards";

export interface CardCoverage {
  key: string;
  name: string;
  status: "implemented" | "missing" | "vanilla";
  missing: string[];
}

export function coverage(): CardCoverage[] {
  return (Object.values(cardsJson) as unknown as CardData[]).map((c) => {
    const sc = SCRIPTS[c.key];
    const missing: string[] = [];
    let hasText = false;
    if (c.category === "Pokemon") {
      for (const a of c.abilities) {
        hasText = true;
        if (!sc?.abilities?.some((d) => d.name === a.name)) missing.push(`ability ${a.name}`);
      }
      c.attacks.forEach((a, i) => {
        if (!a.effect && !/[+×]$/.test(a.damage)) return;
        hasText = true;
        if (!sc?.attacks?.[i]) missing.push(`attack ${a.name}`);
      });
    } else if (c.category === "Trainer") {
      hasText = true;
      const ok = c.trainerType === "Tool" ? !!sc?.tool : !!sc?.trainer;
      if (!ok) missing.push(`${c.trainerType} text`);
    } else if (c.energyType === "Special") {
      hasText = true;
      if (!sc?.energy) missing.push("energy text");
    }
    return { key: c.key, name: c.nameEn, status: !hasText ? "vanilla" : missing.length ? "missing" : "implemented", missing };
  });
}
