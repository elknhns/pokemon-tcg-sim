# Rencana monitoring

Status: tahap 1 dibuat 2027-01-02 (DESIGN §13.56), tahap 2 dan 3 belum. Ditulis 2026-12-31.

## Tujuan

1. Tahu apakah game ini dipakai: pemain aktif, game yang sedang berjalan, pemain yang kembali.
2. Tahu lebih dulu dari pemain kalau ada yang rusak atau kuota hampir habis.
3. Punya angka yang bisa dipertanggungjawabkan untuk portofolio.

## Titik awal (produksi, 2026-12-31)

1 akun, 0 game online yang tercatat selesai, 7 deck tersimpan, 1 link deck. Kurvanya masih bisa direkam dari nol, asalkan pencatatan rilis **sebelum** linknya disebar. Data yang tidak dicatat hari ini tidak bisa dibuat belakangan.

## Yang sudah dan belum tercatat

| Pertanyaan | Sekarang |
|---|---|
| Game online yang selesai, deck, pemenang, jumlah giliran | Sudah (`matches`) |
| Error, crash, langkah ditolak, bug dari pemain | Sudah (`npm run reports`) |
| Pengunjung dan pemain aktif per hari | Belum |
| Game yang sedang berjalan, dan yang ditinggalkan di tengah jalan | Belum |
| Game lawan komputer dan tutorial | Belum. Keduanya jalan di browser, server tidak tahu |
| Asal pengunjung, negara, perangkat | Belum |
| Situs atau gambar kartu mati | Belum |

## Angka yang dicatat

**Untuk portofolio**
- Pemain aktif harian, mingguan, bulanan. "Aktif" = memulai minimal satu game (online, komputer, atau tutorial), bukan sekadar membuka halaman.
- Total game dimulai dan selesai, per mode.
- Puncak game bersamaan.
- Retensi: berapa persen pemain baru kembali di hari ke-1 dan ke-7.
- Corong: buka situs → mulai game → selesai game → main lagi.
- Lama game (median) dan persentase game tanpa crash.

**Untuk menjaga game**
- Game yang berjalan sekarang, orang yang menunggu lawan, lama tunggu.
- Persentase game yang putus atau ditinggal.
- Pemakaian kuota harian.
- Status situs, server room, dan server gambar kartu.

## Cara kerjanya

1. **Pengunjung.** Browser menyimpan ID acak, dan mengirim paling banyak satu catatan per hari per jenis kejadian (`buka`, `main-komputer`, `selesai-komputer`, `tutorial-selesai`). ID ini tidak dihubungkan ke akun, nama, atau IP. Tabel `active_days(day, visitor, kind)` dengan kunci gabungan, jadi kiriman ganda tidak terhitung dua kali.
2. **Game online.** Server mencatat saat game mulai dan berakhir (menang, menyerah, putus, kedaluwarsa) di tabel `games`. "Sedang berjalan" = sudah mulai, belum berakhir. Pemain tidak bisa memalsukannya karena dicatat server.
3. **Ringkasan harian.** Tugas terjadwal menghitung kemarin menjadi satu baris per angka di `daily_stats`, lalu menghapus catatan mentah yang lebih dari 90 hari. Ringkasannya disimpan selamanya.
4. **Pemeriksaan.** Tugas terjadwal yang sama mengecek situs, server room, dan satu gambar kartu tiap 5 menit.
5. **Asal pengunjung.** Vercel Web Analytics: negara, perangkat, situs asal.

Membaca hasilnya:
- `npm run stats` di laptopmu: semua angka, termasuk yang tidak untuk umum.
- Halaman publik `/angka`: total game, pemain aktif, game berjalan, grafik 90 hari. Ini yang ditautkan dari portofolio.

## Pilihan alat

| Pilihan | Kelebihan | Kekurangan |
|---|---|---|
| **Database sendiri (D1) + Vercel Analytics** (disarankan) | Tahu soal game, disimpan selamanya, tanpa akun layanan baru | Perlu dibuat |
| Vercel Web Analytics saja | Hampir tanpa kerja | Paket Hobby: 50.000 kejadian per bulan, hanya 1 bulan ke belakang, tanpa kejadian buatan sendiri, jadi tidak bisa menghitung game |
| Cloudflare Analytics Engine | 100.000 catatan per hari gratis, tidak memakai kuota database | Data hilang setelah 3 bulan |

## Risiko: kuota gratis

Paket gratis Cloudflare dibatasi 100.000 baris tulis per hari untuk room. Kalau terlampaui, room tidak bisa dibuka sampai jam 07.00 WIB.

- Rata-rata satu game sekitar 130 langkah (diukur dari hanya 6 game komputer lawan komputer).
- Tiap langkah menulis sekitar 3 baris (papan, langkah replay, pengingat waktu), lalu langkah replay dihapus lagi saat game berikutnya.
- Jadi satu game sekitar 400–520 baris, dan batasnya **kira-kira 190–250 game online per hari**. Ini perkiraan dari kode, belum diukur di produksi.

Game lawan komputer tidak memakai kuota ini. Kalau linknya ramai, pilihannya: paket berbayar (mulai $5 per bulan) atau mengurangi tulisan per langkah. Tahap 1 mengukur angka sebenarnya. Paket akunmu yang sekarang belum dicek.

## Privasi

- Tidak mencatat IP, nama, isi chat, atau kode room.
- Satu kalimat penjelasan di bawah halaman, dan tombol untuk mematikannya di Pengaturan.
- Angka di halaman publik hanya jumlah. Angka di bawah 5 ditulis "<5".

## Tahapan

1. **Catat (sebelum link disebar):** tabel, catatan pengunjung, mulai/selesai game, `npm run stats`. Perlu satu migrasi database.
2. **Jaga:** pemeriksaan tiap 5 menit dan pemakaian kuota.
3. **Pamerkan:** halaman `/angka` dengan grafik.

Selesai tahap 1 kalau: sepuluh game uji menghasilkan tepat sepuluh catatan mulai dan selesai, membuka situs dua kali di hari yang sama dihitung satu pemain, dan database yang mati tidak mengganggu game.

## Sumber

- Batas Cloudflare: [D1](https://developers.cloudflare.com/d1/platform/pricing/), [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/), [Analytics Engine](https://developers.cloudflare.com/analytics/analytics-engine/limits/)
- [Vercel Web Analytics](https://vercel.com/docs/analytics/limits-and-pricing)
