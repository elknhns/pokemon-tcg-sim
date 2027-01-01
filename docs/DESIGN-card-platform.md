# Desain: platform kartu untuk rotasi H/I/J

Status: **draft, spike selesai (§13): rekomendasi direvisi ke LLM-first** · konteks: M2 selesai untuk 64 kartu dengan DSL tulis-tangan; pertanyaannya apakah pendekatan itu bertahan untuk seluruh Standard (regulation H, I, J) dan seterusnya.

## 1. Ukuran masalah (diukur, bukan ditebak)

Data dari TCGdex GraphQL (`regulationMark` H/I/J), diambil 2026-12-14:

| | Jumlah |
|---|---|
| Printing (termasuk reprint, alt art) | 3.382 |
| **Kartu fungsional** (nama + teks + HP sama = 1 kartu) | **2.197** — Pokémon 1.933, Trainer 245 (Item 91, Supporter 83, Tool 37, Stadium 34), Energy 19 |
| Kartu tanpa teks efek sama sekali (vanilla) | 322 |
| Teks efek (attack 1.851, ability 327, trainer/energy 248) | 2.426 |
| Teks efek yang benar-benar berbeda | 1.479 |
| Kalimat efek | 3.420 |

Seberapa berulang teksnya (angka & tipe dinormalisasi jadi placeholder):

| Kalau kita dukung… | Kartu yang 100% tercakup |
|---|---|
| 50 template kalimat persis teratas | 838 (38%) |
| 200 template | 1.154 (53%) |
| 800 template | 1.721 (78%) |
| 60 *keluarga klausa* (3 kata awal: "Search your deck…", "During your opponent's next turn…") | ≤ 1.671 (76%) |
| 120 keluarga klausa | ≤ 1.933 (88%) |

Template teratas: "Then, shuffle your deck." (208), "Flip a coin." (177), "This Pokémon also does N damage to itself." (79), "Flip N coins." (76), "Heal N damage from this Pokémon." (47)…

**Kesimpulan data**
1. Kata-katanya ekor panjang (961 dari 1.215 template teks-utuh muncul sekali), jadi **"cocokkan teks persis → efek" tidak cukup**.
2. *Struktur*nya sangat berulang: 120 keluarga klausa membentuk ≤ 88% kartu. Yang bervariasi adalah argumennya (filter, jumlah, tujuan), dan itu persis bentuk DSL kita (`choose` + `Filter` + `move`).
3. Unit kerja yang mahal bukan "kartu" (2.197), tapi **primitif mekanik** (ratusan) plus **verifikasi** tiap kartu. Menulis 2.197 skrip dengan tangan memang tidak masuk akal; menulis ~150–250 primitif masih masuk akal.

## 2. Prinsip yang dipertahankan

- **Kartu = data, aturan = kode.** Engine tidak pernah punya `if (card === "x")`. Ini sudah terbukti di M2: 0 custom.
- **Deterministik & bisa di-replay.** Server lockstep, replay, dan anti-cheat butuh `applyAction` murni. Jadi tidak ada interpretasi teks atau LLM saat game berjalan.
- **Teks EN dari TCGdex = sumber mekanik**, nama/gambar ID dilapis di atasnya (sudah begitu di M0).
- **Kartu yang belum terverifikasi tidak bisa dimainkan**, bukan dimainkan dengan efek salah.

## 3. Opsi authoring kartu

| Opsi | Cara | Plus | Minus | Vonis |
|---|---|---|---|---|
| A. Tulis tangan (sekarang) | Orang menulis DSL per kartu | Paling akurat per kartu | ~1.500 teks unik; tidak mengikuti rilis set tiap ~3 bulan | Hanya untuk ekor yang sulit |
| B. **Compiler teks → DSL** (aturan/grammar) | Parser per keluarga klausa: "Search your deck for up to N ‹filter› and put them ‹dest›" → `choose`+`move` | Deterministik, gratis dijalankan ulang, set baru otomatis sebagian besar | Grammar perlu dibangun; ekor panjang tetap ada | **Inti** |
| C. **LLM drafting offline** | LLM membaca teks + skema DSL + contoh, menghasilkan DSL; disimpan & direview | Murah, cepat untuk ekor panjang | Bisa salah dengan percaya diri; perlu verifikasi | **Untuk sisa yang gagal di-compile** |
| D. LLM saat runtime | Teks diinterpretasi saat dimainkan | Tanpa authoring | Non-deterministik, lambat, mahal, bisa dimanipulasi, merusak lockstep | **Tolak** |
| E. Pakai dataset efek orang lain | Ambil efek terstruktur dari proyek lain | Hemat kerja | PokeSim cuma ~29 kartu kita & PHP-spesifik; dataset efek mesin terbuka yang lengkap untuk H/I/J belum ketemu (perlu dicek lagi); lisensi | Cek, jangan diandalkan |
| F. Kode per kartu (JS fungsi) | Tiap kartu = fungsi | Fleksibel | Tidak bisa dianalisis, tidak bisa di-review massal, bug menyebar | Tolak, kecuali escape hatch yang dihitung |

~~Rekomendasi awal: B + C + A~~ → **Setelah spike (§13): C sebagai jalur utama, B kecil sebagai pemeriksa independen, A untuk sisa.** Semua hasilnya tetap **data DSL yang di-commit dan direview**. LLM adalah alat bantu penulis, bukan runtime.

## 4. Pipeline kartu yang diusulkan

```
TCGdex ──ingest──▶ cards.raw (per set) ──normalize──▶ teks kalimat + metadata
                                               │
                     ┌─────────────────────────┴─────────────────────────┐
                     ▼                                                   ▼
             compile (grammar)                                 belum ter-parse
                     │                                                   │
                     │                                     LLM draft (offline, batch)
                     ▼                                                   ▼
                          DSL kandidat + sumber (compiled / llm / manual)
                                               │
                                   verify (otomatis, lihat §5)
                                               │
                                review (manusia, status per kartu)
                                               │
                         publish: card pack berversi + hash
```

- **Ingest**: perluas `scripts/build-decks.ts` jadi ingest per set via GraphQL (sudah terbukti di analisis ini: 1 query per 250 kartu).
- **Compile**: modul per keluarga klausa, masing-masing `match(kalimat) → Step[] | null`. Urutan prioritas diambil dari tabel frekuensi di §1, jadi tiap modul baru langsung menaikkan cakupan yang terukur.
- **LLM draft**: prompt = skema DSL (JSON Schema dari `effects/types.ts`) + 64 kartu M2 sebagai contoh. Output harus lolos validasi skema; kalau butuh primitif yang tidak ada, LLM menulis `{ op: "unsupported", need: "…" }`. Itu jadi **backlog primitif**, bukan kode liar.
- **Status per kartu** disimpan di git (`cards/<set>/<no>.json`: `dsl`, `source`, `verified`, `reviewedBy`). Diff ter-review di PR; tidak perlu DB.
- **64 kartu M2 = golden set**: compiler/LLM harus menghasilkan perilaku yang sama dengan skrip tulis-tangan. Itu ukuran akurasi pertama.

## 5. Verifikasi (yang membuat skala ini aman)

| Level | Apa | Otomatis? |
|---|---|---|
| L0 Skema | DSL valid, referensi var terdefinisi, primitif ada | Ya |
| L1 Smoke | Tiap attack/ability/trainer dijalankan di papan sintetis acak: tidak crash, invarian terjaga (60 kartu, bench ≤ 5, dll.) | Ya |
| L2 Teks balik | DSL di-*render* kembali ke kalimat Inggris (`describe()` per primitif) lalu dibandingkan dengan teks asli; beda besar = tandai | Ya (bandingkan), review manusia untuk yang ditandai |
| L3 Properti dari teks | Kalimat yang dikenali compiler juga menghasilkan *assertion*: "Draw N cards" → tangan +N (kalau deck cukup); "N damage to itself" → damage sendiri +N | Ya |
| L4 Fuzz | `npm run sim` dengan deck acak legal dari pool yang terverifikasi | Ya |
| L5 Review | Manusia membaca teks + render balik untuk kartu bersumber LLM/ekor | Manual, tapi cepat karena L2 |

Status kartu: `missing → drafted → verified (L0–L4) → reviewed`. Hanya `reviewed` (atau `compiled`+`verified` untuk template yang sudah dipercaya) yang **legal di deck builder**.

## 6. Engine: apa yang harus berubah sebelum pool penuh

DSL M2 cukup untuk 4 deck, tapi pool H/I/J memunculkan kategori yang belum ada. Lebih murah mendesainnya sekarang daripada menambalnya kartu per kartu:

1. **Registry primitif**: tiap op = satu modul `{ schema, exec, describe, propertyTests }`, bukan satu `switch` besar. Menambah primitif tidak menyentuh interpreter.
2. **Event bus + trigger**: `onKnockOut`, `onEvolve`, `onAttach`, `onPlay`, `betweenTurns`, `onDamaged`; trigger kartu didaftarkan sebagai data.
3. **Replacement / prevention**: "prevent all damage and effects of attacks", "takes N less damage during opponent's next turn", "Defending Pokémon can't retreat": efek berdurasi yang menempel ke Pokémon/pemain dengan sumber dan masa berlaku (generalisasi `GameState.effects`).
4. **Lapisan modifier + suppression**: Ability lock, Tool lock, Stadium yang mematikan Ability tertentu. Modifier perlu mencatat sumbernya supaya bisa "dimatikan" (mirip *layers* di MTG).
5. **Indirection attack**: "use one of this Pokémon's / your Pokémon's attacks", Technical Machine (Tool yang memberi attack).
6. **Stadium** (34 kartu) dan **once-per-game** (ACE SPEC sudah, Tera/aturan lain sesuai kartu).
7. **Rule box & tag**: ex, Mega ex, Tera, Ancient/Future, dsb. sebagai atribut data untuk filter.

## 7. Data & penyimpanan: perlu DB?

| Data | Sifat | Tempat yang diusulkan | Alasan |
|---|---|---|---|
| Card pack (mekanik + DSL + nama ID) | Read-only, berversi, ~1,4 MB mentah untuk H/I/J (ratusan KB gzip) | **File statis berversi** (`cardpack@<hash>.json`) di repo → Workers static assets | Dibaca engine di server & klien; tidak ada query runtime; versi dipin per room |
| Gambar kartu | Besar, statis | Workers static assets / R2 | Tidak cocok di DB |
| State game live | Sering ditulis, per room | **Durable Object storage** (SQLite bawaan DO) | Sudah rencana M3 |
| Akun, deck tersimpan, riwayat match, replay | Relasional, lintas room | **D1** (nanti, saat fitur akun) | SQLite managed di Cloudflare, free tier |
| Status authoring kartu | Dikerjakan developer | **Git** (JSON per kartu) | Review, diff, blame; DB malah menyembunyikan perubahan |
| Pencarian kartu di deck builder | 2.197 kartu | Index di klien (filter in-memory) | Terlalu kecil untuk butuh DB |

**Jawaban singkat: tidak perlu DB untuk kartu.** Card data adalah *build artifact* yang dikunci versinya; menaruhnya di DB menambah latensi dan risiko versi berbeda antara server, klien, dan replay. DB (D1) baru dibutuhkan untuk **data pengguna** (akun, deck, history), di milestone terpisah. Supabase tidak perlu kalau tetap di Cloudflare.

Detail penting: **room mem-pin versi card pack** (`cardpackHash` di `GameState`). Perbaikan kartu tidak mengubah game yang sedang berjalan, dan replay lama tetap bisa diputar.

## 8. Format, legalitas, rotasi

- `formats.json`: `{ id: "standard-2027", marks: ["H","I","J"], banned: [...], aceSpecLimit: 1 }`, cukup data.
- Deck legal = lolos `deckProblems` **dan** semua kartunya berstatus playable. Cakupan parsial pun langsung bisa dirilis.
- Rotasi = ganti daftar `marks`; kartu lama tetap ada di pack untuk replay/format Expanded.

## 9. Prioritas: kartu mana dulu

Tidak semua 2.197 kartu dimainkan orang. Urutan yang masuk akal:
1. Kartu dari produk resmi ID yang ditargetkan (seperti 4 deck sekarang).
2. Kartu terbanyak di decklist turnamen (sumber publik seperti Limitless). *Perlu divalidasi*: seberapa kecil himpunan yang menutup, misalnya, 90% deck meta.
3. Sisanya mengikuti cakupan compiler secara alami.

## 10. Lokalisasi ID (risiko)

Produk Indonesia memakai set wilayah Asia. Penomoran dan komposisi set bisa beda dari set EN di TCGdex. M0 sudah mencocokkan lewat fingerprint (HP + damage), dan itu harus dijadikan langkah umum dengan antrean manual untuk yang ambigu. **Pertanyaan terbuka:** sumber daftar kartu ID per set untuk H/I/J (apakah situs resmi ID punya halaman list seperti untuk deck Taktik?).

## 11. Risiko

| Risiko | Mitigasi |
|---|---|
| LLM menghasilkan efek yang "kelihatan benar" tapi salah | Tidak pernah langsung playable; L2 render-balik + L3 properti + review |
| Grammar compiler membengkak | Satu modul per keluarga klausa, diprioritaskan menurut frekuensi terukur; berhenti di titik ekor yang lebih murah via LLM |
| Interaksi aneh antar-kartu (lock + trigger) | Bangun §6 (event bus, layers) sebelum pool penuh; fuzz lintas deck |
| Teks TCGdex salah/typo | Override per kartu di repo (PokeSim juga punya daftar koreksi TCGdex) |
| Rilis set baru tiap ~3 bulan | Pipeline dijalankan ulang; laporan cakupan per set baru |

## 12. Rencana yang diusulkan

**Spike dulu (1–2 hari, buang-pakai), sebelum mengubah milestone:**
1. Ingest H/I/J → `cards.raw`.
2. Compiler untuk ~30 keluarga klausa teratas → ukur % kartu yang **tercompile penuh** (angka §1 hanya batas atas).
3. LLM draft untuk ~50 kartu ekor + 64 kartu golden → ukur akurasi terhadap skrip tulis-tangan.
4. Keputusan go/no-go berdasarkan dua angka itu.

**Kalau spike positif, urutan milestone:**

| | Isi |
|---|---|
| M3 | Room server (tetap prioritas; API engine sudah stabil) |
| C1 | Refactor DSL → registry primitif + `describe()` + JSON Schema; 64 kartu tetap lulus |
| C2 | Engine §6: event bus, replacement/prevention, layers & suppression, Stadium |
| C3 | Pipeline: ingest → compile → LLM draft → verify L0–L4 → status di git; laporan cakupan per format |
| C4 | Card pack berversi + pin di room; deck builder hanya kartu playable |
| C5 | Iterasi cakupan menurut prioritas §9 |
| M4/M5 | UI & polish (seperti rencana) |
| A1 | Akun + D1 (deck tersimpan, history, replay), kalau dibutuhkan |

Track C bisa berjalan paralel dengan M3/M4 karena kontraknya hanya `GameState` + card pack.

## 13. Hasil spike (2026-12-14)

Kode buang-pakai di `spike/` (tidak di-commit): `compile.ts` (compiler klausa), `measure.ts`, `golden.test.ts` (menjalankan 72 test kartu M2 dengan `SCRIPTS` diganti hasil draf), `diff-golden.ts`. LLM = subagent Sonnet; draf golden dibuat **buta** (tidak boleh membaca `cards.ts` / test).

### 13.1 Compiler klausa (~70 aturan)

| Pool H/I/J (2.197 kartu) | |
|---|---|
| Vanilla | 322 (15%) |
| Ter-compile penuh, DSL sekarang | 390 (18%) |
| Ter-compile penuh, butuh primitif baru | 312 (14%) (coin flip 198, prevent/reduce damage next turn 43, bench damage 19, …) |
| **Gagal** | **1.173 (53%)**: 1.268 kalimat unik tak dikenali; 838 kartu gagal hanya karena 1 kalimat |

Per kategori (penuh/total): Pokémon 969/1.933 · Item 26/91 · Supporter 19/83 · Tool 5/37 · Stadium 3/34. Golden 64: hanya 30/57 ter-parse penuh; **37/72** test lulus.

→ Compiler kuat di kalimat attack yang umum, lemah di Ability/Trainer. Setiap aturan baru menambah sedikit kartu (ekor panjang). **Tidak layak jadi jalur utama.**

### 13.2 LLM drafting

| | Hasil |
|---|---|
| Golden 57 (primitif sudah ada di DSL) | **71/72 test lulus**; 41/57 identik struktural; 8 beda tapi setara; **0 efek salah**; 9 kartu dengan satu kelas kesalahan yang sama: lupa syarat "tidak bisa dimainkan kalau tidak ada efek" (Boss's Orders, Switch, Energy Retrieval, …) |
| Tail 50 (kartu yang gagal di-compile) | 10 full · 12 partial · 28 unsupported (menyebut primitif yang kurang). Dari 10 "full": **9 benar, 1 salah halus** (bench damage pakai `rawDamage` → mengabaikan efek di defender, karena DSL belum punya op bench-damage) |

Catatan jujur: angka golden adalah **batas atas**. DSL dibuat persis untuk 64 kartu itu dan komentar di `types.ts` menyebut beberapa nama kartu.

### 13.3 Kesimpulan

1. **Menerjemahkan teks bukan bottleneck.** Kalau primitifnya ada, LLM hampir selalu benar. Bottleneck = **cakupan primitif engine**: 28/50 kartu tail butuh hal yang belum ada, dan daftar kebutuhannya juga ekor panjang (banyak yang hanya dipakai 1 kartu: Stadium kontinu, evolve-from-deck, filter nama/tag, efek bertahan "prevent damage from Basic", dsb.).
2. **LLM-first, compiler sebagai pemeriksa.** Compiler kecil (~30 aturan teratas) tetap berguna sebagai derivasi independen: kalau compiler dan LLM menghasilkan DSL yang sama → kandidat auto-approve; beda → review manusia.
3. **Satu kelas kesalahan bisa dihapus di engine, bukan di kartu.** Aturan umum: Trainer tidak bisa dimainkan kalau `choose` wajib pertamanya tidak punya opsi. Ini menghapus 9/9 kesalahan golden tanpa menyentuh data kartu.
4. **LLM cenderung memakai primitif "yang paling mirip"** saat yang tepat tidak ada (kasus Blizzard). Mitigasi: prompt wajib menandai `partial` kalau ragu, L2 render-balik, dan menambah primitif yang sering dicari.
5. **DB tetap tidak diperlukan untuk kartu** (kesimpulan §7 tidak berubah).

### 13.4 Pipeline yang direvisi

1. Ingest set → teks EN.
2. **LLM draft** semua kartu (batch, offline) → `{ verdict, script, missing[] }`.
3. Compiler kecil sebagai pemeriksa → setuju/tidak.
4. Verifikasi L0–L4 + render-balik (L2).
5. `missing[]` dari seluruh pool → **backlog primitif berperingkat** (jumlah kartu × popularitas meta). Implementasi primitif sesuai peringkat → re-draft kartu yang menunggu primitif itu.
6. Review manusia untuk yang tidak auto-approve.

### 13.5 Milestone (revisi dari §12)

| | Isi |
|---|---|
| M3 | Room server (tidak berubah) |
| C1 ✅ | Registry primitif + `describe()` + JSON Schema; aturan playability umum (§13.3.3); op bench-damage, coin flip, timed defensive effects (paling sering di `missing`) — lihat §13.6 |
| C2 ✅ | Engine §6 (event bus, layers/suppression, Stadium) — lihat §13.7 |
| C3 ✅ | Pipeline §13.4 untuk seluruh H/I/J; laporan cakupan + backlog primitif — pipeline, ingest, dan draft LLM seluruh 20 set ✅: 64% Standard playable (1.457/2.291), lihat §13.8 |
| C4 ✅ | Card pack berversi + deck builder "playable only" — pack 1.457 kartu, pin per room, deck builder `/deck`, L4 fuzz; lihat §13.9 |
| C5b ✅ | Pack hanya kartu terbitan Indonesia, dengan nama/teks/gambar Indonesia — lihat §13.11 |
| C5+ | Kerjakan backlog primitif menurut peringkat meta — gelombang 1 ✅: 71% Standard playable (1.628/2.288), lihat §13.10 |

Perkiraan kasar setelah C1: kartu yang langsung playable ≈ vanilla + yang tidak butuh primitif baru ≈ 40–50% pool. Sisanya bergantung pada backlog primitif; urutan meta (§9) menentukan seberapa cepat deck nyata bisa dimainkan.

### 13.6 Status C1 (2026-12-16) ✅

- **Registry** `src/engine/effects/registry.ts`: setiap primitif (`STEPS`, `AMOUNTS`, `CONDS`, `TIMED`, `MODIFIERS`) terdaftar dengan `schema` (JSON Schema), `describe()` (render balik ke teks EN mirip kartu) dan `example`. Peta registry di-type lengkap terhadap union DSL → menambah primitif di `types.ts` tanpa mendaftarkannya = error compile.
  - `cardScriptSchema()` = skema lengkap untuk prompt LLM; `validateScript(draft)` memeriksa draf dengan validator subset JSON Schema kecil (`schema.ts`, tanpa dependensi), error berpath (`$.trainer.steps[0]: missing "n"`). `markUsed` (internal) tidak ditawarkan ke draf.
  - `describeScript` / `describeCard` = bahan L2: 64 kartu ter-render tanpa referensi variabel yang tak terselesaikan. Contoh: Switch → *"Choose 1 of your Benched Pokémon. Switch your Active Pokémon with the chosen Benched Pokémon."*
- **Aturan playability umum** `effects/playability.ts` (dipanggil `trainerBlocked`): Trainer tidak bisa dimainkan kalau salah satu `choose` wajib (`min ≥ 1`) di awal skrip — sebelum step pertama yang mengubah game — punya opsi < `min` (kartu yang dimainkan tidak dihitung; `max` yang tak mencapai `min`, mis. Bangku penuh, juga memblokir). `cond` tulis-tangan dihapus dari Boss's Orders, Switch, Prime Catcher, Energy Retrieval, Energy Recycler, Night Stretcher, Rare Candy, Iris's Fighting Spirit, Ultra Ball, Wondrous Patch. Yang tetap: syarat yang bukan "pilihan kosong" (Special Red Card, Naveen, Poffin/Trolley dengan `min 0`).
- **Primitif baru**:
  - `benchDamage { targets: "oppBench" | "myBench" | {var}, amount }` — damage serangan ke Bangku lewat `dealAttackDamage`: tanpa W/R dan bonus penyerang, tapi efek di defender berlaku (Diamond Coat, shield). Target yang ada di Arena dilewati. Menggantikan pola salah `rawDamage` dari spike.
  - `flip { as, count?, untilTails? }` + Amount `{ heads }` + Cond `{ heads, eq/gte/lte }` — N koin, "sampai tails", cabang heads/tails; event `coin` per lemparan; preview damage jadi "N+".
  - TimedEffect `damageShield { amount?, from?: Filter, duration: "oppNextTurn" }` — kurangi N atau cegah semua damage serangan ke Pokémon ini selama giliran lawan berikutnya, opsional hanya dari penyerang yang cocok ("from Basic Pokémon"). Dihitung sesudah W/R (masuk preview dan rincian log), berakhir saat Pokémon meninggalkan Arena atau berevolusi (`leaveActiveEffects`). Chip di `Buffs.tsx`.
- Test: `effects/primitives.test.ts` (25 test: contoh tiap primitif valid + ter-render, validasi draf salah, aturan playability, ketiga primitif lewat engine penuh). Harness test dipindah ke `effects/testkit.ts`. 199 test lulus, coverage 64/64, `npm run sim -- 20` tanpa pelanggaran.
- Belum (kandidat C2/C5): efek bertahan lain dari `missing` (`cantRetreat`, "prevent all effects of attacks"), dan `cantAttack` lama masih tidak berakhir saat Pokémon mundur (aturan resmi: berakhir).

### 13.7 Status C2 (2026-12-16) ✅

Cakupan: §6.2 (event bus), §6.3 (sebagian: efek yang menempel ke Pokémon), §6.4 (lapisan + suppression), §6.6 (Stadium). §6.5 (indirection attack / TM) dan §6.7 (tag Tera/Ancient/Future) belum.

- **Event bus** `effects/triggers.ts`: Ability `kind: "trigger"` dengan `on` = `evolvedInto` (termasuk Rare Candy) · `energyAttached` (var `energy`) · `damagedByAttack` (di Arena, var `attacker`) · `knockedOut` (hanya oleh damage serangan lawan, var `attacker`) · `checkup`. `optional: true` = "you may" (konfirmasi dulu). Pembatas penggunaan hanya kalau kartu menyebutnya (`oncePerTurn`, `sharedLimit`).
  - Timing: trigger tidak pernah menyela efek yang memicunya. Frame-nya diselipkan *di bawah* frame yang sedang jalan, jadi mulai setelah serangan/Trainer itu selesai, sesuai urutan kartu.
  - Knock Out oleh serangan: trigger diselesaikan (setelah Hadiah diambil) **sebelum** Pokémon Checkup. Caranya lewat continuation baru `"checkup"` (`betweenTurns`). Kalau tidak ada trigger, urutan event persis seperti sebelumnya.
- **Lapisan + suppression**: modifier `suppress { what: "abilities" | "tools", who, filter, whileActive }`. Lapisan 1 = Stadium dan Tool. Lapisan 2 = Ability yang men-suppress, berlaku hanya kalau lapisan 1 tidak mematikannya. Sengaja tanpa fixpoint (dua Ability pengunci tidak saling mematikan), dan Ability tidak pernah mematikan Ability di Pokémon-nya sendiri. Dipakai di semua query modifier (`sourcedMods`), Ability aktif/onBench (pesan "dimatikan oleh …"), dan trigger.
- **Stadium**: lewat aksi `playTrainer` yang sudah ada. Satu per giliran, tidak boleh nama yang sama dengan yang sedang di arena, tidak terkena Item lock. Stadium lama masuk discard pemiliknya. `GameState.stadium` dan `TurnFlags.stadiumPlayed/stadiumUsed` opsional, jadi state lama di Durable Object tetap terbaca. Skrip `stadium.modifiers[{ to, mod }]` berlaku ke setiap Pokémon yang cocok (kedua pemain). `stadium.activated` = "once during each player's turn" lewat aksi baru `useStadium` (ada di `legalActions`, terkena aturan playability C1). Op `discardStadium` dan cond `stadiumInPlay`. View: `PlayerView.stadium`; chip Stadion di `Buffs.tsx`; teks log di `describe.ts`.
- **Efek di Pokémon Aktif**: TimedEffect `cantRetreat` (Defending Pokémon, giliran lawan berikutnya). `leaveActiveEffects` sekarang membuang semua efek yang menempel ke Pokémon (shield, `cantAttack`, `cantRetreat`) saat Pokémon itu meninggalkan Arena atau berevolusi. Ini menutup catatan C1 soal `cantAttack`.
- `catalog.registerCards()` / `allCards()`: data kartu bisa ditambah di luar `cards.json` (test sekarang; card pack C4 nanti). Rare Candy membaca lewat katalog.
- Test: `effects/rules.test.ts` (18 test) dengan kartu Stadium sintetis. Helper `withScript`/`run` pindah ke `testkit.ts`. Total 217 test lulus, coverage 64/64, `npm run sim -- 20` tanpa pelanggaran.
- Belum: tombol UI untuk `useStadium` (engine dan `legal` sudah siap; chip hanya menampilkan); sim acak belum menyentuh trigger/Stadium karena 4 deck produk tidak punya kartunya; "prevent all effects of attacks" dan efek berdurasi yang ditaruh di pemain (bukan Pokémon).

### 13.8 Status C3 (2026-12-16) ✅ seluruh H/I/J ter-draft

Perintah tunggal `npm run pool -- <langkah>` (`scripts/pool.ts`); logika murni di `src/engine/platform/` (`pool.ts`, `verify.ts`).

- **Ingest** (`pool -- ingest [set…]`): TCGdex REST (cache di `.cache/pool/`) → `cards/<set>.json`, 20 set (svp, sv05–sv10.5, me01–me06, mep, 30th), hanya tanda regulasi H/I/J + Energi dasar. Menyimpang dari §4 (`cards/<set>/<no>.json`): **satu file per set** (3.384 printing; diff tetap per kartu karena JSON ber-indentasi). Draf yang sudah ada dipertahankan saat re-ingest selama aturan kartunya tidak berubah.
- **Identitas fungsional** `fid` = `slug(nama)-hash6(semua field aturan)`: reprint dan alt art berbagi satu skrip (2.291 kartu berbeda dari 3.384 printing). Skrip disimpan sekali di printing pertama (urutan rilis); 57 kartu otomatis tertaut ke skrip tulis-tangan (`builtin`) karena fid-nya sama.
- **Prompt batch** (`pool -- prompt <set> [n]`): instruksi + JSON Schema dari registry + 16 skrip golden + teks kartu yang belum punya skrip → `.cache/pool/prompts/`. Format jawaban seperti spike: `{ fid, verdict, script, missing[], note }`.
- **Verifikasi** (`pool -- check` untuk drafter, `pool -- import` menyimpan, `pool -- verify` mengulang):
  - L0: skema, referensi var (urutan eksekusi; `forEach` mengikat var-nya untuk badan), unit teks yang tak tercakup.
  - L1: tiap attack/Ability (activated; onBench dengan memainkan dari tangan)/Trainer/Tool/Stadium/Energi dijalankan di papan sintetis lewat engine asli dengan 3 kebijakan jawaban, plus 3 playout acak 40 aksi. Gagal = throw, aksi legal ditolak, invarian, atau kartu muncul/hilang (konservasi per pemain).
  - L2: render-balik `describeScript` dibanding teks: angka dan kata kunci (coin, Bench, discard, kondisi khusus, …) yang tidak kembali. Peringatan untuk reviewer.
  - L3: kalimat yang dikenali jadi assertion atas run L1: "Draw N", search → shuffle, "Heal N", "is now X", "N damage to itself", bench damage, discard Energy, damage tercetak mengenai Active lawan. Kalimat dengan flip/if/may/up to/choose dilewati (konservatif).
  - **Kalibrasi**: ke-57 skrip tulis-tangan lolos L0/L1/L3 tanpa alarm palsu (jadi test). Test juga membuktikan L3 menangkap kesalahan kelas spike (bench damage via `mainDamage`, lupa damage tercetak, draw kurang).
- **Status** `missing → drafted → verified → reviewed` (+ `vanilla`, `unsupported`). `verified` = L0/L1/L3 bersih + semua unit tercakup + verdict `full`. **L5**: `pool -- review <fid> approve | reject <kebutuhan…>`.
- **Laporan** (`pool -- report` → `cards/REPORT.md`): cakupan Standard per kategori/tanda/set (kartu berbeda) + backlog primitif berperingkat dari `missing[]` (jumlah kartu; bobot meta menyusul).

**Pilot sv06.5 Shrouded Fable** (57 kartu dari 65 milik set ini; 3 subagent Sonnet, ±40 detik per batch 20 kartu, drafter memakai `pool -- check` sendiri):

| | |
|---|---|
| full | 23 → semua lolos L0–L3 → 22 `verified` |
| partial | 25 (script mencakup sebagian; kebutuhan di `missing`) |
| unsupported | 10 (termasuk 1 partial tanpa skrip) |
| Review manual 23 "full" | **22 benar, 1 salah**: Academy at Night "put on top of their deck" ditulis `move to: "deck"` (= **bawah** deck; DSL belum punya tujuan "atas deck"). Kesalahan "primitif terdekat" yang sama dengan spike; tidak terlihat oleh L1–L3 → ditolak lewat `review … reject`. |
| sv06.5 playable | 46% (reviewed + verified + vanilla) vs 17% seluruh Standard |

Backlog dari pilot: 38 kebutuhan, hampir semua 1 kartu (ekor panjang, sesuai §13.3). Frase drafter belum digabung (mis. "prevent effects of attacks" muncul dengan beberapa kalimat).

**Draft penuh 19 set lainnya** (56 batch, ±50 subagent Sonnet dalam gelombang ±9 paralel, tiap batch ±90 detik):

| | |
|---|---|
| draft | 1.847 kartu: 1.063 full, 487 partial, 297 unsupported |
| verified | 1.081 total (termasuk pilot); 5 "full" gagal L3, 3 ditolak di review |
| Standard playable | **64%** (1.457/2.291): Pokémon 67%, Trainer 42%, Energi 32% |
| per tanda | H 64%, I 62%, J 65% |
| tanpa teks di TCGdex | 14 kartu (13 Trainer me06 + 1 printing Ultra Ball 30th): dilewati di prompt dan import, didaftar terpisah di laporan |

Temuan sistemik selama draft (diperbaiki di pipeline):
- **`confirm` bersarang**: jawaban "tidak" mengosongkan `f.blocks` sehingga **seluruh** efek berhenti, termasuk langkah setelah blok `if`-nya. Drafter memakainya untuk "you may … more damage" di tengah attack (Veluza ex, Dondozo ex, Mega Manectric ex, Cetitan ex, Dialga). L3 baru `confirmsEndingTooMuch` menangkapnya otomatis; instruksi prompt sudah diperbarui.
- **Alarm palsu L3** yang ditemukan drafter: self-damage "for each", heal pada Pokémon bertipe tertentu, shuffle hanya saat heads. Ketiganya kini butuh kalimat pasti (`sure`).
- **`move to: "deck"` = bawah deck**, dan tag filter hanya yang ada di skema: kini tertulis di instruksi.

Kesalahan yang ditemukan di review manual (ditolak lewat `review … reject`):
- Lugia ex, Hydreigon (30th): "discard N Energy per heads" ditulis `min: 0`, karena `choose.min` hanya angka (min tetap di-clamp ke jumlah opsi, jadi `min = max` aman, tetapi `min` belum bisa berupa Amount). Butuh `choose.min` sebagai Amount.
- Druddigon (me06): tanpa Bangku lawan skrip tidak memberi damage sama sekali.

Nuansa engine yang diterima sementara (belum ditolak):
- `koDuringOpponentsLastTurn` membaca `koTurn`, yang diisi oleh KO **apa pun**, bukan hanya "by damage from an attack" (Revavroom, Alolan Marowak, Krookodile, Tropius, Umbreon, juga builtin di `cards.ts`).
- "Heal all damage" ditulis `heal 999` (Whimsicott, Leafeon, Dachsbun, Primarina, Ho-Oh); beberapa drafter lain memilih `unsupported`. Perlu jumlah "semua" yang eksplisit.
- Render `forEach` + `attach` berbunyi "Attach that Pokémon to …" (Morpeko, Grafaiai, Mega Audino, Cherrim): masalah renderer, bukan skrip.

Backlog primitif: ±850 frase dari `missing[]`, ekor panjang; teratas "prevent effects of attacks" (17), buang kartu acak dari tangan lawan (11), "can't use this attack next turn" (9), filter Pokémon V (6), buka tangan lawan (5+4). Frase belum dinormalisasi.

Belum: review manusia atas ±1.060 kartu `verified` (L5; sejauh ini hanya spot-review); compiler-pemeriksa (§13.4 langkah 3); L4 fuzz dengan deck acak dari pool `verified`; bobot meta dan normalisasi frase di backlog; teks/nama Indonesia (`nameId` = nama EN sementara); tujuan `deckTop` untuk `move`; `choose.min` sebagai Amount.

### 13.9 Status C4 (2026-12-16) ✅

- **Card pack** (`npm run pool -- pack` → `src/data/generated/cardpack.json`, logika di `src/engine/platform/cardpack.ts`): satu entri per kartu berbeda berstatus playable (`reviewed`, `verified`, `vanilla`; keputusan user: kartu `verified` boleh dipakai, ditandai **Beta** di builder). Built-in memakai kunci dan data tulis-tangan (nama dan gambar Indonesia); kartu pool memakai fid + skrip + gambar TCGdex (`assets.tcgdex.net/…/low|high.webp`, 88 kartu tanpa gambar → tile warna). `version` = hash isi. 1.457 kartu (57 reviewed, 1.078 verified, 322 vanilla), 1,2 MB mentah; di Worker total 200 KiB gzip.
- **Pinning tanpa menyimpan pack lama**: saat game mulai, room menyalin definisi kartu yang dipakai deck custom (data, skrip, gambar) ke `RoomState.pinned` (tersimpan di Durable Object) dengan **kunci berbasis isi** `<fid>@<hash skrip>`. Skrip yang diperbaiki di pack berikutnya mendapat kunci lain, jadi game yang sedang berjalan tetap memakai aturan lamanya walau beberapa room berbagi satu katalog isolate. `hydrate` mendaftarkan ulang definisi itu setiap pesan/alarm (setelah isolate bangun atau deploy). Menyimpang dari §7 (`cardpackHash` di `GameState` + file pack berversi): lebih kecil dan tidak perlu menyimpan pack lama.
- **Protokol 3**: `pickDeck { deck: "custom", list }` (diperiksa server: `cleanDeckList` + `checkDeck` = kartu ada di pack + `deckProblems`; diperiksa lagi saat mulai), `SeatView.custom { name }` (nama deck lawan rahasia sampai mulai), pesan `cards` (data + gambar kartu pinned, dikirim sebelum pesan `game` pertama dan saat reconnect). Deck custom meminjam seni deck resmi menurut tipe Pokémon terbanyak (`lookFor`) untuk koin/latar; `PlayerState.deckName`/`PublicPlayer.deckName` membawa namanya.
- **Engine**: `DeckSpec` (deck resmi atau `{ look, name, cards }`), `deckProblems` pindah ke `src/engine/deck.ts`, `registerScripts`. `fromTcgdex`: Energi Dasar hanya "<Tipe> Energy"/"Basic <Tipe> Energy"; Energi Spesial tanpa teks di TCGdex tidak lagi terbaca sebagai Energi Dasar (3 kartu me06 sempat berstatus `vanilla`). Set `mee` (Energi Dasar) ikut di-ingest.
- **Deck builder** `/deck` (`src/client/ui/builder/`): cari, filter kategori/tipe, "Tanpa Beta", detail kartu (teks + peringatan Beta), daftar deck dengan masalah legalitas langsung (fungsi yang sama dengan server), simpan di localStorage (belum ada akun, A1). Lobby `DeckSelect` punya bagian "Deck saya"; tautan dari beranda.
- **L4 fuzz** (`cardpack.test.ts`): 24 game acak dengan dua deck legal acak dari pack (`randomDeck`), tanpa pelanggaran invarian atau exception.

Belum: playtest room langsung dengan deck custom di browser (server room tidak jalan saat pengecekan; alurnya tercakup test room); teks/nama Indonesia untuk kartu pool; layar game (Mulligan/CoinToss) masih memakai seni deck pinjaman; ekspor/impor daftar deck (teks PTCGL).

### 13.10 Status C5 gelombang 1 (2026-12-16) ✅

Backlog `missing` dikelompokkan per keluarga (nama 128 kartu, prevent 78, kondisi 72, hitung 67, Energi 51, tag 44, damage tambahan 34, reduksi 34, Tool 34, "tidak bisa memakai serangan" 31, …); gelombang 1 mengambil yang paling murah per kartu:

- **Filter nama**: `Filter.name` (nama persis, satu atau daftar) dan `nameHas` (substring: "Team Rocket's", "Hop's", "Rotom").
- **Atas deck**: tujuan `deckTop` (`move` tangan→atas deck tetap tersembunyi).
- **`choose`**: `min` berupa Amount ("buang Energi sebanyak heads"), `random` (pilih acak tanpa prompt: "buang 1 kartu acak dari tangan lawan"); tangan lawan sebagai sumber **ditampilkan** ke pemilih (`shown`), jadi "lawan memperlihatkan tangannya" = `choose` min/max 0 (di-render "Look at …"). `viewFor` tetap mengosongkannya untuk lawan.
- **`cantAttack`**: `attack` (satu serangan saja, "can't use Sonic Edge"), `target: "oppActive"` (Pokémon Bertahan, giliran lawan berikutnya), `flip` (lawan melempar koin dulu; tails = serangan gagal, giliran selesai).
- **Mencegah efek serangan**: `damageShield.effects` (dari serangan, giliran lawan berikutnya; `amount` 0 = efek saja) dan modifier pasif `preventAttackEffects`. Yang diblok: kondisi khusus, counter, pindah counter, efek bertahan, kartu yang ditempel dibuang/dipindah — hanya dari serangan lawan.
- **`weaken`** (serangan Pokémon Bertahan −N sebelum W/R) dan **`vulnerable`** (+N setelah W/R; `oppActive` di giliranmu berikutnya atau `this` di giliran lawan berikutnya), keduanya tampil sebagai chip di `Buffs`.
- **`mainDamage.ignoreWeakness` / `ignoreResistance`**; "heal all" = `heal` 999 (di-render "Heal all damage").
- **KO oleh serangan**: `GameState.koByAttackTurn` (bukan KO karena Poison/Burn) untuk kondisi `koDuringOpponentsLastTurn`.

Pipeline: perintah baru `npm run pool -- redraft <regex> [size]` memilih kartu partial/unsupported yang `missing`-nya cocok, dan menyertakan frasa lama sebagai petunjuk. Instruksi drafter diperbarui untuk tiap primitif. 300 kartu di-draft ulang (6 drafter Sonnet, 12 batch): **+179 playable**, dari 1.457 (63% seluruh pool) menjadi 1.636 (71%); Standard 64% → 71%. Spot-review 23 kartu (1–2 per primitif baru) cocok dengan teksnya; tetap berstatus `verified` (L5 tetap langkah manusia). Pack `dc326e`: 1.636 kartu, Worker 225 KiB gzip.

Puncak backlog berikutnya (`cards/REPORT.md`): filter Pokémon V, abaikan {C} di biaya serangan, kebal kondisi khusus, mencegah efek Ability, buka kartu bawah deck, "evolved from X this turn", "memainkan Supporter bernama X giliran ini", perbandingan ukuran tangan, Tool ganda.

### 13.11 Status C5b: pack kartu Indonesia (2026-12-16) ✅

Keputusan user: pack deck builder hanya berisi kartu yang **terbit di Indonesia**, seragam dengan deck inisial, dan ditampilkan dengan **nama, teks, dan gambar cetakan Indonesia**. Era MEGA diambil dari situs resmi.

- **Sumber cetakan Indonesia** (`scripts/id-cards.ts`, `npm run id-cards -- crawl|match`, hasil di `cards/id/<produk>.json`, 24 produk, 3.767 cetakan):
  - TCGdex bahasa `id` untuk SVHK, SVHM, SV7s, SV8s, SV8a, SV9s (JSON terstruktur, tanpa beban ke situs resmi).
  - Situs resmi `asia.pokemon-card.com/id` (halaman detail card-search) untuk SV5s, SV6s (di TCGdex tanpa gambar), SV10s, SV11s, dan seluruh era MEGA (MA1–MA7, MAAF/MAAL, Deck Taktik MAT*, promo M-P). Situs ini memblokir burst (HTTP 403 setelah ±350 permintaan beruntun): crawler kini satu permintaan per 1,5 detik, berhenti seketika saat 403, semua respons di-cache di `.cache/id-cards`.
  - Produk SV yang hanya mencetak ulang kartu booster (SVT*, SVI, SVK, SVM) dilewati; produk mark G ke bawah tidak di-crawl.
- **Pencocokan ke pool** (`src/engine/platform/id-match.ts`, 7 test): Pokémon menurut mekanik (HP, tipe, jumlah Ability, biaya dan damage tiap serangan) **plus nama**. Nama pemilik diterjemahkan (`Bellibolt <Mistika> ex` → Iono's Bellibolt ex; Tim Roket, Dafin → Larry, Arvin → Arven). Nama bentuk yang diterjemahkan ("Ogerpon Topeng Teal ex") boleh asal nama spesiesnya ada. Mekanik sama dengan nama lain **ditolak** (Xatu ≠ Brambleghast), dan pemilik bagian dari kartu (Gible ≠ Cynthia's Gible). Kotak aturan "Terastal" yang ditulis situs seperti serangan dibuang. Trainer/Energi Spesial lewat kamus `cards/id/names.json` (290 nama Indonesia → Inggris, dibuat 2 drafter dengan membandingkan teks efek, tipe Trainer harus sama; 24 null = kartu tanpa padanan di pool). Reprint Inggris dengan teks baru = fid lain untuk kartu yang sama: dipilih yang statusnya paling bisa dipakai.
- **Pack** (`buildPack(..., { printed })`): hanya fid yang punya cetakan Indonesia (+ built-in 4 deck resmi), data diberi `nameId`, `nameId`/`effectId` tiap serangan/Ability, `effectId` Trainer; gambar dari cetakan Indonesia (cetakan reguler dari produk terbaru, bukan secret rare). UI deck builder dan game sudah memakai `nameOf`/`textOf` (ID dulu, EN cadangan); pencarian tetap mencakup nama Inggris. `next.config.ts`: `remotePatterns` untuk `assets.tcgdex.net/id/**` dan `asia.pokemon-card.com/id/card-img/**`.
- Hasil: 3.533/3.767 cetakan Indonesia (94%) cocok ke kartu pool. Pack `d44585`: **1.400 kartu** (57 reviewed, 1.093 verified, 250 vanilla), semua bergambar Indonesia; sebelumnya 1.636 kartu internasional. Worker 246 KiB gzip.

Belum / berikutnya:
- Cetakan Indonesia yang belum cocok (6%): cetak ulang yang cetakan Inggrisnya ada di set mark G (sv01–sv04.5) yang belum di-ingest: Iono, Nest Ball, Earthen Vessel, Professor's Research, Jet Energy, dan Pokémon SV8a; reprint kartu lama di MA6; kartu khusus Asia di MA7 dan promo. Perlu ingest + draft set itu.
- Deck tersimpan yang memakai kartu non-Indonesia sekarang ditandai "kartu tidak tersedia" di builder dan ditolak room.


### 13.12 Status C5 gelombang 2 (2026-12-18) ✅

Backlog kini diukur pada kartu **cetakan Indonesia** (isi pack; `pool -- report` punya bagian "Printed in Indonesia" dengan backlog-nya sendiri, dan `pool -- redraft` hanya memilih kartu cetakan Indonesia). Primitif:

- **Tag tercetak**: `CardData.tags` (`Tera` / `Ancient` / `Future`). TCGdex tidak memuatnya: `cards/tags.json` (189 cetakan, dari subtype pokemontcg.io, kunci = id cetakan TCGdex) diterapkan saat `loadAll` ke setiap cetakan dengan fid yang sama; tag tidak masuk `rulesFingerprint`, jadi fid tidak berubah. `Filter.tag` (+ `"V"` = nama berakhiran V/VSTAR/VMAX/V-UNION). Prompt drafter menampilkan tag di kepala kartu.
- **Aturan Tera** di engine (`attackAmount`): Pokémon Tera di Bangku tidak menerima damage serangan dari pemain mana pun. Berlaku langsung untuk kartu Tera yang sudah `verified` (Dragapult ex, Ogerpon, …).
- **Filter in-play**: `condition` (kondisi khusus tertentu / apa saja), `hasTool`, `evolvedThisTurn` (true / nama Pokémon asal).
- **Amount** `retreatCost` (biaya mundur saat ini, setelah efek).
- **Step** `cure` (pulih dari kondisi khusus) dan `discardTools` (dari scope atau var; `as` menyimpan Tool yang dibuang).
- **Modifier** `immuneConditions` (tidak bisa terkena kondisi; yang sudah ada hilang saat Checkup).
- **Serangan** `firstTurn: true` ("boleh dipakai di giliran pertama walau jalan duluan").

Draft ulang 174 kartu (7 drafter Sonnet): 70 full → **+72 playable**. Pack `a915e1`: **1.471 kartu** (73% dari 2.004 kartu cetakan Indonesia; sebelumnya 1.399 / 70%). Standard keseluruhan 74%. Spot-review 8 kartu (Okidogi ex, Tapu Koko, Noivern, Slither Wing, N's Joltik, …) cocok dengan teksnya.

Puncak backlog berikutnya (dari laporan drafter): trigger Tool (Berry, Bomb, Lucky Helmet, Survival Brace, Handheld Fan), Tool yang memberi serangan (TM), memilih Tool/Energi Spesial tertentu untuk dibuang, Fosil Kuno (Item dimainkan sebagai Pokémon), aturan giliran pertama lain (main kedua saja, Supporter di giliran pertama), counter Racun/Terbakar yang diubah, memilih satu kondisi khusus, modifier biaya mundur lawan, devolve.

### 13.13 Status C5 gelombang 3 (2026-12-18) ✅

Pokémon Tool dengan aturannya sendiri, dari trigger sampai Technical Machine:

- **`tool.holder`** (Filter): Tool hanya bekerja selama terpasang pada Pokémon yang cocok (Cynthia's Power Weight, Core Memory → Mega Zygarde ex). `toolScript()` / `activeTool()` di query.ts jadi satu pintu: holder + penekanan Tool.
- **Modifier Tool yang membuang dirinya**: `damageTaken.from` (hanya dari penyerang yang cocok: Berry per tipe, Sacred Charm = `hasAbility`) + `discard`; `counterOnDamaged.discard`; modifier baru `survive` (HP penuh → tidak Pingsan, sisa HP 10; Survival Brace). `attackAmount` menandai `spentTool`, `dealAttackDamage` membuang Tool lewat `moveCards`.
- **`tool.triggers`** `{ on: damagedByAttack | knockedOut | endOfTurn, cond?, optional?, steps, discard? }`, dijalankan `fireToolTriggers` sebelum trigger Ability: frame sumber = uid Tool, var `attacker`, lalu `discardTools` kalau `discard`. Event `ability` membawa `tool` (kunci kartu) sehingga spotlight & log menampilkan kartu Alat, bukan Kemampuan Pokémon. Event trigger baru **`endOfTurn`** (giliran pemain, sebelum KO diselesaikan) juga terbuka untuk Ability.
- **Serangan di kartu Tool (TM)**: `TrainerData.attacks` (dari TCGdex; tidak masuk `rulesFingerprint`, fid tetap), `tool.attacks` divalidasi seperti `attacks`. `attacksOf()` = serangan sendiri lalu serangan Tool (indeks `own.length + j`); `canAttack`, `legalActions`, preview, dan client (`monAttacks`: "dari {Alat}") memakai urutan yang sama. "Buang di akhir giliranmu" = trigger `endOfTurn` + `discard`.
- **Memilih kartu terpasang**: sumber `attachedTo` + `special` (hanya Energi Spesial) dan `tools: true | "also"`. Pemilih Energi kini juga menampilkan Alat (wajah kartu kecil) dan labelnya "Buang N Alat/kartu".
- **Filter** `hasAbility` dan `notName` ("except any Froslass": `notKey` adalah kunci kartu, bukan nama). `damageTaken` ≥ 999 dirender "prevent all damage".

Draft ulang 95 kartu (4 drafter Sonnet): 34 full → pack `eaff85`: **1.505 kartu** (75% dari 2.004 cetakan Indonesia; sebelumnya 1.471 / 73%). Standard keseluruhan 76%. Spot-review: Lucky Helmet, Deluxe Bomb, Occa Berry, Amulet of Hope, Powerglass, Survival Brace, Handheld Fan, Sacred Charm, Core Memory, TM Fluorite, Ruffian, Enhanced Hammer cocok dengan teksnya. Draft Froslass dikoreksi (`notKey: "froslass"` tidak pernah cocok dengan fid).

Puncak backlog berikutnya (laporan drafter): mengocok/membuang Pokémon beserta kartu terpasangnya ke deck (Sylveon, Eldegoss, Gholdengo, Swoobat, Lokix), efek pasif Energi Spesial (Energi Rocky/Bubbly/Magnetic/…, Spiky, Prism, Team Rocket's), "koin → tidak Pingsan" (Annihilape, Mega Hawlucha ex), Tool yang mengubah biaya mundur kedua Aktif (Gravity Gemstone), memilih Tool dari kedua pihak sekaligus (Tool Scrapper), filter "punya Energi Spesial".

### 13.14 Status C5 gelombang 4 (2026-12-18) ✅

Primitif murah yang membuka banyak kartu sekaligus:

- **`returnPokemon { target, to: hand | deck }`**: Pokémon beserta semua kartu terpasang ke tangan atau dikocok ke deck pemiliknya (juga milik lawan; hormat `preventAttackEffects`). `returnToHand` kini alias. Aktif yang kosong diganti lewat prompt `promote` biasa sesudah efek; Pokémon terakhir yang kembali = kalah (`checkWin`).
- **`knockOut { target }`** dan **`setRemainingHp { target, hp }`**: menaruh damage counter sampai HP habis / tersisa `hp` (tidak pernah menyembuhkan), lewat `addCounters` sehingga client menampilkan counternya; Hadiah dan trigger berjalan seperti KO lain. Filter in-play **`counters`** (tepat N counter) dan **`remainingHpLte`**.
- **Bawah deck**: sumber zona `deckBottom` + `count` (pemain melihat semua kartunya, seperti `deckTop`); `move.shuffled` = urutan acak ("kocok sisanya lalu taruh di bawah deck"). `zoneCards()` jadi satu pintu untuk zona.
- **Giliran pertama**: Cond `myFirstTurn`, `goingSecond`; `trainer.firstTurnOk` (Pendukung yang boleh dimainkan pemain pertama di giliran 1: Carmine, Team Rocket's Proton); **`attacks[i].cond`** dicek di `canAttack` ("hanya jika jalan kedua, di giliran pertamamu").
- **Cond `playedThisTurn: "<Nama>"`**: `TurnFlags.played` mencatat nama Inggris kartu yang dimainkan dari tangan (Trainer, Stadion, Basic, evolusi).

Draft ulang 78 kartu (4 drafter Sonnet): 47 full → pack `9fac9e`: **1.551 kartu** (77% dari 2.004 cetakan Indonesia; sebelumnya 1.505 / 75%). Spot-review: Sylveon, Haxorus (dua cetakan), Carmine, Scoop Up Cyclone, Medicham ex, Glaceon ex, Call Bell, Iono's Electrode, Magneton, Gengar ex, Grimsley's Move cocok. Draft Metang diturunkan ke partial (memilih dari kartu yang dilihat tanpa filter Energi {M}, dan memindahkan Energi yang sudah terpasang kembali ke deck).

Puncak backlog berikutnya: Fosil Antik (Item dimainkan sebagai Basic + dibuang kapan saja), "cegah efek serangan *dan Kemampuan*", evolusi dari deck / di giliran pertama, menghitung Pokémon berdasarkan nama serangan (Bug Out, Tympole), Energi Spesial pasif, membagi Energi temuan "sesukamu" ke beberapa Pokémon (Metang, Alolan Exeggutor ex), syarat "Pendukung yang namanya mengandung X" (Team Rocket's Factory, Iron Valiant/Great Tusk).

### 13.15 Status C5 gelombang 5 (2026-12-18) ✅

Evolusi lewat efek dan Energi Spesial:

- **Sumber `evolutionOf { "this" | var, zone: deck | hand, filter? }`**: kartu yang berevolusi dari Pokémon itu (pencarian deck tetap menampilkan seluruh deck, tersortir). **Langkah `evolve { target, card }`**: memasang kartu evolusi lewat efek (memeriksa `evolveFrom`; batasan "bukan giliran pertama / giliran dimainkan" adalah cond milik kartu, bukan dicek engine) — Duosion, Sandshrew, Misdreavus, Reuniclus, Salvatore, Grand Tree (Tahap 1 lalu Tahap 2 pada var yang sama).
- **Langkah `devolve { target, to: hand | deck }`**: kartu Tahap tertinggi kembali ke pemiliknya; kondisi & efek aktif hilang, sisa damage bisa memingsankan (Archeops, Claydol, Espeon, Espeon ex).
- **Energi Spesial**: filter in-play `specialEnergy` (true/false/nama kartu); `energy.modifiers` + `energy.holder` = efek pasif pada Pokémon yang dipasangi, ikut `sourcedMods` lewat `energyMods()` (Rocky Fighting, Magnetic Metal, Bubbly Water, Voltaic Lightning, Growing Grass, Spiky). Imunitas dari Energi menyembuhkan kondisi seketika saat dipasang dari tangan.
- **Cond `prizesCompare: more | fewer | same`** (Rosa's Encouragement) dan **filter `enteredThisTurn`** (Grand Tree: "bukan Basic yang dimainkan giliran ini").

Draft ulang 52 kartu (3 drafter Sonnet): 33 full → pack `4c39e2`: **1.584 kartu** (79% dari 2.004 cetakan Indonesia; sebelumnya 1.551 / 77%). Spot-review: Grand Tree (dikoreksi: tambah `enteredThisTurn: false`), Duosion, Archeops, Espeon ex, Stoutland, Team Rocket's Zapdos, Rocky Fighting / Magnetic Metal Energy cocok.

Puncak backlog setelah gelombang 5: Energi Spesial yang menyediakan banyak tipe / 2 Energi (Prism, Legacy, Neo Upper, Team Rocket's), evolusi di giliran pertama lewat Kemampuan (Eevee, Karrablast, Shelmet, Luxio), Fosil Antik, Hadiah tambahan/berkurang saat KO, "Pendukung yang namanya mengandung X".

### 13.16 Status C5 gelombang 6–7 (2026-12-19) ✅

Gelombang 6 (commit `6601a4a`, `8e9c9b8`) menaikkan pack ke 1.627 kartu. Gelombang 7 menambah primitif umum, bukan satu per kartu:

- **Semua modifier bisa bersyarat dan menjangkau Pokémon lain**: `if` (Cond), `aura: own | opp | all` + `on` (Filter), `noStack`. Yang dievaluasi hanya syarat jenis modifier yang sedang ditanya (`modsOf(s, mon, kind)`), supaya syarat tentang HP di samping modifier HP tidak berputar.
- **Pilihan di tengah efek**: `may` (tidak menghentikan sisa efek, beda dari `confirm`), `oneOf`, `choose` dengan `ordered`.
- **Efek tertunda** `later` (akhir giliran / saat Energi dipasang), shield untuk satu tim, `retaliate`, `costMore`, `energyLock`, `lockAttack`.
- **Biaya** `costLess` / `altCost`, **Energi Spesial** `provides` / `attachTo` / `discardAtEndOfTurn`, **`attackTwice`** (Festival Lead), `previousAttacks`.
- **Trigger atas Pokémon lain**: `oppEvolved`, `oppMovedToBench`, `allyEnergyAttached`, `movedToActive`, dll. Trigger opsional kini diumumkan ke kedua pemain saat dipakai.

Draft 384 kartu ditulis sebagai data, teks setiap kartu dibandingkan dengan hasil render-nya. Pack: **1.967 kartu dari 2.014** cetakan Indonesia (98%; sebelumnya 1.627 / 81%). Uji: tes primitif `primitives-c5w7.test.ts` dan `primitives-c5w7b.test.ts`, dan ±9.600 permainan acak dengan deck dari kartu gelombang ini tanpa pelanggaran aturan.

Sisa 47 kartu cetakan Indonesia butuh aturan khusus: Fosil Antik (Trainer yang jadi Pokémon), Ditto, Palafin, Hadiah terbuka (Cresselia), dan beberapa Trainer serta Pokémon lain (lihat `cards/REPORT.md`).

### 13.17 Status C6 (2026-12-20) ✅

Semua cetakan Indonesia H/I/J kini cocok ke pool, dan tidak ada lagi kartu `missing`.

**Data**

- `cards/text.json`: teks resmi per id cetakan untuk kartu yang teksnya masih kosong di TCGdex (Delta Reign). Dipakai `pool -- ingest` hanya selama sumbernya kosong.
- `cards/asia.json` (`pool -- asia`, parser di `scripts/asia.ts`): 85 kartu yang sudah terbit di Asia tetapi belum dalam bahasa Inggris, dari terjemahan Limitless. Teks itu hanya dipakai untuk menulis dan memeriksa naskah; pemain membaca teks kartu Indonesia. Tiga terjemahan yang berbeda dari kartu Indonesia dikoreksi di `TEXT_FIXES`. Begitu kartu Inggris resminya masuk pool, `id-match.ts` memilih yang resmi.
- `ingest` mempertahankan data tersimpan kalau fid tidak berubah, supaya koreksi manual (Ability Azurill, dll.) tidak hilang.
- Kesalahan data di sumber Indonesia dicatat di `ID_FIXES` (`scripts/id-cards.ts`), misalnya HP dan Kelemahan Marill SV8s.

**Primitif baru**: modifier `noPrizes`, `benchDamageDealt`, `healMore`, `pierce.resistance`, `attackCost.attack`, `types.plusBench`; langkah `reveal` (kartu dari tangan ditunjukkan ke lawan, event `reveal`) dan `returnThis`; `fromHand.discard` (Vibrava: kartu dibuang, bukan ditaruh di Bangku); filter `retreat` dan `basicEnergy: false` (Energi Spesial); `damageBoost.amount` boleh berupa Amount dan boleh negatif.

**Pratinjau kerusakan**: jumlah penanda kerusakan di Pokémon ini atau Pokémon Arena lawan, dan pengurangan (`minus`), kini dihitung tepat.

Pack: **2.061 kartu dari 2.101** cetakan Indonesia (98%). Tes: `primitives-c6.test.ts`, `asia.test.ts`, `id-match.test.ts`, dan ±6.000 permainan acak tanpa pelanggaran aturan.

### 13.18 Status C9 (2026-12-20) ✅

40 kartu yang tersisa setelah C6, dan data Fosil Antik yang diperbaiki. Pack: **2.101 dari 2.101** cetakan Indonesia H/I/J (1.839 bernaskah, 262 tanpa efek).

**Aturan mesin**

- **Fosil Antik** (`fossil` di data kartu): Item yang bisa ditaruh sebagai Pokémon Dasar, termasuk saat persiapan. Tidak terkena Kondisi Khusus, tidak bisa mundur, dan bisa dibuang pada giliran sendiri (aksi `discardFossil`), kecuali kalau itu satu-satunya Pokémon pemain.
- **Tukar Pokémon di arena** (`swapCard`): kartunya berganti, sedangkan kerusakan, kondisi, Energi, dan Alat tetap (Palafin, Ditto).
- **Kartu Hadiah**: dibuka, ditukar, atau dilihat. Kartu yang tertutup tidak pernah dikirim ke klien: prompt hanya membawa nomor posisinya, dan `view.ts` hanya mengirim kartu yang sudah dibuka.
- **Dua Alat** untuk Rotom, Kelemahan ×3, lempar koin saat lawan memakai Supporter atau mundur, dan tebak HP (Tyme).

**Keputusan yang perlu diingat**

- Supporter yang gagal karena koin Seismitoad tidak dihitung sebagai Supporter giliran itu.
- Kartu yang masuk ke Hadiah lewat Bother-Bot tetap terbuka.
- Nama dan teks Ability Fosil Akar adalah terjemahan sendiri; sumber Indonesianya tidak ada.

`PROTOCOL` naik ke 5, jadi halaman lama meminta muat ulang. Sandbox: `fossils`, `prizes`, `twotools`. Tes: `primitives-c9.test.ts` dan ±4.000 partai acak tanpa pelanggaran.

### 13.19 Stadium sepasang, riwayat, replay, lawan komputer (2026-12-24) ✅

**Stadium dua kartu** (Gua Lava, Puncak Gunung, dan Palung Legendaris): tiap belahan adalah kartu sendiri di pack (`half`, nomor dan gambar cetakannya sendiri). Keduanya dimainkan dari tangan sekaligus dan dihitung sebagai satu Stadium (`stadium` + `stadiumHalf`); satu belahan saja tidak bisa dimainkan. Deck memuat jumlah belahan yang sama (`checkDeck`, `evenHalves`). Tes: `pair-stadium.test.ts`.

**Serangan tanpa kerusakan** tetap dianimasikan dan menampilkan 0 (`attackBatch().blocked`).

**Pratinjau dengan koin lawan**: `flip` = sisa kerusakan atau HP kalau koin lawan sisi depan (Kecleon, Cinccino ex, Mega Hawlucha ex).

**Ability yang dimatikan kartu lain**: `PlayerView.abilitiesOff` (Pokémon di arena), `handAbilitiesOff` (kartu di tangan sendiri, seandainya ditaruh di Bangku sekarang), dan `abilityLock` (Stadium yang mematikannya, berlaku untuk Pokémon apa). Papan menampilkan satu banner per kartu penyebab (`offChips`) dan simbol terlarang di kiri atas tiap Pokémon yang kena (`OffBadge`). Sandbox: `watchtower`.

**Riwayat dan replay**

- Worker menyimpan partai yang selesai kalau minimal satu pemainnya masuk akun (D1 `party/migrations/0004_matches.sql`). Browser membuktikan akunnya ke room dengan tiket sekali pakai (`POST /api/ticket`), karena cookie akun tidak ikut ke WebSocket room.
- Replay = keadaan awal + selisih per aksi (`src/server/replay.ts`), dikompres. Karena yang disimpan keadaan dan bukan aksi, replay lama tetap benar walaupun aturan mesin berubah.
- Hanya pemain partai itu yang bisa membuka replay-nya. Replay memperlihatkan kedua tangan.

**Lawan komputer**

- `PracticeRoom` (`src/client/net/practice-room.ts`) adalah `RoomClient` yang menjalankan `src/server/room.ts` di browser. Layarnya sama dengan room online. Tanpa jam catur dan chat, tidak masuk riwayat, dan partai yang belum selesai disimpan di `sessionStorage`.
- `Bot` (`src/bot/bot.ts`) mencoba tiap aksi, memainkan sisa gilirannya berulang kali, lalu menilai papannya. Kartu tersembunyi dibagikan ulang dulu (`imagine`), jadi ia tidak bisa mengintip. Berpikir di Web Worker. Tingkat kesulitan = jumlah simulasi per keputusan (`LEVELS`): Mudah 5, Sedang 30, Sulit sampai 900 atau 900 ms.
- Komputer menunggu `onSettled` dari `GameScreen` sebelum melangkah.
- Kekuatannya diukur di §13.20.


### 13.20 Laporan error otomatis, komputer lebih pintar (2026-12-24) ✅

**Laporan error**

- Sumber: halaman rusak (`page`, `src/client/report.ts` + `src/instrumentation-client.ts` + `ErrorScreen`), mesin melempar error (`crash`), aksi yang ditawarkan mesin malah ditolak (`refused`), tidak ada yang bisa melangkah (`stuck`), dan komputer gagal berpikir (`bot`). Room online melapor dari Worker (`HandleResult.fault`), latihan dari browser.
- Disimpan di D1 `error_reports` (`party/migrations/0005_error_reports.sql`), satu baris per masalah per build dengan hitungannya. Masalah yang sama dikenali dari jenis, kartu, dan pesannya tanpa angka/id. Maksimal 40 masalah baru per jam, disimpan 60 hari, 5 laporan per kunjungan halaman.
- Isinya papan, kartu, aksi, dan jenis browser. Tidak ada akun, nama pemain, nama deck, chat, atau kode room.
- `npm run reports`, lalu `-- show <n>` atau `-- replay <n>` (memutar aksi terakhir di kode sekarang). Laporan dari halaman room online hanya punya tampilan pemainnya, jadi tidak bisa diputar ulang.
- Partai tetap jalan: aksi yang membuat mesin error dibatalkan dan pemain bisa memilih yang lain; komputer yang gagal berpikir memainkan langkah legal apa pun.

**Mesin lebih cepat**: `cloneState` menggantikan `structuredClone`, dan `query.ts` melewati kartu yang tidak punya modifier jenis yang ditanya. Bot ±5× lebih cepat; keadaan, event, dan aksi legal di 200 partai acak dari seluruh pack identik dengan sebelumnya.

**Komputer**: tiap langkah juga dicoba di depan rencana terbaik sejauh ini, rencana tidak dibuang karena satu langkahnya gagal, Energi dihitung menurut jenisnya, dan Energi terpasang yang berguna bernilai lebih dari kartu di tangan (dulu ia menimbun Energi). Diukur dengan `scripts/arena.ts` (deck sama, kursi ditukar), menang:

| Lawan | Hasil |
|---|---|
| versi sebelumnya, jumlah simulasi sama (234 partai) | 57% ± 6 |
| versi sebelumnya dengan jatah aslinya, lawan ±Sulit (44 partai) | 64% ± 13 |
| Sedang lawan Mudah (130 partai) | 76% ± 7 |
| Sulit (400 simulasi) lawan Sedang (62 partai) | 60% ± 11 |

Dua baris terakhir diukur sebelum nilai Energi terpasang ditambahkan. Dicoba dan dibuang: mensimulasikan giliran balasan lawan (37–50%), dan babak final di dunia tebakan yang sama (36% ± 7).

### 13.21 Deck turnamen siap pakai (2026-12-25) ✅

12 daftar dari `cards/meta/limitless-2026-12.txt` bisa dipilih langsung di room dan latihan (juga untuk komputer), atau disalin di pembuat deck.

- `npm run meta -- --write` membuat `src/data/generated/meta-decks.json` (kunci, jumlah, nama, gambar), jadi pilihan deck tampil tanpa memuat pack. Nama, gaya, dan penjelasannya di `src/data/meta-decks.ts`. Tes gagal kalau ada deck yang tidak legal lagi atau datanya ketinggalan dari pack.
- Room menerimanya sebagai deck `custom`: protokol dan server tidak berubah.
- Room hanya mengirim balik nama deck, jadi `DeckSelect` mengingat ketukan terakhir untuk membedakan deck turnamen dari salinan bernama sama.
- Penjelasan deck yang dipilih kini menempel di atas tombol "Kunci deck".

**Komputer dengan deck ini** (`scripts/bot-decks.ts`, Sedang, 273 partai): tidak ada yang macet, error, atau langkah yang ditolak. Menang terbanyak: Hydrapple 27/37, Crustle 24/35, Kotak Dasar 26/38. Paling lemah: Festival Seaking 4/37, Zoroark N 7/37, Alakazam 10/35. Aturannya benar (serangan ganda Festival jalan); bot menyerang di ±1/3 gilirannya karena salah menaruh Energi dan jarang mencarinya. Dengan 250 simulasi per langkah, Festival dan Zoroark menang 10/20 (lawan tetap Sedang; sampel kecil).

### 13.22 Komputer mengerti serangan tanpa angka, menang bersamaan (2026-12-25) ✅

**Sebab deck turnamen lemah di tangan komputer:** ia menilai serangan dari angka cetaknya. "20×" dan serangan tanpa angka (Powerful Hand, Night Joker) dianggap hampir tidak berguna, jadi Pokémon itu jarang diberi Energi.

- `src/bot/power.ts` membaca langkah skrip serangan: jumlah yang dihitung dari papan, counter, serangan pinjaman, serangan dua kali, damage ke Bangku. Koin dan pilihan ditaksir. Kartu baru otomatis ikut.
- Energi juga dinilai untuk serangan Pokémon evolusinya nanti (hanya dari daftar deck sendiri), dan kurang berharga untuk serangan lemah.
- Isi tangan ikut dinilai: Energi yang masih dibutuhkan, kartu evolusi untuk Pokémon di arena, satu Supporter. Dulu semua kartu sama nilainya, jadi mencari Energi tidak ada gunanya.

Sedang lawan versi sebelumnya (deck sama, kursi ditukar, jumlah simulasi sama, kocokan yang tidak dipakai memilih bobot):

| Deck | Menang |
|---|---|
| Festival, Zoroark N, Alakazam (270 partai) | 64% ± 5 |
| Dragapult, Kotak Dasar, Slowking, Excadrill, Hydrapple, Crustle (308) | 56% ± 5 |
| Rayquaza, Lucario, Dhelmise, tiga deck resmi (330) | 64% ± 5 |
| Enam deck campuran dengan 200 simulasi, mendekati Sulit (108) | 58% ± 9 |

Lawan semua deck lain, kedua pihak versi baru (365 partai, tidak ada yang macet atau ditolak): Zoroark N 22/48 (dulu 7/37), Alakazam 19/48 (10/35), Festival 9/45 (4/37). Festival masih yang terlemah; 9 dari 36 kekalahannya karena deck habis.

**Menang bersamaan** (`checkWin`): yang memenuhi lebih banyak syarat menang (Hadiah habis, lawan tanpa Pokémon) menang; sama banyak = seri. Dulu selalu seri. Turnamen melanjutkan seri dengan partai penentu 6 Hadiah; Sudden Death dihapus dari buku aturan Februari 2026 ([Professor Program](https://professorprogram.pokemon.com/news/11473085), [Compendium](https://compendium.pokegym.net/category/7-gameplay/win-states)). Game ini berhenti di seri.

### 13.23 Tutorial (2026-12-25) ✅

`/belajar`: papan dan mesin aturan yang asli, tanpa server. Deck Sharpedo (kamu) lawan Gardevoir, urutan kartunya ditumpuk, Hadiah dipotong menjadi 2.

- `src/client/tutorial/script.ts`: naskahnya (13 langkah yang dibaca atau dikerjakan) dan langkah lawan. Tiap langkah memilih gerakan yang dibuka dari `legalActions`; papan menyalakan kartu dari daftar itu, jadi tidak ada sorotan yang ditulis terpisah.
- `tutorial-room.ts`: `RoomClient` lain, seperti latihan. Lawan baru bergerak setelah papan selesai menampilkan langkah terakhir dan bacaan ditutup.
- `src/client/ui/tutorial/Coach.tsx`: kotak panduan, bingkai berdenyut, dan titik yang memperagakan seretan. Menepi saat kartu dibuka atau diseret.
- Tidak disimpan: memuat ulang halaman memulai dari awal.

Mengubah naskah: kartu yang dibutuhkan setelah Ketetapan Hati Lillie tidak bisa diatur (tangan dikocok ke deck), jadi langkah sesudahnya hanya boleh memakai yang sudah ada di arena. Tes memainkan naskah 60 kali dengan pilihan acak.

### 13.24 Cari lawan otomatis (2026-12-25) ✅

Satu Durable Object lagi, `MatchQueue` di `/parties/queue/main` (migrasi wrangler `v2`). Antreannya adalah socket yang sedang terbuka: tempat tiap pemain disimpan di socketnya sendiri, tidak ada yang ditulis ke penyimpanan. Aturannya di `src/server/queue.ts`, tanpa Cloudflare, seperti `room.ts`.

- Dua yang terlama menunggu ditanya dulu (`offer`), halaman menjawab sendiri (`here`). Baru setelah dua-duanya menjawab, mereka dapat kode room (`match`). Yang diam 4 detik (HP tidur) dikeluarkan, yang menjawab tetap di tempatnya.
- Yang dikeluarkan diberi tahu lewat pesan (`gone`), bukan hanya ditutup: di browser, kejadian "socket tertutup" bisa datang jauh lebih lambat.
- Halaman yang menyambung ulang memakai id socket yang sama, jadi menggantikan yang lama dan tidak pernah bertemu dirinya sendiri.
- Pindah ke room dengan `location.replace`, bukan router: transisi halaman menunggu layar digambar, sehingga tab di belakang macet di "Membuka room…".
- Room dari antrean bertanda `?cari`. Di sana ada "Cari lawan lain" kalau lawan tidak datang (12 detik), pergi, atau belum mengunci deck 30 detik setelah kamu, dan di layar akhir.

Belum ada: peringkat, pencocokan menurut kekuatan, pemblokiran pemain. Halaman tidak bisa memberi tahu kalau sudah ditutup.

### 13.25 Statistik deck (2026-12-25) ✅

Dihitung dari tabel `matches` yang sudah ada, tanpa migrasi. `AccountStore.results` hanya mengelompokkan game yang sama; aturannya di `src/server/stats.ts` (`tally`, `deckLines`).

- `GET /api/stats` untuk semua pemain (90 hari terakhir; hanya boleh disimpan browser, karena cache Vercel mengirim satu salinan zstd ke semua browser) dan `GET /api/stats/mine` untuk game sendiri (perlu masuk).
- Game antartamu sekarang juga disimpan, tanpa nama pemain, nama deck, atau replay, dan tanpa baris di `match_players`. Sebelumnya hanya game dengan pemain yang masuk.
- Deck turnamen dikenali dari isinya, kartu demi kartu (`custom.meta`), saat game selesai. Satu kartu berbeda berarti deck buatan sendiri. Game lama tanpa `meta` dikenali dari namanya.
- Nama deck buatan sendiri hanya terlihat oleh pemiliknya. Bagi yang lain namanya "Deck buatan pemain".
- Tidak dihitung: berhenti sebelum giliran 2, satu akun di dua kursi, dan (untuk semua pemain) deck melawan deck yang sama, karena selalu satu menang satu kalah. Persentase semua pemain baru muncul setelah 10 game.

### 13.26 Ajakan lewat link (2026-12-26) ✅

- Pratinjau: judul dan deskripsi tiap halaman (`metadata`) dipakai juga untuk `og:`. Halaman room memakai `generateMetadata`, jadi kodenya ada di judul; teks yang bukan kode room tidak ditampilkan.
- Gambarnya satu untuk semua halaman, `src/app/opengraph-image.jpg`, dibuat ulang dengan `npx tsx scripts/og-image.ts`. Jaga di bawah 300 KB supaya WhatsApp menampilkannya.
- "Tantang teman" di layar akhir membuat kode baru, membuka menu bagikan HP (atau menyalin link), lalu membawa pemain ke room itu. Room baru ada begitu orang pertama membukanya, jadi teman boleh datang lebih dulu.

### 13.27 Siap di HP, dan sambungan yang gagal tercatat (2026-12-26) ✅

- Dipasang ke layar utama: `src/app/manifest.ts`, ikon dari `npx tsx scripts/app-icons.ts`. Tanpa service worker, jadi tidak bisa dibuka tanpa internet. Tombolnya (`InstallButton`) hanya muncul di HP: Android memakai `beforeinstallprompt`, iPhone hanya bisa diberi petunjuk.
- Aplikasi terpasang tidak punya tombol kembali, jadi setiap layar perlu jalan ke beranda. Di iPhone halamannya sampai ke tepi bawah, tempat geseran ke atas menutup aplikasi: papan menyisakan 20 px (`--bar`).
- Layar tetap menyala (`use-awake.ts`) di room, latihan, tutorial, dan antrean, sampai 10 menit tanpa sentuhan atau kejadian. Safari menolak sebelum halaman disentuh, dan sentuhan baru dihitung saat jari diangkat (`pointerup`, bukan `pointerdown`).
- Sambungan yang menggantung tidak melempar error. `LinkWatch` (`link-watch.ts`) melapor setelah 12 detik, dengan satu permintaan biasa ke server yang sama untuk membedakan: "server unreachable" (alamatnya diblokir), "socket blocked, server reachable" (hanya WebSocket), "socket open, no answer". Tab di belakang, HP tidur, dan tanpa internet tidak dilaporkan. Tampil di `npm run reports` sebagai `page`.

### 13.28 Bloom serangan dan aura Mega (2026-12-26) ✅

- Bloom (`Bloom` di `AttackFx.tsx`): cahaya lebar sewarna tipe (`light` di `STYLE`) di bawah efek, inti putih singkat di atasnya. Kuatnya ikut damage (`hitStrength`); serangan yang tertahan hampir tidak menyala. Kegelapan tanpa inti putih, hanya tepinya yang menyala.
- Aura (`mega-aura.ts`): dua warna per Mega, dari pita berkilau di gambar kartunya, bukan warna Pokémon-nya. `megaPulse` besar saat Mega masuk ke papan (`flights.ts`), kecil saat hantaman panggilan serangan (`AttackCall`). Mega baru tanpa warna memakai warna tipenya dan emas; `mega-aura.test.ts` gagal sampai warnanya diisi.
- Bentuknya lautan api padat di satu kanvas (`drawSea`): lidah api dari noise, tidak pernah menutupi kartunya, dan terbakar habis dari tengah alih-alih memudar. Kedua warna tidak dicampur: campurannya jadi warna ketiga yang keruh.
- Apinya 12 pose per detik (`FIRE_FPS`), gaya "on twos" Spider-Verse; kartu, cahaya, dan papan tetap mulus.
- Cahayanya `mix-blend-mode: screen`, yang hanya bercampur dalam stacking context yang sama. Karena itu tiap cahaya jadi elemen kecil sendiri di samping lapisan efek, bukan di dalamnya.
- Bukan WebGL: efeknya DOM/SVG, jadi bloom sungguhan berarti menulis ulang kesepuluh tipe.
- Coba semuanya di `/dev/efek` (hanya lokal).

### 13.29 Efek kondisi khusus di Pokémon Checkup (2026-12-26) ✅

- Urutannya dihitung di klien (`checkup.ts`, `checkupBatch`): event sesudah `turnEnd` dibagi jadi satu ketukan per kondisi. Engine tidak menandai asal damage; urutannya yang memberi tahu (Racun, lalu Terbakar yang langsung diikuti koinnya). Server tidak berubah.
- Kondisi awal = keadaan sebelum update ditambah event sampai `turnEnd`, karena serangan bisa meracuni dan langsung dicek dalam update yang sama.
- Kedua Pokémon Arena dicek bersamaan. Bingung dan Lumpuh yang belum pulih tetap tampil walau tidak berbuat apa-apa.
- Gambarnya (`condition-fx.ts`) kanvas 12 pose per detik di dalam slot Pokémon: di atas kartu, di bawah HP, lencana, dan angka damage.
- Kelimanya sengaja kecil dan seukuran: hanya membingkai kartu, sekitar sepersepuluh lebarnya. Efek ini muncul di setiap checkup, dan versi besarnya terasa berlebihan.
- `GameScreen`: panggilan serangan → koin → hantaman → KO akibat serangan → checkup → KO akibat checkup → banner giliran. HP turun dan lencana hilang tepat saat ketukannya (`checkView`, `checkMarks`). `koBatches` memisahkan kedua KO.
- Koin checkup jatuh di atas kartunya (`ConditionFx`), bukan lagi di lapisan koin tengah layar; dulu koin itu tercampur dengan koin serangan, dan kalau kedua pemain melempar hanya satu yang tampil.
- Papan uji: skenario `checkup` dan `checkupko`; tiap efek di `/dev/efek`.

### 13.30 Pusat papan, bukan pusat layar (2026-12-26) ✅

- Di desktop sidebar (detail + log) memakan 356 px di kanan. `--side` di `globals.css` menyimpan lebar itu (0 di HP dan tablet, atau kalau tidak ada elemen `data-side-panel`).
- Overlay baru yang tampil "di tengah" harus memakai `pr-board` (isi flex), `left-board` (pengganti `left-1/2`), atau `boardWidth()` di JS. Latar gelapnya tetap menutupi seluruh layar.
- `CardZoom` bergeser sejauh kartu dan panelnya masih muat (848 px berdampingan), jadi di layar 1024 px hanya bergeser sebagian.
- Layar hasil (`Result`) dan pemberitahuan versi baru tetap di tengah layar.

### 13.31 Cahaya dan jumlah kartu mengikuti kartunya (2026-12-26) ✅

- Animasi CSS berjeda yang frame pertamanya sudah terang memakai `forwards`, bukan `both`: `both` menampilkan frame pertama selama jeda (cincin dan percikan `EvoFx`).
- Cahaya layar menang berpusat di tempat kartunya (`Result`), bukan di tengah layar.
- Jumlah kartu di tangan (`hand-count.ts`) mengikuti penerbangan: turun saat kartu lepas landas ke deck, naik saat kartu mendarat. Dihitung dari angka akhir ± kartu yang masih terbang, jadi tidak bisa meleset setelah semuanya mendarat. Papan uji: `redcard`, `judge`.

### 13.32 Suara kartu ex (2026-12-26) ✅

- `evoRise` (naik ke tengah) → `exCharge` ("shwing" pendek, glitter yang menipis, desiran saat berangkat) → hening ±0,1 detik → `exSlam` (hantaman).
- Acuannya ex di Pokémon TCG Pocket, diukur dari rekaman permainan: ledakan ±0,15 detik di 1,2 kHz dan 5–8 kHz, lalu udara 5–16 kHz ±0,9 detik; hampir tanpa bass, tanpa akor. Suaranya disintesis sendiri, bukan rekamannya.
- Meniru ukuran itu apa adanya terdengar kosong. Bobotnya dari dentuman rendah yang meluncur (bukan nada tetap), lapisan 200–900 Hz untuk speaker HP, dan gema ruangan pendek (`ROOM`).
- Yang sudah dicoba dan ditolak: akor mayor dengan lonceng (terlalu "homey"), detak jantung dengan nada sumbang (terasa mengancam).
- `exSlam` dijadwalkan bersama penerbangan kartunya (`flights.ts`), jadi tetap berbunyi walau adegannya dilewati. Tanpa animasi, `EvoFx` yang memutarnya.
- `swell` di `sfx.ts`: volume naik rata. Tanpa itu, kenaikan eksponensial baru terdengar di ujungnya.

### 13.33 Koin dilempar sendiri (2026-12-26) ✅

- Koin milikmu menunggu dilempar: geser ke atas, pelan atau keras (`FlickCoin`, `flick.ts`). Ketuk, Enter, atau Spasi juga bisa. Didiamkan 6 detik, koinnya terlempar sendiri.
- Kekuatannya hanya mengubah tampilan (tinggi, lama, putaran). Hasilnya sudah ditentukan server sebelum koin dilempar.
- Kalau lemparannya banyak, hanya yang pertama dilempar sendiri; sisanya otomatis. Di Pokémon Checkup juga: koin pertama di sisimu saja.
- Koin lawan, penonton, dan putar ulang tetap otomatis. Lawan tidak menunggu lemparanmu: layarnya memutar koin itu begitu hasilnya datang.
- Selama koin menunggu, papan memakai tampilan sebelum update (`tossPrev`), jadi HP, kondisi, dan kartu tidak membocorkan hasilnya. Log juga menahan baris update itu sampai koin dan checkup selesai.
- Di checkup, sisi pelempar berhenti di koinnya (`heldCoin`, `makeGate`, `laterHeld`) dan sisi lawan jalan terus. Tarikan giliran berikutnya ditahan `beforeDraw`.
- Tiap hasil diam 0,7 detik (`REST`) sebelum koin berikutnya naik. Dulu koin berikutnya naik sebelum yang pertama mendarat; pada "lempar sampai belakang" itu sudah membocorkan hasilnya.
- Koin yang berputar itu benda padat (`CoinBody`): dua sisi dengan tepi di antaranya, dan rebah 12° saat diam. Tanpa tepi, putarannya terlihat seperti gambar yang digepengkan.
- Papan uji: `kangaskhan`, `checkup`, `status`.

### 13.34 Deck builder dua halaman (2026-12-26) ✅ tahap 1

- `/deck` (`DeckList.tsx`) memilih deck, `/deck/edit?id=` (`DeckEditor.tsx`) mengubah satu deck. `?back=` ikut ke keduanya, jadi tombol kembali tetap ke room asalnya (`links.ts`).
- Tiap deck tampil sebagai kartu utamanya (utuh, tegak) dengan card back di belakangnya. Deck resmi memakai kartu yang namanya sama dengan deck itu.
- Deck baru: dari template (4 resmi, 12 turnamen), dari nol, atau impor. Template dan impor langsung tersimpan; "dari nol" baru jadi draf setelah ada perubahan.
- Setiap perubahan di editor jadi draf di browser ini (`tcg.decks.drafts`, per id deck). Deck yang tersimpan tidak berubah sampai Simpan, jadi room selalu memakai versi tersimpan. Draf tidak ikut ke akun.
- Urungkan menyimpan 100 langkah (`edits.ts`). Mengetik nama dihitung satu langkah. Reset dan "Kembali ke versi tersimpan" juga bisa diurungkan. Hapus deck tidak bertanya dulu, tapi menawarkan Urungkan.
- "Di deck ini" menahan kartu yang baru dikeluarkan sampai chip ditekan lagi, supaya kartu berikutnya tidak bergeser ke bawah jari.
- Filter: pilihan dalam satu kelompok bersifat "atau"; tipe dan tahap saling mempersempit; jenis Trainer menambah (`filters.ts`).
- Peluang mulligan dihitung persis (hipergeometrik), dan "Coba tangan awal" mengocok 7 kartu (`hand.ts`). Keduanya hanya menghitung Pokémon Basic, bukan kartu yang boleh mulai lewat Ability.
- Favorit (`fav`) ikut ke akun: kolom D1 di migrasi `0006_deck_fav.sql`. Migrasi harus jalan sebelum Worker dirilis. Server lama membuang tandanya saat sinkron.
- Tahap 2: card back pilihan sendiri (bawaan dan unggahan yang bisa dipotong), terlihat oleh lawan.

### 13.35 Card back pilihan sendiri (2026-12-26) ✅ tahap 2

- Pilihan ada per deck (`DeckList.back`): kosong = biru standar, salah satu `BACK_IDS`, atau `u-<32 hex>` untuk gambar unggahan. `cleanBack` membuang nilai lain, jadi isinya tidak pernah masuk ke CSS mentah.
- Tampilan: `.card-back` membaca `--card-back`. Halaman deck memasangnya per elemen (`backStyle`). Papan memasang `--back-p0/1` di akar halaman (`useBoardBacks`), dan barang tiap pemain memakai kelas `back-p0/1`. Karena itu kartu terbang dan kocokan, yang hidup di luar pohon papan, ikut berubah.
- Lawan menerimanya di `SeatView.back` sejak game mulai, terpisah dari `custom` yang tetap rahasia sampai kedua papan siap. Riwayat menyimpannya untuk replay.
- Unggah: dipotong di browser (`BackPick.tsx`, hitungannya di `crop.ts`) jadi JPEG 504×704 paling besar 200 KB. Server hanya menerima JPEG dengan ukuran persis itu (`src/server/card-backs.ts`), paling banyak 12 per akun, dan perlu masuk.
- Gambar disimpan sebagai BLOB di D1 (migrasi `0007_card_backs.sql`), bukan R2: kecil, sedikit, dan tanpa layanan baru. `GET /api/backs/<id>` terbuka untuk siapa pun yang tahu id-nya, dengan cache satu hari, jadi gambar yang dihapus bisa masih terlihat sampai sehari di browser yang pernah membukanya.
- Biru standar selalu ada di bawah gambar: gambar yang belum termuat atau sudah dihapus tidak meninggalkan lubang.
- Setelan "Sembunyikan gambar card back lawan" (per browser) hanya menyembunyikan unggahan, bukan desain bawaan. Penonton tidak punya kursi, jadi untuk mereka unggahan kedua pemain disembunyikan.
- Belum ada pemeriksaan isi gambar otomatis. Tombol lapor: §13.36.
- Urutan rilis: migrasi D1, lalu Worker, lalu halaman.

### 13.36 Lapor card back dan coba deck dari editor (2026-12-27)

- "Laporkan card back" ada di panel Log selama card back unggahan pemain lain terlihat (`ReportBack.tsx`), juga untuk penonton. Tidak ada di latihan: komputer hanya memakai deckmu sendiri.
- Pelapor langsung melihat biru standar, juga kalau laporannya gagal terkirim. Daftarnya di browser itu (`tcg.backs.reported`, 200 terakhir), bukan di akun.
- `POST /api/backs/<id>/report` terbuka tanpa akun, karena lawan bisa saja tamu. Satu baris per gambar dengan hitungan (`back_reports`, migrasi `0008`), tanpa mencatat siapa yang melapor. Hitungannya bisa diulang orang yang sama, jadi laporan tidak pernah menurunkan gambar otomatis.
- Meninjau: `npm run backs` (daftar), lalu `-- show N`, `-- delete N`, atau `-- ok N`. Yang ditandai ok tidak masuk daftar lagi walau dilaporkan lagi. Gambar yang dihapus membawa laporannya (cascade).
- "Coba lawan komputer" di editor membuka `/latihan?deck=<id>` dan memainkan draf seperti adanya, tersimpan atau belum. `PracticeRoom` memilih dan mengunci deck itu sendiri di setiap game (`yourDeck`), jadi "Main lagi" juga langsung mulai. Hasil dan panel Log punya jalan kembali ke editor (`Exit`).
- Urutan rilis: migrasi D1, lalu Worker, lalu halaman.

### 13.37 Bagikan deck lewat link pendek (2026-12-27)

- "Bagikan" ada di menu deck (daftar), di editor, dan di halaman deck yang dibagikan, hanya untuk deck yang legal. Dialognya membuat link, lalu "Salin link" atau "Kirim" (menu bagikan HP). Link dibuat dulu karena menu bagikan HP hanya mau dibuka langsung dari ketukan.
- `/d/<id>`: kartu utama, card back, 60 kartu per kategori, "Salin ke deck saya" dan "Coba lawan komputer" (`/latihan?link=<id>`, tidak ikut tersimpan). Id salah: halaman "Deck tidak ditemukan" (404).
- Tabel `shares` (migrasi 0009), `POST /api/shares` dan `GET /api/shares/<id>` (`src/server/shares.ts`). Tanpa akun, dan tidak mencatat siapa yang membagikan. Id 10 karakter dihitung dari isi deck: deck yang sama selalu dapat link yang sama dan disimpan sekali. Deck yang diubah dapat link baru; link lama tetap berisi deck lama.
- Supaya tidak bisa diisi sembarangan: hanya deck legal, badan maksimal 16 KB, dan maksimal 300 deck baru per jam dari semua orang.
- Pratinjau chat: `opengraph-image.tsx` menggambar kartu utama, dua Pokémon lain, dan nama deck, lalu dijadikan JPEG (sekitar 100 KB, batas WhatsApp 300 KB). Gambar kartu diambil lewat `/_next/image` situs. `sharp` jadi dependensi biasa karena dipakai saat situs berjalan.
- Card back unggahan ikut dibagikan. Pengaturan sembunyikan dan laporan berlaku di halaman ini, dan gambar yang disembunyikan tidak ikut tersalin. Card back unggahan tidak masuk gambar pratinjau.
- Belum ada: menghapus link yang sudah dibagikan.

### 13.38 Komponen UI bersama dan log bergambar (2026-12-27)

- Komponen dasar ada di satu file, `src/client/ui/kit.tsx`: tombol, `Dialog`, `Confirm`, `Select`, `Menu`, `Switch`, `Slider`, `Tip`, `Toast`. Perilakunya (fokus, keyboard, pembaca layar, posisi) dari Base UI, yang sudah terpasang dan tidak membawa gaya; tampilannya punya kita. Halaman tidak mengimpor Base UI langsung.
- Tidak ada lagi `<select>`, `confirm()`, checkbox, atau penggeser bawaan browser. `Confirm` dipakai untuk yang tidak bisa dibatalkan (menyerah, hapus gambar): ketukan di luar tidak menutupnya, dan fokus awal di pilihan aman. Hapus deck tetap langsung dengan "Urungkan".
- Dialog berurutan (isi deck, lalu detail kartu) boleh bertumpuk; Escape hanya menutup yang paling atas.
- Overlay di papan (kartu besar, pilihan efek, Trash, hasil) tidak dipindah: animasi dan urutan lapisannya terikat pada papan.
- Log: `game/game-log.ts` mengubah kejadian jadi baris per tindakan dengan kartunya, akibatnya (damage, KO, Hadiah, kartu yang diambil) di bawahnya, dikelompokkan per giliran. Kartu bisa diketuk untuk dibaca. Log mengikuti yang terbaru kecuali kamu sedang menggulir ke atas.
- Kartu tersembunyi tampil tertutup. Setelah halaman dimuat ulang, kartu yang sudah kembali ke deck juga tertutup, karena server hanya mengirim papan saat ini.
- Bangku selalu tepat di tengah Pokémon Bertarung, di semua lebar layar. Di HP dengan 5 Pokémon, kartunya mengecil agar muat (dulu kotaknya yang bergeser).

### 13.39 Versi, "Yang baru", dan lapor bug (2026-12-29)

- `src/changelog.ts` adalah satu-satunya sumber versi dan daftar perubahan. Entri teratas = versi situs; `package.json` harus sama (dites). Setiap rilis yang terasa oleh pemain menambah satu entri: fitur baru menaikkan angka tengah, hanya perbaikan menaikkan angka terakhir. Riwayat sebelum 1.0.0 disusun dari commit.
- `SiteInfo` di root layout menampilkan footer (versi, Yang baru, Laporkan bug) di semua halaman kecuali room, papan, dan replay (`useInGame`). Editor deck menaruhnya di menu "⋯", karena di HP bagian bawahnya sudah dipakai.
- Versi yang terakhir dilihat ada di `tcg.version` (localStorage). Pengunjung lama mendapat pemberitahuan sekali per versi; pengunjung baru tidak, karena baginya semuanya baru.
- Laporan bug memakai tabel dan jalur laporan otomatis (`kind: "bug"`), jadi tanpa migrasi. Batas per jamnya terpisah, dan pemain diberi tahu terkirim atau tidak (200/429). Yang ikut: versi, halaman tanpa kode room, browser, ukuran layar, dan papan saat form dibuka. Baca dengan `npm run reports -- bugs`.
- Rilis: worker dulu, baru situs. Worker lama menjawab 204 untuk laporan bug, dan situs menganggapnya gagal terkirim.

### 13.40 Ketuk untuk baca, seret untuk main (2026-12-31)

- Satu aturan di semua tempat: ketuk kartu = detail (`readCard` / `<ReadCard>` di `read-card.tsx`), seret = memainkan, memilih, atau memindahkan. Kartu tertutup (Hadiah) tidak punya isi untuk dibaca, jadi ketuk tetap memilih. Sinematik tetap ketuk = lewati.
- Selama ada pilihan, detail kartu juga punya tombol pilih/batal (`zoom.pick`, atau `choice` untuk Pokémon di papan), atau alasan kenapa tidak bisa. Ini jalur untuk keyboard dan yang sulit menyeret.
- Pilihan kartu lewat slot (`SlotPick`), Energi lewat baki (`EnergyPick`), Pokémon di papan lewat penanda di `PickBar`. Penghitung kerusakan punya dua penanda: −10 dan semua sisanya. Kalau hanya satu yang dipilih, menjatuhkannya langsung menyelesaikan.
- Sentuhan baru dianggap menyeret setelah ditahan, sehingga ketukan lambat berakhir sebagai seret tanpa gerak. `isTap` (gerak < 6 px) membuka detailnya.
- Pokémon yang bisa diseret memakai `touch-action: none`. Tanpa itu browser HP mengambil alih gerakannya.
- Saat persiapan, Pokémon yang sudah ditaruh bisa diseret ke tangan (`HandZone`) atau ditukar ke Arena.
- Di `SlotPick`, kartu di daftar harus ditahan dulu (usap cepat = menggulir), tetapi kartu yang sudah di slot langsung terseret (`PlacedSensor`).
- Tarik-untuk-muat-ulang dimatikan untuk seluruh halaman (`overscroll-behavior-y: none` di `globals.css`). Dicek di Safari iOS 26 di simulator; halaman pembanding tanpa aturan itu memang termuat ulang.
- `InstallButton` ada di beranda. Tanpa `beforeinstallprompt` (iPhone, Firefox), tombolnya membuka langkah-langkah di dialog.
- `CardFace` menggambar ubin bernama kalau gambarnya gagal dimuat (server gambar resmi bisa mati). Log menyebut nama kartu yang terbuka lewat `named()` di `game-log.ts`; kartu tertutup tidak pernah disebut.
- Footer lengkap (versi, Yang baru, Laporkan bug, tanda pembuat `Signature.tsx`) hanya di beranda; halaman lain hanya Laporkan bug. Pemberitahuan versi baru tetap di semua halaman. Di HP footer beranda dua baris; tingginya juga dipakai di `globals.css`.

### 13.41 Kartu berputar saat ke tengah layar (2026-12-31)
- Satu putaran penuh selama kartu mendekat, di tiga tempat: panggilan serangan (`AttackCall`), masuknya ex/Mega (`spin` di `flights.ts`), dan sorotan Kemampuan/Alat (`SpotCard`). Easing-nya sama (`SPIN_EASE`).
- Durasi total tidak berubah: waktu putarnya diambil dari waktu diam di tengah (`LIFT`/`HOLD`, `EVO_ARRIVE`/`EVO_BOOM`).
- Kartu dari tangan yang tertutup (lawan) mulai dari sisi belakang, jadi putarannya 1,5 kali.
- Pada ex/Mega, sisi kartu digambar seukuran di tengah layar lalu dikecilkan. Kalau digambar seukuran kartu di tangan lawan, hasilnya buram saat besar.
- Dengan "kurangi gerakan" kartu tidak berputar.

### 13.42 Kartu Mega di tangan terbakar saat disorot (2026-12-31)
- `card-fire.ts` diambil dari web portofolio (`src/lib/card-fire.ts`); warnanya dari `MEGA_AURA`, sama seperti auranya di papan. `CardFire` memasangnya di atas kartu di `Hand`.
- Hanya untuk Mega yang bisa dimainkan (atau di replay).
- Padamnya bertahap: besar tiap lidah api mengikuti panas tertinggi selama hidupnya. Yang sudah menyala naik sampai habis, yang baru makin kecil selama `FADE_MS`, lalu tidak ada lagi (total sekitar 1–2 detik).
- Kanvas hanya digambar selama menyala atau sedang padam, 60 ms per gambar. Setelah padam tidak ada yang berjalan.
- Peredupan kartu yang belum bisa dimainkan sekarang di `CardFace`, bukan di tombolnya, supaya api yang sedang padam di atasnya tidak ikut redup.
- Di HP kartu "disorot" sejak diketuk sampai mengetuk tempat lain. Dengan "kurangi gerakan" apinya diam.

### 13.43 Arena stadion dan lambang Mega Arena (2027-01-01)

- **Lantai** (`ArenaFloor`, `Arena.tsx`): rumput bertekstur dengan garis potong, lampu sorot, dan tepi ungu seperti langit Dynamax. Diam sepenuhnya.
- **Tengah** (`ArenaCentre`): lambang Mega Arena dicat di lapangan, menggantikan garis Poké Ball. Selama ada Pokémon Mega di Arena, pusaran awan muncul dengan warna aura Mega itu (dua Mega = warna keduanya).
- **Kelancaran:** awannya satu gambar yang diputar compositor. Diukur di ukuran HP dengan CPU diperlambat 4×: 60 fps, tanpa layout ulang. Berhenti kalau perangkat meminta gerakan dikurangi.
- **Tekstur** dibuat dari noise oleh `scripts/arena-textures.ts` (120 KB berdua), bukan gambar dari luar.
- **Lambang** (`MegaMark.tsx`): simbol Evolusi Mega seperti yang tercetak di sebelah "Wujud Evolusi Mega dari …" di kartu, digambar sebagai garis tebal bergradasi warna Batu Mega dengan tiga garis lurus di tengah (setebal di kartu: segitiga di ujung atas dan bawah harus kecil), bukan bentuk penuh yang dilubangi (permintaan pemilik; sebelumnya Poké Ball berhuruf M, lalu untaian DNA biasa). Karena sangat mirip lambang resmi, gampang diganti: bentuk dan warnanya hanya di `mega-paths.ts`, lalu jalankan `scripts/app-icons.ts` dan `scripts/og-image.ts`. Ikon tab memakai dua garis supaya terbaca di 16 piksel. Dipakai di beranda, layar muat, layar error, arena, favicon, ikon aplikasi, dan gambar pratinjau link.


### 13.44 Tampilan dalam game: layar hasil, tombol, dan panel (2027-01-01)

- **Pita Mega** (`MegaText.tsx`, `.mega-band`): tulisan besar miring bergaris tepi gradasi di atas pita warna, meniru pita "Wujud Evolusi Mega dari …" di kartu. Dipakai untuk semua pengumuman besar: hasil game, pergantian giliran, serangan, Kemampuan, dan Alat yang aktif. Giliranmu berwarna Mega, giliran lawan biru, kalah dan seri abu-abu baja. Hurufnya SVG karena CSS tidak bisa memberi gradasi pada garis tepi huruf.
- **Layar hasil** (`Result.tsx`): kotak abu-abu diganti pita selebar layar di kaki kartu andalan. Di bawahnya alasan game berakhir dalam kalimat utuh beserta gilirannya, skor kartu Hadiah kedua pemain dengan kartu andalan masing-masing, lalu tombol. Cahaya warna deck meledak ke seluruh layar, kemudian mengecil di sekitar kartu. Di akhir tutorial skor tidak tampil karena Hadiahnya tidak enam.
- **Tombol dan panel** (`btn-gold`, `btn-line`, `panel` di `globals.css`): satu gaya untuk semua halaman; tombol punya bibir bawah dan masuk saat ditekan. Emas hanya untuk tindakan utama.
- **Panel Pokémon** (`DetailPanel`, `art`): dikepalai gambar kartunya dengan sisa HP besar dan garis HP. Di kartu yang diperbesar tidak, karena kartunya sudah terlihat.
- **Bar atas:** status giliran jadi label (emas saat giliranmu), foto lawan memakai kartu andalan decknya (`seat-deck.tsx`), jam tanpa emoji.
- **Serangan dan Kemampuan** (`MegaCall`, permintaan pemilik): namanya di pita pada kaki kartu, dengan label miring di atasnya yang menyebut siapa (ungu = Alat). Milikmu berwarna Mega, milik lawan biru; pita Kemampuan selalu merah dengan teks putih, siapa pun pemakainya (permintaan pemilik). Isi efek Kemampuan tetap tampil di bawah pita. Nama lebih dari 24 huruf dipecah dua baris. Durasi dan urutannya tidak berubah.

### 13.45 Proyektil dan ledakan bertingkat (2027-01-01)

- Permintaan pemilik: efek serangan satu gaya dengan arena, dan makin dahsyat (gambar dan suara) menurut ambang damage.
- **Tingkat** (`hitTier` di `events.ts`): di bawah 60, 60+, 130+, 220+; 0 untuk serangan yang tidak berdampak. Menurut damage yang tercetak di 2.238 serangan pool: 57%, 27%, 12%, 3%, jadi yang terbesar tetap langka. Damage yang dipakai adalah yang benar-benar diterima, per target (`took`).
- **Gambar** (`attack-canvas.ts`): satu kanvas, bentuk energi datar bergerigi dua warna dengan tepi pucat, seluruhnya 12 pose per detik termasuk ring, sama dengan api Mega (permintaan pemilik). Animasi masuknya ex (sinar, ring, percikan) dan benda khas tipe (daun, kepalan, batu, tebasan, cakar) ikut 12 lewat `twos.ts`. Yang tetap mulus: kartu, cahaya, redup dan kilat papan. Tingkat 2 menambah gelombang kejut; 3 pita spiral, papan meredup, lantai retak; 4 berkas cahaya, ledakan susulan, dan gelombang ketiga: warna pita Mega kalau penyerangnya Mega (permintaan pemilik), selain itu warna tipenya. Ledakan habis dari tengah, jadi kartu dan angka damage cepat terlihat lagi.
- Tepinya beda per tipe (`Look.edge`): lidah api, gelombang air, duri listrik, pecahan logam. Daun, bunga, kepalan, batu, cakar, dan tebasan tetap ada di atasnya (`AttackFx.tsx`).
- Waktu benturan (`IMPACT_MS`) tetap. Hanya tingkat 3 dan 4 yang menahan prompt dan giliran berikutnya sedikit lebih lama (0,06 dan 0,4 detik).
- **Suara** (`boom` di `sfx.ts`): tiap tingkat menambah lapisan: dentuman, puing, lalu ledakan kedua dengan gema. Tanpa nada, dengan lapisan 200-900 Hz supaya terdengar di speaker HP.
- Ukuran kanvas ditulis dalam piksel, bukan 100%: getaran papan memakai `transform`, yang mengubah acuan ukuran lapisan `fixed`.
- Coba di `/dev/efek` dengan damage 0, 30, 90, 170, 280.

### 13.46 Musik dan efek suara akustik (2027-01-01)

- Permintaan pemilik: jangan 8-bit lagi, acuannya cara game Forest Shuffle miliknya (semua dibuat di browser), dengan warna piano, gitar, dan senar.
- **Instrumen** (`instruments.ts`): piano, gitar akustik, gesek, horn, bas petik, harpa, lonceng, dan drum. Versi pertama memakai kalimba, marimba, shaker, dan ketukan kayu; pemilik menilainya terlalu tropis, jadi jangan dipakai lagi. Tiap nada dihitung sekali jadi buffer lalu diputar seperti sampel, satu buffer per tiga setengah nada. Tanpa berkas audio dan tanpa unduhan.
- **Musik** (`music.ts`): lobby tenang, empat lagu pertandingan bertenaga. Melodi ditulis tangan, dua tema per lagu (sebelumnya acak). Satu putaran: tema A ringan, A penuh, B penuh, lalu 8 birama tanpa melodi supaya tidak bosan di game panjang.
- **Efek** (`sfx.ts`): semua yang bernada pindah ke instrumen yang sama. Di dalam game nadanya D, E, G, dan A, yang ada di tangga nada semua lagu, jadi tidak bentrok dengan musik (dijaga tes). Kalah, status, bingung, dan gagal sengaja memakai nada lain. Desis, dentuman serangan, dan masuknya Pokémon ex tidak diubah.
- **Kondisi khusus** (permintaan pemilik): Bingung = burung berkicau berputar dari telinga ke telinga, Tidur = ngorok, Lumpuh = kesetrum.
- **Akhir game** (`gameOver`, permintaan pemilik): begitu layar hasil muncul, lagu pertandingan meredup 0,35 detik, lalu jingle menang atau kalah main sendirian, lalu masuk "Sekali Lagi" (pelan, haru lalu terangkat; satu lagu untuk menang dan kalah) sampai main lagi atau keluar. Jingle dan animasinya mundur 0,3 detik supaya tidak bertumpuk. Kalau halaman dibuka saat game sudah selesai, lagunya langsung masuk tanpa jingle.
- Nada lagu berikutnya disiapkan sedikit-sedikit (paling lama sekitar 6 md per 50 md) selama lagu lama meredup. Kerasnya disamakan dengan versi lama.

### 13.47 Kartu yang ditunjukkan lawan

Strip kecil di bawah tangan lawan (`RevealHost`), tanpa menggelapkan layar dan tanpa menutupi Pokémon di Arena; kartu yang banyak saling menumpuk supaya tetap satu baris. Tampil ±1,3 detik (`revealMs`), lalu hilang sendiri. Hitungannya hanya bergantung pada kejadian itu: sebelumnya setiap kejadian baru memulai hitungan dari nol, sehingga popup bertahan selama lawan terus bermain. Kartunya tetap bisa dibaca di log.

### 13.48 Pita dan efek tetap di dalam arena

Apa pun yang tampil di atas papan (pita serangan, Kemampuan, dan giliran, lempar koin, evolusi, ledakan, tangan awal, Hadiah terakhir, api Mega) dipotong di tepi arena, termasuk gelapnya layar: log, panel Pokémon, dan bar atas tetap terbaca. Caranya `over-arena` (globals.css), sebuah `clip-path` pada lapisan `fixed inset-0`, jadi posisi di dalamnya tetap posisi layar. Di HP dan tablet tidak ada yang dipotong. Jendela yang menunggu jawaban pemain (memilih kartu, isi Trash, baca kartu) tetap menggelapkan seluruh layar.

### 13.49 Keras suara Pokémon

Suara Pokémon dulu 10–12 dB lebih keras dari bunyi kartu mendarat dan Kemampuan, dan antar-Pokémon selisihnya sampai 21 dB. Sekarang tiap rekaman diputar dengan gain sendiri (`cryGain`, dari 100 md terkerasnya) supaya semuanya kira-kira sekeras bunyi Kemampuan. Tetap ikut penggeser "Efek suara".

### 13.50 HP setelah kena, panel samping, dan papan terkunci saat deck dikocok

- **HP dan log menunggu serangan kena.** Angka di kartu Pokémon sudah menunggu, panel kanan, kartu yang dibaca, dan log belum. Sekarang semuanya memakai `inFlight` (GameScreen): kerusakan yang belum mendarat dikembalikan dulu ke HP yang tampil.
- **Panel samping bisa disembunyikan** lewat tombol di ujung kanan bar atas (`side-panel.ts`, diingat di browser ini). Arena melebar, log dibuka dari tombol log seperti di HP, serangan dipakai dengan mengetuk Pokémon. `data-side-panel="off"` membuat `--side` 0, jadi semua yang berpusat di arena ikut pindah.
- **Kocok deck mengunci papan** untuk kedua pemain sampai kocokan selesai dan kartu yang dibagikan sesudahnya mendarat (`shuffleMs`). Kuncinya ada di tiap layar, bukan di server: kedua layar memutar kejadian yang sama. Komputer juga menunggu (`onSettled`). Dengan "kurangi gerakan" kocokan tidak diputar, jadi tidak ada yang dikunci.

### 13.51 Animasi ex sejak persiapan

Pokémon ex dan Mega yang ditaruh saat persiapan juga masuk lewat tengah arena (`debut.ts`, EvoFx yang sama):

- **Punyamu** saat ditaruh, hanya di layarmu. Bagi lawan kartu itu tetap tertutup. Memindahkannya dari Bangku ke Arena tidak mengulang animasi.
- **Punya lawan** setelah kedua pemain siap: kartu lain dibalik dulu (1,5 detik), lalu tiap ex terbang dari tempatnya, satu per satu (2,4 detik), baru pita giliran pertama. Sampai gilirannya kartu itu tertutup, tanpa HP, tanpa warna di arena, tanpa log.
- Kedua layar menunggu pertunjukan yang lebih panjang, supaya tidak ada yang mulai duluan; yang selesai lebih dulu melihat "… sedang melihat Pokémon ex-mu". Melawan komputer tidak perlu menunggu.
- Penonton dan replay melihat ex kedua sisi. Dengan "kurangi gerakan" semuanya hanya dibalik.

### 13.52 Gambar kartu dimuat lebih awal (2027-01-01)

- **Sebab kartu transparan:** kartu yang terbang (`flights.ts`) memakai alamat gambar asli dari situsnya, sedangkan tangan dan papan memakai berkas yang dikecilkan next/image. Jadi gambarnya diunduh lagi di tengah animasi, dan kalau situsnya lambat atau menolak, kartunya kosong.
- **Satu berkas** untuk semua salinan kecil (`SMALL_SIZES`) dan satu untuk yang besar (`BIG_SIZES`), lewat `card-art.ts`. Yang sudah dimuat digambar `decoding="sync"`, supaya kartu yang pindah tempat tidak berkedip.
- **Dimuat di awal game,** empat sekaligus: kartu yang terlihat dulu, lalu deck resmi yang diketahui (deck lawan baru diketahui setelah kedua papan siap), dan deck buatan sendiri saat kartunya dikirim server. Versi besar untuk Pokémon di tangan dan papan, serta semua ex.
- **Belum ada gambarnya:** kartu tampil sebagai kotak warna bernama, termasuk saat terbang.
- **Ex yang dibawa Kemampuan atau serangan** (Excited Dive) baru masuk setelah pengumumannya selesai atau diketuk. Kartunya menunggu (`waits`), bukan dihitung dari lama pengumuman.

### 13.53 Suara untuk semua Pokémon (2027-01-01)

- Daftar nama → nomor Pokédex (`dex.json`) dibuat sebelum kumpulan kartunya bertambah, jadi 263 dari 1.190 nama tidak punya suara (termasuk Mega Rayquaza ex dan Talonflame ex). `npm run cries` dijalankan lagi: 133 rekaman baru, semua nama terisi.
- Skripnya kini mengenali Mega "Z" dan Urshifu (Single/Rapid Strike).
- `cry-files.test.ts` gagal kalau ada kartu Pokémon tanpa suara, supaya tidak terulang saat kartu baru masuk.

### 13.54 Kartu Hadiah terakhir tidak membocorkan akhir game (2027-01-01)

- Server mengirim keadaan akhir sekaligus, jadi kartu Hadiah terakhir langsung terbang ke tangan sebelum koin dilempar. `beforePrizes` menahannya di tempatnya, dan di luar tangan, sampai koin, serangan, KO, dan pemeriksaan Pokémon selesai.
- Lalu kartunya terbang tertutup dari tempatnya ke tengah, terbuka, dan hasil game muncul. Di tangan baru ada setelah itu.
- Baris log "mengambil kartu Hadiah" dan hasil game, serta tulisan "Selesai" di atas, juga menunggu. Ini berlaku untuk semua cara game berakhir.
- Tetap ditahan kalau lawan sekaligus kehabisan Pokémon. Kalau kedua pemain mengambil Hadiah terakhir bersamaan, yang ditampilkan milik pemenang.

### 13.55 Gambar cadangan saat situs kartu resmi mati (2027-01-01)

- Situs kartu resmi Indonesia (asia.pokemon-card.com) sedang pemeliharaan dan menjawab 503, jadi semua gambar yang tidak ada di cache kita ikut gagal.
- **Cadangan:** gambar Inggris kartu yang sama dari TCGdex (`altArt`, dari nomor `tcgdexId`), untuk 1354 dari 1503 kartu. Hanya dipakai kalau gambar aslinya gagal, dan gambar aslinya dicoba lagi setelah 5 menit.
- **Tanpa cadangan** (Energi Dasar, beberapa promo, set terbaru): kotak warna bernama; Energi memakai lambang tipenya.
- **Cache gambar sebulan** (`minimumCacheTTL`), sebelumnya 4 jam, supaya gambar yang pernah dimuat bertahan saat situsnya mati.
- Berlaku di dalam game dan penyusun deck. Sampul deck di lobi, riwayat, dan statistik belum memakai cadangan.

### 13.56 Siap dibagikan (2027-01-02)

- **Keterangan:** `About.tsx`, dibuka dari "Proyek penggemar, tidak resmi" di kaki beranda. Berisi status tidak resmi, data yang disimpan, dan sakelar hitungan pemain.
- **Hitungan pemain (`visits.ts`, `seen.ts`):** nomor acak per browser, satu baris per hari per jenis, dihapus setelah 90 hari. `visit_days` menyimpan jumlah harian selamanya. Paling banyak 10.000 catatan per hari supaya kiriman palsu tidak menghabiskan kuota database. Build percobaan Vercel tidak dihitung.
- **Game online (`games`):** dicatat room saat mulai dan berakhir, termasuk milik tamu. `left` = menyerah karena pemain tidak kembali. Dibaca dengan `npm run stats`. Game lawan komputer dihitung sebagai orang per hari, bukan jumlah game.
- **Kuota gambar:** Vercel hanya membuat dua ukuran (384 dan 750). Gambar TCGdex diambil langsung (`isDirect`). Jadi paling banyak sekitar dua kali jumlah kartu situs resmi per bulan, di bawah batas 5.000.
- **Gambar cadangan sampul:** `standIns` (preload.ts) dipakai `Pic`. Gambar yang gagal tanpa cadangan disembunyikan.
