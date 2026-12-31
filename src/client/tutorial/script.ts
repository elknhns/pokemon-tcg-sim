/**
 * The guided first game: a real game with stacked decks, told step by step.
 * Each step opens only the moves it teaches, and the board lights up exactly those (it draws them from `legal`).
 * No React here, so the whole lesson is played through in a test.
 */
import { applyAction, createGame, legalActions, type Action, type GameEvent, type GameState, type PlayerId } from "@/engine";
import { cardOf } from "@/engine/core";

export const YOU: PlayerId = 0, FOE: PlayerId = 1;
/** Prize cards in this short game (a real one has 6). */
export const PRIZES = 2;
export const TUTORIAL_DECKS = ["sharpedo", "gardevoir"] as const;

/** A place on the board to point at: a hand card by its key, one of your or their Pokémon, your Bench or Prizes. */
export type Spot = { hand: string } | "myActive" | "foeActive" | "myBench" | "myPrizes";

interface Text { title: string; text: string }
export type Step =
  /** Something to read; goes on with a button. */
  | (Text & { kind: "read"; at?: Spot })
  /** One move to make: `allow` picks it from the legal ones; `ends` says which of them finish the step (all, if left out). */
  | (Text & { kind: "do"; from?: Spot; to?: Spot; allow: (a: Action, s: GameState) => boolean; ends?: (a: Action) => boolean })
  /** The opponent moves until it's your turn. */
  | { kind: "foe" };

const keyOf = (s: GameState, uid: string) => s.cards[uid].key;
const onActive = (a: { target: string }, s: GameState) => a.target === s.players[YOU].active?.id;
const plays = (key: string) => (a: Action, s: GameState) => a.type === "playTrainer" && keyOf(s, a.card) === key;
const energyToActive = (a: Action, s: GameState) => a.type === "attachEnergy" && onActive(a, s);
const attacks = (a: Action) => a.type === "attack";

export const STEPS: Step[] = [
  {
    kind: "do", title: "Siapkan Pokémonmu", from: { hand: "carvanha" }, to: "myActive",
    text: "Seret satu Carvanha ke Arena, lalu Carvanha kedua ke Bangku. Kalau sudah, tekan Siap.",
    allow: (a) => a.type === "setup" && a.bench.length > 0,
  },
  {
    kind: "read", title: "Tujuanmu: habiskan Hadiah", at: "myPrizes",
    text: "Setiap kali Pokémon lawan KO, kamu mengambil kartu Hadiahmu. Yang lebih dulu menghabiskannya menang. Game asli memakai 6 Hadiah, latihan ini cukup 2.",
  },
  {
    kind: "read", title: "Lawan jalan duluan", at: "foeActive",
    text: "Pemain pertama tidak boleh menyerang di giliran pertamanya. Lihat apa yang lawan lakukan, setelah itu giliranmu.",
  },
  { kind: "foe" },
  {
    kind: "do", title: "Pasang Energi", from: { hand: "darkness-energy" }, to: "myActive",
    text: "Giliranmu selalu dimulai dengan mengambil 1 kartu. Serangan butuh Energi, dan kamu boleh memasang 1 Energi tiap giliran. Seret Energi ke Carvanha di Arena.",
    allow: energyToActive,
  },
  {
    kind: "do", title: "Serang!", from: "myActive",
    text: "Ketuk Carvanha di Arena, lalu pilih serangannya. Ralts lemah terhadap Kegelapan, jadi kerusakan 30 menjadi 60. Menyerang mengakhiri giliranmu.",
    allow: attacks,
  },
  { kind: "foe" },
  {
    kind: "do", title: "Evolusikan", from: { hand: "mega-sharpedo-ex" }, to: "myActive",
    text: "Carvanha sudah ada di arena sejak giliran lalu, jadi boleh berevolusi. Seret Mega Sharpedo ex ke Carvanha di Arena. Energi dan kerusakannya ikut terbawa.",
    allow: (a, s) => a.type === "evolve" && onActive(a, s),
  },
  {
    kind: "do", title: "Pasang Energi lagi", from: { hand: "darkness-energy" }, to: "myActive",
    text: "Giliran baru, jatah Energi baru. Pasang satu lagi ke Mega Sharpedo ex.",
    allow: energyToActive,
  },
  {
    kind: "do", title: "Mainkan Barang", from: { hand: "buddy-buddy-poffin" },
    text: "Kartu Barang boleh dimainkan sebanyak apa pun dalam satu giliran. Seret Poffin Bersahabat ke tengah papan, lalu seret Pokémon pilihanmu ke slot. Kartu apa pun bisa diketuk untuk dibaca.",
    allow: plays("buddy-buddy-poffin"),
  },
  {
    kind: "do", title: "Mainkan Supporter", from: { hand: "lillies-determination" },
    text: "Supporter lebih kuat, tapi hanya boleh 1 tiap giliran. Mainkan Ketetapan Hati Lillie untuk mengganti kartu di tanganmu dengan 6 kartu baru.",
    allow: plays("lillies-determination"),
  },
  {
    kind: "do", title: "Kalahkan Ralts", from: "myActive",
    text: "Ketuk Mega Sharpedo ex, lalu pilih salah satu serangannya. Keduanya cukup kuat untuk membuat Ralts KO.",
    allow: attacks,
  },
  {
    kind: "read", title: "Satu Hadiah untukmu", at: "myPrizes",
    text: "Ralts KO, jadi kamu mengambil 1 Hadiah. Pokémon ex memberi lawannya 2 Hadiah dan Mega ex memberi 3, jadi jaga Mega Sharpedo ex. Lawan sekarang memajukan Pokémon dari Bangkunya.",
  },
  { kind: "foe" },
  {
    kind: "read", title: "Kalau terdesak, Mundur", at: "myActive",
    text: "Sekali tiap giliran, Pokémon di Arena boleh bertukar dengan yang di Bangku. Biayanya membuang Energi sebanyak yang tertulis di kartunya. Kali ini belum perlu.",
  },
  {
    kind: "do", title: "Ambil Hadiah terakhir", from: "myActive",
    text: "Ralts lawan sudah menjadi Kirlia, tapi tetap lemah terhadap Kegelapan. Kamu boleh memasang kartu lain dulu. Kalau siap, serang untuk menang!",
    allow: (a) => attacks(a) || a.type === "attachEnergy" || a.type === "playBasic",
    ends: attacks,
  },
];

/** The steps you see, for "2 dari 13". */
export const TOLD = STEPS.filter((s) => s.kind !== "foe").length;
export const toldAt = (i: number) => STEPS.slice(0, i + 1).filter((s) => s.kind !== "foe").length;

/** The top of each deck: the opening hand (7), the Prizes (6), then the first draws. */
const TOPS: [string[], string[]] = [
  [
    "carvanha", "carvanha", "darkness-energy", "darkness-energy", "mega-sharpedo-ex", "buddy-buddy-poffin", "lillies-determination",
    "darkness-energy", "darkness-energy", "darkness-energy", "darkness-energy", "darkness-energy", "darkness-energy",
    "punk-helmet", "darkness-energy",
  ],
  [
    "ralts", "ralts", "ralts", "psychic-energy", "psychic-energy", "psychic-energy", "kirlia",
    "psychic-energy", "psychic-energy", "psychic-energy", "psychic-energy", "psychic-energy", "psychic-energy",
    "ultra-ball", "wondrous-patch", "ultra-ball",
  ],
];

function must(s: GameState, p: PlayerId, a: Action) {
  const r = applyAction(s, p, a);
  if (!r.ok) throw new Error(`Tutorial: ${r.error}`);
  return r;
}

/** The game dealt and the opponent's side placed: you set up next. `events` deal the opening hands. */
export function openTutorial(): { state: GameState; events: GameEvent[] } {
  const { state } = createGame({ decks: [...TUTORIAL_DECKS], seed: 7 });
  for (const p of [YOU, FOE]) {
    const pl = state.players[p], rest = [...pl.deck];
    const top = TOPS[p].map((key) => {
      const i = rest.findIndex((u) => keyOf(state, u) === key);
      if (i < 0) throw new Error(`Tutorial: ${key} kurang di deck`);
      return rest.splice(i, 1)[0];
    });
    pl.deck = [...top, ...rest];
  }
  const toss = state.pending[0];
  const dealt = must(state, toss.player, { type: "resolvePrompt", promptId: toss.id, choice: { kind: "chooseFirst", goFirst: toss.player === FOE } });
  const [active, ...bench] = dealt.state.players[FOE].hand.filter((u) => keyOf(dealt.state, u) === "ralts");
  const placed = must(dealt.state, FOE, { type: "setup", active, bench });
  return { state: placed.state, events: [...dealt.events, ...placed.events] };
}

/** Your move, with the Prizes cut down to PRIZES the moment they're laid out. */
export function playTutorial(s: GameState, p: PlayerId, a: Action): ReturnType<typeof applyAction> {
  const r = applyAction(s, p, a);
  if (r.ok && r.events.some((e) => e.t === "prizesSet")) {
    for (const pl of r.state.players) {
      pl.deck.push(...pl.prizes.splice(PRIZES));
      pl.prizeHoles = Array.from({ length: 6 - PRIZES }, (_, i) => PRIZES + i);
    }
  }
  return r;
}

export const yourMove = (s: GameState) => s.phase === "finished" || (s.pending.length ? s.pending[0].player === YOU : s.phase === "setup" || s.current === YOU);

/** What you may do in this step: its own moves, or the choice an effect is waiting for. */
export function tutorialLegal(step: Step | undefined, s: GameState): Action[] {
  if (!yourMove(s)) return [];
  const all = legalActions(s, YOU);
  if (s.pending.length) return all.filter((a) => a.type !== "concede");
  // While setting up, the board reads from here which cards may start; how many you must place is checked on "Siap".
  if (s.phase === "setup") return all.filter((a) => a.type === "setup");
  return step?.kind === "do" ? all.filter((a) => step.allow(a, s)) : [];
}

/** The opponent's next move: pays for its Active Pokémon, evolves it late in the lesson, attacks when it can. */
export function foeMove(s: GameState): Action {
  const pr = s.pending[0];
  if (pr?.kind === "promote") return { type: "resolvePrompt", promptId: pr.id, choice: { kind: "promote", benchIndex: 0 } };
  const legal = legalActions(s, FOE), active = s.players[FOE].active;
  const find = (ok: (a: Action) => boolean) => legal.find(ok);
  return (active && !active.energy.length && find((a) => a.type === "attachEnergy" && a.target === active.id && cardOf(s, a.card).key === "psychic-energy"))
    || (s.turn >= 5 && find((a) => a.type === "evolve" && a.target === active?.id))
    || find((a) => a.type === "attack" && a.index === 1)
    || { type: "endTurn" };
}
