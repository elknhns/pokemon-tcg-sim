/**
 * Card scripts for the 4 Deck Taktik Evolusi Mega decks, keyed by card key.
 * Pure data built from the shared DSL: no card has custom code. Cards with no
 * text (basic Energy, vanilla attacks) need no entry: an attack without a
 * script just does its printed damage.
 *
 * Text order is kept where it matters (e.g. damage before "discard 2 Energy").
 */

import type { CardScript, Filter, Step } from "./types";

// ----------------------------------------------------------- shared bits

const dmg = (amount: number): Step => ({ op: "mainDamage", amount });
const shuffleDeck: Step = { op: "shuffleDeck" };

/** "Search your deck for up to `max` <filter>, reveal them, put them into your hand. Then, shuffle your deck." */
const searchToHand = (filter: Filter, max: number, label: string, as = "found"): Step[] => [
  { op: "choose", as, from: { zone: "deck", filter }, min: 0, max, label },
  { op: "move", cards: { var: as }, to: "hand", reveal: true },
];

/** "Search your deck for up to `max` Basic … and put them onto your Bench. Then, shuffle your deck." */
const searchToBench = (filter: Filter, max: number, label: string): Step[] => [
  { op: "choose", as: "found", from: { zone: "deck", filter: { ...filter, stage: "Basic" } }, min: 0, max: { min: [max, { benchSpace: "self" }] }, label },
  { op: "move", cards: { var: "found" }, to: "bench" },
  shuffleDeck,
];

const chooseMyBench = (as: string, label: string, filter?: Filter): Step =>
  ({ op: "choose", as, from: { pokemon: "myBench", filter }, min: 1, max: 1, label });

/** Discard Energy cards from attached ones, then damage = per × discarded. */
const discardForDamage = (from: Step & { op: "choose" }, per: number): Step[] => [
  from,
  { op: "move", cards: { var: from.as }, to: "discard" },
  { op: "mainDamage", amount: { times: [per, { count: from.as }] } },
];

const BASIC_FIRE: Filter = { basicEnergy: "Fire" };

// ----------------------------------------------------------------- cards

export const SCRIPTS: Record<string, CardScript> = {
  // ------------------------------------------------------------ Pokémon
  carvanha: {
    attacks: { 0: { steps: [dmg(30), { op: "rawDamage", target: "this", amount: 10 }] } },
  },
  charmander: {
    abilities: [{
      name: "Agile", kind: "passive",
      modifiers: [{ mod: "retreatZero", scope: "self", if: { thisMatches: { hasEnergy: false } } }],
    }],
  },
  dragonair: {
    abilities: [{
      name: "Evolutionary Guidance", kind: "activated",
      cond: { thisMatches: { hasEnergy: true } },
      steps: [...searchToHand({ category: "Pokemon", stage: "Evolution" }, 1, "Pilih 1 Pokémon Evolusi"), shuffleDeck],
    }],
  },
  eelektrik: {
    abilities: [{
      name: "Dynamotor", kind: "activated",
      cond: { all: [{ has: { zone: "discard", filter: { basicEnergy: "Lightning" } } }, { has: { pokemon: "myBench" } }] },
      steps: [
        { op: "choose", as: "e", from: { zone: "discard", filter: { basicEnergy: "Lightning" } }, min: 1, max: 1, label: "Pilih 1 Energi Petir Dasar" },
        chooseMyBench("t", "Pasang ke Pokémon di Bangku yang mana?"),
        { op: "attach", cards: { var: "e" }, to: { var: "t" } },
      ],
    }],
  },
  emolga: {
    attacks: {
      0: { steps: [...searchToHand({ basicEnergy: true }, 2, "Pilih hingga 2 Energi Dasar"), shuffleDeck] },
      1: { steps: [dmg(30), { op: "returnToHand", target: "this" }] },
    },
  },
  "fezandipiti-ex": {
    abilities: [{
      name: "Flip the Script", kind: "activated", sharedLimit: "Flip the Script",
      cond: { koDuringOpponentsLastTurn: true },
      steps: [{ op: "draw", n: 3 }],
    }],
    attacks: {
      0: {
        steps: [
          { op: "choose", as: "t", from: { pokemon: "oppAll" }, min: 1, max: 1, label: "Pilih 1 Pokémon lawan" },
          { op: "mainDamage", amount: 100, target: { var: "t" } },
        ],
      },
    },
  },
  frillish: {
    attacks: { 0: { steps: [dmg(20), { op: "addEffect", effect: { kind: "itemLock", duration: "oppNextTurn" } }] } },
  },
  heatmor: {
    attacks: {
      0: {
        steps: [
          ...searchToHand({ anyOf: [{ category: "Pokemon", type: "Fire" }, BASIC_FIRE] }, 3, "Pilih hingga 3 Pokémon Api / Energi Api Dasar"),
          shuffleDeck,
        ],
      },
    },
  },
  "jellicent-ex": {
    abilities: [{ name: "Oceanic Curse", kind: "passive", modifiers: [{ mod: "itemLock", tools: true }] }],
    attacks: {
      0: { steps: [{ op: "mainDamage", amount: { plus: [80, { ifThen: { thisExtraEnergy: 2 }, then: 80, else: 0 }] } }] },
    },
  },
  "keldeo-ex": {
    attacks: {
      0: { steps: [{ op: "mainDamage", amount: { plus: [30, { ifThen: { thisMovedToActiveTurn: true }, then: 90, else: 0 }] } }] },
      1: { steps: [{ op: "mainDamage", amount: 120, ignoreDefenderEffects: true }] },
    },
  },
  kirlia: {
    attacks: { 0: { steps: [...searchToHand({ category: "Pokemon" }, 3, "Pilih hingga 3 Pokémon"), shuffleDeck] } },
  },
  "latias-ex": {
    abilities: [{ name: "Skyliner", kind: "passive", modifiers: [{ mod: "retreatZero", scope: "ownPokemon", filter: { stage: "Basic" } }] }],
    attacks: { 0: { steps: [dmg(200), { op: "addEffect", effect: { kind: "cantAttack", duration: "myNextTurn" } }] } },
  },
  "lillies-clefairy-ex": {
    abilities: [{ name: "Fairy Zone", kind: "passive", modifiers: [{ mod: "weaknessOverride", filter: { type: "Dragon" }, to: "Psychic" }] }],
    attacks: {
      0: {
        steps: [{
          op: "mainDamage",
          amount: { plus: [20, { times: [20, { plus: [{ countPokemon: "myBench" }, { countPokemon: "oppBench" }] }] }] },
        }],
      },
    },
  },
  "mega-charizard-x-ex": {
    attacks: {
      0: {
        steps: discardForDamage(
          { op: "choose", as: "d", from: { attachedTo: "myAll", energy: "Fire" }, min: 0, max: 99, label: "Buang Energi Api sebanyak yang kamu mau" },
          90,
        ),
      },
    },
  },
  "mega-diancie-ex": {
    abilities: [{ name: "Diamond Coat", kind: "passive", modifiers: [{ mod: "damageTaken", amount: 30 }] }],
    attacks: {
      0: {
        steps: discardForDamage(
          { op: "choose", as: "d", from: { attachedTo: "this" }, min: 0, max: 2, label: "Buang hingga 2 Energi" },
          120,
        ),
      },
    },
  },
  "mega-dragonite-ex": {
    abilities: [{
      name: "Sky Transport", kind: "activated",
      cond: { has: { pokemon: "myBench" } },
      steps: [chooseMyBench("t", "Tukar dengan Pokémon di Bangku yang mana?"), { op: "switchActive", with: { var: "t" } }],
    }],
    attacks: {
      0: {
        steps: [
          dmg(330),
          { op: "choose", as: "d", from: { attachedTo: "this" }, min: 2, max: 2, label: "Buang 2 Energi" },
          { op: "move", cards: { var: "d" }, to: "discard" },
        ],
      },
    },
  },
  "mega-gardevoir-ex": {
    attacks: {
      0: {
        steps: [
          { op: "select", as: "bench", from: { pokemon: "myBench" } },
          {
            op: "forEach", in: { var: "bench" }, as: "t",
            do: [
              { op: "choose", as: "e", from: { zone: "deck", filter: { basicEnergy: "Psychic" } }, min: 0, max: 1, label: "Pilih 1 Energi Psikis Dasar untuk Pokémon ini", about: { var: "t" } },
              { op: "attach", cards: { var: "e" }, to: { var: "t" } },
            ],
          },
          shuffleDeck,
        ],
      },
      1: { steps: [{ op: "mainDamage", amount: { times: [50, { countEnergy: "myAll", energy: "Psychic" }] } }] },
    },
  },
  "mega-kangaskhan-ex": {
    abilities: [{
      name: "Run Errand", kind: "activated", sharedLimit: "Run Errand",
      cond: { thisIs: "active" },
      steps: [{ op: "draw", n: 2 }],
    }],
    attacks: { 0: { steps: [{ op: "mainDamage", amount: { plus: [200, { times: [50, { flipsUntilTails: true }] }] } }] } },
  },
  "mega-sharpedo-ex": {
    attacks: {
      0: { steps: [dmg(70), { op: "draw", n: 2 }] },
      1: { steps: [{ op: "mainDamage", amount: { plus: [120, { ifThen: { thisMatches: { damaged: true } }, then: 150, else: 0 }] } }] },
    },
  },
  "meowth-ex": {
    abilities: [{
      name: "Last-Ditch Catch", kind: "onBench", sharedLimit: "Last-Ditch",
      steps: [...searchToHand({ trainerType: "Supporter" }, 1, "Pilih 1 kartu Pendukung"), shuffleDeck],
    }],
    attacks: { 0: { steps: [dmg(60), { op: "returnToHand", target: "this" }] } },
  },
  munkidori: {
    abilities: [{
      name: "Adrena-Brain", kind: "activated",
      cond: { all: [{ thisMatches: { hasEnergy: "Darkness" } }, { has: { pokemon: "myAll", filter: { damaged: true } } }] },
      steps: [
        { op: "choose", as: "from", from: { pokemon: "myAll", filter: { damaged: true } }, min: 1, max: 1, label: "Pindahkan penanda kerusakan dari Pokémon-mu yang mana?" },
        { op: "choose", as: "to", from: { pokemon: "oppAll" }, min: 1, max: 1, label: "Pindahkan ke Pokémon lawan yang mana?" },
        { op: "chooseNumber", as: "n", min: 1, max: { min: [3, { counters: "from" }] }, label: "Berapa penanda kerusakan?" },
        { op: "moveCounters", from: { var: "from" }, to: { var: "to" }, n: { num: "n" } },
      ],
    }],
    attacks: { 0: { steps: [dmg(60), { op: "condition", target: "oppActive", condition: "Confused" }] } },
  },
  "oricorio-ex": {
    abilities: [{
      name: "Excited Turbo", kind: "activated", oncePerTurn: false, quick: { card: "e", target: "t" },
      cond: {
        all: [
          { inPlay: "self", filter: { type: "Fire", mega: true, ex: true } },
          { has: { zone: "hand", filter: BASIC_FIRE } },
          { has: { pokemon: "myBench", filter: { type: "Fire" } } },
        ],
      },
      steps: [
        { op: "choose", as: "e", from: { zone: "hand", filter: BASIC_FIRE }, min: 1, max: 1, label: "Pilih 1 Energi Api Dasar" },
        chooseMyBench("t", "Pasang ke Pokémon Api di Bangku yang mana?", { type: "Fire" }),
        { op: "attach", cards: { var: "e" }, to: { var: "t" } },
      ],
    }],
  },
  "pecharunt-ex": {
    abilities: [{
      name: "Subjugating Chains", kind: "activated", sharedLimit: "Subjugating Chains",
      cond: { has: { pokemon: "myBench", filter: { type: "Darkness", notKey: "pecharunt-ex" } } },
      steps: [
        chooseMyBench("t", "Tukar dengan Pokémon Kegelapan di Bangku yang mana?", { type: "Darkness", notKey: "pecharunt-ex" }),
        { op: "switchActive", with: { var: "t" } },
        { op: "condition", target: { var: "t" }, condition: "Poisoned" },
      ],
    }],
    attacks: { 0: { steps: [{ op: "mainDamage", amount: { times: [60, { prizesTaken: "opp" }] } }] } },
  },
  ralts: {
    attacks: { 0: { steps: [{ op: "draw", n: 1 }] } },
  },
  reshiram: {
    attacks: { 1: { steps: [dmg(240), { op: "rawDamage", target: "this", amount: 60 }] } },
  },
  seviper: {
    abilities: [{
      name: "Excited Power", kind: "passive",
      modifiers: [{ mod: "damageDealt", amount: 120, if: { inPlay: "self", filter: { type: "Darkness", mega: true, ex: true } } }],
    }],
  },
  tatsugiri: {
    abilities: [{
      name: "Attract Customers", kind: "activated",
      cond: { all: [{ thisIs: "active" }, { deckCount: "self", gte: 1 }] },
      steps: [
        { op: "choose", as: "s", from: { zone: "deckTop", count: 6, filter: { trainerType: "Supporter" } }, min: 0, max: 1, label: "Ambil 1 kartu Pendukung dari 6 kartu teratas" },
        { op: "move", cards: { var: "s" }, to: "hand", reveal: true },
        shuffleDeck,
      ],
    }],
  },
  toxel: {
    attacks: { 0: { steps: searchToBench({}, 2, "Pilih hingga 2 Pokémon Dasar") } },
  },
  toxtricity: {
    abilities: [{
      name: "Sinister Surge", kind: "activated",
      cond: { has: { pokemon: "myBench", filter: { type: "Darkness" } } },
      steps: [
        { op: "choose", as: "e", from: { zone: "deck", filter: { basicEnergy: "Darkness" } }, min: 0, max: 1, label: "Pilih 1 Energi Kegelapan Dasar" },
        {
          op: "if", cond: { varNotEmpty: "e" },
          then: [
            chooseMyBench("t", "Pasang ke Pokémon Kegelapan di Bangku yang mana?", { type: "Darkness" }),
            { op: "attach", cards: { var: "e" }, to: { var: "t" } },
            { op: "placeCounters", target: { var: "t" }, n: 2 },
          ],
        },
        shuffleDeck,
      ],
    }],
  },
  tynamo: {
    attacks: { 0: { steps: [{ op: "heal", target: "this", amount: 10 }] } },
  },
  victini: {
    attacks: { 0: { steps: [{ op: "if", cond: { benchCount: "self", lte: 4 }, then: [{ op: "stop" }], else: [dmg(120)] }] } },
  },
  zeraora: {
    attacks: {
      1: {
        steps: [
          { op: "discardAllEnergy", from: "this" },
          { op: "choose", as: "t", from: { pokemon: "oppBench", filter: { ex: true } }, min: 1, max: 1, label: "Pilih 1 Pokémon ex di Bangku lawan" },
          { op: "mainDamage", amount: 210, target: { var: "t" } },
        ],
      },
    },
  },

  // ------------------------------------------------------------ Trainers
  "black-belts-training": {
    trainer: { steps: [{ op: "addEffect", effect: { kind: "damageBoost", amount: 40, vsEx: true, duration: "thisTurn" } }] },
  },
  "bosss-orders": {
    trainer: {
      cond: { has: { pokemon: "oppBench" } },
      steps: [
        { op: "choose", as: "t", from: { pokemon: "oppBench" }, min: 1, max: 1, label: "Tukar dengan Pokémon di Bangku lawan yang mana?" },
        { op: "gust", target: { var: "t" } },
      ],
    },
  },
  "buddy-buddy-poffin": {
    trainer: { cond: { benchCount: "self", lte: 4 }, steps: searchToBench({ maxHp: 70 }, 2, "Pilih hingga 2 Pokémon Dasar dengan HP 70 atau kurang") },
  },
  dawn: {
    trainer: {
      steps: [
        ...searchToHand({ category: "Pokemon", stage: "Basic" }, 1, "Pilih 1 Pokémon Dasar", "b"),
        ...searchToHand({ category: "Pokemon", stage: "Stage1" }, 1, "Pilih 1 Pokémon Tahap 1", "s1"),
        ...searchToHand({ category: "Pokemon", stage: "Stage2" }, 1, "Pilih 1 Pokémon Tahap 2", "s2"),
        shuffleDeck,
      ],
    },
  },
  "energy-recycler": {
    trainer: {
      cond: { has: { zone: "discard", filter: { basicEnergy: true } } },
      steps: [
        { op: "choose", as: "e", from: { zone: "discard", filter: { basicEnergy: true } }, min: 1, max: 5, label: "Pilih hingga 5 Energi Dasar" },
        { op: "move", cards: { var: "e" }, to: "deck" },
        shuffleDeck,
      ],
    },
  },
  "energy-retrieval": {
    trainer: {
      cond: { has: { zone: "discard", filter: { basicEnergy: true } } },
      steps: [
        { op: "choose", as: "e", from: { zone: "discard", filter: { basicEnergy: true } }, min: 1, max: 2, label: "Pilih hingga 2 Energi Dasar" },
        { op: "move", cards: { var: "e" }, to: "hand" },
      ],
    },
  },
  firebreather: {
    trainer: { steps: [...searchToHand(BASIC_FIRE, 7, "Pilih hingga 7 Energi Api Dasar"), shuffleDeck] },
  },
  hilda: {
    trainer: {
      steps: [
        ...searchToHand({ category: "Pokemon", stage: "Evolution" }, 1, "Pilih 1 Pokémon Evolusi", "p"),
        ...searchToHand({ category: "Energy" }, 1, "Pilih 1 kartu Energi", "e"),
        shuffleDeck,
      ],
    },
  },
  "iriss-fighting-spirit": {
    trainer: {
      cond: { handCount: "self", gte: 1 },
      steps: [
        { op: "choose", as: "d", from: { zone: "hand" }, min: 1, max: 1, label: "Buang 1 kartu dari tanganmu" },
        { op: "move", cards: { var: "d" }, to: "discard" },
        { op: "drawUntil", n: 6 },
      ],
    },
  },
  "lillies-determination": {
    trainer: {
      steps: [
        { op: "shuffleHandIntoDeck" },
        { op: "draw", n: { ifThen: { prizesLeft: "self", eq: 6 }, then: 8, else: 6 } },
      ],
    },
  },
  naveen: {
    trainer: {
      cond: { deckCount: "self", gte: 1 },
      steps: [
        { op: "choose", as: "d", from: { zone: "hand" }, min: 0, max: 99, label: "Buang kartu sebanyak yang kamu mau (boleh tidak)" },
        { op: "move", cards: { var: "d" }, to: "discard" },
        { op: "drawUntil", n: 5 },
      ],
    },
  },
  "night-stretcher": {
    trainer: {
      cond: { has: { zone: "discard", filter: { anyOf: [{ category: "Pokemon" }, { basicEnergy: true }] } } },
      steps: [
        { op: "choose", as: "c", from: { zone: "discard", filter: { anyOf: [{ category: "Pokemon" }, { basicEnergy: true }] } }, min: 1, max: 1, label: "Pilih 1 Pokémon atau Energi Dasar" },
        { op: "move", cards: { var: "c" }, to: "hand" },
      ],
    },
  },
  "poke-pad": {
    trainer: { steps: [...searchToHand({ category: "Pokemon", ruleBox: false }, 1, "Pilih 1 Pokémon tanpa Kotak Aturan"), shuffleDeck] },
  },
  "precious-trolley": {
    trainer: { cond: { benchCount: "self", lte: 4 }, steps: searchToBench({}, 5, "Pilih Pokémon Dasar sebanyak yang kamu mau") },
  },
  "prime-catcher": {
    trainer: {
      cond: { has: { pokemon: "oppBench" } },
      steps: [
        { op: "choose", as: "t", from: { pokemon: "oppBench" }, min: 1, max: 1, label: "Tukar dengan Pokémon di Bangku lawan yang mana?" },
        { op: "gust", target: { var: "t" } },
        {
          op: "if", cond: { has: { pokemon: "myBench" } },
          then: [chooseMyBench("m", "Tukar dengan Pokémon di Bangkumu yang mana?"), { op: "switchActive", with: { var: "m" } }],
        },
      ],
    },
  },
  "rare-candy": {
    trainer: {
      cond: { canRareCandy: true },
      steps: [
        { op: "choose", as: "b", from: { rareCandyBasic: true }, min: 1, max: 1, label: "Pilih Pokémon Dasar yang akan berevolusi" },
        { op: "choose", as: "s2", from: { rareCandyStage2For: "b" }, min: 1, max: 1, label: "Pilih kartu Tahap 2" },
        { op: "evolveSkip", basic: { var: "b" }, stage2: { var: "s2" } },
      ],
    },
  },
  "special-red-card": {
    trainer: {
      cond: { prizesLeft: "opp", lte: 3 },
      steps: [
        { op: "shuffleHandIntoDeck", who: "opp", bottom: true, as: "r" },
        { op: "if", cond: { varNotEmpty: "r" }, then: [{ op: "draw", who: "opp", n: 3 }] },
      ],
    },
  },
  switch: {
    trainer: {
      cond: { has: { pokemon: "myBench" } },
      steps: [chooseMyBench("t", "Tukar dengan Pokémon di Bangku yang mana?"), { op: "switchActive", with: { var: "t" } }],
    },
  },
  "ultra-ball": {
    trainer: {
      cond: { handCount: "self", gte: 2 },
      steps: [
        { op: "choose", as: "d", from: { zone: "hand" }, min: 2, max: 2, label: "Buang 2 kartu dari tanganmu" },
        { op: "move", cards: { var: "d" }, to: "discard" },
        ...searchToHand({ category: "Pokemon" }, 1, "Pilih 1 Pokémon"),
        shuffleDeck,
      ],
    },
  },
  "wondrous-patch": {
    trainer: {
      cond: {
        all: [
          { has: { zone: "discard", filter: { basicEnergy: "Psychic" } } },
          { has: { pokemon: "myBench", filter: { type: "Psychic" } } },
        ],
      },
      steps: [
        { op: "choose", as: "e", from: { zone: "discard", filter: { basicEnergy: "Psychic" } }, min: 1, max: 1, label: "Pilih 1 Energi Psikis Dasar" },
        chooseMyBench("t", "Pasang ke Pokémon Psikis di Bangku yang mana?", { type: "Psychic" }),
        { op: "attach", cards: { var: "e" }, to: { var: "t" } },
      ],
    },
  },

  // --------------------------------------------------------------- Tools
  "air-balloon": { tool: { modifiers: [{ mod: "retreatDelta", amount: -2 }] } },
  "heros-cape": { tool: { modifiers: [{ mod: "hp", amount: 100 }] } },
  "maximum-belt": { tool: { modifiers: [{ mod: "damageDealt", amount: 50, vsEx: true }] } },
  "punk-helmet": { tool: { modifiers: [{ mod: "counterOnDamaged", counters: 4, filter: { type: "Darkness" } }] } },

  // ------------------------------------------------------- Special Energy
  "telepathic-psychic-energy": {
    energy: {
      onAttachFromHand: {
        if: { type: "Psychic" },
        steps: searchToBench({ type: "Psychic" }, 2, "Pilih hingga 2 Pokémon Psikis Dasar"),
      },
    },
  },
};
