/**
 * Dev sandbox boards: a game jumped straight to a given position, built the
 * same way the engine tests build theirs. Used by /dev/sandbox to check UI
 * for cards that are slow to reach in a real game.
 */
import type { DeckId } from "@/data/card-data";
import { applyAction, createGame, type Action, type GameState, type InPlay, type PlayerId, type SpecialCondition } from "@/engine";
import { isBasicPokemon, registerCards } from "@/engine/catalog";
import { cardOf, newFlags, newInPlay } from "@/engine/core";
import { registerScripts } from "@/engine/effects/query";
import type { CardData } from "@/data/card-data";
import type { CardScript } from "@/engine/effects/types";
import { registerArt } from "@/client/ui/game/model";
import packJson from "@/data/generated/cardpack.json";
import type { CardPack } from "@/engine/platform/cardpack";

// Two Stadiums from the card pack (a game gets them from the server; the sandbox has no server).
registerCards([
  {"key": "paradise-resort-15ef20", "tcgdexId": "svp-150", "nameEn": "Paradise Resort", "nameId": "Paradise Resort", "regulationMark": "H", "category": "Trainer", "trainerType": "Stadium", "aceSpec": false, "effect": "The Retreat Cost of each Psyduck in play (both yours and your opponent's) is {C} less.", "effectId": "Energi yang dibutuhkan oleh semua Psyduck kedua pemain untuk Mundur masing-masing berkurang 1."},
  {"key": "levincia-b41d5c", "tcgdexId": "sv09-150", "nameEn": "Levincia", "nameId": "Kota Fermentasi", "regulationMark": "I", "category": "Trainer", "trainerType": "Stadium", "aceSpec": false, "effect": "Once during each player's turn, that player may put up to 2 Basic {L} Energy cards from their discard pile into their hand.", "effectId": "Kedua pemain 1 kali pada tiap gilirannya sendiri dapat memilih paling banyak 2 lembar Energi Dasar {Listrik} dari Trash sendiri, memperlihatkannya ke lawan, lalu menambahkannya ke Kartu Pegangan."},
] as CardData[]);
registerScripts({ "paradise-resort-15ef20": {"stadium": {"modifiers": [{"to": {"name": "Psyduck"}, "mod": {"mod": "retreatDelta", "amount": -1}}]}}, "levincia-b41d5c": {"stadium": {"activated": {"cond": {"has": {"zone": "discard", "filter": {"basicEnergy": "Lightning"}}}, "steps": [{"op": "choose", "as": "e", "from": {"zone": "discard", "filter": {"basicEnergy": "Lightning"}}, "min": 0, "max": 2, "label": "Pilih hingga 2 Energi Petir Dasar"}, {"op": "move", "cards": {"var": "e"}, "to": "hand"}]}}} } as Record<string, CardScript>);
registerArt({ "paradise-resort-15ef20": {"image": "https://asia.pokemon-card.com/id/card-img/id00019117.png", "small": "https://asia.pokemon-card.com/id/card-img/id00019117.png"}, "levincia-b41d5c": {"image": "https://asia.pokemon-card.com/id/card-img/id00017423.png", "small": "https://asia.pokemon-card.com/id/card-img/id00017423.png"} });
// Team Rocket's Watchtower: Colorless Pokémon have no Abilities (the watchtower scenario).
registerCards([{"key": "team-rockets-watchtower-fc5155", "tcgdexId": "sv10-180", "nameEn": "Team Rocket's Watchtower", "nameId": "Menara Pemantau Tim Roket", "regulationMark": "I", "category": "Trainer", "trainerType": "Stadium", "aceSpec": false, "effect": "{C} Pokémon in play (both yours and your opponent's) have no Abilities.", "effectId": "Semua Pokémon {Bening} di Arena kedua pemain menjadi tidak memiliki Ability."}] as CardData[]);
registerScripts({ "team-rockets-watchtower-fc5155": {"stadium": {"modifiers": [{"mod": {"mod": "suppress", "what": "abilities", "filter": {"type": "Colorless"}}}]}} } as Record<string, CardScript>);
registerArt({ "team-rockets-watchtower-fc5155": {"image": "https://asia.pokemon-card.com/id/card-img/id00017427.png", "small": "https://asia.pokemon-card.com/id/card-img/id00017427.png"} });
// Pool cards from the card pack for the dudunsparce, phantom and nightjoker scenarios.
registerCards([
  {"key": "dunsparce-db7bdb", "tcgdexId": "sv05-128", "nameEn": "Dunsparce", "nameId": "Dunsparce", "regulationMark": "H", "category": "Pokemon", "hp": 60, "types": ["Colorless"], "stage": "Basic", "mega": false, "abilities": [], "attacks": [{"name": "Gnaw", "cost": ["Colorless"], "damage": "10", "nameId": "Menggerogot"}, {"name": "Dig", "cost": ["Colorless", "Colorless"], "damage": "30", "effect": "Flip a coin. If heads, during your opponent's next turn, prevent all damage from and effects of attacks done to this Pokémon.", "nameId": "Menggali", "effectId": "Lempar koin 1 kali. Jika hasilnya sisi depan, pada giliran lawan berikutnya, Pokémon ini tidak menerima kerusakan dan efek akibat serangan."}], "weaknesses": [{"type": "Fighting", "value": "×2"}], "resistances": [], "retreat": 0},
  {"key": "dudunsparce-50cfbd", "tcgdexId": "sv05-129", "nameEn": "Dudunsparce", "nameId": "Dudunsparce", "regulationMark": "H", "category": "Pokemon", "hp": 140, "types": ["Colorless"], "stage": "Stage1", "evolveFrom": "Dunsparce", "mega": false, "abilities": [{"name": "Run Away Draw", "type": "Ability", "effect": "Once during your turn, you may draw 3 cards. If you drew any cards in this way, shuffle this Pokémon and all attached cards into your deck.", "nameId": "Ambil Kabur", "effectId": "Dapat digunakan 1 kali pada giliran sendiri. Ambil 3 kartu dari atas Deck sendiri. Setelah itu, kocok kembali Pokémon ini dan semua kartu yang dikenakannya ke Deck."}], "attacks": [{"name": "Land Crush", "cost": ["Colorless", "Colorless", "Colorless"], "damage": "90", "nameId": "Land Crush"}], "weaknesses": [{"type": "Fighting", "value": "×2"}], "resistances": [], "retreat": 3},
  {"key": "dreepy-5be7f7", "tcgdexId": "sv06-128", "nameEn": "Dreepy", "nameId": "Dreepy", "regulationMark": "H", "category": "Pokemon", "hp": 70, "types": ["Dragon"], "stage": "Basic", "mega": false, "abilities": [], "attacks": [{"name": "Petty Grudge", "cost": ["Psychic"], "damage": "10", "nameId": "Mendendam Sedikit"}, {"name": "Bite", "cost": ["Fire", "Psychic"], "damage": "40", "nameId": "Menggigit"}], "weaknesses": [], "resistances": [], "retreat": 1},
  {"key": "drakloak-393d3e", "tcgdexId": "sv06-129", "nameEn": "Drakloak", "nameId": "Drakloak", "regulationMark": "H", "category": "Pokemon", "hp": 90, "types": ["Dragon"], "stage": "Stage1", "evolveFrom": "Dreepy", "mega": false, "abilities": [{"name": "Recon Directive", "type": "Ability", "effect": "Once during your turn, you may look at the top 2 cards of your deck and put 1 of them into your hand. Put the other card on the bottom of your deck.", "nameId": "Perintah Rekonaisans", "effectId": "Dapat digunakan 1 kali pada giliran sendiri. Lihat 2 kartu dari atas Deck sendiri, pilih salah satu, lalu tambahkan ke Kartu Pegangan. Kembalikan sisa kartu ke bawah Deck."}], "attacks": [{"name": "Dragon Headbutt", "cost": ["Fire", "Psychic"], "damage": "70", "nameId": "Sundulan Naga"}], "weaknesses": [], "resistances": [], "retreat": 1},
  {"key": "dragapult-ex-df4886", "tcgdexId": "sv06-130", "nameEn": "Dragapult ex", "nameId": "Dragapult ex", "regulationMark": "H", "category": "Pokemon", "hp": 320, "types": ["Dragon"], "stage": "Stage2", "evolveFrom": "Drakloak", "suffix": "ex", "mega": false, "abilities": [], "attacks": [{"name": "Jet Headbutt", "cost": ["Colorless"], "damage": "70", "nameId": "Jet Head"}, {"name": "Phantom Dive", "cost": ["Fire", "Psychic"], "damage": "200", "effect": "Put 6 damage counters on your opponent's Benched Pokémon in any way you like.", "nameId": "Phantom Dive", "effectId": "Letakkan sejumlah 6 Token Kerusakan pada Pokémon Cadangan lawan sesukanya."}], "weaknesses": [], "resistances": [], "retreat": 1, "tags": ["Tera"]},
  {"key": "ns-zorua-3ea7fe", "tcgdexId": "svp-189", "nameEn": "N's Zorua", "nameId": "Zorua <N>", "regulationMark": "I", "category": "Pokemon", "hp": 70, "types": ["Darkness"], "stage": "Basic", "mega": false, "abilities": [], "attacks": [{"name": "Scratch", "cost": ["Darkness"], "damage": "20", "nameId": "Mencakar"}], "weaknesses": [{"type": "Grass", "value": "×2"}], "resistances": [], "retreat": 1},
  {"key": "ns-zoroark-ex-4369a5", "tcgdexId": "sv09-098", "nameEn": "N's Zoroark ex", "nameId": "Zoroark <N> ex", "regulationMark": "I", "category": "Pokemon", "hp": 280, "types": ["Darkness"], "stage": "Stage1", "evolveFrom": "N's Zorua", "suffix": "ex", "mega": false, "abilities": [{"name": "Trade", "type": "Ability", "effect": "You must discard a card from your hand in order to use this Ability. Once during your turn, you may draw 2 cards.", "nameId": "Transaksi", "effectId": "Dapat digunakan 1 kali pada giliran sendiri jika membuang 1 lembar Kartu Pegangan sendiri ke Trash. Ambil 2 kartu dari atas Deck sendiri."}], "attacks": [{"name": "Night Joker", "cost": ["Darkness", "Darkness"], "damage": "", "effect": "Choose 1 of your Benched N's Pokémon's attacks and use it as this attack.", "nameId": "Night Joker", "effectId": "Pilih 1 serangan yang dimiliki Pokémon N di Cadangan sendiri, lalu gunakan sebagai serangan ini."}], "weaknesses": [{"type": "Grass", "value": "×2"}], "resistances": [], "retreat": 2},
  {"key": "ns-darumaka-5b1dcf", "tcgdexId": "sv09-026", "nameEn": "N's Darumaka", "nameId": "Darumaka <N>", "regulationMark": "I", "category": "Pokemon", "hp": 80, "types": ["Fire"], "stage": "Basic", "mega": false, "abilities": [], "attacks": [{"name": "Rolling Tackle", "cost": ["Colorless", "Colorless"], "damage": "20", "nameId": "Tubrukan Menggelinding"}, {"name": "Flare", "cost": ["Fire", "Fire", "Colorless"], "damage": "50", "nameId": "Api"}], "weaknesses": [{"type": "Water", "value": "×2"}], "resistances": [], "retreat": 2},
  {"key": "ns-darmanitan-656e77", "tcgdexId": "sv09-027", "nameEn": "N's Darmanitan", "nameId": "Darmanitan <N>", "regulationMark": "I", "category": "Pokemon", "hp": 140, "types": ["Fire"], "stage": "Stage1", "evolveFrom": "N's Darumaka", "mega": false, "abilities": [], "attacks": [{"name": "Back Draft", "cost": ["Colorless", "Colorless"], "damage": "30×", "effect": "This attack does 30 damage for each Basic Energy card in your opponent's discard pile.", "nameId": "Backdraft", "effectId": "Serangan ini memberikan kerusakan sejumlah 30 untuk tiap lembar Energi Dasar yang ada di Trash lawan."}, {"name": "Flamebody Cannon", "cost": ["Fire", "Fire", "Colorless"], "damage": "90", "effect": "Discard all Energy from this Pokémon, and this attack also does 90 damage to 1 of your opponent's Benched Pokémon. (Don't apply Weakness and Resistance for Benched Pokémon.)", "nameId": "Meriam Bakar Lapis Api", "effectId": "Buang semua Energi yang dikenakan pada Pokémon ini ke Trash, serangan ini juga memberikan kerusakan sejumlah 90 kepada 1 Pokémon Cadangan lawan. [Kelemahan dan Resistansi Pokémon Cadangan tidak mempengaruhi jumlah kerusakan.]"}], "weaknesses": [{"type": "Water", "value": "×2"}], "resistances": [], "retreat": 3},
  {"key": "ns-zekrom-0859b6", "tcgdexId": "mep-031", "nameEn": "N's Zekrom", "nameId": "Zekrom <N>", "regulationMark": "I", "category": "Pokemon", "hp": 130, "types": ["Dragon"], "stage": "Basic", "mega": false, "abilities": [], "attacks": [{"name": "Shred", "cost": ["Colorless", "Colorless", "Colorless"], "damage": "70", "effect": "This attack's damage isn't affected by any effects on your opponent's Active Pokémon.", "nameId": "Merobek", "effectId": "Kerusakan akibat serangan ini tidak terpengaruh oleh efek yang sedang dialami Pokémon Bertarung lawan."}, {"name": "Rampaging Thunder", "cost": ["Fire", "Lightning", "Lightning", "Colorless"], "damage": "250", "effect": "During your next turn, this Pokémon can't use attacks.", "nameId": "Rampage Thunder", "effectId": "Pada giliran sendiri berikutnya, Pokémon ini tidak dapat menggunakan serangan."}], "weaknesses": [], "resistances": [], "retreat": 2},
  {"key": "ns-joltik-b7df58", "tcgdexId": "sv09-049", "nameEn": "N's Joltik", "nameId": "Joltik <N>", "regulationMark": "I", "category": "Pokemon", "hp": 40, "types": ["Lightning"], "stage": "Basic", "mega": false, "abilities": [], "attacks": [{"name": "Zapping Short", "cost": ["Colorless", "Colorless"], "damage": "30", "effect": "Before doing damage, discard all Pokémon Tools from your opponent's Active Pokémon. If you discarded a Pokémon Tool in this way, your opponent's Active Pokémon is now Paralyzed.", "nameId": "Korsleting Berpijar-pijar", "effectId": "Sebelum memberikan kerusakan, buang Pokémon Tool yang dikenakan pada Pokémon Bertarung lawan ke Trash. Jika dibuang ke Trash, ubah kondisi Pokémon Bertarung lawan menjadi Lumpuh."}], "weaknesses": [{"type": "Fighting", "value": "×2"}], "resistances": [], "retreat": 1},
] as CardData[]);
registerScripts({"dunsparce-db7bdb": {"attacks": {"1": {"steps": [{"op": "mainDamage", "amount": 30}, {"op": "flip", "as": "f"}, {"op": "if", "cond": {"heads": "f", "gte": 1}, "then": [{"op": "addEffect", "effect": {"kind": "damageShield", "duration": "oppNextTurn", "effects": true}}]}]}}}, "dudunsparce-50cfbd": {"abilities": [{"name": "Run Away Draw", "kind": "activated", "cond": {"deckCount": "self", "gte": 1}, "steps": [{"op": "draw", "n": 3}, {"op": "returnPokemon", "target": "this", "to": "deck"}]}]}, "drakloak-393d3e": {"abilities": [{"name": "Recon Directive", "kind": "activated", "cond": {"deckCount": "self", "gte": 1}, "steps": [{"op": "choose", "as": "c", "from": {"zone": "deckTop", "count": 2}, "min": 1, "max": 1, "label": "Ambil 1 kartu ke tangan"}, {"op": "move", "cards": {"var": "c"}, "to": "hand"}, {"op": "move", "cards": {"zone": "deckTop", "count": 1}, "to": "deckBottom"}]}]}, "dragapult-ex-df4886": {"attacks": {"1": {"steps": [{"op": "mainDamage", "amount": 200}, {"op": "distribute", "as": "t", "from": {"pokemon": "oppBench"}, "min": 6, "max": 6, "label": "Taruh 6 penanda kerusakan di Pokémon Bangku lawan"}, {"op": "placeCounters", "target": {"var": "t"}, "n": 1}]}}}, "ns-zoroark-ex-4369a5": {"abilities": [{"name": "Trade", "kind": "activated", "cond": {"handCount": "self", "gte": 1}, "steps": [{"op": "choose", "as": "d", "from": {"zone": "hand"}, "min": 1, "max": 1, "label": "Buang 1 kartu dari tanganmu"}, {"op": "move", "cards": {"var": "d"}, "to": "discard"}, {"op": "draw", "n": 2}]}], "attacks": {"0": {"steps": [{"op": "select", "as": "b", "from": {"pokemon": "myBench", "filter": {"nameHas": "N's", "notName": "N's Zoroark ex"}}}, {"op": "useAttackOf", "from": {"var": "b"}}]}}}, "ns-darmanitan-656e77": {"attacks": {"0": {"steps": [{"op": "select", "as": "e", "from": {"zone": "discard", "who": "opp", "filter": {"basicEnergy": true}}}, {"op": "mainDamage", "amount": {"times": [30, {"count": "e"}]}}]}, "1": {"steps": [{"op": "mainDamage", "amount": 90}, {"op": "discardAllEnergy", "from": "this"}, {"op": "if", "cond": {"has": {"pokemon": "oppBench"}}, "then": [{"op": "choose", "as": "t", "from": {"pokemon": "oppBench"}, "min": 1, "max": 1, "label": "Pilih Pokémon Bangku lawan"}, {"op": "benchDamage", "targets": {"var": "t"}, "amount": 90}]}]}}}, "ns-zekrom-0859b6": {"attacks": {"0": {"steps": [{"op": "mainDamage", "amount": 70, "ignoreDefenderEffects": true}]}, "1": {"steps": [{"op": "mainDamage", "amount": 250}, {"op": "addEffect", "effect": {"kind": "cantAttack", "duration": "myNextTurn"}}]}}}, "ns-joltik-b7df58": {"attacks": {"0": {"steps": [{"op": "discardTools", "from": "oppActive", "as": "tools"}, {"op": "mainDamage", "amount": 30}, {"op": "if", "cond": {"varNotEmpty": "tools"}, "then": [{"op": "condition", "target": "oppActive", "condition": "Paralyzed"}]}]}}}} as Record<string, CardScript>);
registerArt({"dunsparce-db7bdb": {"image": "https://assets.tcgdex.net/id/SV/SV8a/129/high.webp", "small": "https://assets.tcgdex.net/id/SV/SV8a/129/low.webp"}, "dudunsparce-50cfbd": {"image": "https://assets.tcgdex.net/id/SV/SV8a/130/high.webp", "small": "https://assets.tcgdex.net/id/SV/SV8a/130/low.webp"}, "dreepy-5be7f7": {"image": "https://asia.pokemon-card.com/id/card-img/id00017370.png", "small": "https://asia.pokemon-card.com/id/card-img/id00017370.png"}, "drakloak-393d3e": {"image": "https://asia.pokemon-card.com/id/card-img/id00017371.png", "small": "https://asia.pokemon-card.com/id/card-img/id00017371.png"}, "dragapult-ex-df4886": {"image": "https://asia.pokemon-card.com/id/card-img/id00017372.png", "small": "https://asia.pokemon-card.com/id/card-img/id00017372.png"}, "ns-zorua-3ea7fe": {"image": "https://asia.pokemon-card.com/id/card-img/id00017349.png", "small": "https://asia.pokemon-card.com/id/card-img/id00017349.png"}, "ns-zoroark-ex-4369a5": {"image": "https://asia.pokemon-card.com/id/card-img/id00017350.png", "small": "https://asia.pokemon-card.com/id/card-img/id00017350.png"}, "ns-darumaka-5b1dcf": {"image": "https://asia.pokemon-card.com/id/card-img/id00017265.png", "small": "https://asia.pokemon-card.com/id/card-img/id00017265.png"}, "ns-darmanitan-656e77": {"image": "https://asia.pokemon-card.com/id/card-img/id00017266.png", "small": "https://asia.pokemon-card.com/id/card-img/id00017266.png"}, "ns-zekrom-0859b6": {"image": "https://asia.pokemon-card.com/id/card-img/id00017367.png", "small": "https://asia.pokemon-card.com/id/card-img/id00017367.png"}, "ns-joltik-b7df58": {"image": "https://assets.tcgdex.net/id/SV/SV9s/044/high.webp", "small": "https://assets.tcgdex.net/id/SV/SV9s/044/low.webp"}});

// Pool cards for the reorder and blender scenarios.
registerCards([
  {"key":"iron-valiant-a2a231","tcgdexId":"sv05-080","nameEn":"Iron Valiant","nameId":"Iron Valiant","regulationMark":"H","category":"Pokemon","hp":130,"types":["Psychic"],"stage":"Basic","mega":false,"abilities":[],"attacks":[{"name":"Calculation","cost":["Psychic"],"damage":"","effect":"Look at the top 4 cards of your deck and put them back in any order.","nameId":"Perhitungan","effectId":"Lihat 4 kartu dari atas Deck sendiri, tukar urutan kartu sesukanya, lalu kembalikan ke atas Deck."},{"name":"Majestic Sword","cost":["Psychic","Psychic","Colorless"],"damage":"100+","effect":"If you played a Future Supporter card from your hand during this turn, this attack does 100 more damage.","nameId":"Majestic Sword","effectId":"Jika pada giliran ini, Supporter Futur telah dimainkan dari Kartu Pegangan, kerusakan yang diberikan bertambah sejumlah 100."}],"weaknesses":[{"type":"Metal","value":"×2"}],"resistances":[],"retreat":2,"tags":["Future"]},
  {"key":"delcatty-0e6642","tcgdexId":"sv05-131","nameEn":"Delcatty","nameId":"Delcatty","regulationMark":"H","category":"Pokemon","hp":110,"types":["Colorless"],"stage":"Stage1","evolveFrom":"Skitty","mega":false,"abilities":[],"attacks":[{"name":"Tail Trickery","cost":["Colorless"],"damage":"30","effect":"Your opponent's Active Pokémon is now Confused.","nameId":"Ekor Pengecoh","effectId":"Ubah kondisi Pokémon Bertarung lawan menjadi Pusing."},{"name":"Energy Blender","cost":["Colorless","Colorless","Colorless"],"damage":"110","effect":"You may move any amount of Energy from your Pokémon to your other Pokémon in any way you like.","nameId":"Energy Mixer","effectId":"Pilih sesukanya Energi yang dikenakan pada Pokémon di Arena sendiri, lalu pindahkan sesukanya ke Pokémon sendiri."}],"weaknesses":[{"type":"Fighting","value":"×2"}],"resistances":[],"retreat":1},
  {"key":"deduction-kit-3cdd2d","tcgdexId":"sv08-171","nameEn":"Deduction Kit","nameId":"Set Deduksi","regulationMark":"H","category":"Trainer","trainerType":"Item","aceSpec":false,"effect":"Look at the top 3 cards of your deck and put them back in any order, or shuffle them and put them on the bottom of your deck.","effectId":"Lihat 3 kartu dari atas Deck sendiri. Tukar urutan kartu sesukanya, lalu kembalikan ke atas Deck atau kocok semua kartu tersebut dengan sisi depan menghadap ke bawah, lalu kembalikan ke bawah Deck."},
] as CardData[]);
registerScripts({"iron-valiant-a2a231":{"attacks":{"0":{"steps":[{"op":"choose","as":"o","from":{"zone":"deckTop","count":4},"min":4,"max":4,"label":"Susun urutan kartu teratas deck-mu","ordered":true},{"op":"move","cards":{"var":"o"},"to":"deckTop"}]},"1":{"steps":[{"op":"mainDamage","amount":{"plus":[100,{"ifThen":{"playedMatching":{"tag":"Future","trainerType":"Supporter"}},"then":100,"else":0}]}}]}}},"delcatty-0e6642":{"attacks":{"0":{"steps":[{"op":"mainDamage","amount":30},{"op":"condition","target":"oppActive","condition":"Confused"}]},"1":{"steps":[{"op":"mainDamage","amount":110},{"op":"may","label":"Pindahkan Energi di antara Pokémon-mu?","then":[{"op":"select","as":"mine","from":{"pokemon":"myAll"}},{"op":"forEach","in":{"var":"mine"},"as":"to1","do":[{"op":"choose","as":"mv","from":{"attachedTo":"myAll"},"min":0,"max":99,"label":"Pilih Energi untuk dipindahkan ke Pokémon ini","about":{"var":"to1"}},{"op":"attach","cards":{"var":"mv"},"to":{"var":"to1"}}]}]}]}}},"deduction-kit-3cdd2d":{"trainer":{"steps":[{"op":"choose","as":"look","from":{"zone":"deckTop","count":3},"min":0,"max":0,"label":"3 kartu teratas deck-mu"},{"op":"oneOf","label":"Pilih 1","options":[{"label":"Susun ulang di atas deck","steps":[{"op":"choose","as":"o","from":{"zone":"deckTop","count":3},"min":3,"max":3,"label":"Susun urutan kartu teratas deck-mu","ordered":true},{"op":"move","cards":{"var":"o"},"to":"deckTop"}]},{"label":"Kocok lalu taruh di bawah deck","steps":[{"op":"move","cards":{"zone":"deckTop","count":3},"to":"deckBottom","shuffled":true}]}]}]}}} as Record<string, CardScript>);
registerArt({"iron-valiant-a2a231":{"image":"https://asia.pokemon-card.com/id/card-img/id00010351.png","small":"https://asia.pokemon-card.com/id/card-img/id00010351.png"},"delcatty-0e6642":{"image":"https://asia.pokemon-card.com/id/card-img/id00010396.png","small":"https://asia.pokemon-card.com/id/card-img/id00010396.png"},"deduction-kit-3cdd2d":{"image":"https://assets.tcgdex.net/id/SV/SV8s/159/high.webp","small":"https://assets.tcgdex.net/id/SV/SV8s/159/low.webp"}});

// Pool cards for the reveal scenario (C6).
registerCards([
  {"key":"vibrava-9503df","tcgdexId":"asia-m7-063","nameEn":"Vibrava","nameId":"Vibrava","regulationMark":"J","category":"Pokemon","hp":90,"types":["Dragon"],"stage":"Stage1","evolveFrom":"Trapinch","mega":false,"abilities":[{"name":"Quivering Feather","type":"Ability","effect":"You may use this Ability once during your turn, if this card is in your hand. Discard this card. Then, look at the top card of your deck and put it back.","nameId":"Sayap Bergetar","effectId":"Dapat digunakan 1 kali pada giliran sendiri jika kartu ini ada di Kartu Pegangan. Buang kartu ini ke Trash jika menggunakan Ability ini. Lihat 1 kartu dari atas Deck sendiri, lalu kembalikan ke posisi semula."}],"attacks":[{"name":"Sand Spray","cost":["Grass","Fighting"],"damage":"60","nameId":"Semburan Pasir"}],"weaknesses":[],"resistances":[],"retreat":1},
  {"key":"quagsire-cf79ed","tcgdexId":"asia-m7-018","nameEn":"Quagsire","nameId":"Quagsire","regulationMark":"J","category":"Pokemon","hp":130,"types":["Water"],"stage":"Stage1","evolveFrom":"Wooper","mega":false,"abilities":[],"attacks":[{"name":"Hot-Blooded Head","cost":["Water"],"damage":"20+","effect":"You may reveal a Crasher Wake's Passion card from your hand. If you do, this attack does 120 more damage.","nameId":"Sundulan Semangat Membara","effectId":"Pemain dapat memilih 1 lembar Semangat Membara Wake dari Kartu Pegangan sendiri, lalu memperlihatkannya ke lawan. Jika dilakukan, kerusakan yang diberikan bertambah sejumlah 120."}],"weaknesses":[{"type":"Lightning","value":"×2"}],"resistances":[],"retreat":3},
  {"key":"crasher-wakes-passion-a31901","tcgdexId":"asia-m7-076","nameEn":"Crasher Wake's Passion","nameId":"Semangat Membara Wake","regulationMark":"J","category":"Trainer","trainerType":"Supporter","aceSpec":false,"effect":"Shuffle 1 of your {W} Pokémon in play and all attached cards into your deck.","effectId":"Pilih 1 Pokémon {Air} di Arena sendiri, lalu kocok kembali Pokémon tersebut dan semua kartu yang dikenakannya ke Deck."},
] as CardData[]);
registerScripts({"vibrava-9503df":{"abilities":[{"name":"Quivering Feather","kind":"fromHand","discard":true,"steps":[{"op":"choose","as":"top","from":{"zone":"deckTop","count":1},"min":0,"max":0,"label":"Kartu teratas deck-mu"}]}]},"quagsire-cf79ed":{"attacks":{"0":{"steps":[{"op":"choose","as":"w","from":{"zone":"hand","filter":{"name":"Crasher Wake's Passion"}},"min":0,"max":1,"label":"Tunjukkan Semangat Membara Wake dari tanganmu? (+120 kerusakan)"},{"op":"reveal","cards":{"var":"w"}},{"op":"mainDamage","amount":{"plus":[20,{"times":[120,{"count":"w"}]}]}}]}}},"crasher-wakes-passion-a31901":{"trainer":{"cond":{"has":{"pokemon":"myAll","filter":{"type":"Water"}}},"steps":[{"op":"choose","as":"t","from":{"pokemon":"myAll","filter":{"type":"Water"}},"min":1,"max":1,"label":"Kocok Pokémon Air yang mana ke deck-mu?"},{"op":"returnPokemon","target":{"var":"t"},"to":"deck"}]}}} as Record<string, CardScript>);
registerArt({"vibrava-9503df":{"image":"https://asia.pokemon-card.com/id/card-img/id00020052.png","small":"https://asia.pokemon-card.com/id/card-img/id00020052.png"},"quagsire-cf79ed":{"image":"https://asia.pokemon-card.com/id/card-img/id00019962.png","small":"https://asia.pokemon-card.com/id/card-img/id00019962.png"},"crasher-wakes-passion-a31901":{"image":"https://asia.pokemon-card.com/id/card-img/id00020089.png","small":"https://asia.pokemon-card.com/id/card-img/id00020089.png"}});

// Pool cards for the fossils, prizes and twotools scenarios (C9).
registerCards([
  {"key":"antique-jaw-fossil-8dfa2a","tcgdexId":"me03-068","nameEn":"Antique Jaw Fossil","nameId":"Fosil Rahang Usang","regulationMark":"J","category":"Trainer","trainerType":"Item","aceSpec":false,"effect":"Play this card as if it were a 60-HP Basic {C} Pokémon. This card can't be affected by any Special Conditions and can't retreat. At any time during your turn, you may discard this card from play.","fossil":{"hp":60,"abilities":[{"name":"Intimidating Jaw","type":"Ability","effect":"As long as this Pokémon is in the Active Spot, attacks used by your opponent's Active Pokémon do 30 less damage (before applying Weakness and Resistance).","nameId":"Rahang Intimidasi","effectId":"Selama Pokémon ini ada di Arena Bertarung, kerusakan akibat serangan yang digunakan oleh Pokémon Bertarung lawan berkurang sejumlah 30."}]},"effectId":"Kartu ini dapat dimasukkan ke Arena sebagai Pokémon Basic tipe {Bening} dengan HP sejumlah 60. Kartu ini tidak akan menjadi Kondisi Khusus dan tidak dapat Mundur.\nPada giliran sendiri, kartu ini yang ada di Arena dapat dibuang ke Trash.\nSelama Pokémon ini ada di Arena Bertarung, kerusakan akibat serangan yang digunakan oleh Pokémon Bertarung lawan berkurang sejumlah 30."},
  {"key":"antique-skull-fossil-8dfa2a","tcgdexId":"me05-073","nameEn":"Antique Skull Fossil","nameId":"Fosil Tengkorak Usang","regulationMark":"J","category":"Trainer","trainerType":"Item","aceSpec":false,"effect":"Play this card as if it were a 60-HP Basic {C} Pokémon. This card can't be affected by any Special Conditions and can't retreat. At any time during your turn, you may discard this card from play.","fossil":{"hp":60,"abilities":[{"name":"Spiny Skull","type":"Ability","effect":"If this Pokémon is in the Active Spot and is damaged by an attack from your opponent's Pokémon (even if this Pokémon is Knocked Out), put 3 damage counters on the Attacking Pokémon.","nameId":"Duri Tengkorak","effectId":"Saat Pokémon ini ada di Arena Bertarung dan menerima kerusakan akibat serangan dari Pokémon lawan, letakkan 3 Token Kerusakan pada Pokémon yang telah menggunakan serangan."}]},"effectId":"Kartu ini dapat dimasukkan ke Arena sebagai Pokémon Basic tipe {Bening} dengan HP sejumlah 60. Kartu ini tidak akan menjadi Kondisi Khusus dan tidak dapat Mundur.\nPada giliran sendiri, kartu ini yang ada di Arena dapat dibuang ke Trash.\nSaat Pokémon ini ada di Arena Bertarung dan menerima kerusakan akibat serangan dari Pokémon lawan, letakkan 3 Token Kerusakan pada Pokémon yang telah menggunakan serangan."},
  {"key":"antique-cover-fossil-8dfa2a","tcgdexId":"sv07-129","nameEn":"Antique Cover Fossil","nameId":"Fosil Penutup Usang","regulationMark":"H","category":"Trainer","trainerType":"Item","aceSpec":false,"effect":"Play this card as if it were a 60-HP Basic {C} Pokémon. This card can't be affected by any Special Conditions and can't retreat. At any time during your turn, you may discard this card from play.","fossil":{"hp":60,"abilities":[{"name":"Protective Cover","type":"Ability","effect":"Prevent all effects of attacks used by your opponent's Pokémon done to this Pokémon. (Damage is not an effect.)","nameId":"Perlindungan Penutup","effectId":"Pokémon ini tidak menerima efek akibat serangan yang digunakan oleh Pokémon lawan."}]},"effectId":"Kartu ini dapat dimasukkan ke Arena sebagai Pokémon Basic tipe {Bening} dengan HP sejumlah 60. Kartu ini tidak akan menjadi Kondisi Khusus dan tidak dapat Mundur.\nPada giliran sendiri, kartu ini yang ada di Arena dapat dibuang ke Trash.\nPokémon ini tidak menerima efek akibat serangan yang digunakan oleh Pokémon lawan."},
  {"key":"fossil-quarry-a9c0de","tcgdexId":"me05-076","nameEn":"Fossil Quarry","nameId":"Situs Penggalian Fosil","regulationMark":"J","category":"Trainer","trainerType":"Stadium","aceSpec":false,"effect":"Once during each player's turn, that player may search their deck for up to 2 Item cards that have \"Antique\" in their name and put them onto their Bench. Then, that player shuffles their deck.","effectId":"Kedua pemain 1 kali pada tiap gilirannya sendiri dapat memilih paling banyak 2 lembar Item yang pada namanya terdapat kata Usang dari Deck sendiri, lalu memasukkannya ke Cadangan. Kemudian, kocok Deck."},
  {"key":"cresselia-e95126","tcgdexId":"sv06.5-021","nameEn":"Cresselia","nameId":"Cresselia","regulationMark":"H","category":"Pokemon","hp":120,"types":["Psychic"],"stage":"Basic","mega":false,"abilities":[],"attacks":[{"name":"Healing Pirouette","cost":["Psychic"],"damage":"","effect":"Heal 20 damage from each of your Pokémon.","nameId":"Tarian Pemulih","effectId":"Pulihkan HP semua Pokémon sendiri masing-masing sejumlah 20."},{"name":"Crescent Purge","cost":["Psychic","Psychic","Psychic"],"damage":"80+","effect":"You may turn 1 of your face-down Prize cards face up. If you do, this attack does 80 more damage. (That Prize card remains face up for the rest of the game.)","nameId":"Crescent Purge","effectId":"Pemain dapat memilih 1 lembar Kartu Point sendiri yang sisi depannya menghadap ke bawah, lalu membalikkan sisi depannya menjadi menghadap ke atas. Jika dilakukan, kerusakan yang diberikan bertambah sejumlah 80. (Sisi depan Kartu Point tersebut tetap menghadap ke atas hingga permainan selesai.)"}],"weaknesses":[{"type":"Darkness","value":"×2"}],"resistances":[{"type":"Fighting","value":"-30"}],"retreat":1},
  {"key":"team-rockets-blipbug-95c601","tcgdexId":"sv10-015","nameEn":"Team Rocket's Blipbug","nameId":"Blipbug <Tim Roket>","regulationMark":"I","category":"Pokemon","hp":60,"types":["Grass"],"stage":"Basic","mega":false,"abilities":[],"attacks":[{"name":"Searching Eyes","cost":["Colorless"],"damage":"","effect":"Look at 1 of your opponent's face-down Prize cards.","nameId":"Search Eye","effectId":"Pilih 1 lembar Kartu Point lawan yang sisi depannya menghadap ke bawah, lihat sisi depan kartu tersebut, lalu kembalikan ke posisi semula."}],"weaknesses":[{"type":"Fire","value":"×2"}],"resistances":[],"retreat":1},
  {"key":"team-rockets-bother-bot-23df13","tcgdexId":"sv10-172","nameEn":"Team Rocket's Bother-Bot","nameId":"Robot Pengganggu Tim Roket","regulationMark":"I","category":"Trainer","trainerType":"Item","aceSpec":false,"effect":"Turn 1 of your opponent's face-down Prize cards face up and choose a random card from your opponent's hand. Your opponent reveals that card. You may have your opponent switch those cards. (That Prize card remains face up for the rest of the game.)","effectId":"Pilih 1 lembar Kartu Point lawan yang sisi depannya menghadap ke bawah dan 1 kartu dari Kartu Pegangan lawan tanpa melihat sisi depan, lalu lihat sisi depan masing-masing kartu. Pemain dapat membuat lawan menukar kartu yang telah dipilih. (Sisi depan Kartu Point tersebut tetap menghadap ke atas hingga permainan selesai.)"},
  {"key":"palafin-d69261","tcgdexId":"sv06-060","nameEn":"Palafin","nameId":"Palafin","regulationMark":"H","category":"Pokemon","hp":100,"types":["Water"],"stage":"Stage1","evolveFrom":"Finizen","mega":false,"abilities":[{"name":"Zero to Hero","type":"Ability","effect":"Once during your turn, when this Pokémon moves from the Active Spot to the Bench, you may search your deck for a Palafin ex and switch it with this Pokémon. Any attached cards, damage counters, Special Conditions, turns in play, and any other effects remain on the new Pokémon. If you switched a Pokémon in this way, put this card into your deck. Then, shuffle your deck.","nameId":"Menjadi Perkasa","effectId":"Dapat digunakan 1 kali pada giliran sendiri saat Pokémon ini kembali dari Arena Bertarung ke Cadangan. Pilih 1 lembar Palafin {ex} dari Deck sendiri, lalu tukar dengan kartu ini (Semua kartu yang dikenakan, Token Kerusakan, Kondisi Khusus, efek yang dialami, dan lainnya diteruskan ke Pokémon tersebut). Jika ditukar, kembalikan kartu ini ke Deck. Kemudian, kocok Deck."}],"attacks":[{"name":"Wave Splash","cost":["Water","Colorless"],"damage":"30","nameId":"Splash"}],"weaknesses":[{"type":"Lightning","value":"×2"}],"resistances":[],"retreat":1},
  {"key":"palafin-ex-935c1a","tcgdexId":"svp-126","nameEn":"Palafin ex","nameId":"Palafin ex","regulationMark":"H","category":"Pokemon","hp":340,"types":["Water"],"stage":"Stage1","evolveFrom":"Finizen","suffix":"ex","mega":false,"abilities":[{"name":"Hero's Spirit","type":"Ability","effect":"Put this Pokémon into play only with the effect of Palafin's Zero to Hero Ability.","nameId":"Jiwa Perkasa","effectId":"Kartu ini hanya dapat dimasukkan ke Arena menggunakan efek dari Ability Menjadi Perkasa Palafin."}],"attacks":[{"name":"Giga Impact","cost":["Water"],"damage":"250","effect":"During your next turn, this Pokémon can't attack.","nameId":"Giga Impact","effectId":"Pada giliran sendiri berikutnya, Pokémon ini tidak dapat menggunakan serangan."}],"weaknesses":[{"type":"Lightning","value":"×2"}],"resistances":[],"retreat":2},
  {"key":"finizen-e959d5","tcgdexId":"sv05-048","nameEn":"Finizen","nameId":"Finizen","regulationMark":"H","category":"Pokemon","hp":80,"types":["Water"],"stage":"Basic","mega":false,"abilities":[],"attacks":[{"name":"Rain Splash","cost":["Water"],"damage":"10","nameId":"Guyuran Air"},{"name":"Sharp Fin","cost":["Water","Colorless","Colorless"],"damage":"50","nameId":"Sirip Tajam"}],"weaknesses":[{"type":"Lightning","value":"×2"}],"resistances":[],"retreat":2},
  {"key":"rotom-ex-fe9e61","tcgdexId":"me02-029","nameEn":"Rotom ex","nameId":"Rotom ex","regulationMark":"I","category":"Pokemon","hp":190,"types":["Lightning"],"stage":"Basic","suffix":"ex","mega":false,"abilities":[{"name":"Multi Adapter","type":"Ability","effect":"Each of your Pokémon that has \"Rotom\" in its name may have up to 2 Pokémon Tool cards attached. If this Ability goes away, discard Pokémon Tools from those Pokémon until only 1 remains on each.","nameId":"Multi Adaptor","effectId":"Selama Pokémon ini ada di Arena, semua Pokémon sendiri yang pada namanya terdapat kata Rotom masing-masing dapat mengenakan paling banyak 2 lembar Pokémon Tool. (Saat Ability ini menjadi tidak ada, buang Pokémon Tool yang dikenakan lebih banyak ke Trash.)"}],"attacks":[{"name":"Thunderbolt","cost":["Lightning","Colorless"],"damage":"130","effect":"Discard all Energy from this Pokémon.","nameId":"Ledakan Listrik","effectId":"Buang semua Energi yang dikenakan pada Pokémon ini ke Trash."}],"weaknesses":[{"type":"Fighting","value":"×2"}],"resistances":[],"retreat":1},
  {"key":"heat-rotom-f3a7e1","tcgdexId":"sv10-043","nameEn":"Heat Rotom","nameId":"Rotom Panas","regulationMark":"I","category":"Pokemon","hp":80,"types":["Fire"],"stage":"Basic","mega":false,"abilities":[],"attacks":[{"name":"Singe","cost":["Fire"],"damage":"","effect":"Your opponent's Active Pokémon is now Burned.","nameId":"Menghanguskan","effectId":"Ubah kondisi Pokémon Bertarung lawan menjadi Luka Bakar."},{"name":"Gadget Show","cost":["Colorless","Colorless"],"damage":"30×","effect":"This attack does 30 damage for each Pokémon Tool attached to all of your Pokémon.","nameId":"Gadget Show","effectId":"Serangan ini memberikan kerusakan sejumlah 30 untuk tiap Pokémon Tool yang dikenakan pada semua Pokémon sendiri."}],"weaknesses":[{"type":"Water","value":"×2"}],"resistances":[],"retreat":2},
  {"key":"adversity-policy-3b4247","tcgdexId":"me04-074","nameEn":"Adversity Policy","nameId":"Asuransi Kemalangan","regulationMark":"I","category":"Trainer","trainerType":"Tool","aceSpec":false,"effect":"If the Pokémon this card is attached to has Weakness to your opponent's Active Pokémon's type, is in the Active Spot, and is damaged by an attack from your opponent's Pokémon (even if this Pokémon is Knocked Out), draw 3 cards.","effectId":"Jika Kelemahan Pokémon yang mengenakan kartu ini sama dengan tipe Pokémon Bertarung lawan, saat Pokémon yang mengenakan kartu ini ada di Arena Bertarung dan menerima kerusakan akibat serangan dari Pokémon lawan, ambil 3 kartu dari atas Deck sendiri."},
  {"key":"backtrack-badge-14f20a","tcgdexId":"me05-074","nameEn":"Backtrack Badge","nameId":"Lencana Ulang","regulationMark":"J","category":"Trainer","trainerType":"Tool","aceSpec":false,"effect":"Once during your turn, after you flip any coins for an attack of the {C} Pokémon this card is attached to, you may ignore all results of those coin flips and begin flipping those coins again.","effectId":"Pemain 1 kali pada tiap gilirannya sendiri, saat pemain melempar koin karena serangan Pokémon {Bening} yang mengenakan kartu ini, pemain dapat menghilangkan semua hasil lemparan koin tersebut, lalu melempar ulang koin dari awal."},
  {"key":"tyme-7cff0e","tcgdexId":"sv08-190","nameEn":"Tyme","nameId":"Tima","regulationMark":"H","category":"Trainer","trainerType":"Supporter","aceSpec":false,"effect":"Tell your opponent the name of a Pokémon in your hand and put that Pokémon face down in front of you. Your opponent guesses that Pokémon's HP, and then you reveal it. If your opponent guessed right, they draw 4 cards. If they guessed wrong, you draw 4 cards. Then, return the Pokémon to your hand.","effectId":"Pilih 1 lembar Pokémon dari Kartu Pegangan sendiri, beri tahu lawan nama Pokémon tersebut, lalu taruh dengan sisi depan menghadap ke bawah. Lawan menebak HP Pokémon tersebut. Balikkan Pokémon tersebut sehingga sisi depannya menjadi menghadap ke atas, jika benar, lawan mengambil 4 kartu dari atas Deck. Jika salah, pemain mengambil 4 kartu dari atas Deck. Setelah itu, kembalikan kartu yang ditaruh tersebut ke Kartu Pegangan sendiri."},
  {"key":"tirtouga-a96b4c","tcgdexId":"sv07-037","nameEn":"Tirtouga","nameId":"Tirtouga","regulationMark":"H","category":"Pokemon","hp":100,"types":["Water"],"stage":"Stage1","evolveFrom":"Antique Cover Fossil","mega":false,"abilities":[],"attacks":[{"name":"Splashing Turn","cost":["Water","Water"],"damage":"70","effect":"Switch this Pokémon with 1 of your Benched Pokémon.","nameId":"Splash Turn","effectId":"Tukar Pokémon ini dengan Pokémon Cadangan."}],"weaknesses":[{"type":"Lightning","value":"×2"}],"resistances":[],"retreat":3}
] as CardData[]);
registerScripts({"antique-jaw-fossil-8dfa2a":{"abilities":[{"name":"Intimidating Jaw","kind":"passive","modifiers":[{"mod":"damageDealt","amount":-30,"aura":"opp","on":{"active":true},"if":{"thisIs":"active"}}]}]},"antique-skull-fossil-8dfa2a":{"abilities":[{"name":"Spiny Skull","kind":"passive","modifiers":[{"mod":"counterOnDamaged","counters":3}]}]},"antique-cover-fossil-8dfa2a":{"abilities":[{"name":"Protective Cover","kind":"passive","modifiers":[{"mod":"preventAttackEffects"}]}]},"fossil-quarry-a9c0de":{"stadium":{"activated":{"steps":[{"op":"choose","as":"found","from":{"zone":"deck","filter":{"trainerType":"Item","nameHas":"Antique"}},"min":0,"max":{"min":[2,{"benchSpace":"self"}]},"label":"Pilih hingga 2 kartu Barang Usang"},{"op":"move","cards":{"var":"found"},"to":"bench"},{"op":"shuffleDeck"}]}}},"cresselia-e95126":{"attacks":{"0":{"steps":[{"op":"select","as":"all","from":{"pokemon":"myAll"}},{"op":"forEach","in":{"var":"all"},"as":"t","do":[{"op":"heal","target":{"var":"t"},"amount":20}]}]},"1":{"steps":[{"op":"if","cond":{"faceDownPrizes":"self"},"then":[{"op":"may","label":"Buka 1 kartu Hadiah-mu untuk menambah 80 kerusakan?","then":[{"op":"choosePrize","as":"pz","who":"self","label":"Pilih 1 kartu Hadiah untuk dibuka"},{"op":"turnPrizeUp","card":{"var":"pz"}}]}]},{"op":"mainDamage","amount":{"plus":[80,{"ifThen":{"varNotEmpty":"pz"},"then":80,"else":0}]}}]}}},"team-rockets-blipbug-95c601":{"attacks":{"0":{"steps":[{"op":"choosePrize","as":"pz","who":"opp","label":"Pilih 1 kartu Hadiah lawan untuk dilihat"},{"op":"lookPrize","card":{"var":"pz"}}]}}},"team-rockets-bother-bot-23df13":{"trainer":{"cond":{"faceDownPrizes":"opp"},"steps":[{"op":"choosePrize","as":"pz","who":"opp","label":"Pilih 1 kartu Hadiah lawan untuk dibuka"},{"op":"turnPrizeUp","card":{"var":"pz"}},{"op":"choose","as":"h","from":{"zone":"hand","who":"opp"},"min":1,"max":1,"label":"Kartu acak dari tangan lawan","random":true},{"op":"reveal","cards":{"var":"h"}},{"op":"if","cond":{"varNotEmpty":"h"},"then":[{"op":"may","label":"Tukar kartu Hadiah itu dengan kartu dari tangan lawan?","show":[{"var":"pz"},{"var":"h"}],"then":[{"op":"swapPrize","prize":{"var":"pz"},"hand":{"var":"h"}}]}]}]}},"palafin-d69261":{"abilities":[{"name":"Zero to Hero","kind":"trigger","on":"movedToBench","optional":true,"oncePerTurn":true,"steps":[{"op":"choose","as":"c","from":{"zone":"deck","filter":{"name":"Palafin ex"}},"min":0,"max":1,"label":"Pilih 1 Palafin ex dari deck"},{"op":"swapCard","target":"this","card":{"var":"c"},"to":"deck"},{"op":"shuffleDeck"}]}]},"palafin-ex-935c1a":{"attacks":{"0":{"steps":[{"op":"mainDamage","amount":250},{"op":"addEffect","effect":{"kind":"cantAttack","duration":"myNextTurn"}}]}},"abilities":[{"name":"Hero's Spirit","kind":"passive"}],"onlyBy":"Zero to Hero"},"rotom-ex-fe9e61":{"attacks":{"0":{"steps":[{"op":"mainDamage","amount":130},{"op":"discardAllEnergy","from":"this"}]}},"abilities":[{"name":"Multi Adapter","kind":"passive","modifiers":[{"mod":"twoTools","aura":"own","on":{"nameHas":"Rotom"}}]}]},"heat-rotom-f3a7e1":{"attacks":{"0":{"steps":[{"op":"condition","target":"oppActive","condition":"Burned"}]},"1":{"steps":[{"op":"mainDamage","amount":{"times":[30,{"countPokemon":"myAll","filter":{"hasTool":true}}]}}]}}},"adversity-policy-3b4247":{"tool":{"triggers":[{"on":"damagedByAttack","cond":{"weakToOppActive":true},"steps":[{"op":"draw","n":3}]}]}},"backtrack-badge-14f20a":{"tool":{"holder":{"type":"Colorless"},"modifiers":[{"mod":"reflip"}]}},"tyme-7cff0e":{"trainer":{"steps":[{"op":"choose","as":"c","from":{"zone":"hand","filter":{"category":"Pokemon"}},"min":1,"max":1,"label":"Pilih 1 Pokémon untuk ditebak HP-nya"},{"op":"sayName","card":{"var":"c"}},{"op":"chooseNumber","as":"g","min":10,"max":400,"step":10,"chooser":"opp","about":{"var":"c"},"label":"Tebak HP {name}"},{"op":"reveal","cards":{"var":"c"}},{"op":"if","cond":{"compare":[{"num":"g"},{"hpOf":"c"}],"is":"same"},"then":[{"op":"draw","n":4,"who":"opp"}],"else":[{"op":"draw","n":4}]}]}},"tirtouga-a96b4c":{"attacks":{"0":{"steps":[{"op":"mainDamage","amount":70},{"op":"if","cond":{"has":{"pokemon":"myBench"}},"then":[{"op":"choose","as":"t","from":{"pokemon":"myBench"},"min":1,"max":1,"label":"Tukar dengan Pokémon di Bangku yang mana?"},{"op":"switchActive","with":{"var":"t"}}]}]}}}} as Record<string, CardScript>);
registerArt({"antique-jaw-fossil-8dfa2a":{"image":"https://asia.pokemon-card.com/id/card-img/id00018380.png","small":"https://asia.pokemon-card.com/id/card-img/id00018380.png"},"antique-skull-fossil-8dfa2a":{"image":"https://asia.pokemon-card.com/id/card-img/id00018808.png","small":"https://asia.pokemon-card.com/id/card-img/id00018808.png"},"antique-cover-fossil-8dfa2a":{"image":"https://asia.pokemon-card.com/id/card-img/id00016300.png","small":"https://asia.pokemon-card.com/id/card-img/id00016300.png"},"fossil-quarry-a9c0de":{"image":"https://asia.pokemon-card.com/id/card-img/id00018822.png","small":"https://asia.pokemon-card.com/id/card-img/id00018822.png"},"cresselia-e95126":{"image":"https://assets.tcgdex.net/id/SV/SV7s/062/high.webp","small":"https://assets.tcgdex.net/id/SV/SV7s/062/low.webp"},"team-rockets-blipbug-95c601":{"image":"https://asia.pokemon-card.com/id/card-img/id00015870.png","small":"https://asia.pokemon-card.com/id/card-img/id00015870.png"},"team-rockets-bother-bot-23df13":{"image":"https://asia.pokemon-card.com/id/card-img/id00015985.png","small":"https://asia.pokemon-card.com/id/card-img/id00015985.png"},"palafin-d69261":{"image":"https://assets.tcgdex.net/id/SV/SV8a/045/high.webp","small":"https://assets.tcgdex.net/id/SV/SV8a/045/low.webp"},"palafin-ex-935c1a":{"image":"https://assets.tcgdex.net/id/SV/SV8a/046/high.webp","small":"https://assets.tcgdex.net/id/SV/SV8a/046/low.webp"},"finizen-e959d5":{"image":"https://asia.pokemon-card.com/id/card-img/id00010327.png","small":"https://asia.pokemon-card.com/id/card-img/id00010327.png"},"rotom-ex-fe9e61":{"image":"https://asia.pokemon-card.com/id/card-img/id00016843.png","small":"https://asia.pokemon-card.com/id/card-img/id00016843.png"},"heat-rotom-f3a7e1":{"image":"https://asia.pokemon-card.com/id/card-img/id00015890.png","small":"https://asia.pokemon-card.com/id/card-img/id00015890.png"},"adversity-policy-3b4247":{"image":"https://asia.pokemon-card.com/id/card-img/id00016809.png","small":"https://asia.pokemon-card.com/id/card-img/id00016809.png"},"backtrack-badge-14f20a":{"image":"https://asia.pokemon-card.com/id/card-img/id00018812.png","small":"https://asia.pokemon-card.com/id/card-img/id00018812.png"},"tyme-7cff0e":{"image":"https://assets.tcgdex.net/id/SV/SV8a/193/high.webp","small":"https://assets.tcgdex.net/id/SV/SV8a/193/low.webp"},"tirtouga-a96b4c":{"image":"https://assets.tcgdex.net/id/SV/SV7s/036/high.webp","small":"https://assets.tcgdex.net/id/SV/SV7s/036/low.webp"}});

// Straight from the card pack, for the scenarios after these.
const POOL = ["meganium-403be4", "chikorita-2f102a", "crustle-b4678b", "archaludon-ex-af9b82", "metang-b00d47", "grass-energy", "metal-energy",
  "legendary-pyroduct-c69ca2", "legendary-pyroduct-c69ca2-r", "legendary-summit-3bf301", "legendary-summit-3bf301-r", "judge-8d72aa", "talonflame-ex-5ff50c"];
const pool = (packJson as unknown as CardPack).cards.filter((c) => !c.builtin && POOL.includes(c.data.key));
registerCards(pool.map((c) => c.data));
registerScripts(Object.fromEntries(pool.flatMap((c) => (c.script ? [[c.data.key, c.script]] : []))));
registerArt(Object.fromEntries(pool.flatMap((c) => (c.art ? [[c.data.key, c.art]] : []))));

const E: Record<string, string> = { G: "grass-energy", M: "metal-energy", R: "fire-energy", W: "water-energy", L: "lightning-energy", P: "psychic-energy", D: "darkness-energy" };
type MonSpec = string | { key: string; energy?: string; under?: string[]; damage?: number; tool?: string; conditions?: SpecialCondition[] };
interface Side { active: MonSpec; bench?: MonSpec[]; hand?: string[]; deck?: string[]; discard?: string[]; /** Prize cards left (in the first slots); default 6 Energy. */ prizes?: string[] }

export const SCENARIOS: Record<string, { label: string; decks: [DeckId, DeckId]; sides: [Side, Side]; mulligan?: boolean; /** Both players still have to put their Pokémon down, from these hands. */ setup?: boolean }> = {
  dive: {
    label: "Excited Dive: Talonflame ex's Ability is announced, and only then does it make its entrance onto the Bench",
    decks: ["gardevoir", "dragonite"],
    sides: [
      { active: "mega-kangaskhan-ex", bench: ["ralts"], hand: ["talonflame-ex-5ff50c", "psychic-energy"] },
      { active: "dratini" },
    ],
  },
  setup: {
    label: "Getting ready: each ex makes its entrance as its owner puts it down, then (view=0 or 1) for the opponent once both are ready",
    decks: ["gardevoir", "dragonite"],
    setup: true,
    sides: [
      { active: "ralts", hand: ["mega-kangaskhan-ex", "latias-ex", "ralts", "psychic-energy"] },
      { active: "dratini", hand: ["oricorio-ex", "dratini", "water-energy"] },
    ],
  },
  stadium: {
    label: "Stadiums: play Levincia (stays on the middle line, usable once a turn), then Paradise Resort replaces it",
    decks: ["dragonite", "sharpedo"],
    sides: [
      { active: { key: "dratini", energy: "L" }, bench: ["dratini"], hand: ["levincia-b41d5c", "paradise-resort-15ef20", "water-energy"], discard: ["lightning-energy", "lightning-energy"] },
      { active: "carvanha" },
    ],
  },
  phantom: {
    label: "Dragapult ex — Phantom Dive: tap the opponent's Benched Pokémon, −10 a tap, 60 in all; Reset starts over",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: { key: "dragapult-ex-df4886", under: ["dreepy-5be7f7", "drakloak-393d3e"], energy: "RP" } },
      { active: "mega-gardevoir-ex", bench: ["ralts", "kirlia", "munkidori"] },
    ],
  },
  reorder: {
    label: "Iron Valiant — Calculation: put the top 4 cards back in any order (numbered picks); Deduction Kit asks which of two",
    decks: ["gardevoir", "sharpedo"],
    sides: [
      { active: { key: "iron-valiant-a2a231", energy: "PPP" }, hand: ["deduction-kit-3cdd2d"], deck: ["ralts", "kirlia", "munkidori", "ultra-ball", "psychic-energy"] },
      { active: "carvanha" },
    ],
  },
  blender: {
    label: "Delcatty — Energy Blender: \"you may\" in the middle of an attack, then any Energy for each Pokémon",
    decks: ["gardevoir", "sharpedo"],
    sides: [
      { active: { key: "delcatty-0e6642", energy: "PPP" }, bench: [{ key: "ralts", energy: "D" }, "munkidori"] },
      { active: "carvanha" },
    ],
  },
  reveal: {
    label: "Vibrava — discard it from the hand to look at the top card; Quagsire — show Crasher Wake's Passion from the hand for more damage",
    decks: ["sharpedo", "dragonite"],
    sides: [
      { active: { key: "quagsire-cf79ed", energy: "WWW" }, bench: ["carvanha"], hand: ["vibrava-9503df", "crasher-wakes-passion-a31901"], deck: ["ultra-ball", "water-energy", "water-energy"] },
      { active: "mega-dragonite-ex" },
    ],
  },
  munkidori: {
    label: "Munkidori — Adrena-Brain: tap 1 of the opponent's Pokémon, −10 a tap, up to 3",
    decks: ["gardevoir", "dragonite"],
    sides: [
      { active: { key: "munkidori", energy: "D" }, bench: [{ key: "latias-ex", damage: 50 }] },
      { active: "dragonair", bench: ["dratini"] },
    ],
  },
  nightjoker: {
    label: "N's Zoroark ex — Night Joker: the Benched N's Pokémon's attacks, each with its damage (Weakness included)",
    decks: ["sharpedo", "gardevoir"],
    sides: [
      { active: { key: "ns-zoroark-ex-4369a5", under: ["ns-zorua-3ea7fe"], energy: "DD" }, bench: [{ key: "ns-darmanitan-656e77", under: ["ns-darumaka-5b1dcf"] }, "ns-zekrom-0859b6", "ns-joltik-b7df58"] },
      { active: "mega-gardevoir-ex" },
    ],
  },
  dudunsparce: {
    label: "Dudunsparce — Run Away Draw: draw 3, then it shuffles itself away (the spotlight still shows it, and the hand lights up right after)",
    decks: ["dragonite", "sharpedo"],
    sides: [
      { active: { key: "dratini", energy: "L" }, bench: [{ key: "dudunsparce-50cfbd", under: ["dunsparce-db7bdb"] }], hand: ["water-energy", "dratini"] },
      { active: "carvanha" },
    ],
  },
  gear: {
    label: "Tools at the middle left (under a Special Condition), and Energy grouped by type once a Pokémon has more than 5",
    decks: ["dragonite", "gardevoir"],
    sides: [
      {
        active: { key: "mega-kangaskhan-ex", energy: "WWWLLD", tool: "maximum-belt", conditions: ["Poisoned"] },
        bench: [{ key: "dragonair", under: ["dratini"], energy: "WWL", tool: "maximum-belt" }, { key: "dratini", energy: "WWWLLL" }],
        hand: ["water-energy"],
      },
      { active: { key: "carvanha", tool: "punk-helmet" }, bench: [{ key: "carvanha", energy: "DDDDDD" }] },
    ],
  },
  oricorio: {
    label: "Oricorio ex + Mega Charizard X ex (Excited Turbo drag & drop)",
    decks: ["charizard", "sharpedo"],
    sides: [
      { active: "oricorio-ex", bench: ["charmander", { key: "mega-charizard-x-ex", under: ["charmander", "charmeleon"] }], hand: ["fire-energy", "fire-energy", "fire-energy", "water-energy", "ultra-ball"] },
      { active: "carvanha", bench: ["carvanha"] },
    ],
  },
  full: {
    label: "Both Benches full, with Energy and Tools, and a full hand (board fits at 1024×768, 375×667 …)",
    decks: ["dragonite", "gardevoir"],
    sides: [
      {
        active: { key: "mega-kangaskhan-ex", energy: "WWW", tool: "maximum-belt" },
        bench: [{ key: "dratini", energy: "W" }, "dratini", { key: "dragonair", under: ["dratini"], energy: "WL" }, "dratini", { key: "dratini", energy: "L" }],
        hand: ["water-energy", "lightning-energy", "ultra-ball", "rare-candy", "dawn", "hilda", "dratini"],
      },
      {
        active: { key: "mega-gardevoir-ex", under: ["ralts", "kirlia"], energy: "PPP" },
        bench: [{ key: "ralts", energy: "P" }, "ralts", { key: "kirlia", under: ["ralts"], energy: "PP" }, "munkidori", "ralts"],
        hand: ["psychic-energy", "ultra-ball", "dawn"],
      },
    ],
  },
  kangaskhan: {
    label: "Mega Kangaskhan ex (flip until tails) + Run Errand",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: { key: "mega-kangaskhan-ex", energy: "WWW" }, bench: ["dratini"], hand: ["water-energy"] },
      { active: { key: "kirlia", under: ["ralts"] }, bench: ["ralts"] },
    ],
  },
  belt: {
    label: "Mega Kangaskhan ex + Sabuk Maksimum vs ex (damage breakdown in the log)",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: { key: "mega-kangaskhan-ex", energy: "WWW", tool: "maximum-belt" }, bench: ["dratini"] },
      { active: { key: "mega-gardevoir-ex", under: ["ralts", "kirlia"] }, bench: ["ralts"] },
    ],
  },
  ko: {
    label: "Knock Out: Mega Kangaskhan ex vs Kirlia with Energy (KO → Trash → promote)",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: { key: "mega-kangaskhan-ex", energy: "WWW" }, bench: ["dratini"] },
      { active: { key: "kirlia", under: ["ralts"], energy: "PP", damage: 30 }, bench: ["ralts", "ralts"] },
    ],
  },
  lastko: {
    label: "Game-ending Knock Out: the opponent has nothing on the Bench (check nothing is left on screen afterwards)",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: { key: "mega-kangaskhan-ex", energy: "WWW" }, bench: ["dratini"] },
      { active: { key: "kirlia", under: ["ralts"], energy: "PP", tool: "heros-cape", damage: 30 } },
    ],
  },
  lastprize: {
    label: "Knock Out that takes the last Prize card: no pick, the card is shown, then the result",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: { key: "mega-kangaskhan-ex", energy: "WWW" }, bench: ["dratini"], prizes: ["mega-dragonite-ex"] },
      { active: { key: "kirlia", under: ["ralts"], energy: "PP", damage: 30 }, bench: ["ralts"] },
    ],
  },
  status: {
    label: "Special Conditions: an icon per condition, the card pulsing in its colour",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: { key: "mega-kangaskhan-ex", energy: "WWW", conditions: ["Burned", "Poisoned"] }, bench: ["dratini"] },
      { active: { key: "kirlia", under: ["ralts"], energy: "PP", conditions: ["Paralyzed"] }, bench: ["ralts"] },
    ],
  },
  checkup: {
    label: "Pokémon Checkup: end the turn. Poison, then burn and its coin on yours, while the opponent's flips to wake up",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: { key: "mega-kangaskhan-ex", energy: "WWW", conditions: ["Burned", "Poisoned"] }, bench: ["dratini"] },
      { active: { key: "kirlia", under: ["ralts"], energy: "PP", conditions: ["Asleep"] }, bench: ["ralts"] },
    ],
  },
  checkupko: {
    label: "Pokémon Checkup that Knocks Out: your poisoned Pokémon faints after its damage lands; the opponent's is Confused",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: { key: "kirlia", under: ["ralts"], energy: "PP", damage: 90, conditions: ["Poisoned"] }, bench: ["dratini"] },
      { active: { key: "mega-kangaskhan-ex", energy: "WWW", conditions: ["Confused"] }, bench: ["ralts"] },
    ],
  },
  redraw: {
    label: "Lillie's Determination with a 1-card deck: the whole hand goes in, is shuffled and comes back out",
    decks: ["gardevoir", "dragonite"],
    sides: [
      { active: { key: "kirlia", under: ["ralts"] }, bench: ["ralts"], hand: ["lillies-determination", "ultra-ball", "dawn", "rare-candy", "psychic-energy", "ralts"], deck: ["psychic-energy"] },
      { active: "dratini" },
    ],
  },
  eelektrik: {
    label: "Eelektrik — Dynamotor (the board announces the Ability before its effect runs)",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: "dratini", bench: ["eelektrik", "dratini"], discard: ["lightning-energy", "lightning-energy"] },
      { active: "ralts" },
    ],
  },
  watchtower: {
    label: "Team Rocket's Watchtower in hand: play it, then Meowth ex from the hand. A note says why its Ability isn't offered, its panel too",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: "dratini", hand: ["team-rockets-watchtower-fc5155", "meowth-ex"], deck: ["dawn", "water-energy", "hilda", "water-energy"] },
      { active: "ralts", bench: ["meowth-ex"] },
    ],
  },
  lastditch: {
    label: "Meowth ex — Last-Ditch Catch from the hand: saying yes puts the Ability in the spotlight",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: "dratini", hand: ["meowth-ex"], deck: ["dawn", "water-energy", "hilda", "water-energy"] },
      { active: "ralts" },
    ],
  },
  evolve: {
    label: "Evolution as a big moment: Charmander → Charmeleon, Kirlia → Mega Gardevoir ex",
    decks: ["gardevoir", "charizard"],
    sides: [
      { active: { key: "kirlia", under: ["ralts"] }, bench: ["charmander"], hand: ["charmeleon", "mega-gardevoir-ex", "meowth-ex"] },
      { active: "charmander" },
    ],
  },
  upto: {
    label: "Emolga — Minor Errand-Running: up to 2 Basic Energy (slots to fill)",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: { key: "emolga", energy: "L" }, deck: ["lightning-energy", "water-energy", "dratini", "lightning-energy", "water-energy"] },
      { active: "ralts" },
    ],
  },
  nothing: {
    label: "Searches that find nothing: Tatsugiri's Ability and Ultra Ball into a deck of Energy only (both players are told)",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: "tatsugiri", bench: ["dratini"], hand: ["ultra-ball", "water-energy", "water-energy"], deck: Array(10).fill("water-energy") },
      { active: "ralts" },
    ],
  },
  tatsugiri: {
    label: "Tatsugiri — Attract Customers with no Supporter in the top 6 (still shows the 6 cards)",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: "tatsugiri", bench: ["dratini"], deck: ["water-energy", "dratini", "water-energy", "rare-candy", "water-energy", "ultra-ball", "dawn", "hilda"] },
      { active: "ralts" },
    ],
  },
  gardevoir: {
    label: "Mega Gardevoir ex — Overflowing Wishes (each Energy pick shows its Benched Pokémon)",
    decks: ["gardevoir", "dragonite"],
    sides: [
      { active: { key: "mega-gardevoir-ex", under: ["ralts", "kirlia"], energy: "P" }, bench: ["ralts", "munkidori", "kirlia"], deck: ["psychic-energy", "psychic-energy", "psychic-energy", "dawn"] },
      { active: "dratini" },
    ],
  },
  symphonia: {
    label: "Mega Gardevoir ex hits Mega Dragonite ex without a Knock Out (the attack's effect plays once, not again on later updates)",
    decks: ["gardevoir", "dragonite"],
    sides: [
      { active: { key: "mega-gardevoir-ex", under: ["ralts", "kirlia"], energy: "PPP" }, bench: ["ralts"] },
      { active: { key: "mega-dragonite-ex", energy: "WL" }, bench: ["dratini"], hand: ["water-energy", "lightning-energy"] },
    ],
  },
  cape: {
    label: "Hero's Cape: Mega Diancie ex (370 HP) survives Mega Dragonite ex's Ryuno Glide with 70 HP",
    decks: ["dragonite", "gardevoir"],
    sides: [
      { active: { key: "mega-dragonite-ex", under: ["dratini", "dragonair"], energy: "WLL" }, bench: ["dratini"] },
      { active: { key: "mega-diancie-ex", energy: "P", tool: "heros-cape" }, bench: ["ralts"] },
    ],
  },
  charizard: {
    label: "Mega Charizard X ex — Inferno X: drag Fire Energy off any of your Pokémon to discard",
    decks: ["charizard", "gardevoir"],
    sides: [
      { active: { key: "mega-charizard-x-ex", under: ["charmander", "charmeleon"], energy: "RRR" }, bench: [{ key: "charmander", energy: "RR" }, { key: "oricorio-ex", energy: "R" }] },
      { active: { key: "mega-gardevoir-ex", under: ["ralts", "kirlia"] }, bench: ["ralts"] },
    ],
  },
  retreat: {
    label: "Retreat: Charmander (2 Energy) swaps with a Benched Mega Charizard X ex",
    decks: ["charizard", "gardevoir"],
    sides: [
      { active: { key: "charmander", energy: "RR" }, bench: [{ key: "mega-charizard-x-ex", under: ["charmander", "charmeleon"] }, "charmander"] },
      { active: "ralts" },
    ],
  },
  retreatpick: {
    label: "Retreat with a choice: Charmander has Fire, Fire, Water and costs 2 — drag it to the Bench, then pick the Energy",
    decks: ["charizard", "gardevoir"],
    sides: [
      { active: { key: "charmander", energy: "RRW" }, bench: [{ key: "mega-charizard-x-ex", under: ["charmander", "charmeleon"] }, "charmander"] },
      { active: "ralts" },
    ],
  },
  dragonite: {
    label: "Mega Dragonite ex: Sky Transport and Boss's Orders pick on the board; attacks show type effects",
    decks: ["dragonite", "charizard"],
    sides: [
      { active: { key: "mega-dragonite-ex", energy: "WLL" }, bench: [{ key: "dragonair", under: ["dratini"], energy: "W" }, { key: "mega-kangaskhan-ex", tool: "maximum-belt" }], hand: ["bosss-orders"] },
      { active: { key: "charmander", energy: "R" }, bench: [{ key: "charmeleon", under: ["charmander"], energy: "RR" }, { key: "oricorio-ex", tool: "maximum-belt" }] },
    ],
  },
  search: {
    label: "Ultra Ball into a deck full of Pokémon: a long card list (the pick box scrolls, its button stays on screen)",
    decks: ["charizard", "gardevoir"],
    sides: [
      {
        active: "oricorio-ex", hand: ["ultra-ball", "fire-energy", "fire-energy", "water-energy"],
        deck: ["charmander", "charmeleon", "mega-charizard-x-ex", "ralts", "kirlia", "mega-gardevoir-ex", "dratini", "dragonair", "mega-dragonite-ex",
          "carvanha", "mega-sharpedo-ex", "frillish", "jellicent-ex", "tatsugiri", "mega-kangaskhan-ex", "oricorio-ex", "fire-energy", "water-energy"],
      },
      { active: "carvanha" },
    ],
  },
  helmet: {
    label: "Jellicent ex attacks into Punk Helmet: the Helmet lights up, then Jellicent takes a plain hit",
    decks: ["gardevoir", "sharpedo"],
    sides: [
      { active: { key: "jellicent-ex", under: ["frillish"], energy: "PP" } },
      { active: { key: "carvanha", tool: "punk-helmet" }, bench: [{ key: "carvanha" }] },
    ],
  },
  redeal: {
    label: "Lillie's Determination: the whole hand goes into the deck (even cards drawn straight back), shuffle, new hand",
    decks: ["gardevoir", "sharpedo"],
    sides: [
      { active: { key: "kirlia", under: ["ralts"] }, hand: ["lillies-determination", "ralts", "psychic-energy", "ultra-ball", "psychic-energy"], deck: ["fire-energy", "water-energy", "darkness-energy"] },
      { active: "carvanha" },
    ],
  },
  judge: {
    label: "Judge: both hands go into their decks, then each deck is shuffled, then both draw 4 (look from both seats)",
    decks: ["gardevoir", "sharpedo"],
    sides: [
      { active: "ralts", hand: ["judge-8d72aa", "psychic-energy", "ultra-ball", "psychic-energy"] },
      { active: "carvanha", hand: ["darkness-energy", "ultra-ball", "darkness-energy", "carvanha", "darkness-energy"] },
    ],
  },
  redcard: {
    label: "Special Red Card: their whole hand goes under the deck, then 3 cards come out (their count follows the cards)",
    decks: ["gardevoir", "sharpedo"],
    sides: [
      { active: "ralts", hand: ["special-red-card", "psychic-energy"] },
      { active: "carvanha", hand: ["darkness-energy", "ultra-ball", "darkness-energy", "carvanha", "darkness-energy"], prizes: ["carvanha", "carvanha", "carvanha"] },
    ],
  },
  fossils: {
    label: "Antique Fossils: play one from the hand onto the Bench, read and discard one in play, search 2 with Fossil Quarry",
    decks: ["charizard", "gardevoir"],
    sides: [
      { active: { key: "antique-skull-fossil-8dfa2a", energy: "W" }, bench: [{ key: "palafin-d69261", under: ["finizen-e959d5"], energy: "WW" }, "antique-cover-fossil-8dfa2a"],
        hand: ["antique-jaw-fossil-8dfa2a", "fossil-quarry-a9c0de", "tirtouga-a96b4c"], deck: ["palafin-ex-935c1a", "antique-jaw-fossil-8dfa2a", "antique-skull-fossil-8dfa2a", "water-energy", "water-energy"] },
      { active: { key: "antique-jaw-fossil-8dfa2a", damage: 20 }, bench: ["ralts"] },
    ],
  },
  prizes: {
    label: "Prize card effects: Cresselia turns one up for 80 more, Bother-Bot swaps one, Blipbug looks at one; Tyme's HP guess",
    decks: ["charizard", "gardevoir"],
    sides: [
      { active: { key: "cresselia-e95126", energy: "PPP" }, bench: [{ key: "team-rockets-blipbug-95c601", energy: "W" }], hand: ["team-rockets-bother-bot-23df13", "tyme-7cff0e", "charmander"] },
      { active: "mega-dragonite-ex", bench: ["ralts"], hand: ["ultra-ball", "ralts"] },
    ],
  },
  twotools: {
    label: "Rotom ex: a second Tool on a Rotom; Palafin turns into Palafin ex when it moves to the Bench",
    decks: ["charizard", "gardevoir"],
    sides: [
      { active: { key: "palafin-d69261", under: ["finizen-e959d5"], energy: "WW", damage: 40 }, bench: [{ key: "heat-rotom-f3a7e1", tool: "adversity-policy-3b4247" }, "rotom-ex-fe9e61"],
        hand: ["backtrack-badge-14f20a"], deck: ["palafin-ex-935c1a", "water-energy", "water-energy"] },
      { active: "mega-dragonite-ex" },
    ],
  },
  meganium: {
    label: "Meganium — Wild Growth: each Grass Energy counts as 2 (a + on it), also grouped; its attack scatters leaves and flowers",
    decks: ["charizard", "gardevoir"],
    sides: [
      { active: { key: "meganium-403be4", under: ["chikorita-2f102a"], energy: "GGW" }, bench: [{ key: "chikorita-2f102a", energy: "GGGGWW" }, { key: "charmander", energy: "R" }], hand: ["grass-energy"] },
      { active: "mega-dragonite-ex" },
    ],
  },
  noeffect: {
    label: "Crustle — takes no damage from Pokémon ex: the attack still plays, with a 0",
    decks: ["charizard", "gardevoir"],
    sides: [
      { active: { key: "archaludon-ex-af9b82", energy: "MMM" }, bench: ["charmander"] },
      { active: "crustle-b4678b", bench: ["ralts"] },
    ],
  },
  metal: {
    label: "Archaludon ex — a Metal attack: two sword strokes and the ring of steel",
    decks: ["charizard", "gardevoir"],
    sides: [{ active: { key: "archaludon-ex-af9b82", energy: "MMM" } }, { active: "mega-dragonite-ex" }],
  },
  pair: {
    label: "Legendary Pyroduct — a Stadium of two cards: both halves from the hand at once; half a Summit alone can't be played",
    decks: ["charizard", "gardevoir"],
    sides: [
      { active: "charmander", hand: ["legendary-pyroduct-c69ca2", "legendary-pyroduct-c69ca2-r", "legendary-summit-3bf301"] },
      { active: "ralts", hand: ["legendary-summit-3bf301", "legendary-summit-3bf301-r"] },
    ],
  },
  mulligan: {
    label: "Game start: player 1's opening hand has no Basic Pokémon (player 2 gets bonus draws)",
    decks: ["charizard", "sharpedo"],
    sides: [{ active: "charmander" }, { active: "carvanha" }],
    mulligan: true,
  },
};

let serial = 0;
function mk(s: GameState, owner: PlayerId, key: string): string {
  const uid = `d${owner}-${serial++}`;
  s.cards[uid] = { uid, key, owner };
  return uid;
}
function mon(s: GameState, owner: PlayerId, spec: MonSpec): InPlay {
  const o = typeof spec === "string" ? { key: spec } : spec;
  const stack = [...(o.under ?? []), o.key].map((k) => mk(s, owner, k));
  const m = newInPlay(s, stack[0]);
  m.stack = stack;
  m.enteredTurn = 0;
  m.energy = [...(o.energy ?? "")].map((ch) => mk(s, owner, E[ch]));
  m.damage = o.damage ?? 0;
  if (o.tool) m.tool = mk(s, owner, o.tool);
  m.conditions = o.conditions ?? [];
  return m;
}
function act(s: GameState, p: PlayerId, a: Action): GameState {
  const r = applyAction(s, p, a);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Player 0's turn 3 with exactly these zones. */
export function buildScenario(name: string, seed: number): GameState {
  const sc = SCENARIOS[name] ?? SCENARIOS.oricorio;
  let { state: s } = createGame({ decks: sc.decks, seed });
  if (sc.mulligan) {
    // Stack player 1's deck so the first 7 cards drawn hold no Basic Pokémon.
    for (const pl of [s.players[0]]) {
      const basics = pl.deck.filter((u) => isBasicPokemon(cardOf(s, u)));
      pl.deck = [...pl.deck.filter((u) => !basics.includes(u)), ...basics];
    }
    return s;
  }
  s = act(s, s.pending[0].player, { type: "resolvePrompt", promptId: s.pending[0].id, choice: { kind: "chooseFirst", goFirst: s.pending[0].player === 0 } });
  if (sc.setup) {
    for (const p of [0, 1] as PlayerId[]) s.players[p].hand = sc.sides[p].hand!.map((k) => mk(s, p, k));
    return s;
  }
  for (const p of [0, 1] as PlayerId[]) {
    const basic = s.players[p].hand.find((u) => isBasicPokemon(cardOf(s, u)))!;
    s = act(s, p, { type: "setup", active: basic, bench: [] });
  }
  while (s.pending.length) s = act(s, s.pending[0].player, { type: "resolvePrompt", promptId: s.pending[0].id, choice: { kind: "mulliganDraw", count: 0 } });
  s.turn = 3;
  s.current = 0;
  s.flags = newFlags();
  s.effects = [];
  sc.sides.forEach((side, i) => {
    const p = i as PlayerId;
    const pl = s.players[p];
    pl.active = mon(s, p, side.active);
    pl.bench = (side.bench ?? []).map((b) => mon(s, p, b));
    pl.hand = (side.hand ?? []).map((k) => mk(s, p, k));
    pl.discard = (side.discard ?? []).map((k) => mk(s, p, k));
    pl.deck = (side.deck ?? Array(20).fill("water-energy")).map((k) => mk(s, p, k));
    pl.prizes = (side.prizes ?? Array(6).fill("water-energy")).map((k) => mk(s, p, k));
    pl.prizeHoles = Array.from({ length: 6 - pl.prizes.length }, (_, k) => pl.prizes.length + k);
  });
  return s;
}
