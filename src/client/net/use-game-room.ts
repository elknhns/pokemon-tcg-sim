"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { roomTicket } from "./account";
import { RoomClient, type RoomSnapshot } from "./room-client";

const SERVER_SNAPSHOT: RoomSnapshot = { status: "connecting", seat: null, room: null, game: null, log: [], chat: [], error: null };

/** Connects to a room for as long as the component is mounted. */
export function useGameRoom(code: string): { snap: RoomSnapshot; client: RoomClient } {
  const [client] = useState(() => new RoomClient(code, roomTicket));
  useEffect(() => {
    client.connect();
    return () => client.disconnect();
  }, [client]);
  const snap = useSyncExternalStore(client.subscribe, client.getSnapshot, () => SERVER_SNAPSHOT);
  return { snap, client };
}
