/**
 * What changed on the site, for players: "Yang baru" on every page shows it, newest first.
 * The first release is the site's version. Every deploy players can notice adds one here (and the same
 * version in package.json): new features raise the middle number, only fixes the last one.
 * Say what a player can do now or what no longer goes wrong, in Indonesian, without technical words.
 */
export interface Release {
  version: string;
  /** YYYY-MM-DD */
  date: string;
  title: string;
  /** New things to do. */
  added?: string[];
  /** What was there already and got better. */
  better?: string[];
  fixed?: string[];
}

export const RELEASES: readonly [Release, ...Release[]] = [
  {
    version: "1.4.2", date: "2027-01-02", title: "Siap dibagikan",
    added: [
      "Halaman tentang Mega Arena: proyek penggemar yang tidak resmi, dan data apa saja yang disimpan. Buka dari bagian bawah beranda.",
      "Jumlah pemain kini dihitung tanpa nama dan akun. Kamu bisa mematikannya di halaman yang sama.",
    ],
    better: [
      "Gambar kartu lebih hemat kuota internet di HP.",
    ],
    fixed: [
      "Sampul deck turnamen tetap muncul saat situs gambar kartu sedang mati.",
      "Lawan yang meninggalkan halaman game langsung ditandai terputus.",
    ],
  },
  {
    version: "1.4.1", date: "2027-01-01", title: "Animasi lebih rapi, kartu tidak hilang lagi",
    added: [
      "Pokémon ex yang ditaruh saat persiapan punya animasi masuk. Milik lawan muncul setelah kedua pemain siap.",
      "Panel samping bisa disembunyikan, supaya arenanya lebih lega.",
    ],
    better: [
      "Pita serangan, Kemampuan, dan giliran hanya menutupi arena, jadi log tetap terbaca.",
      "Kartu yang ditunjukkan lawan tampil lebih kecil dan lebih sebentar.",
      "Suara Pokémon lebih pelan dan sama kerasnya satu sama lain.",
      "Cincin pelangi pada serangan besar kini khusus untuk Pokémon Mega.",
      "Selama deck dikocok, kedua pemain menunggu sampai kocokannya selesai.",
    ],
    fixed: [
      "Kartu tidak lagi transparan saat bergerak atau saat Pokémon masuk ke arena.",
      "Kalau situs gambar kartu sedang mati, kartunya memakai gambar versi Inggris atau kotak bernama, tidak kosong.",
      "Kartu Hadiah terakhir baru diambil setelah Pokémon lawan KO, jadi hasil koin dan akhir game tidak ketahuan duluan.",
      "263 Pokémon yang tadinya bisu kini bersuara, termasuk Mega Rayquaza ex dan Talonflame ex.",
      "HP di panel samping dan log menunggu sampai serangannya kena.",
      "Pokémon ex yang masuk lewat Kemampuan, seperti Talonflame ex, baru muncul setelah Kemampuannya diumumkan.",
    ],
  },
  {
    version: "1.4.0", date: "2027-01-01", title: "Musik dan suara baru",
    added: [
      "Semua musik diganti: kini dimainkan piano, gitar, senar, dan horn. Ada satu lagu di lobby dan empat lagu pertandingan.",
      "Setelah game selesai, musik pertandingan berhenti, jingle menang atau kalah terdengar sendirian, lalu masuk lagu tenang sampai kamu main lagi.",
    ],
    better: [
      "Suara tombol, kartu, koin, giliran, dan Kemampuan dibuat ulang supaya senada dengan musiknya.",
      "Kondisi Khusus punya suara yang pas: burung berkicau untuk Bingung, ngorok untuk Tidur, dan setruman untuk Lumpuh.",
    ],
  },
  {
    version: "1.3.0", date: "2027-01-01", title: "Arena baru dan serangan yang meledak",
    added: [
      "Arena pertandingan punya tampilan baru: lapangan bertekstur dengan pusaran warna Mega.",
      "Proyektil, ledakan, dan suara serangan makin dahsyat sesuai damage-nya: ada tingkat baru mulai 60, 130, dan 220 damage.",
      "Nama serangan, Kemampuan, dan Alat Pokémon diumumkan di pita besar. Pita Kemampuan selalu merah.",
    ],
    better: [
      "Layar menang dan kalah, pita giliran, tombol, dan panel di dalam game dirapikan dengan gaya yang sama.",
      "Lambang dan ikon situs baru.",
    ],
    fixed: [
      "Penonton tidak lagi melihat tulisan \"Kamu memakai Kemampuan\" saat pemain lain yang memakainya.",
    ],
  },
  {
    version: "1.2.0", date: "2026-12-31", title: "Kartu berputar dan Mega yang membara",
    added: [
      "Arahkan kursor ke Pokémon Mega di tanganmu yang bisa dimainkan, atau ketuk di HP: kartunya terbakar dengan dua warna khasnya.",
    ],
    better: [
      "Kartu berputar depan-belakang saat mendekat ke tengah layar: waktu menyerang, waktu Pokémon ex atau Mega masuk, dan waktu Kemampuan dipakai. Bagian belakangnya memakai card back pemiliknya.",
    ],
  },
  {
    version: "1.1.0", date: "2026-12-31", title: "Ketuk untuk baca, seret untuk main",
    added: [
      "Ketuk kartu di mana pun untuk melihat detailnya, juga saat memilih dari deck, Trash, atau tangan.",
      "Pokémon yang sudah ditaruh saat persiapan bisa diseret: tukar ke Arena, atau kembalikan ke tangan.",
      "Di \"Lihat 60 kartu\", ketuk kartunya untuk melihat ukuran besar.",
      "Tombol \"Tambah ke layar utama\" di HP, lengkap dengan caranya. Ada di beranda.",
    ],
    better: [
      "Memilih kartu, Energi, dan Pokémon sasaran sekarang dengan menyeret. Tombol pilihnya juga ada di detail kartu.",
      "Kerusakan bisa ditaruh sekaligus: seret −10, atau semua sisanya.",
      "Log pertandingan menampilkan kartu lebih besar, lengkap dengan nama kartu yang diambil, dibuang, atau ditunjukkan.",
      "Kalau gambar kartu gagal dimuat, namanya tetap terlihat.",
    ],
  },
  {
    version: "1.0.0", date: "2026-12-29", title: "Yang baru dan lapor bug",
    added: [
      "Daftar perubahan di tiap versi, dari halaman mana pun. Kalau ada versi baru sejak kunjunganmu, muncul pemberitahuan kecil.",
      "Tombol \"Laporkan bug\" di bawah halaman dan di Pengaturan, juga saat sedang bertanding.",
    ],
  },
  {
    version: "0.9.0", date: "2026-12-27", title: "Log bergambar dan bagikan deck",
    added: [
      "Bagikan deck lewat link pendek. Temanmu bisa melihat, mencoba, dan menyalinnya.",
      "Coba deck lawan komputer langsung dari editor.",
      "Laporkan gambar card back lawan yang tidak pantas.",
    ],
    better: [
      "Log pertandingan menampilkan kartu yang terlibat. Ketuk kartunya untuk membaca.",
      "Menu, dialog, dan pengaturan tampil lebih rapi, di HP dan laptop.",
    ],
    fixed: ["Bangku selalu tepat di tengah Pokémon Bertarung."],
  },
  {
    version: "0.8.0", date: "2026-12-26", title: "Deck builder baru dan efek serangan",
    added: [
      "Halaman \"Deck saya\" dan editor deck yang baru.",
      "Card back pilihan sendiri, termasuk gambar unggahan. Lawan juga melihatnya.",
      "Lempar koinmu sendiri, pelan atau kencang.",
      "Pasang Mega Arena di layar utama HP.",
    ],
    better: [
      "Serangan lebih bercahaya, dan tiap Mega punya aura dengan warnanya sendiri.",
      "Tiap Kondisi Khusus punya animasi di Pemeriksaan Pokémon.",
      "Link room menampilkan gambar saat dibagikan di chat.",
    ],
  },
  {
    version: "0.7.0", date: "2026-12-25", title: "Cari lawan dan belajar bermain",
    added: [
      "Cari lawan otomatis, tanpa berbagi kode.",
      "Belajar bermain: satu game pendek yang dipandu langkah demi langkah.",
      "Dua belas deck turnamen siap pakai.",
      "Statistik: seberapa sering tiap deck menang.",
    ],
    better: ["Komputer lebih pintar memilih serangan."],
  },
  {
    version: "0.6.0", date: "2026-12-24", title: "Lawan komputer dan replay",
    added: ["Latihan lawan komputer dengan tiga tingkat kesulitan.", "Riwayat pertandingan, dan replay untuk menontonnya lagi."],
  },
  {
    version: "0.5.0", date: "2026-12-20", title: "Semua kartu H, I, dan J",
    added: ["Semua kartu berhuruf H, I, dan J yang terbit di Indonesia bisa dimainkan."],
    better: ["Biaya mundur dibayar dengan memilih Energi langsung."],
  },
  {
    version: "0.4.0", date: "2026-12-18", title: "Musik dan suara",
    added: ["Musik, efek suara, dan suara Pokémon.", "Kartu utama dan koin pilihan untuk tiap deck."],
  },
  {
    version: "0.3.0", date: "2026-12-16", title: "Deck sendiri dan akun",
    added: [
      "Susun deck sendiri, impor, dan ekspor.",
      "Akun untuk menyimpan deck di semua perangkatmu.",
      "Menonton pertandingan, dan batas waktu 25 menit per pemain.",
    ],
  },
  {
    version: "0.2.0", date: "2026-12-15", title: "Main online",
    added: ["Bertanding online lewat kode room, dengan empat deck resmi.", "Obrolan dan emote saat bertanding."],
  },
];

export const VERSION = RELEASES[0].version;

/** The releases since the one last seen (`seen` null: only the latest). None when it's the latest, or not one of ours. */
export function since(seen: string | null, all: readonly Release[] = RELEASES): readonly Release[] {
  return seen === null ? all.slice(0, 1) : all.slice(0, Math.max(0, all.findIndex((r) => r.version === seen)));
}

export const releaseDate = (r: Release) => new Date(`${r.date}T00:00:00Z`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
