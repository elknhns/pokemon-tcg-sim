# Plan: Rebuild — Deck Taktik Evolusi Mega (online-first)

Branch: `rebuild/mega-evolution` · Status: **M0 ✅ · M1 ✅ · M2 ✅ (efek 64 kartu, 0 custom) · M3 ✅ (room online, live di Cloudflare) · M4 ✅ (papan + lobby) · M5 ✅ (live, 4 deck dicek pemilik) · platform kartu H/I/J: C1–C9 ✅ · A1 ✅ · B1 ✅ (lihat §9)**

## 1. Scope

| In scope (v1) | Out of scope (nanti) |
|---|---|
| 4 deck resmi **Deck Taktik Evolusi Mega** (rilis ID 31 Jul 2026): Mega Charizard X ex, Mega Gardevoir ex, Mega Sharpedo ex, Mega Dragonite ex — **unmodified**, 60 kartu | Deck builder, koleksi, booster |
| Online room 1v1 (create/join via kode, reconnect) | AI opponent, ranked/matchmaking |
| Engine baru + effect system reusable | Hot-seat lokal (gratis didapat dari engine, tapi bukan prioritas UI) |
| UI baru: responsive (mobile portrait → desktop), drag & drop (mouse + touch) | Spectator, replay viewer (log disiapkan, UI belakangan) |

Sumber resmi: [halaman Deck Taktik](https://asia.pokemon-card.com/id/archive/special/card/mat/) — tiap deck punya `deck_0N/` dengan gambar kartu Indonesia `list/001..0NN` + jumlah (`×N`), total 60 (sudah dicek: 24 / 24 / 21 / 25 entri).

## 2. Data & aset kartu

Dua sumber digabung oleh satu script `scripts/build-decks.ts` → `src/data/generated/*.json` (di-commit, build hermetic):

1. **Mekanik (struktur)** — TCGdex EN API (`api.tcgdex.net/v2/en/cards/<id>`): HP, tipe, stage, evolveFrom, attacks (cost/damage/teks), abilities, weakness/resistance, retreat, `suffix: ex`, regulation mark. TCGdex `id` belum cover era Mega, jadi EN dipakai untuk data terstruktur.
2. **Aset visual Indonesia** — gambar `list/NNN_*.png` dari halaman resmi, di-download sekali ke `public/cards/id/<deck>/<NNN>.png` (+ versi webp kecil untuk board). Nama kartu ID (mis. *Lelaki Peniup Api*, *Pemulihan Energi*, *Troli Berharga*) diambil dari `alt` / card-search resmi.
3. **Mapping** — file tangan `src/data/decklists.ts`: per deck, urutan `001..0NN` → `{ tcgdexId, count, nameId }`. Charizard & Sharpedo sudah ada draft dari `~/Downloads/charizard.csv` & `sharpedo.csv`; Gardevoir & Dragonite dipetakan dari gambar. Test memastikan total = 60, jumlah cocok dengan halaman resmi, semua id resolve.

Kartu sama dengan printing berbeda → satu `CardDef` (by name+text), image per printing.

## 3. Engine (pure TS, tanpa React/XState)

Prinsip: **satu reducer deterministik**, jalan identik di server & client.

```
applyAction(state, playerId, action) → { state, events[] } | { error }
legalActions(state, playerId)        → Action[]          // dipakai UI + validasi server
viewFor(state, playerId)             → PlayerView         // redaksi hidden info
```

- **State**: zones per pemain (deck, hand, discard, prizes, active, bench[≤5], lostZone), stadium, turn info, flags per-turn (energyAttached, supporterPlayed, retreated, ...), `rng` seed + counter, `pending` (stack keputusan), `log`.
- **Pending decision stack** menggantikan XState: setiap efek yang butuh input (pilih target, cari di deck, coin flip reveal, promote Active setelah KO) push `Prompt {player, kind, options, min, max}`. Action berikutnya yang valid hanya `resolvePrompt`. Ini yang membuat online gampang: server tahu persis siapa yang ditunggu.
- **Turn flow** sebagai fungsi kecil (setup → mulligan → draw → main → attack → checkup → next), bukan state machine library.
- **Rules core**: damage calc (base → modifiers attacker → W/R → modifiers defender), KO & prize (ex = 2, **Mega Evolution ex = 3**), special conditions + checkup, evolusi (tidak di turn pertama / turn dimainkan, Rare Candy), retreat, win conditions (prizes / no Pokémon / deck-out). Rule Mega era perlu diverifikasi ulang dari rulebook ME sebelum implement.

## 4. Effect system reusable (inti permintaan)

Kartu = **data**, bukan kode. Tiap attack/ability/trainer punya `effect: Step[]` yang di-interpret satu interpreter generik (resumable via pending stack).

### 4.1 Building blocks

| Kategori | Primitive (contoh) |
|---|---|
| **Selector** | `self`, `opponentActive`, `ownBench`, `oppBench`, `anyOwnPokemon`, `chosen(key)`, filter `{supertype, stage, energyType, nameIs, hasRuleBox, isMega, maxHp}` |
| **Amount** | angka, `perEnergyAttached(type)`, `perDiscarded(key)`, `perPrizeTaken`, `perBench`, `coinFlips(n).heads` |
| **Card movement** | `draw(n)`, `drawUntil(n)`, `search(zone, filter, count, to)`, `discardFromHand`, `shuffleHandIntoDeck`, `recover(fromDiscard → hand/deck)`, `putOnBench` |
| **Energy** | `attachEnergy(from: hand/deck/discard, filter, target)`, `moveEnergy`, `discardEnergy(from, filter, amount) as key` |
| **Damage** | `damage(target, amount)` (kena W/R hanya untuk Active), `damageBench(targets, amount)` (tanpa W/R), `placeCounters`, `heal` |
| **Board** | `switchSelf`, `gust(oppBench → Active)`, `devolve`, `condition(target, Poisoned…)` |
| **Control** | `choose(...) as key`, `if(cond, then, else)`, `coinFlip → branch`, `forEach`, `optional`(“you may”) |
| **Turn rule** | `endTurn`, `cantAttackNextTurn`, `preventDamageNextTurn` |

### 4.2 Trigger & modifier (ability, tool, stadium)

Continuous effect = **modifier** yang di-query engine, bukan kode di dalam aturan:
- `retreatCost(±n)` (Air Balloon), `damageDealt/taken(±n)`, `onDamagedByAttack(...)` (Punk Helmet-like), `canPlay(Item)=false`, dsb.
- Trigger: `onPlayToBench`, `onEvolve`, `onAttach`, `onKO`, `betweenTurns`, `activatedOncePerTurn` (ability seperti *Excite Turbo*).

### 4.3 Contoh authoring

Kartu = data JSON (`src/engine/effects/cards.ts`), bukan fungsi; cost/nama/damage tetap dari `cards.json`:

```ts
// Mega Charizard X ex — Inferno X
"mega-charizard-x-ex": { attacks: { 0: { steps: [
  { op: "choose", as: "d", from: { attachedTo: "myAll", energy: "Fire" }, min: 0, max: 99, label: "…" },
  { op: "move", cards: { var: "d" }, to: "discard" },
  { op: "mainDamage", amount: { times: [90, { count: "d" }] } },
] } } },

// Boss's Orders
"bosss-orders": { trainer: { cond: { has: { pokemon: "oppBench" } }, steps: [
  { op: "choose", as: "t", from: { pokemon: "oppBench" }, min: 1, max: 1, label: "…" },
  { op: "gust", target: { var: "t" } },
] } },

// Lillie's Determination
"lillies-determination": { trainer: { steps: [
  { op: "shuffleHandIntoDeck" },
  { op: "draw", n: { ifThen: { prizesLeft: "self", eq: 6 }, then: 8, else: 6 } },
] } },
```

Escape hatch: `custom(fn)` untuk kartu yang belum bisa diekspresikan, dengan test wajib. Target v1: **0 custom** untuk 4 deck ini.

### 4.4 Coverage check
`npm run coverage:cards` (`scripts/coverage.ts`) mencetak tiap kartu → `implemented / vanilla / missing`, exit 1 kalau ada yang missing; test `coverage` di vitest menjaga hal yang sama. Status M2: **64/64** (57 scripted, 7 vanilla, 0 custom).

### 4.5 Implementasi (M2)
- `effects/types.ts` — DSL: `Filter`, `Source`, `Amount`, `Cond`, `Step`, `Modifier`, `CardScript`.
- `effects/interpreter.ts` — `Frame` (stack blok + `pc` + `vars`) disimpan di `GameState.frames`. Step yang butuh keputusan push prompt `effectChoose | effectNumber | effectConfirm` lalu frame berhenti; `resolvePrompt` menulis jawaban ke `vars`, `drain()` melanjutkan. Karena semua data JSON, efek bisa pause di tengah dan lanjut setelah server restart. Pilihan tanpa alternatif (1 opsi wajib, atau harus ambil semua) di-resolve otomatis.
- `effects/query.ts` — semua aturan yang bisa diubah kartu di-query dari sini: `retreatCost`, `maxHp`, `itemLockReason`, `attackerBonus` (sebelum W/R), `weaknessesOf` (Fairy Zone), `defenderReduction` (Diamond Coat, sesudah W/R), `retaliationCounters` (Punk Helmet).
- Action baru: `playTrainer`, `attachTool`, `useAbility`. Trigger: `onBench` (Meowth ex, dengan confirm), `onAttachFromHand` (Telepathic Psychic Energy). Efek berdurasi di `GameState.effects` (`damageBoost`, `itemLock`, `cantAttack`), dibuang di awal turn setelah lewat.
- Aturan tambahan: Supporter 1×/turn dan tidak di turn 1 pemain pertama; once-per-turn per Pokémon + `sharedLimit` ("Last-Ditch", "Run Errand", …); KO di tengah turn (mis. Adrena-Brain) langsung diproses + promote.
- Hidden info: opsi prompt efek lawan dikosongkan di `viewFor`; kartu deck yang jadi opsi hanya di-reveal ke pemilih; `move` tangan→deck ditandai `hidden`.
- Batasan yang disengaja: KO saat Checkup dihitung turn yang baru selesai (Flip the Script); Sonic Edge hanya mengabaikan pengurangan damage di defender.
- A1 akun: nama pengguna + kata sandi di Worker (`src/server/accounts.ts`, D1 `party/migrations/`, PBKDF2-SHA256 100k, sesi = cookie HttpOnly berisi token acak; yang disimpan hash SHA-256-nya). Next me-rewrite `/api/*` ke Worker supaya cookie first-party. Deck tersinkron per deck (yang `updatedAt`-nya lebih baru menang, hapus = tombstone) lewat `POST /api/decks`; tanpa akun deck tetap di localStorage. 5 kata sandi salah per nama pengguna dalam 15 menit mengunci login nama itu sampai jendelanya lewat (per nama, bukan per IP, karena semua request datang lewat proxy rewrite).
- Penonton + jam catur (protokol 4): tamu ketiga menonton (`spectate`; papan tanpa tangan siapa pun, draw kedua pemain disamarkan, chat hanya dibaca). Pemain melihat jumlah penonton (👁 n), dihitung dari socket yang terbuka. Jam 25 menit per pemain, berjalan untuk yang sedang ditunggu game (pemilik prompt, yang belum selesai setup, atau pemain giliran); habis = kalah `timeout` lewat DO alarm.
- Builder: impor/ekspor teks gaya PTCGL (`deck-text.ts`, cocok lewat cetakan → nama ID → nama EN), statistik, daftar per kategori dengan thumbnail, mulai dari deck resmi, duplikat.
- C5b (DESIGN-card-platform §13.11): pack hanya kartu terbitan Indonesia (`npm run id-cards -- crawl|match`, `cards/id/`, kamus `cards/id/names.json`), dengan nama/teks/gambar cetakan Indonesia; 1.400 kartu.
- C5 gelombang 1 (DESIGN-card-platform §13.10): filter nama, `deckTop`, `choose` acak/min Amount/lihat tangan lawan, `cantAttack` per serangan/Pokémon Bertahan/koin, mencegah efek serangan, `weaken`/`vulnerable`, abaikan W/R, `koByAttackTurn`; `pool redraft` → 71% pool playable (1.636).
- C5 gelombang 2 (DESIGN-card-platform §13.12): tag Tera/Ancient/Future/V (+ aturan Bangku Tera), filter kondisi/Tool/evolusi giliran ini, `retreatCost`, `cure`, `discardTools`, `immuneConditions`, serangan giliran pertama; pack 1.471 kartu (73% cetakan Indonesia).
- C5 gelombang 3 (DESIGN-card-platform §13.13): Tool dengan `holder`, trigger Tool (rusak/Pingsan/akhir giliran) + buang diri, Berry/Bomb/Survival Brace, serangan dari Tool (TM, Core Memory), memilih Tool/Energi Spesial terpasang, filter `hasAbility`/`notName`; pack 1.505 kartu (75% cetakan Indonesia).
- C5 gelombang 4 (DESIGN-card-platform §13.14): `returnPokemon` (ke tangan/deck), `knockOut`/`setRemainingHp` + filter `counters`/`remainingHpLte`, sumber `deckBottom` + `move.shuffled`, cond `myFirstTurn`/`goingSecond`/`playedThisTurn`, `trainer.firstTurnOk`, `attacks[i].cond`; pack 1.551 kartu (77% cetakan Indonesia).
- C5 gelombang 5 (DESIGN-card-platform §13.15): sumber `evolutionOf` + langkah `evolve`/`devolve`, filter `specialEnergy`/`enteredThisTurn`, `energy.modifiers` (Energi Spesial pasif), cond `prizesCompare`; pack 1.584 kartu (79% cetakan Indonesia).
- C5 gelombang 6–7 (DESIGN-card-platform §13.16): modifier bersyarat + `aura`, `may`/`oneOf`/`ordered`, efek tertunda, biaya serangan, Energi Spesial `provides`, Festival Lead, trigger atas Pokémon lain; pack 1.967 kartu (98% cetakan Indonesia).
- C4 (DESIGN-card-platform §13.9): card pack `src/data/generated/cardpack.json` (`npm run pool -- pack`), deck custom di room (protokol 3, pinning `RoomState.pinned` dengan kunci berbasis isi), deck builder `/deck`, L4 fuzz.
- C3 (DESIGN-card-platform §13.8): pool kartu H/I/J di `cards/<set>.json` (`npm run pool -- ingest|prompt|check|import|verify|review|report`), verifikasi L0–L3 di `src/engine/platform/verify.ts`, laporan cakupan + backlog di `cards/REPORT.md`; seluruh 20 set ter-draft LLM, 64% Standard playable.
- C2 (DESIGN-card-platform §13.7): trigger Ability lewat event bus (`effects/triggers.ts`), suppression berlapis (Stadium/Tool lalu Ability), Stadium (`playTrainer`, aksi `useStadium`, `GameState.stadium`), `cantRetreat`; efek di Pokémon Aktif berakhir saat ia meninggalkan Arena.
- C1 (platform kartu, DESIGN-card-platform §13.6): registry primitif (`effects/registry.ts`: JSON Schema + `describe()`), aturan playability Trainer umum (`effects/playability.ts`), primitif `benchDamage`, `flip` (+ `{ heads }`), efek berjangka `damageShield`.

### Referensi perilaku: TCGEngine PokeSim

Clone lokal `~/TCGEngine` ([TCG-Engine/TCGEngine](https://github.com/TCG-Engine/TCGEngine), MIT, PHP). Dipakai sebagai **referensi perilaku** saat M1–M2, bukan sumber kode: kodenya terikat ke zone, Decision Queue dan codegen mereka, jadi diterjemahkan ke primitif DSL kita, tidak disalin. (`McpServer/` di repo itu adalah MCP untuk card editor MySQL mereka; tidak dipakai.)

| Kebutuhan kita | Lihat di PokeSim |
|---|---|
| Efek Trainer/Energy (29 dari 64 kartu kita sudah ada: Ultra Ball, Lillie's Determination, Special Red Card, Boss's Orders, Rare Candy, Telepathic Psychic Energy, …) | `PokeSim/CardCode/DeckAbilities.php` (+ `*Abilities.php` per deck), di-key TCGdex id |
| Nilai hadiah (Mega ex = 3, ex = 2), modifier hadiah dari energi/stadium, alur KO → ambil hadiah → menang | `PokeSim/Custom/CombatLogic.php` (`PokePrizeValue`, KO flow) |
| Rule box, modifier damage (mis. Black Belt's Training +40 ke ex) | `PokeSim/Custom/CardLogic.php`, `CombatLogic.php` |
| Koreksi data TCGdex upstream (mis. `energyType` salah) | `PokeSim/Import/TCGdex.php` (`PokeTCGdexApplyCorrections`) → jadikan tabel koreksi eksplisit di `build-decks.ts` |
| Skenario uji aturan & kartu | `DevTools/PokeSim/*-tests.php` (86 file) → sumber kasus untuk unit test engine |

Belum ada di PokeSim: ke-6 Mega di 4 deck kita dan sebagian besar Pokémon non-ex (Charmander, Ralts, Dratini, …) — ditulis sendiri.
Pola mereka (`await` pilihan pemain di tengah efek, hanya variabel skalar yang boleh melewati `await`) memperkuat keputusan kita memakai **Prompt stack** yang state-nya sepenuhnya data serializable.

## 5. Online room (prioritas utama)

### Model: **server authoritative**
Server pegang `GameState` lengkap, client hanya kirim `Action` & terima `PlayerView` yang sudah diredaksi.

Kenapa tidak lockstep (cara sekarang, Supabase broadcast + seed sama): kedua client tahu urutan deck & tangan lawan (gampang dicurangi), desync sulit dipulihkan, reconnect rumit. Dengan authoritative:
- Hidden info aman (deck, hand, prize lawan tidak pernah dikirim).
- Reconnect = kirim ulang `viewFor(state, me)`.
- Validasi pakai `legalActions` yang sama dengan UI.

### Protokol (`src/server/protocol.ts`)
```
C→S  hello {name, token?}   pickDeck {deck}   ready {ready}   action {seq, action}   rematch
S→C  welcome {seat, token}  room {RoomView}   game {version, view, events[], legal[], seq?}   error {reason, seq?}
```
Prompt dijawab lewat `action {type:"resolvePrompt"}`, menyerah lewat `action {type:"concede"}`. String `"ping"` dijawab `"pong"` oleh runtime (tanpa membangunkan DO).
`version` monoton → client abaikan update basi; optimistic UI hanya untuk drag (rollback kalau error).

### Lifecycle
lobby (kode 6 huruf) → pilih deck (rahasia sampai dua-duanya lock) → coin flip (RNG server) → setup paralel → game → hasil → rematch. Timer opsional per turn; disconnect >N menit = forfeit.

### Hosting: Cloudflare Durable Objects via PartyServer (lihat §8)

### Implementasi (M3)
- `src/server/room.ts`: semua logika room, murni & transport-agnostic (`handleMessage`, `seatDisconnected`, `nextAlarm`, `onAlarm`) → di-test di Vitest tanpa Cloudflare (`room.test.ts`, termasuk 1 game penuh yang dimainkan hanya dari pesan yang diterima client).
- `party/server.ts`: DO `GameRoom` (binding `Room` → URL `/parties/room/<KODE>`), `hibernate: true`, state di-`storage.put` tiap perubahan (±9 KB), alarm untuk forfeit (5 menit terputus saat main) & hapus room idle (24 jam). Kursi per koneksi disimpan di `conn.setState` (selamat dari hibernasi). `ALLOWED_ORIGINS` opsional untuk membatasi origin.
- Token kursi disimpan di **sessionStorage** (per tab): refresh = kursi sama, dua tab di browser yang sama = dua pemain. Nama di localStorage.
- Client: `src/client/net/room-client.ts` (PartySocket auto-reconnect, abaikan `version` basi) + `useGameRoom` (useSyncExternalStore). UI M3 = papan teks + tombol dari `legal` (`src/client/ui/RoomScreen.tsx`), diganti di M4.
- Terukur di `wrangler dev`: ±1,3 ms/pesan (maks 4 ms), bundle Worker 37 KB gzip. `npm run e2e:room` memainkan game penuh lewat 2 WebSocket + putus/sambung ulang.
- Jalankan lokal: `npm run party:dev` (port 8799) + `npm run dev`; host server diatur lewat `NEXT_PUBLIC_PARTY_HOST`.
- Butuh **Node ≥ 22.12** (wrangler); repo pakai Node 24 (`.nvmrc`).
- Belum: deploy (perlu akun Cloudflare: `npm run party:deploy`), log game hilang saat refresh (hanya event setelah sambung ulang), label prompt efek masih bahasa Inggris (`"Choose a Pokémon"`).

## 6. UI

- **Stack**: Next.js 16 App Router + React 19, Tailwind v4, `@dnd-kit/core` (PointerSensor + TouchSensor, activation delay di mobile), `motion` untuk animasi kartu, Zustand hanya untuk state UI lokal (seleksi, drag, zoom).
- **Layout responsive**:
  - Mobile portrait: board lawan dikompres atas, Active vs Active tengah, bench horizontal scroll, hand sebagai fan/drawer bawah, tap-hold = zoom kartu.
  - Desktop/tablet landscape: layout playmat penuh, log & prompt di panel samping.
- **Drag & drop targets**: hand → Active/Bench (main Basic), hand → Pokémon (attach energy, tool, evolve), hand → zona “play” (Item/Supporter/Stadium), Active → bench (retreat). Drop target valid di-highlight dari `legalActions`. Semua aksi juga bisa via tap → menu (aksesibilitas & fallback).
- **Prompt UI** generik dari `Prompt.kind` (pilih kartu dari list, pilih Pokémon di board, coin flip, ya/tidak) — tidak ada modal per-kartu.
- Gambar kartu Indonesia dari `public/cards/id`, `next/image` dengan ukuran kecil untuk board, besar untuk zoom.

### 6.1 Screen & alur (mockup: [canvas UI screens](https://claude.ai/artifact/WAPoxKpUk8E1eUs2615HQU))

| # | Screen | Route | Isi utama | State server (`room.phase`) |
|---|---|---|---|---|
| 1 | Beranda | `/` | Nama pelatih (localStorage), **Buat room**, input kode 6 huruf + **Gabung**, kartu *Lanjutkan pertandingan* kalau ada sesi aktif | — |
| 2 | Room menunggu | `/r/[code]` | Kode besar, Bagikan link / Salin kode, slot pemain (host + kosong), langkah berikutnya | `lobby` |
| 3 | Pilih deck | `/r/[code]` | Grid 4 deck (art Mega, tipe, gaya main), kartu unggulan, status lawan (*sudah memilih* tanpa bocor deck), **Kunci deck** | `deckSelect` |
| 4 | Lempar koin | `/r/[code]` | VS kedua deck (baru terungkap), koin (hasil dari server), pemenang pilih **Jalan duluan / kedua** | `coinFlip` |
| 5 | Setup | `/r/[code]` | Drag Pokémon Dasar ke Arena + Bangku, info mulligan lawan, progres lawan (jumlah saja), **Siap** | `setup` |
| 6 | Game | `/r/[code]` | Papan (lawan atas, kamu bawah), Hadiah, Stadion, hitungan Tangan/Deck/Trash, tangan dengan highlight kartu yang bisa dimainkan, **Akhiri giliran** mengambang | `playing` |
| 6b | Pilih serangan | overlay di 6 | Muncul saat Pokémon Arena diketuk: serangan + biaya + kerusakan terhitung, Mundur | `playing` |
| 7 | Prompt | overlay di 6 | Generik dari `Prompt.kind`: pilih kartu/Pokémon, **isi slot** (buang/kembalikan, drag), koin, ya/tidak. Bottom sheet di mobile, modal di desktop | `playing` + `pending` |
| 8 | Hasil | overlay di 6 | Menang/kalah + alasan, statistik singkat, momen penentu dari log, **Main lagi** (rematch → kembali ke 3) | `finished` |

Satu route `/r/[code]` untuk 2–8: halaman berganti komponen berdasarkan `room.phase` dari server, jadi refresh / link yang dibagikan selalu mendarat di tahap yang benar.

### 6.2 Responsive

- **< 768 px (HP portrait)**: board 1 kolom, kartu Arena ±100 px, Bangku ±56 px, tangan *fan* bertumpuk di panel bawah, prompt = bottom sheet, log = tombol di top bar (drawer). Detail kartu: tap → sheet.
- **≥ 1024 px (desktop/tablet landscape)**: playmat grid `[hadiah | board | deck/trash]`, sidebar kanan 300–360 px = detail kartu terpilih (attack sebagai tombol) + log + Menyerah. Tangan di bawah playmat + **Zona MAIN** sebagai drop target Trainer.
- 768–1023 px: layout mobile, kartu diperbesar (CSS `clamp()` berbasis lebar container).
- Ukuran kartu dari CSS variable per zona (`--active-w`, `--bench-w`, `--pile-w`, `--prize-w`, `--hand-w`); rasio selalu 63:88.
- Kartu Arena ikut **tinggi** layar supaya papan + tangan selalu muat: HP `clamp(72px, (100dvh − 443px) × 0.357, 132px)`, tablet `clamp(84px, (100dvh − 482px) × 0.357, 150px)` (Bangku tetap dibatasi lebar: 5 kartu sejajar), desktop `clamp(104px, (100dvh − 313px) × 0.205, 190px)` dan zona lain turunan dari `--active-w`. HP/tablet ditulis sebagai kelas arbitrary Tailwind di container `GameScreen`; desktop di `globals.css` `.board-size` (`@media` lg). Diuji di 375×667, 375×812, 768×1024, 1440×1000.

### 6.3 Aturan papan (revisi 1, mengacu ke Pokémon TCG Live / Pocket)

1. **Bangku = 1 drop zone besar**, bukan 5 slot. Kartu tersusun di tengah (flex-wrap, center): mobile 3 atas + 2 bawah, desktop 5 dalam 1 baris.
2. **HP tersisa + gauge** menutupi tulisan HP di pojok kanan atas kartu (tidak ada token kerusakan). Warna gauge: hijau > 50%, kuning > 25%, merah.
3. **Akhiri giliran** = tombol mengambang di zona kosong kanan-tengah. **Tidak ada tombol Serang**: ketuk/klik Pokémon Arena → panel serangan dengan biaya (ikon energi), kerusakan **sudah dihitung** (Kelemahan/Resistansi/efek aktif) dan indikasi KO; serangan yang energinya kurang tampil mati. Panel yang sama berisi Mundur.
4. **Ikon energi resmi** (`asia.pokemon-card.com/various_images/energy/<Type>.png`) untuk pip energi & biaya serangan → diunduh ke `public/icons/energy/` saat M0.
5. **Slot Stadion** di tengah-kiri papan.
6. **Kartu Hadiah selalu terlihat**: mobile grid 2×3, desktop 6 dalam 1 baris. Yang sudah diambil tampil sebagai slot putus-putus.
7. **Jumlah Tangan / Deck / Trash** mengambang di area tengah sisi masing-masing pemain.
8. **Prompt buang / kembalikan kartu** = slot kartu sejumlah yang dibutuhkan; pemain **drag** kartu dari tangan (atau dari Pokémon di Arena untuk efek buang Energi) ke slot. **Selesai** aktif hanya saat semua slot memenuhi syarat. Di engine: `Prompt { kind: "fillSlots", slots: [{accepts: CardPredicate, from: Zone[]}], min, max }`.
9. **Koin**: sisi depan = art 2D resmi Pokémon andalan deck (lihat Revisi 3, data-driven); sisi belakang = koin hitam dengan Poké Ball. Istilah: *sisi depan / sisi belakang* (cek istilah resmi ID saat M0).
10. **Tanpa checklist** Energi/Supporter: kartu tangan yang bisa dimainkan di-highlight (glow emas, naik sedikit), yang tidak bisa diredupkan — sumbernya `legalActions`.

**Revisi 2:**
- Tombol akhir giliran berlabel **Selesai**.
- Playmat diberi **logo Poké Ball** di tengah (outline; hanya bagian atas/merah yang terisi, transparan) supaya arena tidak polos.
- **HP tanpa kotak**: angka font light dengan outline gelap; gauge tepat di bawah angka dan **lebarnya mengikuti lebar angka**.
- **Tangan tanpa panel**: kartu menembus tepi bawah layar; hover/tekan = kartu terangkat dan tetangganya bergeser memberi ruang. Ukuran kartu tetap; kalau banyak, jarak antar kartu dirapatkan (overlap), lalu melebar lagi di sekitar kartu yang di-hover.
- **Hitungan = angka saja** di tengah areanya: angka tangan di tengah atas tangan (lawan: di tengah deretan punggung kartu yang mengintip dari atas), angka deck di tengah tumpukan deck, angka trash di tengah tumpukan trash.
- **Panel serangan mengikuti tata letak kartu**: serangan berurutan (biaya kiri, nama, kerusakan kanan, teks efek di bawah), baris bawah = Kelemahan/Resistansi kiri, **Mundur di kanan bawah**. Kerusakan tampil apa adanya / sebagai rentang (mis. `90–540`) tanpa saran berapa yang dibuang atau info Hadiah.
- **Serangan yang energinya kurang**: ikon biaya yang sudah terpenuhi tetap menyala, yang kurang tampil outline putus-putus; teks efek tetap ditampilkan.

**Revisi 3:**
- Font angka (HP, hitungan) = **Barlow Condensed** (400 untuk HP, 500 untuk hitungan), outline gelap. HP boleh keluar sedikit dari kartu (offset ±8–14 px ke kanan-atas) dan ukurannya ±20% lebih kecil dari revisi 2.
- Logo Poké Ball di playmat diperbesar (mobile ±370 px, desktop ±600 px).
- **Koin sisi depan = data, bukan gambar per deck.** Satu komponen `<CoinFace deck>` merender: lingkaran gradien warna tipe + art resmi transparan (key visual, bukan crop kartu/gambar contoh) yang diposisikan oleh titik fokus. Deck baru = 1 entri config, tanpa edit gambar:
  ```ts
  coin: { art: "/coins/charizard.png", colors: ["#7FD3FF", "#1E6FB8"], rim: "#0B2A44",
          focus: { x: 0.50, y: 0.50, zoom: 2.2 } } // x,y = titik di art (0..1) yang jadi pusat koin
  ```
  Render art sebagai `background-image` (`background-size: W W; background-position: left top`), bukan `<img>` — global `img { max-width:100% }` (Tailwind preflight) merusak posisi. Posisi: `W = size·zoom; left = size/2 − x·W; top = size/2 − y·W` → sama di semua ukuran (168px layar koin, 62px thumbnail).
  Sumber art: **key visual resmi Deck Taktik ID** (gaya toon, garis tebal, sama untuk ke-4 deck) — `asia.pokemon-card.com/id/archive/special/card/mat/images/home/kv/{megacharizard,megagardevoir,megasharpedo,megagragonite}_<hash>.png` (1300px, transparan). `scripts/build-decks.ts` mengambil URL-nya dari HTML halaman `/mat/` (hash di nama file bisa berubah), resize ke 480px → `public/coins/<deck>.png`; config fokus di `src/data/decklists.ts`. Fallback untuk deck di luar 4 ini: official artwork PokeAPI (`sprites/pokemon/other/official-artwork/{id}.png`) dengan config yang sama. Sisi belakang selalu koin hitam + Poké Ball (tidak per deck).

### 6.4 Komponen

`<Card>` (gambar ID + fallback tile tipe/nama/HP) · `<PokemonSlot>` (kartu + badge kerusakan + pip energi + tool + kondisi) · `<Board side="me|opp">` · `<Hand>` · `<PromptHost>` (render dari `Prompt.kind`) · `<TurnBar>` · `<GameLog>` · `<CardDetail>` · `<DropZone id>` (dnd-kit `useDroppable`, aktif/menyala dari `legalActions`).

### Implementasi (M4)

- `src/client/ui/game/`: `GameScreen` (playmat, zona drop, setup, panel samping/bottom sheet, hasil) · `Hand` (kipas, drag) · `MonSlot` (HP + gauge, pip energi, Tool, kondisi, angka kerusakan melayang) · `DetailPanel` (kemampuan, serangan + pip biaya + kerusakan terhitung, Mundur) · `PromptHost` (semua `Prompt.kind`) · `GameLog` · `model.ts` (logika murni, dites) · `ui-store.ts` (zustand, state UI lokal).
- Semua interaksi turun dari `legal`: kartu tangan menyala kalau ada aksi yang memakainya; saat di-drag / dipilih, hanya target sah yang menyala. Drag (dnd-kit, Pointer + Touch sensor) **dan** tap → target sama-sama jalan.
- Animasi: `motion` `layoutId={uid}` (kartu Dasar terbang dari tangan ke Bangku/Arena), bottom sheet, angka kerusakan dari event `damage`.
- Diuji: 2 tab, satu game penuh lewat UI (setup tap + drag, Energi drag, Trainer + 2 prompt `effectChoose`, serangan, KO, hasil, rematch); 375 px tanpa scroll horizontal; desktop 1440 dengan sidebar.
- Catatan teknis: kelas CSS custom di `globals.css` harus `@utility` (Tailwind v4 membuang aturan kelas biasa); jangan beri `style` motion nilai `undefined` (nilai lama tertahan) — pakai `"none"`; container papan `overflow-clip` supaya fokus tombol tidak menggulir papan.
- Belum: layar lobby/pilih deck/koin masih gaya M3 (§6.1 #2–4); mundur lewat drag Arena → Bangku (sekarang tap Mundur → ketuk Bangku); slot Stadion (engine belum punya Stadion); teks efek & label prompt masih EN; alur Mundur & Kemampuan belum diuji end-to-end di browser.

### Implementasi (M5)

- **Teks kartu resmi ID**: `scripts/id-text.ts` (bagian `npm run build:decks`) mengambil nama serangan/kemampuan & teks efek dari produk deck di asia.pokemon-card.com/id (`expansionCodes` MATL/MATS/MATH/MATK, dicocokkan per nomor kartu + cek HP/jumlah & damage serangan) → `nameId`/`effectId` di `cards.json` (61/61 serangan+kemampuan, 25/25 Trainer/Energi Spesial). UI: `src/client/ui/card-text.tsx` (`nameOf`, `textOf`, `idName` untuk nama di event engine, `RulesText` menggambar `{R}`/`{Api}`/`{ex}` sebagai ikon). Label prompt efek di `cards.ts` sudah Bahasa Indonesia.
- **Log tahan refresh**: room menyimpan ≤200 event terakhir (`RoomState.history`, bertag versi); `game` saat reconnect membawa `history` (diredaksi per kursi). Client mengisi log dari situ (`replayed: true`) — hanya untuk teks log, tidak memutar animasi.
- **Kiriman saat reconnect**: PartySocket mengirim antrean pesannya *sebelum* `hello`, jadi klik saat koneksi tersambung ulang hilang ("Kirim hello dulu"). `RoomClient` kini menahan pesan sampai `welcome`.
- **Animasi**: lempar koin (TCG Pocket style), KO (HP habis → cap KO → kartu terbang ke Trash, prompt menunggu), mulligan (tangan dibuka ke dua pemain → kembali ke deck → kocok → ambil), picker wheel untuk jumlah. Sandbox dev: `/dev/sandbox?s=oricorio|kangaskhan|ko|mulligan`.
- **Rematch**: diuji di browser (menyerah → dua-duanya "Main lagi" → kembali ke pilih deck, deck tetap terpilih) + unit test (history dibersihkan).
- **Timer giliran**: diputuskan **tidak ada**; cukup forfeit 5 menit saat terputus.
- **Playtest otomatis 4×4**: `npm run sim -- 200` = 3.200 game acak, semua selesai, 0 pelanggaran invariant. Teks yang tidak terpakai oleh simulasi hanya kemampuan pasif / Tool (tercakup test kartu) dan serangan vanilla.
- **Kartu Hadiah dipilih manual**: KO membuka prompt `takePrize {player, count}` (slot tertutup, `prizeHoles` menjaga posisi slot yang sudah diambil); beberapa KO sekaligus digabung ke prompt yang sama; menang baru dicek setelah Hadiah terakhir diambil. Lawan melihat kartu Hadiah sebagai `?`.
- **Kartu terbang antar zona** (`flights.ts`, FLIP lewat WAAPI): tangan/deck/Hadiah/Trash/Pokémon diberi anchor `data-*`; kartu asli disembunyikan sampai klonnya mendarat. Tidak dipakai untuk KO (punya animasi sendiri), Dasar dari tangan sendiri (sudah `layoutId`), dan reveal setup lawan. Kedip saat Mundur hilang: `CardFace` selalu menggambar art kecil di bawah art besar.
- **Efek kartu**: Tatsugiri selalu menampilkan 6 kartu teratas walau tidak ada Pendukung (`effectChoose.shown`); Harapan Melimpah Mega Gardevoir menampilkan Pokémon tujuan tiap Energi (`choose.about` → kotak "Untuk Pokémon"); Buang Energi Mega Charizard X lewat `EnergyPick` (semua Pokémon + pip Energi yang bisa di-drag/ketuk ke kotak "Energi yang dibuang").
- **Papan**: HP lebar tetap 3 digit; Arena di tengah vertikal + kartu lebih besar (§6.2); separuh papan pemain yang sedang jalan menyala (`TurnGlow`); chip buff Arena (`Buffs.tsx`: kemampuan cepat seperti Oricorio + `ActiveEffects`); thumbnail Tool = art terpotong di pojok kanan bawah Pokémon; Trash dengan angka di tengah.
- **Setup reveal**: kartu tertutup lawan meluncur ke papan saat dia siap, lalu dibalik bersamaan setelah dua-duanya siap (`REVEAL_MS` 1,5 dtk); prompt menunggu animasi.
- **HP maksimal & preview damage**: `PlayerView.maxHp` (termasuk Hero's Cape, mis. 370) dan `attackPreview` per serangan (dihitung engine: `previewAttacks` → `attackAmount`, sudah termasuk kelemahan/resistansi/efek; `peekAmount` memberi `200+` kalau ada bagian acak). Detail kartu mewarnai hijau bila > normal, merah bila < normal (judul "Normal N").
- **Client usang**: `PROTOCOL` di `welcome`; client yang lebih lama dari server menampilkan "Versi baru tersedia" + tombol muat ulang (sebelumnya prompt jenis baru muncul kosong dan game macet).
- Sandbox dev tambahan: `tatsugiri`, `gardevoir`, `cape`, `charizard`, `retreat`. Test 220 lulus; cek mobile 375 px untuk semua prompt baru (Hadiah, EnergyPick, Gardevoir, Tatsugiri, preview damage) ✅.
- Catatan teknis: aturan `.board-size` biasa di `globals.css` dibuang compiler (lihat catatan M4) — nilai per breakpoint yang perlu jalan ditulis sebagai kelas arbitrary Tailwind (`[--active-w:clamp(72px,calc((100dvh_-_443px)*0.357),132px)]`, `_` = spasi).
- Belum: Deployment Protection Vercel dimatikan pemilik → URL publik; playtest manusia 4 deck.
- **Pesan error engine Bahasa Indonesia**: semua `assert`/alasan blokir (`RuleError`) memakai istilah UI (Barang, Pendukung, Alat Pokémon, Tertidur, Lumpuh, Hadiah) dan nama resmi ID (`nameId`, `abilityName()`); `Error` internal tetap EN karena hanya untuk developer. Worker `33d496b3`.
- **Mundur lewat drag**: Pokémon Arena bisa diseret ke Pokémon Bangku (TCG Live style); langsung Mundur kalau Energi yang dibuang tidak perlu dipilih (`retreatEnergy`: biaya 0, semua Energi terbuang, atau semuanya kartu yang sama), kalau perlu dipilih panel detail terbuka dengan pemilih Energi + tombol "Mundur, X maju ke Arena". Alur lama (tombol Mundur → ketuk Bangku) tetap ada. Sandbox `retreatpick`.
- **Uji jaringan lambat** (`scripts/slow-proxy.ts`, 400 ± 150 ms per arah; `?party=` di build dev): e2e lewat proxy OK (rata-rata 860 ms per aksi). Perbaikan: heartbeat 10 dtk (ping tanpa jawaban → reconnect; dulu koneksi mati-tapi-terbuka tidak terdeteksi), satu aksi dalam perjalanan (tap ganda "Selesai" dulu memunculkan "Bukan giliranmu"), indikator "Mengirim…" setelah 300 ms, log yang terlewat saat putus diisi dari history server, pilih & kunci deck langsung tampil.
- **Urutan KO → Hadiah → maju**: dulu prompt "ambil Hadiah" (penyerang) dan "majukan Pokémon" (lawan) terbuka bersamaan, jadi lawan masih disuruh memajukan Pokémon padahal Hadiah terakhir mengakhiri game. Sekarang memajukan adalah continuation `"promote"` (`askPromotions`) yang baru jalan setelah semua prompt Hadiah selesai, dan tidak jalan sama sekali kalau game sudah berakhir. Worker `67e77484`.
- **Rincian damage di log**: event `damage` membawa `parts` opsional (damage dasar, bonus Alat/Kemampuan/Trainer dengan kartu asalnya, Kelemahan ×2, Resistansi, pengurangan dari Kemampuan bertahan); log menampilkannya sebagai "350 damage (300 + 50 Sabuk Maksimum)". Hanya dikirim kalau ada yang mengubah damage dasar; engine mengirim key kartu + nama Kemampuan EN, client yang menerjemahkan (`damageParts`). `damageBoost` kini menyimpan kartu sumbernya. Tidak perlu naik `PROTOCOL` (field opsional). Sandbox `belt`. Worker `743bd225`.
- **Laporan "Mega Kangaskhan ngebug"** (250 damage padahal lemparan pertama sisi belakang): bukan bug, +50 dari Sabuk Maksimum melawan Pokémon ex. Ditambah test Rapid-Fire Combo di 200 state RNG (dengan/tanpa Sabuk, lawan ex/non-ex); kebingungan inilah yang memicu rincian damage di atas.
- Test sekarang 164 lulus; sim 30 game per pasangan: 0 pelanggaran.
- **`src/legacy` dihapus**: app lama (XState + Supabase), rute `/legacy`, `/play`, `/play/online`, `/api/deck`, `scripts/seed-cards.ts`, dan dependensi yang hanya dipakai di sana (`xstate`, `@xstate/react`, `@supabase/supabase-js`, `@dnd-kit/sortable`, `@dnd-kit/utilities`, `lucide-react`, `fast-check`, `@testing-library/react`). Tersisa 157 test (63 test lama ikut terhapus).

## 7. Struktur folder baru

```
src/
  engine/      core/ (state, reducer, turn, rules) · effects/ (dsl, interpreter, modifiers) · view.ts
  cards/       mega-charizard-x.ts, mega-gardevoir.ts, ... + shared trainers.ts / energies.ts
  data/        decklists.ts · generated/*.json
  server/      room.ts (transport-agnostic: join/action/broadcast, bisa di-test di Vitest)
  client/      net/ (room-client.ts, use-game-room.ts) · ui/
party/         Worker Cloudflare: GameRoom (PartyServer) → panggil server/room.ts · wrangler.jsonc
  components/  board/ hand/ prompts/ lobby/
  app/         / (beranda) · /r/[code] (room: semua fase)
```
Kode lama tidak dihapus di awal: sudah dipindah ke `src/legacy/` (import `@/legacy/...`, app lama tetap build & test lulus) lalu dibuang saat v1 jalan (✅ sudah dihapus di M5).

## 8. Keputusan yang perlu dikonfirmasi

1. **Hosting server authoritative** — ✅ *diputuskan:* **Cloudflare Durable Objects via PartyServer**, free tier.
   - Kuota free (per hari, reset 00:00 UTC): 100k request, 13.000 GB-s duration. Membuka WebSocket = 1 request; pesan masuk dihitung 20:1; pesan keluar & ping gratis → ±2 juta aksi pemain/hari.
   - Duration hanya dihitung saat object aktif / tidak bisa hibernate → **wajib** `hibernate: true` (WebSocket Hibernation API), tidak ada `setTimeout`/`setInterval` di room; timer turn & forfeit pakai **DO alarm**. State game di-persist ke SQLite object tiap aksi (supaya selamat dari hibernasi/evict).
   - Ping keep-alive pakai `setWebSocketAutoResponse` (tidak membangunkan object). 1 room = 1 Durable Object (state di memori + SQLite, WebSocket hibernation). Next.js tetap di Vercel; client connect ke `wss://<worker>/parties/room/<code>`. Engine dibundel ke Worker — reducer harus ringan (budget CPU free plan 10 ms/request). Supabase dipertimbangkan tapi kalah: Realtime cuma relay, jadi butuh Edge Function per aksi + state di Postgres + channel privat per pemain untuk redaksi, dan project free bisa ter-pause kalau lama tidak dipakai.
2. **Bahasa** — ✅ *diputuskan:* ikut aset, **Bahasa Indonesia**. Nama kartu, nama attack/ability, dan teks efek diambil dari sumber resmi ID (alt gambar + card search asia.pokemon-card.com/id); TCGdex EN hanya untuk struktur mekanik. Istilah UI (Arena Bertarung, Bangku, Trash, Kartu Hadiah, dsb.) mengikuti istilah resmi ID.
3. **Uncommitted WIP di `main`** ikut terbawa ke branch ini. Commit dulu ke `main` sebagai snapshot sebelum rebuild?

## 9. Milestones

| # | Hasil | Selesai kalau |
|---|---|---|
| M0 ✅ | Data pipeline: 4 decklist + aset ID + JSON (`npm run build:decks`) | test 60 kartu × 4 lulus, gambar tampil, legalitas deck (`deckProblems`) |
| M1 ✅ | Engine core (turn, attach, evolve, retreat, attack, KO/prize, win) tanpa efek — referensi aturan: PokeSim `CombatLogic.php`. `src/engine/` + `npm run sim` | game vanilla bisa dimainkan via test script |
| M2 ✅ | Effect DSL + interpreter + modifier, semua kartu 4 deck — `src/engine/effects/`, `npm run coverage:cards` | coverage 64/64 (0 custom), 72 test kartu, `npm run sim` 1.600 game acak tanpa pelanggaran invariant |
| M3 ✅ | Room server + protokol + redaksi view + reconnect — `src/server/`, `party/`, `/r/[code]` | 2 tab browser main sampai selesai, refresh tidak merusak game |
| M4 ✅ | UI board responsive + DnD + prompt generik + animasi dasar — `src/client/ui/game/` | main penuh di desktop & mobile (375px) |
| M5 ✅ | Polish: log, rematch, teks ID, animasi, deploy, jam catur 25 menit, penonton, akun (A1) | deploy publik, playtest 4 deck × 4 deck (otomatis ✅, manusia ✅ 2026-12-19) |

**Scope kartu: regulasi H/I/J** (keputusan 2026-12-17). Set mark G ke bawah (sv01–sv04.5: Iono, Nest Ball, Professor's Research, …) tidak dikerjakan sampai H/I/J tercapai. Ini mengesampingkan usulan ingest mark G di DESIGN-card-platform §13.11.

Track kartu dan akun (detail C1–C5b di DESIGN-card-platform §13):

| # | Hasil | Selesai kalau |
|---|---|---|
| C1–C4 ✅ | Registry primitif, event bus + Stadium, pipeline kartu, card pack + deck builder | §13.6–§13.9 |
| C5b ✅ | Pack hanya kartu terbitan Indonesia | §13.11 |
| C5 ✅ | Primitif untuk sisa kartu H/I/J (gelombang 1–7). Dari 2.014 kartu cetakan Indonesia yang cocok ke pool, 1.966 bisa dimainkan (98%). Sisa 48 butuh aturan khusus (Fosil Antik, Ditto, Hadiah terbuka, …), dikerjakan bila ada deck yang memakainya | kartu yang dipakai deck nyata bisa dimainkan |
| C6 ✅ | Data H/I/J dilengkapi (§13.17): teks resmi untuk kartu yang kosong di sumber (`cards/text.json`), 85 kartu yang belum terbit dalam bahasa Inggris (`cards/asia.json`), dan pencocokan cetakan. 81 naskah baru, dibandingkan dengan teks kartunya. 2.061 dari 2.101 kartu cetakan Indonesia bisa dimainkan (98%); sisanya butuh aturan khusus | 0 kartu `missing`, 0 cetakan H/I/J tak cocok |
| C7 ✅ | Lepas Beta (L5): 1.546 kartu `verified` di pack dibandingkan dengan teksnya (serangan yang sama persis dibaca sekali), kartu yang salah diperbaiki, 1 ditolak (Fossil Quarry, butuh aturan Fosil Antik). Batch: `npm run pool -- review @<file fid> approve`. Tes: `audit-pool.test.ts` | 0 kartu `verified` di pack |
| C8 ✅ | Semua label prompt Bahasa Indonesia dengan istilah yang sama (glosarium di instruksi drafter `scripts/pool.ts`, dijaga tes) | semua label prompt Bahasa Indonesia |
| C9 ✅ | 40 kartu sisa (§13.18): Fosil Antik, menukar Pokémon di arena, efek kartu Hadiah, dua Alat, dan aturan satuan lain. Semua 2.101 kartu cetakan Indonesia H/I/J kini bisa dimainkan | 0 kartu tanpa naskah, tes per kartu, partai acak tanpa pelanggaran |
| A1 ✅ | Akun + sinkron deck, riwayat pertandingan (`/riwayat`) dan replay (`/riwayat/[id]`), §13.19 | riwayat tersimpan di D1, replay bisa diputar |
| B1 ✅ | Lawan komputer (`/latihan`), berjalan penuh di browser, §13.19 | hanya langkah legal, partai selesai, menang jelas atas pemain acak |
| E1 ✅ | Laporan error otomatis dan `npm run reports`, §13.20 | laporan bisa diputar ulang, tanpa data pemain |
| B2 ✅ | Komputer lebih pintar, tiga tingkat kesulitan, §13.20 | menang atas versi sebelumnya di `scripts/arena.ts` |
| D1 ✅ | 12 deck turnamen siap pakai (room, latihan, pembuat deck), §13.21 | legal di pack, dimainkan bot dan di room lokal |
| B3 ✅ | Komputer menilai serangan dari efeknya, bukan angka cetaknya; aturan menang bersamaan, §13.22 | menang atas versi sebelumnya dengan deck turnamen di `scripts/arena.ts` |
| T1 ✅ | Tutorial untuk pemula (`/belajar`): satu partai pendek yang dipandu, dari menaruh Pokémon sampai Hadiah terakhir, §13.23 | selalu bisa dimenangkan dengan pilihan apa pun yang dibuka |
| Q1 ✅ | Cari lawan otomatis (`/cari`): dua pemain yang menunggu dipasangkan ke satu room tanpa kode, §13.24 | `npm run e2e:queue`: pasangan, pemain diam, putus, menyambung ulang, 20 sekaligus |
| S1 ✅ | Statistik deck (`/statistik`): persentase menang tiap deck dan hasilnya melawan deck lain, dari game sendiri atau semua pemain, §13.25 | `src/server/stats.test.ts`; angkanya cocok dengan 18 game percobaan di worker lokal |
| L1 ✅ | Ajakan lewat link: pratinjau link berbahasa Indonesia dengan gambar, dan "Tantang teman" di layar akhir, §13.26 | tag-nya ada di HTML untuk WhatsApp dan Telegram; `src/client/share.test.ts` |
| P1 ✅ | Siap di HP: bisa dipasang ke layar utama, layar tidak mati saat main, bilah atas muat, dan sambungan room yang gagal tercatat, §13.27 | satu game penuh dari aplikasi terpasang di simulator iPhone; `use-awake.test.ts`, `link-watch.test.ts` |
| P2 ✅ | Bloom di serangan sepuluh tipe dan aura lautan api dua warna tiap Mega (warna pita kartunya, 12 fps) saat hantaman, §13.28 | `mega-aura.test.ts`; dicek di papan uji (laptop, ukuran HP, Safari simulator iPhone) |
| P3 ✅ | Animasi tiap kondisi khusus saat Pokémon Checkup, dengan koin di atas kartunya, §13.29 | `checkup.test.ts`; dicek di papan uji (laptop, ukuran HP) |

M5 selesai 2026-12-19: pemilik sudah mencoba keempat deck awal dan hasilnya oke.

Selesai di M5 (2026-12-17): koin, hit, angka damage, KO, Hadiah terakhir dan banner giliran dimulai dari akhir panggilan serangan (`onEnd`), bukan setelah `CALL_MS` tetap, jadi halaman yang tersendat tidak lagi menumpuknya (`GameScreen` `callWait`; flight kartu tetap memakai `CALL_MS` sebagai perkiraan). Penonton melihat kartu pemain 1 terbang tertutup dari/ke strip tangannya (draw, tangan → deck, kartu dimainkan), karena `flights.ts` kini memperlakukan setiap tangan yang tidak terlihat (`hand: null`) seperti tangan lawan. Fix Lillie dicek ulang di room dua pemain lokal: 3 kartu masuk deck, 8 kartu ditarik, tidak ada kartu yang tertahan tersembunyi. Papan 1024×768: layout lebar (kolom samping 180 px, Hadiah 6 sejajar, Deck/Trash berdampingan) kini ikut lebar papan lewat container query `lg:@min-[800px]:`, bukan lebar layar (di 1024 sidebar menyisakan papan 636 px, Bangku jadi 3 baris); batas bawah `--active-w`/`--hand-w` desktop turun ke 84 px. Papan HP: Bangku selalu satu baris (tidak lagi 3+2 = 185 px per sisi). Di papan sempit Bangku memakai dua kolom (Hadiah tetap di kolom kiri), Deck/Trash lawan pindah ke kanan Arena lawan seperti milikmu, dan kartu Bangku mengecil secukupnya kalau 5 kartu tidak muat (`benchFit`: `min(--bench-cap, (100cqw − …)/n)`, 48 px di 360 px). Diukur dengan sandbox `full` (dua Bangku penuh): 360×640, 375×667, 375×812, 768×1024, 1024×768, 1280×800, 1366×768, 1440×1000 dan 1920×1080 muat, tanpa scroll horizontal, tangan terlihat 44–56%. Rasa animasi serangan/evolusi di HP asli dicek pemilik: oke.

C7 berjalan (2026-12-19): 115 kartu `verified` di 12 deck meta Limitless dibandingkan dengan teksnya dan ditandai `reviewed`. Aturan yang diperbaiki punya tes di `src/engine/effects/audit-meta.test.ts`. Data sumber yang salah (`EX`, `evolveFrom` kosong, HTML di teks) diperbaiki `repairData` di `pool.ts` setelah kunci dihitung, jadi kunci kartu tidak berubah.

Urutan: C7 bertahap bersama C5 → C6 → C8. Rotasi G atau lebih lama baru dipertimbangkan setelah C5 dan C6 selesai.

Testing: Vitest unit (rules, tiap kartu), pengecekan invariant di simulasi acak `npm run sim` (kartu tidak pernah hilang/duplikat, total 60 terjaga, view tidak bocor hidden info), integration test server (2 client simulasi).
