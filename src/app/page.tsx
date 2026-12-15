"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { savedName, saveName } from "@/client/net/room-client";

// No 0/O, 1/I/L: codes get read out loud and typed on phones.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ALPHABET[b % ALPHABET.length]).join("");

const noop = () => () => {};

export default function Home() {
  // The saved name lives in localStorage, which the server render can't see:
  // render the form only in the browser so the first paint matches.
  const isClient = useSyncExternalStore(noop, () => true, () => false);
  return isClient ? <HomeForm /> : null;
}

function HomeForm() {
  const router = useRouter();
  const [name, setName] = useState(savedName);
  const [code, setCode] = useState("");
  const go = (c: string) => {
    saveName(name.trim());
    router.push(`/r/${c}`);
  };
  const cleanCode = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-12">
      <h1 className="text-center text-3xl font-bold text-amber-300">Pokémon TCG — Evolusi Mega</h1>
      <label className="flex flex-col gap-1 text-sm">
        Nama kamu
        <input className="rounded bg-slate-800 px-3 py-2" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="Pemain" />
      </label>
      <button className="rounded bg-amber-500 px-4 py-3 font-semibold text-slate-950" onClick={() => go(newCode())}>
        Buat room baru
      </button>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (cleanCode.length === 6) go(cleanCode); }}>
        <input className="flex-1 rounded bg-slate-800 px-3 py-2 uppercase tracking-widest" value={cleanCode} onChange={(e) => setCode(e.target.value)} placeholder="KODE ROOM" />
        <button className="rounded bg-slate-700 px-4 py-2 disabled:opacity-40" disabled={cleanCode.length !== 6}>Gabung</button>
      </form>
      <Link className="text-center text-xs text-slate-500 underline" href="/legacy">versi lama</Link>
    </main>
  );
}
