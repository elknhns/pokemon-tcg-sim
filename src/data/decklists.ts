/**
 * Hand-authored source of truth for the 4 Deck Taktik Evolusi Mega decks.
 *
 * Each entry mirrors one tile on the official page
 * (asia.pokemon-card.com/id/archive/special/card/mat/deck_0N/), in page order.
 * `qty` must equal the page's ×N; build-decks.ts fails if they drift.
 *
 * Mechanics are resolved from TCGdex (EN) by `en` name. Pokémon carry a
 * fingerprint (`hp` + printed `dmg` per attack, "" when none) transcribed from
 * the Indonesian card, so the resolver picks the right printing among many
 * (e.g. Ralts has dozens). `tcgdex` pins an exact id when names are ambiguous.
 */

import type { DeckId, EnergyType } from "./card-data";

export interface DecklistEntry {
  no: string;
  qty: number;
  nameId: string;
  en: string;
  hp?: number;
  dmg?: string[];
  tcgdex?: string;
}

export interface CoinConfig {
  /** Official key visual, transparent PNG, relative to /public. */
  art: string;
  colors: [string, string];
  rim: string;
  /** Point in the art (0..1) that becomes the coin's centre, and zoom factor. */
  focus: { x: number; y: number; zoom: number };
  /** The art's height over its width when it isn't square (a card: 88/63). */
  ratio?: number;
}

export interface Decklist {
  id: DeckId;
  page: string; // "01".."04"
  nameId: string;
  type: EnergyType;
  /** Product code on asia.pokemon-card.com/id card search (…/list/?expansionCodes=<code>), source of ID card text. */
  idProduct: string;
  /** Key visual file stem on the official home page (…/home/kv/<stem>_<hash>.png). */
  kv: string;
  coin: CoinConfig;
  entries: DecklistEntry[];
}

const p = (no: string, qty: number, nameId: string, en: string, hp: number, dmg: string[], tcgdex?: string): DecklistEntry =>
  ({ no, qty, nameId, en, hp, dmg, tcgdex });
const t = (no: string, qty: number, nameId: string, en: string, tcgdex?: string): DecklistEntry =>
  ({ no, qty, nameId, en, tcgdex });

export const DECKLISTS: Decklist[] = [
  {
    id: "charizard", page: "01", idProduct: "MATL", nameId: "Mega Charizard X ex", type: "Fire", kv: "megacharizard",
    coin: { art: "/coins/charizard.png", colors: ["#7FD3FF", "#1E6FB8"], rim: "#0B2A44", focus: { x: 0.5, y: 0.5, zoom: 2.2 } },
    entries: [
      p("001", 4, "Charmander", "Charmander", 80, ["20"]),
      p("002", 3, "Charmeleon", "Charmeleon", 110, ["40"]),
      p("003", 3, "Mega Charizard X ex", "Mega Charizard X ex", 360, ["90×"]),
      p("004", 1, "Victini", "Victini", 80, ["120"]),
      p("005", 2, "Heatmor", "Heatmor", 120, ["", "60"]),
      p("006", 1, "Reshiram", "Reshiram", 130, ["30", "240"]),
      p("007", 2, "Oricorio ex", "Oricorio ex", 190, ["110"]),
      p("008", 1, "Fezandipiti ex", "Fezandipiti ex", 210, [""]),
      t("009", 2, "Pemulihan Energi", "Energy Retrieval"),
      t("010", 1, "Energi Recycle", "Energy Recycler"),
      t("011", 1, "Kartu Merah Spesial", "Special Red Card"),
      t("012", 2, "Bola Ultra", "Ultra Ball"),
      t("013", 2, "Permen Langka", "Rare Candy"),
      t("014", 1, "Troli Berharga", "Precious Trolley"),
      t("015", 4, "PokéPad", "Poké Pad"),
      t("016", 1, "Tukar Pokémon", "Switch"),
      t("017", 2, "Tandu Malam", "Night Stretcher"),
      t("018", 2, "Balon", "Air Balloon"),
      t("019", 2, "Semangat Tarung Iris", "Iris's Fighting Spirit"),
      t("020", 3, "Dawn", "Dawn"),
      t("021", 2, "Lelaki Peniup Api", "Firebreather"),
      t("022", 2, "Perintah Bos", "Boss's Orders"),
      t("023", 4, "Ketetapan Hati Lillie", "Lillie's Determination"),
      t("024", 12, "Energi Dasar Api", "Fire Energy", "mee-002"),
    ],
  },
  {
    id: "gardevoir", page: "02", idProduct: "MATS", nameId: "Mega Gardevoir ex", type: "Psychic", kv: "megagardevoir",
    coin: { art: "/coins/gardevoir.png", colors: ["#F6C6FA", "#B04FC0"], rim: "#4A1D52", focus: { x: 0.36, y: 0.3, zoom: 2.2 } },
    entries: [
      p("001", 1, "Clefairy Lillie ex", "Lillie's Clefairy ex", 190, ["20+"]),
      p("002", 4, "Ralts", "Ralts", 70, ["", "10"]),
      p("003", 2, "Kirlia", "Kirlia", 100, ["", "30"]),
      p("004", 2, "Mega Gardevoir ex", "Mega Gardevoir ex", 360, ["", "50×"]),
      p("005", 1, "Latias ex", "Latias ex", 210, ["200"]),
      p("006", 2, "Frillish", "Frillish", 80, ["20"]),
      p("007", 1, "Jellicent ex", "Jellicent ex", 270, ["80+"]),
      p("008", 1, "Mega Diancie ex", "Mega Diancie ex", 270, ["120×"]),
      p("009", 1, "Tatsugiri", "Tatsugiri", 70, ["50"]),
      p("010", 1, "Meowth ex", "Meowth ex", 170, ["60"]),
      t("011", 1, "Kartu Merah Spesial", "Special Red Card"),
      t("012", 4, "Bola Ultra", "Ultra Ball"),
      t("013", 3, "Permen Langka", "Rare Candy"),
      t("014", 4, "PokéPad", "Poké Pad"),
      t("015", 1, "Tandu Malam", "Night Stretcher"),
      t("016", 4, "Wonder Patch", "Wondrous Patch"),
      t("017", 1, "Hero Mantle", "Hero's Cape"),
      t("018", 2, "Balon", "Air Balloon"),
      t("019", 3, "Semangat Tarung Iris", "Iris's Fighting Spirit"),
      t("020", 2, "Hilda", "Hilda"),
      t("021", 2, "Perintah Bos", "Boss's Orders"),
      t("022", 4, "Ketetapan Hati Lillie", "Lillie's Determination"),
      t("023", 4, "Energi Telepati", "Telepathic Psychic Energy"),
      t("024", 9, "Energi Dasar Psikis", "Psychic Energy", "mee-005"),
    ],
  },
  {
    id: "sharpedo", page: "03", idProduct: "MATH", nameId: "Mega Sharpedo ex", type: "Darkness", kv: "megasharpedo",
    coin: { art: "/coins/sharpedo.png", colors: ["#BFB4FF", "#4E3FA8"], rim: "#221A4D", focus: { x: 0.58, y: 0.42, zoom: 1.9 } },
    entries: [
      p("001", 2, "Munkidori", "Munkidori", 110, ["60"]),
      p("002", 4, "Carvanha", "Carvanha", 70, ["30"]),
      p("003", 3, "Mega Sharpedo ex", "Mega Sharpedo ex", 330, ["70", "120+"]),
      p("004", 2, "Seviper", "Seviper", 120, ["120"]),
      p("005", 3, "Toxel", "Toxel", 70, ["", "20"]),
      p("006", 3, "Toxtricity", "Toxtricity", 140, ["100"]),
      p("007", 1, "Fezandipiti ex", "Fezandipiti ex", 210, [""]),
      p("008", 1, "Pecharunt ex", "Pecharunt ex", 190, ["60×"]),
      t("009", 1, "Kartu Merah Spesial", "Special Red Card"),
      t("010", 4, "Poffin Bersahabat", "Buddy-Buddy Poffin"),
      t("011", 4, "Bola Ultra", "Ultra Ball"),
      t("012", 1, "Prime Catcher", "Prime Catcher"),
      t("013", 4, "PokéPad", "Poké Pad"),
      t("014", 1, "Tandu Malam", "Night Stretcher"),
      t("015", 2, "Helm Punk", "Punk Helmet"),
      t("016", 2, "Balon", "Air Balloon"),
      t("017", 2, "Semangat Tarung Iris", "Iris's Fighting Spirit"),
      t("018", 2, "Hilda", "Hilda"),
      t("019", 2, "Perintah Bos", "Boss's Orders"),
      t("020", 4, "Ketetapan Hati Lillie", "Lillie's Determination"),
      t("021", 12, "Energi Dasar Kegelapan", "Darkness Energy", "mee-007"),
    ],
  },
  {
    id: "dragonite", page: "04", idProduct: "MATK", nameId: "Mega Dragonite ex", type: "Dragon", kv: "megagragonite",
    coin: { art: "/coins/dragonite.png", colors: ["#FFE6A0", "#C98F16"], rim: "#5A3D05", focus: { x: 0.29, y: 0.55, zoom: 2.0 } },
    entries: [
      p("001", 1, "Keldeo ex", "Keldeo ex", 210, ["30+", "120"]),
      p("002", 1, "Emolga", "Emolga", 70, ["", "30"]),
      p("003", 3, "Tynamo", "Tynamo", 40, [""]),
      p("004", 3, "Eelektrik", "Eelektrik", 90, ["50"]),
      p("005", 1, "Zeraora", "Zeraora", 100, ["20", ""]),
      p("006", 4, "Dratini", "Dratini", 80, ["30"]),
      p("007", 3, "Dragonair", "Dragonair", 100, ["60"]),
      p("008", 2, "Mega Dragonite ex", "Mega Dragonite ex", 370, ["330"]),
      p("009", 1, "Tatsugiri", "Tatsugiri", 70, ["50"]),
      p("010", 1, "Meowth ex", "Meowth ex", 170, ["60"]),
      p("011", 1, "Mega Kangaskhan ex", "Mega Kangaskhan ex", 300, ["200+"]),
      t("012", 1, "Kartu Merah Spesial", "Special Red Card"),
      t("013", 2, "Poffin Bersahabat", "Buddy-Buddy Poffin"),
      t("014", 4, "Bola Ultra", "Ultra Ball"),
      t("015", 2, "Permen Langka", "Rare Candy"),
      t("016", 4, "PokéPad", "Poké Pad"),
      t("017", 2, "Balon", "Air Balloon"),
      t("018", 1, "Sabuk Maksimum", "Maximum Belt"),
      t("019", 2, "Semangat Tarung Iris", "Iris's Fighting Spirit"),
      t("020", 1, "Gemblengan Ahli Karate", "Black Belt's Training"),
      t("021", 2, "Murneau", "Naveen"),
      t("022", 2, "Perintah Bos", "Boss's Orders"),
      t("023", 4, "Ketetapan Hati Lillie", "Lillie's Determination"),
      t("024", 5, "Energi Dasar Air", "Water Energy", "mee-003"),
      t("025", 7, "Energi Dasar Listrik", "Lightning Energy", "mee-004"),
    ],
  },
];

export const deckTotal = (d: Decklist) => d.entries.reduce((n, e) => n + e.qty, 0);
