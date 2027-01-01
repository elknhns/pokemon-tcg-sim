"use client";
/** That this is a fan project and not official, and what it keeps about you. Opened from the home page's footer. */
import type { ReactNode } from "react";
import { setCounted, useCounted } from "@/client/seen";
import { openPanel } from "@/client/site";
import { BTN, Dialog, Switch } from "./kit";

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-1.5">
    <h3 className="m-0 font-[family-name:var(--font-dmg)] text-base font-bold">{title}</h3>
    {children}
  </section>
);
const P = ({ children }: { children: ReactNode }) => <p className="m-0 text-sm leading-normal text-[#D5DBEA]">{children}</p>;

export function About() {
  const counted = useCounted();
  return (
    <Dialog title="Tentang Mega Arena" close={() => openPanel(null)}>
      <div className="flex flex-col gap-5">
        <Part title="Proyek penggemar, tidak resmi">
          <P>Mega Arena dibuat oleh penggemar dan gratis. Situs ini tidak berafiliasi dengan, didukung, atau disetujui oleh Nintendo, Creatures, GAME FREAK, maupun The Pokémon Company.</P>
          <P>Pokémon beserta nama, gambar kartu, dan suaranya adalah milik pemegang haknya masing-masing. Pemegang hak yang ingin sesuatu diturunkan bisa menulis lewat Laporkan bug.</P>
        </Part>
        <Part title="Data yang disimpan">
          <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-sm leading-normal text-[#D5DBEA] marker:text-[#4A5577]">
            <li><b>Akun, kalau kamu membuatnya:</b> nama pengguna, kata sandi dalam bentuk acak, deck, dan riwayat game. Emailmu tidak diminta, jadi kata sandi yang lupa tidak bisa dipulihkan.</li>
            <li><b>Jumlah pemain:</b> browsermu membuat nomor acak, lalu mencatat sekali sehari bahwa kamu membuka situs atau bermain. Nama, akun, dan alamat IP tidak ikut dicatat. Nomor itu dihapus setelah 90 hari.</li>
            <li><b>Laporan masalah:</b> kalau ada yang rusak, yang terkirim adalah pesan error, halaman, jenis browser, dan keadaan papan.</li>
            <li><b>Gambar kartu:</b> sebagian dimuat langsung dari TCGdex, jadi situs itu menerima alamat IP-mu, seperti saat kamu membuka situs lain.</li>
          </ul>
        </Part>
        <Switch label="Ikut dihitung sebagai pemain" note="Kalau dimatikan, nomor acak di browser ini dihapus." on={counted} onChange={setCounted} />
        <button type="button" onClick={() => openPanel("bug")} className={BTN}>Laporkan bug</button>
      </div>
    </Dialog>
  );
}
