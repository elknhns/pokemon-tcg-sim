/**
 * Ready-made tournament decks: the 12 most played Standard archetypes (cards/meta/limitless-2026-12.txt).
 * The card lists are generated (`npm run meta -- --write`); how each one is presented lives here.
 * A room gets one as a custom deck, so it's checked and pinned like a player's own.
 */
import type { EnergyType } from "./card-data";
import listsJson from "./generated/meta-decks.json";

const LISTS: Record<string, { key: string; qty: number; name: string; small: string }[]> = listsJson;

export interface MetaDeck {
  id: string;
  name: string;
  types: EnergyType[];
  /** How it wins, in a word or two. */
  style: string;
  /** How hard it is to play well. */
  level: "Mudah" | "Sedang" | "Sulit";
  blurb: string;
  /** The card it's shown by: a key in `cards`. */
  cover: string;
  /** That card's number on TCGdex, for when its own picture is down. */
  coverId: string;
  cards: (typeof LISTS)[string];
}

type Copy = Omit<MetaDeck, "cards"> & { list: string };
const COPY: Copy[] = [
  { list: "Dragapult ex", id: "dragapult", name: "Dragapult ex", types: ["Dragon"], style: "Sebar kerusakan", level: "Sedang", cover: "dragapult-ex-df4886", coverId: "sv06-130",
    blurb: "Pukul 200 ke Arena sambil menyebar 60 kerusakan ke Bangku lawan. Pilih sasarannya baik-baik, lalu ambil beberapa Hadiah sekaligus." },
  { list: "Basic Box", id: "basic-box", name: "Kotak Dasar", types: ["Grass", "Colorless"], style: "Serba bisa", level: "Sulit", cover: "teal-mask-ogerpon-ex-4f8e4b", coverId: "sv06-025",
    blurb: "Hampir semua penyerangnya Pokémon Dasar dari berbagai tipe. Pindahkan Energi ke penyerang yang paling cocok melawan deck di depanmu." },
  { list: "Slowking", id: "slowking", name: "Slowking", types: ["Psychic"], style: "Kombo", level: "Sulit", cover: "slowking-4fecaf", coverId: "sv07-058",
    blurb: "Atur kartu teratas deck-mu, lalu Slowking membuangnya dan memakai serangan Pokémon itu dengan 2 Energi saja." },
  { list: "N's Zoroark ex", id: "zoroark-n", name: "Zoroark N ex", types: ["Darkness"], style: "Tukar kartu", level: "Sedang", cover: "ns-zoroark-ex-4369a5", coverId: "sv09-098",
    blurb: "Buang 1 kartu untuk menarik 2 setiap giliran, lalu tiru serangan Pokémon N di Bangku. Isi Bangku dengan penyerang yang tepat." },
  { list: "Mega Excadrill ex", id: "excadrill", name: "Mega Excadrill ex", types: ["Metal", "Fighting"], style: "Pukulan besar", level: "Mudah", cover: "mega-excadrill-ex-f6f7a4", coverId: "me05-065",
    blurb: "Metang mengambil Energi Logam langsung dari deck. Dengan 2 Energi tambahan, Mega Excadrill ex memukul 330." },
  { list: "Hydrapple ex", id: "hydrapple", name: "Hydrapple ex", types: ["Grass"], style: "Kumpul Energi", level: "Mudah", cover: "hydrapple-ex-8d03e9", coverId: "sv07-014",
    blurb: "Pasang Energi Daun sebanyak mungkin tiap giliran. Meganium menggandakannya, dan setiap Energi menambah kerusakan Hydrapple ex." },
  { list: "Crustle Mysterious Rock Inn", id: "crustle", name: "Crustle", types: ["Grass", "Colorless"], style: "Bertahan", level: "Sedang", cover: "crustle-b4678b", coverId: "sv10-012",
    blurb: "Crustle tidak bisa dilukai Pokémon ex. Tahan lawan di depan, pulihkan HP, dan ganggu tangannya sampai ia kehabisan jalan." },
  { list: "Alakazam Powerful Hand", id: "alakazam", name: "Alakazam", types: ["Psychic"], style: "Tangan penuh", level: "Sedang", cover: "alakazam-bd1b0d", coverId: "me01-056",
    blurb: "Makin banyak kartu di tanganmu, makin sakit serangannya: 20 kerusakan per kartu. Dusknoir menyelesaikan sisanya." },
  { list: "Festival Lead", id: "festival", name: "Festival Seaking", types: ["Grass", "Water"], style: "Serang dua kali", level: "Sedang", cover: "seaking-4cc1dc", coverId: "sv08.5-021",
    blurb: "Selama Lokasi Festival ada di arena, Seaking dan Dipplin menyerang dua kali. Thwackey mencari kartu apa pun yang kamu butuhkan." },
  { list: "Mega Rayquaza ex", id: "rayquaza", name: "Mega Rayquaza ex", types: ["Colorless", "Fire"], style: "Pukulan besar", level: "Sedang", cover: "mega-rayquaza-ex-4da6ca", coverId: "me06-084",
    blurb: "Setiap Energi Api dan Listrik di Pokémon-mu menambah 50 kerusakan. Kumpulkan Energi, lalu KO apa saja dalam satu serangan." },
  { list: "Mega Lucario ex", id: "lucario", name: "Mega Lucario ex", types: ["Fighting"], style: "Agresif", level: "Mudah", cover: "mega-lucario-ex-1bd8db", coverId: "me01-077",
    blurb: "Pukul 130 dengan 1 Energi sambil memasang Energi dari Trash ke Bangku, lalu habisi lawan dengan serangan 270." },
  { list: "Dhelmise Hide n' Sneak", id: "dhelmise", name: "Dhelmise", types: ["Grass", "Psychic"], style: "Isi Trash", level: "Sulit", cover: "dhelmise-5a9518", coverId: "me05-039",
    blurb: "Buang 4 Pokémon berkemampuan samaran ke Trash, lalu Dhelmise memukul 170 hanya dengan 1 Energi. Murah dan cepat bangkit lagi." },
];

export const META_DECKS: MetaDeck[] = COPY.map(({ list, ...d }) => ({ ...d, cards: LISTS[list] }));

/** As a room takes it: a custom deck with its own cover, and a coin showing it. */
export const metaList = (d: MetaDeck) => ({ name: d.name, cards: d.cards.map(({ key, qty }) => ({ key, qty })), cover: d.cover, coin: "cover" as const });
