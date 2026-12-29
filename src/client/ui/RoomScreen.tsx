"use client";
/**
 * Room page router: waiting room → deck pick → coin flip → board.
 *   lobby, one seat filled      → WaitingRoom
 *   lobby, both seats           → DeckSelect (pick + lock = room `ready`)
 *   game phase "chooseFirst"    → CoinFlip
 *   anything later              → GameScreen
 * A spectator (both seats taken) waits through the lobby and coin flip, then watches the board.
 */
import { useInGame } from "@/client/site";
import { useEffect, useState, type ReactNode } from "react";
import type { RoomClient, RoomSnapshot } from "@/client/net/room-client";
import { useGameRoom } from "@/client/net/use-game-room";
import { GameScreen } from "./game/GameScreen";
import type { Exit } from "./game/Result";
import { CoinFlip } from "./lobby/CoinFlip";
import { DeckSelect } from "./lobby/DeckSelect";
import { Loading } from "./Loading";
import { loadDeckThumbs, warmLobby } from "./lobby/lobby-art";
import { useReady } from "./preload";
import { useAwake } from "./use-awake";
import { BackBar, Shell } from "./lobby/parts";
import { WaitingRoom } from "./lobby/WaitingRoom";
import { sfxLater } from "@/client/audio/sfx";

/** The deck pick waits at most this long for its thumbnails. */
const THUMBS_WAIT_MS = 1500;

export function RoomScreen({ code }: { code: string }) {
  return <RoomScreens code={code} {...useGameRoom(code)} />;
}

/** A room's screens, wherever it runs: on the server, or in this browser against the computer. */
export function RoomScreens({ code, snap, client, onSettled, exit }: { code: string; snap: RoomSnapshot; client: RoomClient; onSettled?: (version: number) => void; exit?: Exit }) {
  const r = snap.room;
  useEffect(() => warmLobby(), []);
  useInGame();
  useAwake(!!r && r.phase !== "finished", snap);
  const thumbs = useReady(loadDeckThumbs, THUMBS_WAIT_MS);
  // `kind` names the screen: a change of it plays the curtain.
  const [kind, screen] = ((): [kind: string, screen: ReactNode] => {
    const game = r && r.phase !== "lobby" ? snap.game : null;
    const tossed = game && game.view.phase !== "chooseFirst";
    if (!r) return ["loading", <Connecting key="c" code={code} />];
    if (tossed) return ["game", <GameScreen key="g" snap={snap} client={client} code={code} onSettled={onSettled} exit={exit} />];
    if (snap.spectator) {
      const names = r.seats.map((s, i) => s?.name ?? `Pemain ${i + 1}`).join(" vs ");
      return ["notice", <Notice key="n" code={code} text={`Room ini sudah penuh, kamu menonton ${names}. Papan muncul begitu game dimulai.`} />];
    }
    if (game) return ["coin", <CoinFlip key="c" snap={snap} client={client} code={code} />];
    if (snap.seat === null || !r.seats[snap.seat]) return ["notice", <Notice key="n" code={code} text="Room ini sudah penuh." />];
    if (!r.seats[1 - snap.seat]) return ["waiting", <WaitingRoom key="w" snap={snap} code={code} />];
    if (!thumbs) return ["loading", <RoomLoading key="l" code={code} text="Menyiapkan deck…" />];
    return ["decks", <DeckSelect key="d" snap={snap} client={client} code={code} />];
  })();
  return (
    <>
      {screen}
      {/* A new screen fades in from the background colour (an overlay, so the board's own layers stay untouched). */}
      {kind !== "loading" && <div key={kind} className="curtain pointer-events-none fixed inset-0 z-[90] bg-[#0B1020]" aria-hidden />}
      <ErrorToast error={snap.error} />
    </>
  );
}

/** Longer than this without an answer, and the player is told what may be wrong (it keeps trying). */
const SLOW_MS = 8000;

function Connecting({ code }: { code: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(t);
  }, []);
  if (!slow) return <RoomLoading code={code} text="Menghubungkan ke room…" />;
  return (
    <RoomLoading code={code} text="Belum tersambung ke server room. Cek internetmu, atau coba jaringan lain." action={
      <button type="button" onClick={() => location.reload()} className="h-11 rounded-xl bg-[#F5C443] px-6 text-sm font-bold text-[#1A1404] active:scale-[.98]">Coba lagi</button>
    } />
  );
}

const RoomLoading = ({ code, text, action }: { code: string; text: string; action?: ReactNode }) => (
  <Loading text={text} action={action}><div className="relative mx-auto w-full max-w-md px-5 pt-3"><BackBar title={`Room ${code}`} /></div></Loading>
);

function Notice({ code, text }: { code: string; text: string }) {
  return (
    <Shell>
      <BackBar title={`Room ${code}`} />
      <p className="text-[#A7B0C6]">{text}</p>
    </Shell>
  );
}

function ErrorToast({ error }: { error: RoomSnapshot["error"] }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  // A refused action buzzes once, as it shows (not again for an old error on a remount).
  const at = error?.at ?? 0;
  useEffect(() => (at && Date.now() - at < 1500 ? sfxLater("error", 0) : undefined), [at]);
  if (!error || now - error.at > 4000) return null;
  return <p role="alert" className="fixed top-3 left-1/2 z-[60] -translate-x-1/2 rounded-lg bg-red-900/90 px-3 py-2 text-sm text-white shadow-lg">{error.reason}</p>;
}
