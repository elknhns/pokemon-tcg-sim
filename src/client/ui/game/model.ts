/**
 * Pure helpers behind the M4 board: card art lookup, what a hand card can do
 * (from the server's `legal` list), attack cost pips and a damage preview.
 * No React here, so it's unit-tested directly.
 */
import type { AttackData, CardData, EnergyType, PokemonData } from "@/data/card-data";
import { card, deck, DECK_IDS, energyProvides, isEnergy, isPokemon, pokemonForm } from "@/engine/catalog";
import { toolsOf } from "@/engine/core";
import type { Action, ActiveEffect, InPlay, PlayerId, PlayerView } from "@/engine";

// ── Art ────────────────────────────────────────────────────────────────────

const ART = new Map<string, { image: string; small: string }>();
for (const id of DECK_IDS) for (const e of deck(id).entries) if (!ART.has(e.cardKey)) ART.set(e.cardKey, { image: e.image, small: e.imageSmall });

/** Art for cards beyond the official decks (a custom deck's pinned cards, C4). */
export function registerArt(art: Record<string, { image: string; small: string }>): void {
  for (const [k, a] of Object.entries(art)) ART.set(k, a);
}

/** Card image for a card key (official Indonesian art, or a pool card's TCGdex art), or null (render a tile). */
export const cardArt = (key: string, big = false) => {
  const a = ART.get(key);
  return a ? (big ? a.image : a.small) : null;
};

export const energyIcon = (t: EnergyType) => `/icons/energy/${t.toLowerCase()}.png`;

/** Tile colours when a card has no image (and pip fallback). */
export const TYPE_COLOR: Record<EnergyType, string> = {
  Grass: "#5DBB63", Fire: "#F26B3A", Water: "#3B9BE8", Lightning: "#F5C443", Psychic: "#B061C9",
  Fighting: "#C0703A", Darkness: "#3D4B5C", Metal: "#9AA5B1", Dragon: "#C9A227", Colorless: "#D9D9D9",
};

export const TYPE_ID: Record<EnergyType, string> = {
  Grass: "Rumput", Fire: "Api", Water: "Air", Lightning: "Listrik", Psychic: "Psikis",
  Fighting: "Petarung", Darkness: "Kegelapan", Metal: "Logam", Dragon: "Naga", Colorless: "Tak berwarna",
};

// ── View access ────────────────────────────────────────────────────────────

export const keyOf = (v: PlayerView, uid: string): string | null => v.cards[uid] ?? null;
export const dataOf = (v: PlayerView, uid: string): CardData | null => {
  const k = keyOf(v, uid);
  return k ? card(k) : null;
};
export const topUid = (m: InPlay) => m.stack[m.stack.length - 1];
export const monData = (v: PlayerView, m: InPlay) => pokemonForm(card(v.cards[topUid(m)])) as PokemonData;

/**
 * The attacks shown for a Pokémon: its own, then those printed on its Tool (a
 * Technical Machine), in the order the engine numbers them for the attack action.
 * Whether the Tool's attack can be used (holder, suppression) is the engine's call.
 */
export function monAttacks(v: PlayerView, m: InPlay): (AttackData & { tool?: string })[] {
  const granted = toolsOf(m).flatMap((u) => {
    const tool = v.cards[u] ? card(v.cards[u]) : null;
    return tool?.category === "Trainer" ? (tool.attacks ?? []).map((a) => ({ ...a, tool: tool.nameId })) : [];
  });
  // Attacks it uses from other Pokémon (Memory Helix), labelled with where they come from like a Tool's.
  const borrowed = (v.borrowed?.[m.id] ?? []).flatMap(([key, i]) => {
    const c = card(key);
    return isPokemon(c) && c.attacks[i] ? [{ ...c.attacks[i], tool: c.nameId }] : [];
  });
  return [...monData(v, m).attacks, ...granted, ...borrowed];
}

/** Energy types each attached Energy card provides (one entry per card). */
export function monProvides(v: PlayerView, m: InPlay): EnergyType[][] {
  return m.energy.map((u) => {
    const d = dataOf(v, u);
    return d && isEnergy(d) ? energyProvides(d) : ["Colorless"];
  });
}

/** The same, one entry per Energy it counts as: an Energy that counts as 2 (Wild Growth) pays 2 symbols. */
export const monUnits = (v: PlayerView, m: InPlay): EnergyType[][] =>
  monProvides(v, m).flatMap((types, i) => Array.from({ length: v.energyUnits?.[m.energy[i]] ?? 1 }, () => types));

/** One icon type per attached Energy card (special Energy shows what it provides). */
export const energyPips = (v: PlayerView, m: InPlay): EnergyType[] => monProvides(v, m).map((p) => p[0]);

// ── What can a card do? ────────────────────────────────────────────────────

/** Where a drop lands: a Pokémon in play (by id), the bench, or the open "play" zone. */
export type DropTarget = { kind: "mon"; id: string } | { kind: "bench" } | { kind: "play" };
export const targetId = (t: DropTarget) => (t.kind === "mon" ? `mon:${t.id}` : t.kind);

/** Every legal action that uses this hand card, with where it would be dropped. */
export function playsFor(legal: Action[], uid: string): { action: Action; target: DropTarget }[] {
  const out: { action: Action; target: DropTarget }[] = [];
  for (const a of legal) {
    if (a.type === "useHandAbility" && a.discards && a.card === uid) out.push({ action: a, target: { kind: "play" } });
    else if ((a.type === "playBasic" || a.type === "useHandAbility") && a.card === uid) out.push({ action: a, target: { kind: "bench" } });
    else if (a.type === "playTrainer" && a.card === uid) out.push({ action: a, target: { kind: "play" } });
    else if ((a.type === "attachEnergy" || a.type === "evolve" || a.type === "attachTool") && a.card === uid)
      out.push({ action: a, target: { kind: "mon", id: a.target } });
    else if (a.type === "useAbility" && a.picks) {
      // A "quick" Ability: one pick is this hand card, the other the Pokémon to drop it on.
      const vals = Object.values(a.picks).flat();
      const target = vals.find((x) => x !== uid);
      if (vals.includes(uid) && target) out.push({ action: a, target: { kind: "mon", id: target } });
    }
  }
  // Where an Ability can do it for free, don't spend the once-per-turn Energy attach.
  return out.filter((p) => !(p.action.type === "attachEnergy" && out.some((q) => q.action.type === "useAbility" && targetId(q.target) === targetId(p.target))));
}

/** The action a drop of `uid` on `target` means, if any. */
export function actionForDrop(legal: Action[], uid: string, target: DropTarget): Action | null {
  const t = targetId(target);
  return playsFor(legal, uid).find((p) => targetId(p.target) === t)?.action ?? null;
}

/** What an attack's preview can't settle: the defender flips a coin against the damage. */
export const flipNote = (left: number) => `Lawan melempar koin: kalau sisi depan, jadi ${left}.`;

// ── Attacks ────────────────────────────────────────────────────────────────

/**
 * Which cost symbols the attached Energy covers, in cost order. Typed symbols
 * are matched first (each Energy card once), Colorless takes what's left.
 */
export function costPips(cost: EnergyType[], provides: EnergyType[][]): boolean[] {
  const left = provides.map((p) => [...p]);
  const used = new Set<number>();
  const take = (ok: (types: EnergyType[]) => boolean) => {
    const i = left.findIndex((p, j) => !used.has(j) && ok(p));
    if (i < 0) return false;
    used.add(i);
    return true;
  };
  const res = cost.map(() => false);
  cost.forEach((c, i) => { if (c !== "Colorless") res[i] = take((p) => p.includes(c)); });
  cost.forEach((c, i) => { if (c === "Colorless") res[i] = take(() => true); });
  return res;
}

/**
 * Damage as the panel shows it: the printed number adjusted for the
 * defender's Weakness/Resistance and active damage boosts. "90×" stays a
 * multiplier and "20+" keeps its plus; "" means no damage.
 */
export function damagePreview(
  printed: string, attacker: PokemonData, defender: PokemonData | null,
  effects: ActiveEffect[], me: PlayerId, turn: number,
): string {
  if (!printed) return "";
  const n = parseInt(printed, 10);
  if (Number.isNaN(n)) return printed;
  const suffix = printed.replace(/^\d+/, "");
  if (suffix === "×") return printed;
  let dmg = n;
  for (const e of effects) {
    if (e.kind === "damageBoost" && e.player === me && e.turn === turn && !e.mon && !e.vs && (!e.vsEx || defender?.suffix === "ex")) dmg += e.amount;
  }
  if (defender) {
    if (defender.weaknesses.some((w) => attacker.types.includes(w.type))) dmg *= 2;
    if (defender.resistances.some((r) => attacker.types.includes(r.type))) dmg = Math.max(0, dmg - 30);
  }
  return `${dmg}${suffix}`;
}

/** Remaining HP, never below 0. */
/** Max HP with Tools and effects (Hero's Cape) from the server; the printed HP for views from before that field existed. */
/**
 * Energy to discard for a retreat when it doesn't matter which: none, all of
 * it, or several copies of one card. Null when the player has to choose.
 * `cards` is the view's uid → card key map.
 */
export function retreatEnergy(cards: Record<string, string>, energy: string[], cost: number): string[] | null {
  if (cost <= 0) return [];
  if (energy.length <= cost || new Set(energy.map((u) => cards[u])).size === 1) return energy.slice(0, cost);
  return null;
}

export const maxHpOf = (v: PlayerView, m: InPlay) => v.maxHp?.[m.id] ?? monData(v, m).hp;
export const hpLeft = (v: PlayerView, m: InPlay) => Math.max(0, maxHpOf(v, m) - m.damage);
export const gaugeColor = (pct: number) => (pct > 50 ? "#4ADE80" : pct > 25 ? "#FACC15" : "#EF4444");
