/** Indonesian text for cards, actions and events in a PlayerView (M3 debug board; M4 replaces most of it with visuals). */
import { idName, nameOf } from "./card-text";
import type { PokemonData } from "@/data/card-data";
import { card, pokemonForm } from "@/engine/catalog";
import { toolsOf } from "@/engine/core";
import type { Action, DamagePart, GameEvent, InPlay, PlayerId, PlayerView, SpecialCondition } from "@/engine";

/**
 * A view, optionally with the one before it: an event is described after it
 * happened, when a Knocked Out Pokémon is already gone from the field.
 */
export type ViewCtx = PlayerView & { prev?: PlayerView | null };

const keyOf = (v: ViewCtx, uid: string) => v.cards[uid] ?? v.prev?.cards[uid];
export const cardName = (v: ViewCtx, uid: string) => (keyOf(v, uid) ? card(keyOf(v, uid)!).nameId : "kartu tertutup");

const COIN_WHY: Record<string, string> = { firstPlayer: "siapa jalan duluan", confusion: "cek Bingung", burn: "cek Terbakar", sleep: "cek Tertidur" };

/** After "jadi" or "pulih dari". */
export const CONDITION: Record<SpecialCondition, string> = { Asleep: "Tertidur", Burned: "Terbakar", Confused: "Bingung", Paralyzed: "Lumpuh", Poisoned: "Keracunan" };

export function findMon(v: ViewCtx, id: string): InPlay | null {
  for (const view of [v, v.prev]) {
    for (const p of view?.players ?? []) for (const m of [p.active, ...p.bench]) if (m?.id === id) return m;
  }
  return null;
}
export const topKey = (v: ViewCtx, m: InPlay) => keyOf(v, m.stack[m.stack.length - 1])!;
export const monData = (v: ViewCtx, m: InPlay) => pokemonForm(card(topKey(v, m))) as PokemonData;
/** Its own attacks, then those printed on its Tool (Technical Machines), as the engine numbers them. */
const monAttacks = (v: ViewCtx, m: InPlay) => {
  const tools = toolsOf(m).flatMap((u) => { const k = keyOf(v, u); return k ? [card(k)] : []; });
  return [...monData(v, m).attacks, ...tools.flatMap((t) => (t.category === "Trainer" ? t.attacks ?? [] : []))];
};
/** "200 + 50 Sabuk Maksimum ×2 Kelemahan": how an attack's damage was reached, in order. */
export function damageParts(parts: DamagePart[]): string {
  const src = (x: { card: string; ability?: string }) => (x.ability ? idName(x.ability) : x.card ? card(x.card).nameId : "efek kartu");
  return parts.map((x) => {
    switch (x.k) {
      case "base": return `${x.n}`;
      case "plus": return `+ ${x.n} ${src(x)}`;
      case "weak": return `×${x.times ?? 2} Kelemahan`;
      case "resist": return `− ${x.n} Resistansi`;
      case "minus": return `− ${x.n} ${src(x)}`;
    }
  }).join(" ");
}

export const monName = (v: ViewCtx, id: string) => {
  const m = findMon(v, id);
  return m ? monData(v, m).nameId : "Pokémon";
};

const ZONE: Record<string, string> = { hand: "tangan", deck: "Deck", deckBottom: "bawah Deck", discard: "Trash", bench: "Bangku", prizes: "Hadiah", energy: "Energi terpasang", tool: "Alat terpasang", inPlay: "papan" };

export function actionLabel(a: Action, v: PlayerView): string {
  const me = v.players[v.you];
  switch (a.type) {
    case "setup": return `Setup: ${cardName(v, a.active)} jadi Active`;
    case "playBasic": return `Taruh ${cardName(v, a.card)} di Bench`;
    case "attachEnergy": return `Tempel ${cardName(v, a.card)} → ${monName(v, a.target)}`;
    case "evolve": return `Evolusi ${monName(v, a.target)} → ${cardName(v, a.card)}`;
    case "playTrainer": return `Mainkan ${cardName(v, a.card)}`;
    case "attachTool": return `Pasang ${cardName(v, a.card)} → ${monName(v, a.target)}`;
    case "useAbility": {
      const m = findMon(v, a.pokemon);
      const ab = m ? monData(v, m).abilities[a.ability] : undefined;
      return `Kemampuan ${ab ? nameOf(ab) : "?"} (${monName(v, a.pokemon)})`;
    }
    case "useHandAbility": return a.discards ? `Kemampuan dari tangan: buang ${cardName(v, a.card)} ke Trash` : `Kemampuan dari tangan: taruh ${cardName(v, a.card)} di Bench`;
    case "retreat": return `Mundur, ganti dengan ${me.bench[a.benchIndex] ? monName(v, me.bench[a.benchIndex].id) : "?"}`;
    case "attack": {
      const atk = me.active ? monAttacks(v, me.active)[a.index] : null;
      return `Serang: ${atk ? nameOf(atk) : "?"}${atk?.damage ? ` (${atk.damage})` : ""}`;
    }
    case "discardFossil": return `Buang ${monName(v, a.pokemon)} dari arena`;
    case "useStadium": return `Pakai Stadion ${v.stadium ? cardName(v, v.stadium) : ""}`.trim();
    case "endTurn": return "Akhiri giliran";
    case "concede": return "Menyerah";
    case "resolvePrompt": {
      const c = a.choice;
      switch (c.kind) {
        case "chooseFirst": return c.goFirst ? "Jalan duluan" : "Jalan kedua";
        case "mulliganDraw": return `Ambil ${c.count} kartu`;
        case "promote": return `Majukan ${me.bench[c.benchIndex] ? monName(v, me.bench[c.benchIndex].id) : "?"}`;
        case "takePrize": return `Ambil Hadiah ${c.slots.map((x) => x + 1).join(", ")}`;
        case "keepHand": return c.keep ? "Pakai tangan ini" : "Mulligan";
        case "effectPrize": return `Kartu Hadiah ${c.slot + 1}`;
        case "effectNumber": return String(c.value);
        case "effectConfirm": return c.yes ? "Ya" : "Tidak";
        case "effectOption": return `Pilihan ${c.index + 1}`;
        case "effectChoose": return c.picks.map((u) => cardName(v, u)).join(", ") || "(tidak ada)";
        case "effectDistribute": return [...new Set(c.picks)].map((u) => `${cardName(v, u)} −${10 * c.picks.filter((x) => x === u).length}`).join(", ") || "(tidak ada)";
      }
    }
  }
}

/** A spectator's log names seats by number: neither player is "you". */
export const who = (v: PlayerView, p: PlayerId) => (v.spectator ? `Pemain ${p + 1}` : p === v.you ? "Kamu" : "Lawan");

export const WIN_REASON: Record<string, string> = {
  prizes: "semua Hadiah diambil", noPokemon: "tidak ada Pokémon tersisa", deckOut: "deck habis", concede: "menyerah / terputus", timeout: "waktu habis",
};

/** "No card it can use in your deck" — an effect that found nothing to take (both players see it). */
export function nothingText(v: { you: PlayerId; spectator?: true }, e: { player: PlayerId; owner: PlayerId; zone: "deck" | "discard" }): string {
  const where = e.zone === "deck" ? "deck" : "Trash";
  const whose = e.owner === e.player ? "" : v.spectator ? ` pemain ${e.owner + 1}` : e.owner === v.you ? " kamu" : " lawan";
  return `tidak ada kartu yang bisa diambil di ${where}${whose}`;
}

/** "Tangkapan Pemungkas tidak berfungsi: dimatikan oleh …", for the Pokémon this card is part of; null when its Abilities work. */
export function abilitiesOffText(v: PlayerView, uid: string): string | null {
  const m = v.players.flatMap((p) => [p.active, ...p.bench]).find((x) => x?.stack.includes(uid));
  const by = m && v.abilitiesOff?.[m.id];
  return by ? `${monData(v, m).abilities.map(nameOf).join(", ")} tidak berfungsi: dimatikan oleh ${card(by).nameId}` : null;
}

/** One line per event; null for events not worth a line. */
export function eventText(e: GameEvent, v: ViewCtx): string | null {
  switch (e.t) {
    case "coin": return `${who(v, e.player)} lempar koin: ${e.heads ? "sisi depan" : "sisi belakang"}${COIN_WHY[e.reason] ? ` (${COIN_WHY[e.reason]})` : ""}`;
    case "firstPlayer": return `${who(v, e.player)} jalan duluan`;
    case "mulligan": return `${who(v, e.player)} mulligan`;
    case "draw": return `${who(v, e.player)} ambil ${e.cards.length} kartu`;
    case "setup": return `${who(v, e.player)} selesai setup`;
    case "prizesSet": return "Hadiah disiapkan";
    case "turnStart": return `— Giliran ${e.turn}: ${who(v, e.player)} —`;
    case "playBasic": return `${who(v, e.player)} menaruh ${cardName(v, e.card)}`;
    case "attach": return `${who(v, e.player)} menempel ${cardName(v, e.card)} ke ${monName(v, e.target)}`;
    case "evolve": return `${who(v, e.player)} berevolusi jadi ${cardName(v, e.card)}`;
    case "retreat": return `${who(v, e.player)} mundur ke ${monName(v, e.to)}`;
    case "attack": return `${who(v, e.player)} menyerang: ${idName(e.name)}`;
    case "damage": return `${monName(v, e.target)} kena ${e.amount} damage${e.parts ? ` (${damageParts(e.parts)})` : ""}`;
    case "condition": return `${monName(v, e.target)} ${e.removed ? "pulih dari" : "jadi"} ${CONDITION[e.condition]}`;
    case "ko": return `${monName(v, e.pokemon)} milik ${who(v, e.player).toLowerCase()} Knock Out!`;
    case "prizeTaken": return `${who(v, e.player)} ambil ${e.count} kartu Hadiah`;
    case "prizeUp": return `Kartu Hadiah ${who(v, e.player).toLowerCase()} dibuka: ${card(e.key).nameId}`;
    case "prizeLook": return `${who(v, e.player)} melihat 1 kartu Hadiah${e.key === "?" ? "" : `: ${card(e.key).nameId}`}`;
    case "prizeSwap": return `Kartu Hadiah ${who(v, e.player).toLowerCase()} ditukar: ${card(e.takenKey).nameId} ↔ ${card(e.key).nameId}`;
    case "prizesRenewed": return `${who(v, e.player)} mengganti ${e.count} kartu Hadiah dari deck`;
    case "swap": return `${who(v, e.player)} menukar ${card(e.oldKey).nameId} dengan ${card(e.key).nameId}`;
    case "trainerFailed": return `${who(v, e.player)} gagal memakai ${card(e.key).nameId}: dibuang ke Trash`;
    case "retreatFailed": return `${who(v, e.player)} gagal Mundur: ${monName(v, e.pokemon)} tetap di Arena`;
    case "copySupporter": return `${who(v, e.player)} memakai efek ${card(e.key).nameId}`;
    case "named": return `${who(v, e.player)} memilih ${e.name}`;
    case "promote": return `${who(v, e.player)} memajukan ${monName(v, e.pokemon)}`;
    case "playTrainer": return `${who(v, e.player)} memainkan ${card(e.key).nameId}`;
    case "attachTool": return `${who(v, e.player)} memasang ${cardName(v, e.card)}`;
    case "ability": return e.tool ? `Alat ${card(e.tool).nameId} aktif` : `${who(v, e.player)} memakai kemampuan ${idName(e.name)}`;
    case "stadium": return `${who(v, e.player)} memainkan Stadion ${card(e.key).nameId}${e.replaced ? ` (menggantikan ${cardName(v, e.replaced)})` : ""}`;
    case "stadiumDiscarded": return `Stadion ${card(e.key).nameId} dibuang`;
    case "useStadium": return `${who(v, e.player)} memakai Stadion ${card(e.key).nameId}`;
    case "move": {
      const names = e.keys.map((k) => (k === "?" ? "?" : card(k).nameId)).join(", ");
      const shown = names && !names.startsWith("?") ? ` (${names})` : "";
      if (e.reveal) return `${who(v, e.player)} menunjukkan ${e.cards.length} kartu dari Deck lalu mengambilnya ke tangan${shown}`;
      return `${who(v, e.player)}: ${e.cards.length} kartu ${ZONE[e.from] ?? e.from} → ${ZONE[e.to] ?? e.to}${shown}`;
    }
    case "reveal": return `${who(v, e.player)} menunjukkan ${e.cards.length} kartu dari tangan (${e.keys.map((k) => card(k).nameId).join(", ")})`;
    case "switch": return `${who(v, e.player)} menukar ${monName(v, e.from)} ↔ ${monName(v, e.to)}`;
    case "nothingFound": return `${who(v, e.player)}: ${nothingText(v, e)}`;
    case "heal": return `${monName(v, e.target)} pulih ${e.amount} HP`;
    case "gameOver": return e.winner === "draw" ? "Seri!" : `${who(v, e.winner)} menang (${WIN_REASON[e.reason]})`;
    default: return null;
  }
}
