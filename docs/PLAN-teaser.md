# Rencana video teaser

Status: **backlog** sejak 2027-01-01, dilanjutkan setelah perbaikan tampilan arena. Ditulis 2026-12-31.

Sudah ada contoh 25 detik (versi 2) di folder terpisah `~/mega-arena-teaser` (`out/contoh.mp4`). Arah yang diminta: tonjolkan kartu andalan dan strategi tiap Deck Taktik, bukan tipe serangan. Tiap deck 3 bar: kartu andalan, strategi di papan, hasilnya. Ini menggantikan bar 9–14 di tabel bawah. Setelah arena baru selesai, semua adegan perlu direkam ulang (`rekam/strategi.mjs`).

## Ringkasnya

- **Pesan:** "Main TCG lawan siapa pun, langsung dari browser."
- **Durasi:** 40 detik. Versi pendek 15 detik untuk media sosial.
- **Ukuran:** 1920×1080 dan 1080×1920, 60 fps.
- **Suara:** musik dan efek suara game saja, tanpa narasi. Teks pendek berbahasa Indonesia, paling banyak 5 kata per layar.
- **Rasa:** pertandingan. Potongan cepat tepat di ketukan, lalu satu jeda hening sebelum serangan penentu.

## Musik

Lagu battle milik game sendiri, "Serangan Kilat", 168 BPM. Musiknya dibuat kode kita, jadi tidak ada urusan izin. Satu bar = 1,43 detik, 28 bar = 40 detik. Semua potongan gambar jatuh di awal bar.

## Alur

| Bar | Detik | Gambar | Teks |
|---|---|---|---|
| 1–2 | 0–2,9 | Gelap. Koin dilempar, berputar, jatuh tepat di ketukan | SIAP BERTANDING? |
| 3–4 | 2,9–5,7 | Kocok deck, kartu dibagikan, kedua Pokémon terbuka | (kosong) |
| 5–8 | 5,7–11,4 | Satu giliran utuh: seret Energi, seret evolusi, papan menyala | SERET. EVOLUSI. SERANG. |
| 9–12 | 11,4–17,1 | Rentetan serangan dari 4 tipe, satu per bar | KARTU & EFEK SUNGGUHAN |
| 13–14 | 17,1–20 | Phantom Dive: kerusakan disebar ke Bangku | ATUR STRATEGIMU |
| 15–17 | 20–24,3 | Editor deck, card back sendiri, 12 deck turnamen | 1.900+ KARTU. RAKIT DECKMU. |
| 18–20 | 24,3–28,6 | Layar dibagi dua: laptop lawan HP, papan yang sama | LAWAN TEMAN, ORANG BARU, ATAU KOMPUTER |
| 21 | 28,6–30 | **Musik berhenti.** Sisa 1 Hadiah, HP lawan tipis | SATU HADIAH LAGI |
| 22–24 | 30–34,3 | Serangan Mega penuh, KO, Hadiah terakhir, layar menang | (kosong) |
| 25–28 | 34,3–40 | Logo, alamat situs | MAIN GRATIS. TANPA INSTAL. |

Tiga detik pertama tidak memakai logo, supaya orang tidak menggeser videonya.

Versi 15 detik: bar 1–2, 9–12, 21–24, lalu logo.

## Cara membuatnya

1. **Adegan** dari papan uji yang sudah ada (`/dev/sandbox`), jadi kartu dan hasilnya bisa diatur dan diulang persis. Adegan online dua layar dari room lokal.
2. **Rekam** per frame dari browser pada 60 fps, supaya animasi tidak patah-patah.
3. **Musik** dirender dari kode musik game menjadi file audio.
4. **Susun** dengan Remotion: teks, potongan, dan ketukan ditulis sebagai kode, jadi versi 16:9, 9:16, dan 15 detik keluar dari satu sumber. Gratis untuk perorangan dan sudah membawa ffmpeg sendiri. Dipasang di folder terpisah, bukan di dalam game.

Pilihan lain: rekam layar lalu edit di CapCut. Lebih cepat untuk sekali jadi, tetapi ketukannya disetel manual dan tiap ubahan game berarti mengedit ulang.

## Risiko: hak cipta

Video publik menampilkan gambar kartu, nama Pokémon, dan suara resminya. Pemegang haknya pernah menurunkan proyek penggemar, misalnya forum Relic Castle pada Maret 2024. Ini bukan nasihat hukum.

- Cantumkan "Proyek penggemar, tidak berafiliasi dengan The Pokémon Company, Nintendo, Creatures, atau GAME FREAK" di akhir video dan di situs.
- Jangan pakai logo Pokémon, iklan, donasi, atau monetisasi.
- Matikan suara Pokémon asli di video; pakai efek suara kita saja.
- Versi portofolio yang lebih aman: sorot papan, animasi, dan mesin aturannya, dengan gambar kartu dikaburkan.

## Tahapan

1. **Contoh 10 detik** (bar 9–12 dan 21–24) dengan musik, untuk menyetujui rasanya.
2. Rekam semua adegan dan susun versi 40 detik.
3. Turunkan versi tegak dan 15 detik.

Rekam setelah versi 1.1.0 rilis, supaya video menampilkan cara main seret yang baru, dan saat server gambar kartu resmi sudah pulih.

## Sumber

- [Lisensi Remotion](https://www.remotion.dev/docs/license/faq), [ffmpeg bawaan](https://www.remotion.dev/docs/cli/ffmpeg)
- [Relic Castle diturunkan](https://www.gamesradar.com/after-almost-10-years-unofficial-pokemon-website-known-for-sharing-fan-made-games-shuts-down-after-reportedly-receiving-a-dmca-takedown-notice)
