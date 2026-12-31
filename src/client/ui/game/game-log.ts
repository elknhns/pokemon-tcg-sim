/**
 * The match log as rows to show: one per thing a player did, with the cards it was about, and what came of it
 * (damage, Knock Outs, cards drawn) as lines under it. Grouped by turn.
 */
import type { LogEntry } from "@/client/net/room-client";
import type { GameEvent, PlayerId } from "@/engine";
import { card } from "@/engine/catalog";
import { idName } from "../card-text";
import { CONDITION, damageParts, eventText, findMon, topKey, who, type ViewCtx } from "../describe";

/** A card in the log by its key; null = face down. */
export type LogCard = string | null;
export interface LogLine { text: string; cards: LogCard[]; tone?: "hit" | "ko" | "good" }
export interface LogRow {
  id: string;
  /** Whose doing; null for the game's own. */
  player: PlayerId | null;
  title: string;
  note?: string;
  main?: LogCard;
  /** The other card it was about: `main` → `to`. */
  to?: LogCard;
  lines: LogLine[];
}
/** `turn` null: before the first turn, or the log starts partway through one. */
export interface LogTurn { id: string; turn: number | null; player: PlayerId | null; rows: LogRow[] }

const KIND: Record<string, string> = { Item: "Barang", Supporter: "Supporter", Stadium: "Stadion", Tool: "Alat" };
const FROM: Record<string, string> = { hand: "tangan", deck: "deck", deckBottom: "bawah deck", discard: "Trash", bench: "Bangku", prizes: "kartu Hadiah", energy: "Energi terpasang", tool: "Alat terpasang", inPlay: "papan" };
/** What Pokémon Checkup is made of. */
const CHECKUP = new Set<GameEvent["t"]>(["damage", "condition", "coin", "heal", "ko"]);
const nameOf = (c: LogCard | undefined) => (c ? card(c).nameId : "Pokémon");
/** Names listed after "mengambil 3 kartu" before the rest become a number. */
const NAMES_MAX = 4;
/** ": Bola Ultra, Energi Dasar Api ×2" for the face-up ones among them, or nothing. */
function named(cards: LogCard[]): string {
  const count = new Map<string, number>();
  for (const c of cards) if (c) count.set(nameOf(c), (count.get(nameOf(c)) ?? 0) + 1);
  if (!count.size) return "";
  const all = [...count].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name));
  return `: ${all.slice(0, NAMES_MAX).join(", ")}${all.length > NAMES_MAX ? `, dan ${all.length - NAMES_MAX} lainnya` : ""}`;
}
const face = (key: string | undefined): LogCard => (key && key !== "?" ? key : null);

export function logTurns(log: LogEntry[]): LogTurn[] {
  const turns: LogTurn[] = [];
  /** Each Pokémon's top card as the log went along. */
  const top: Record<string, string> = {};
  let row: LogRow | null = null;
  /** Where the last Knock Out is told: its Prize cards may be taken only after the turn has ended. */
  let ko: LogRow | null = null;
  let between = false;
  let version = -1, n = 0;

  for (const { e, v: view, prev, replayed } of log) {
    const v: ViewCtx = { ...view, prev };
    n = view.version === version ? n + 1 : 0;
    version = view.version;
    const id = `${version}:${n}`;
    // A Pokémon's id is the card it was first played as. After a refresh every entry has today's view, where it may
    // have evolved since: there the log itself knows better.
    const mon = (m: string): LogCard => {
      const now = () => { const x = findMon(v, m); return x ? topKey(v, x) : undefined; };
      return face(replayed ? top[m] ?? v.cards[m] ?? now() : now() ?? top[m] ?? v.cards[m]);
    };
    const uid = (u: string) => face(v.cards[u] ?? prev?.cards[u]);
    const me = (p: PlayerId) => who(v, p);

    const put = (r: LogRow) => {
      if (!turns.length) turns.push({ id: `t${id}`, turn: null, player: null, rows: [] });
      turns.at(-1)!.rows.push(r);
    };
    /** Something a player did: what follows belongs to it. */
    const did = (player: PlayerId, r: Omit<LogRow, "id" | "player" | "lines">, lines: LogLine[] = []) => put(row = { id, player, ...r, lines });
    /** What came of the last thing done, or on its own when nobody did anything (a turn's card, Pokémon Checkup). */
    const then = (player: PlayerId | null, l: LogLine) => {
      const into = e.t === "prizeTaken" && ko ? ko : row;
      if (into) {
        into.lines.push(l);
        if (e.t === "ko") ko = into;
        return;
      }
      const one = l.cards.length === 1;
      const own: LogRow = { id, player, title: l.text, ...(between && CHECKUP.has(e.t) ? { note: "Di antara giliran" } : {}), ...(one ? { main: l.cards[0] } : {}), lines: one || !l.cards.length ? [] : [{ text: "", cards: l.cards }] };
      put(own);
      if (e.t === "ko") ko = own;
    };
    const say = (player: PlayerId | null, cards: LogCard[] = []) => { const text = eventText(e, v); if (text) then(player, { text, cards }); };

    switch (e.t) {
      case "turnStart":
        turns.push({ id: `t${id}`, turn: e.turn, player: e.player, rows: [] });
        row = ko = null; between = false;
        break;
      case "turnEnd": row = null; between = true; break;

      case "playBasic":
        top[e.card] = v.cards[e.card] ?? top[e.card];
        did(e.player, { main: uid(e.card), title: nameOf(uid(e.card)), note: `${me(e.player)} menaruhnya di Bangku` });
        break;
      case "attach": case "attachTool":
        did(e.player, { main: uid(e.card), to: mon(e.target), title: uid(e.card) ? nameOf(uid(e.card)) : "Kartu", note: `${me(e.player)} memasangnya ke ${nameOf(mon(e.target))}` });
        break;
      case "evolve": {
        const was = !replayed && prev ? findMon({ ...prev, prev: null }, e.target) : null;
        const from = was ? topKey({ ...prev!, prev: null }, was) : face(top[e.target] ?? v.cards[e.target]);
        const to = uid(e.card);
        if (to) top[e.target] = to;
        did(e.player, { main: from, to, title: nameOf(to), note: `${me(e.player)} mengevolusikan ${nameOf(from)}` });
        break;
      }
      case "swap":
        top[e.to] = e.key;
        did(e.player, { main: e.oldKey, to: e.key, title: nameOf(e.key), note: `${me(e.player)} menukar ${nameOf(e.oldKey)}` });
        break;
      case "retreat":
        did(e.player, { main: mon(e.from), to: mon(e.to), title: "Mundur", note: `${nameOf(mon(e.to))} maju ke Arena` },
          e.discarded.length ? [{ text: `Membuang ${e.discarded.length} Energi${named(e.discarded.map(uid))}`, cards: e.discarded.map(uid) }] : []);
        break;
      case "promote": did(e.player, { main: mon(e.pokemon), title: nameOf(mon(e.pokemon)), note: `${me(e.player)} memajukannya ke Arena` }); break;
      case "attack": did(e.player, { main: mon(e.pokemon), title: idName(e.name), note: `${me(e.player)} menyerang dengan ${nameOf(mon(e.pokemon))}` }); break;
      case "ability":
        // A Tool going off is part of what set it off.
        if (e.tool) { say(e.player, [e.tool]); break; }
        did(e.player, { main: e.key ? face(e.key) : mon(e.pokemon), title: idName(e.name), note: `${me(e.player)} memakai Kemampuan ${nameOf(e.key ? face(e.key) : mon(e.pokemon))}` });
        break;
      case "playTrainer": {
        const d = card(e.key);
        did(e.player, { main: e.key, title: d.nameId, note: `${me(e.player)} memainkan ${(d.category === "Trainer" && KIND[d.trainerType]) || "kartu"}` });
        break;
      }
      case "stadium":
        did(e.player, { main: e.key, title: nameOf(e.key), note: `${me(e.player)} memainkan Stadion` },
          e.replaced ? [{ text: `Menggantikan ${uid(e.replaced) ? nameOf(uid(e.replaced)) : "Stadion lama"}`, cards: [uid(e.replaced)] }] : []);
        break;
      case "useStadium": did(e.player, { main: e.key, title: nameOf(e.key), note: `${me(e.player)} memakai Stadion` }); break;
      case "mulligan": did(e.player, { title: "Mulligan", note: `${me(e.player)} tidak punya Pokémon Dasar` }, [{ text: `Menunjukkan ${e.keys.length} kartu${named(e.keys.map(face))}`, cards: e.keys.map(face) }]); break;
      case "gameOver": row = null; between = false; say(null); break;

      case "damage":
        then(null, { tone: "hit", cards: [mon(e.target)], text: `${nameOf(mon(e.target))} kena ${e.amount} damage${e.parts && e.parts.length > 1 ? ` (${damageParts(e.parts)})` : ""}${e.confusion ? " karena Bingung" : ""}` });
        break;
      case "ko": then(e.player, { tone: "ko", cards: [mon(e.pokemon)], text: `${nameOf(mon(e.pokemon))} milik ${me(e.player).replace(/^(Kamu|Lawan)$/, (x) => x.toLowerCase())} KO` }); break;
      case "heal": then(null, { tone: "good", cards: [mon(e.target)], text: `${nameOf(mon(e.target))} pulih ${e.amount} HP` }); break;
      case "condition": then(null, { ...(e.removed ? { tone: "good" as const } : {}), cards: [mon(e.target)], text: `${nameOf(mon(e.target))} ${e.removed ? "pulih dari" : "jadi"} ${CONDITION[e.condition]}` }); break;
      case "switch": then(e.player, { cards: [mon(e.from), mon(e.to)], text: `${me(e.player)} menukar ${nameOf(mon(e.from))} dengan ${nameOf(mon(e.to))}` }); break;
      case "draw": if (e.cards.length) then(e.player, { cards: e.cards.map(uid), text: `${me(e.player)} mengambil ${e.cards.length} kartu${named(e.cards.map(uid))}` }); break;
      case "prizeTaken": then(e.player, { tone: "good", cards: e.keys?.length ? e.keys.map(face) : Array<LogCard>(e.count).fill(null), text: `${me(e.player)} mengambil ${e.count} kartu Hadiah${named(e.keys?.map(face) ?? [])}` }); break;
      case "reveal": then(e.player, { cards: e.keys.map(face), text: `${me(e.player)} menunjukkan ${e.cards.length} kartu dari tangan${named(e.keys.map(face))}` }); break;
      case "move": if (e.cards.length) then(e.player, { cards: e.keys.map(face), text: moved(e, me(e.player)) + named(e.keys.map(face)) }); break;
      case "prizeUp": case "copySupporter": case "trainerFailed": case "stadiumDiscarded": say(e.player, [e.key]); break;
      case "prizeLook": say(e.player, [face(e.key)]); break;
      case "prizeSwap": say(e.player, [e.takenKey, e.key]); break;
      case "retreatFailed": say(e.player, [mon(e.pokemon)]); break;
      case "firstPlayer": case "setup": case "prizesSet": row = null; say(e.t === "prizesSet" ? null : e.player); break;
      default: say("player" in e ? e.player : null);
    }
  }
  return turns;
}

function moved(e: Extract<GameEvent, { t: "move" }>, name: string): string {
  const n = `${e.cards.length} kartu`, to = FROM[e.to] ?? e.to, from = FROM[e.from] ?? e.from;
  if (e.reveal) return `${name} menunjukkan ${n} dari deck, lalu mengambilnya`;
  if (e.to === "hand") return `${name} mengambil ${n} dari ${from}`;
  if (e.to === "discard") return `${name} membuang ${n} dari ${from}`;
  return `${name} memindahkan ${n} dari ${from} ke ${to}`;
}
