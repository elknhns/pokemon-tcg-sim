import Link from "next/link";

export default function NoSuchDeck() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-3 px-5 text-center text-[#EEF1F8]">
      <h1 className="m-0 font-[family-name:var(--font-dmg)] text-2xl font-bold">Deck tidak ditemukan</h1>
      <p className="m-0 text-sm text-[#A7B0C6]">Link ini mungkin terpotong saat disalin. Minta temanmu mengirimnya lagi.</p>
      <Link href="/" className="mt-2 flex h-11 items-center rounded-xl bg-[#F5C443] px-6 text-sm font-bold text-[#1A1404]">Ke beranda</Link>
    </main>
  );
}
