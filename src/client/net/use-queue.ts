"use client";
import PartySocket from "partysocket";
import { useEffect, useEffectEvent, useState } from "react";
import type { QueueMsg } from "@/server/queue";
import { roomHost } from "./room-client";

/** As in RoomClient: a ping still unanswered at the next one means the link is dead. */
const PING_MS = 10_000;

/** Waits in line for an opponent as long as the component is mounted. Answers "still there?" by itself. */
export function useQueue(onMatch: (code: string) => void): "connecting" | "waiting" | "matched" {
  const [status, setStatus] = useState<"connecting" | "waiting" | "matched">("connecting");
  const matched = useEffectEvent(onMatch);
  useEffect(() => {
    const socket = new PartySocket({ host: roomHost(), party: "queue", room: "main" });
    let heard = true;
    socket.addEventListener("open", () => { heard = true; setStatus("waiting"); });
    socket.addEventListener("close", () => setStatus((s) => (s === "matched" ? s : "connecting")));
    socket.addEventListener("message", (e: MessageEvent) => {
      heard = true;
      if (e.data === "pong") return;
      const m = JSON.parse(String(e.data)) as QueueMsg;
      if (m.t === "offer") return socket.send('{"t":"here"}');
      if (m.t === "gone") return socket.reconnect();
      setStatus("matched");
      socket.close();
      matched(m.code);
    });
    const ping = setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (!heard) { heard = true; return socket.reconnect(); }
      heard = false;
      socket.send("ping");
    }, PING_MS);
    return () => { clearInterval(ping); socket.close(); };
  }, []);
  return status;
}
