/**
 * Official Indonesian card text (from the ID card site, see scripts/id-text.ts),
 * falling back to the English TCGdex text where a field has none. Energy
 * symbols in rules text become icons: the ID pages mix English letters and
 * Indonesian words ({R}, {Api}, {Psychic}, …).
 */
import type { CardData, EnergyType } from "@/data/card-data";
import cardsJson from "@/data/generated/cards.json";
import { energyIcon } from "./game/model";

type Named = { name: string; nameId?: string };
type Ruled = { effect?: string; effectId?: string };

export const nameOf = (x: Named) => x.nameId ?? x.name;
export const textOf = (x: Ruled) => x.effectId ?? x.effect ?? "";

/** Attack / Ability names in engine events are English: look up the Indonesian one. */
const ID_NAME = new Map<string, string>();
for (const c of Object.values(cardsJson as unknown as Record<string, CardData>)) {
  if (c.category !== "Pokemon") continue;
  for (const x of [...c.attacks, ...c.abilities]) if (x.nameId) ID_NAME.set(x.name, x.nameId);
}
export const idName = (en: string) => ID_NAME.get(en) ?? en;

const SYMBOL: Record<string, EnergyType> = {
  G: "Grass", R: "Fire", W: "Water", L: "Lightning", P: "Psychic", F: "Fighting", D: "Darkness", M: "Metal", N: "Dragon", C: "Colorless",
  Rumput: "Grass", Api: "Fire", Air: "Water", Listrik: "Lightning", Psikis: "Psychic", Petarung: "Fighting",
  Kegelapan: "Darkness", Logam: "Metal", Naga: "Dragon", "Tak Berwarna": "Colorless",
  Grass: "Grass", Fire: "Fire", Water: "Water", Lightning: "Lightning", Psychic: "Psychic", Fighting: "Fighting",
  Darkness: "Darkness", Metal: "Metal", Dragon: "Dragon", Colorless: "Colorless",
};

/** Rules text with {X} energy symbols drawn as icons and {ex} as the ex mark. */
export function RulesText({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/(\{[^}]+\})/g);
  return (
    <span className={`whitespace-pre-line ${className ?? ""}`}>
      {parts.map((p, i) => {
        const m = /^\{(.+)\}$/.exec(p);
        if (!m) return p;
        if (m[1] === "ex") return <b key={i} className="font-extrabold italic">ex</b>;
        const t = SYMBOL[m[1]];
        // eslint-disable-next-line @next/next/no-img-element -- tiny static icon inline with text
        return t ? <img key={i} src={energyIcon(t)} alt={t} className="mx-px inline-block size-[1.15em] -translate-y-px align-middle" /> : p;
      })}
    </span>
  );
}
