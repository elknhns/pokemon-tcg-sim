"use client";
/**
 * Sign in / sign up (A1): a button in the header that opens a small dialog.
 * Signed in, your decks sync with the account on every device.
 */
import Link from "next/link";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { account, signIn, signOut } from "@/client/net/account";

export function AccountButton() {
  const me = useSyncExternalStore(account.subscribe, account.get, account.getServer);
  const [open, setOpen] = useState(false);
  if (me.status === "unknown") return <span className="h-9 w-20" aria-hidden />;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="flex h-9 shrink-0 items-center gap-2 rounded-full bg-[#151B2E] px-3 text-[13px] font-semibold text-[#EEF1F8] ring-1 ring-[#2A3350] hover:ring-[#F5C443]/60">
        {me.status === "user" ? (
          <><span className="flex size-6 items-center justify-center rounded-full bg-[#4A3A7A] text-[11px] font-bold">{me.username!.slice(0, 1).toUpperCase()}</span>{me.username}</>
        ) : "Masuk"}
      </button>
      {open && <AccountDialog username={me.username} onClose={() => setOpen(false)} />}
    </>
  );
}

/** `onSignedIn`: what to do instead of closing once someone signed in here. */
export function AccountDialog({ username, onClose, onSignedIn = onClose }: { username: string | null; onClose: () => void; onSignedIn?: () => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const err = await signIn(mode, name.trim(), password);
    setBusy(false);
    if (err) return setError(err);
    onSignedIn();
  };

  const input = "h-11 rounded-xl bg-[#0F1526] px-3.5 text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350] outline-none placeholder:text-[#7E88A3] focus:shadow-[0_0_0_2px_#F5C443]";
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 md:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Akun" onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-sm flex-col gap-4 rounded-t-3xl bg-[#151B2E] p-6 text-[#EEF1F8] md:rounded-3xl">
        {username ? (
          <>
            <p className="text-lg font-bold">Halo, {username}</p>
            <p className="text-sm text-[#A7B0C6]">Deck-mu tersimpan di akun ini dan ikut ke perangkat lain saat kamu masuk.</p>
            <Link href="/riwayat" className="flex h-11 items-center justify-center rounded-2xl bg-[#F5C443] font-bold text-slate-950">Riwayat pertandingan</Link>
            <button type="button" onClick={async () => { await signOut(); onClose(); }}
              className="h-11 rounded-2xl border border-[#2A3350] font-semibold text-[#A7B0C6]">Keluar</button>
          </>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-3">
            <div className="flex rounded-xl bg-[#0F1526] p-1 text-sm font-semibold">
              {(["login", "register"] as const).map((m) => (
                <button key={m} type="button" onClick={() => { setMode(m); setError(null); }}
                  className={`h-9 flex-1 rounded-lg ${mode === m ? "bg-[#2A3350] text-[#F5C443]" : "text-[#A7B0C6]"}`}>
                  {m === "login" ? "Masuk" : "Daftar"}
                </button>
              ))}
            </div>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama pengguna" aria-label="Nama pengguna"
              autoComplete="username" autoCapitalize="none" maxLength={20} required className={input} />
            <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Kata sandi" aria-label="Kata sandi" type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "register" ? 8 : undefined} required className={input} />
            {mode === "register" && <p className="text-xs text-[#7E88A3]">3–20 karakter (huruf, angka, _). Kata sandi minimal 8 karakter.</p>}
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <button type="submit" disabled={busy} className="h-12 rounded-2xl bg-[#F5C443] font-bold text-slate-950 disabled:opacity-50">
              {busy ? "Sebentar…" : mode === "login" ? "Masuk" : "Buat akun"}
            </button>
            <p className="text-center text-xs text-[#7E88A3]">Tanpa akun pun kamu tetap bisa main; deck disimpan di browser ini.</p>
          </form>
        )}
      </div>
    </div>
  );
}
