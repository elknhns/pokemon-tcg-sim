import { describe, expect, it } from "vitest";
import type { CardData, EnergyType, PokemonData } from "@/data/card-data";
import { enPokemonName, idMatcher, withIdText, type IdCard } from "./id-match";
import type { PoolRecord } from "./pool";

const mon = (fid: string, nameEn: string, hp: number, attacks: [EnergyType[], string][], status: PoolRecord["status"] = "verified"): PoolRecord => ({
  id: fid, fid, status, verdict: "full",
  data: {
    key: fid, tcgdexId: fid, nameEn, nameId: nameEn, category: "Pokemon", hp, types: ["Psychic"], stage: "Basic", mega: false,
    abilities: [], attacks: attacks.map(([cost, damage], i) => ({ name: `A${i}`, cost, damage, effect: "text" })),
    weaknesses: [], resistances: [], retreat: 1,
  },
}) as PoolRecord;
const trainer = (fid: string, nameEn: string, trainerType: "Item" | "Supporter"): PoolRecord => ({
  id: fid, fid, status: "verified", verdict: "full",
  data: { key: fid, tcgdexId: fid, nameEn, nameId: nameEn, category: "Trainer", trainerType, aceSpec: false, effect: "e" },
}) as PoolRecord;
const idMon = (name: string, hp: number, attacks: [EnergyType[], string][]): IdCard => ({
  id: 1, product: "SV9s", name, kind: "basic", hp, types: ["Psychic"],
  skills: attacks.map(([cost, damage], i) => ({ name: `Serangan ${i}`, ability: false, cost, damage, effect: `efek ${i}` })),
  weakness: [], resistance: [], retreat: 1, mark: "I", collector: "001/139", image: "",
});
const idTrainer = (name: string, kind: string): IdCard => ({
  id: 2, product: "SV9s", name, kind, types: [], skills: [{ name: "", ability: false, cost: [], damage: "", effect: "Ambil 1 kartu." }],
  weakness: [], resistance: [], mark: "I", collector: "120/139", image: "",
});

describe("Indonesian printings → pool cards", () => {
  const pool = [
    mon("xatu-1", "Xatu", 90, [[["Psychic"], "40"]]),
    mon("brambleghast-1", "Brambleghast", 90, [[["Psychic"], "40"]]),
    mon("gible-1", "Gible", 70, [[["Colorless"], "10"]]),
    mon("cynthias-gible-1", "Cynthia's Gible", 70, [[["Colorless"], "10"]]),
    { ...mon("ogerpon-a", "Teal Mask Ogerpon ex", 210, [[["Grass"], "30"]], "unsupported"), verdict: "unsupported" } as PoolRecord,
    { ...mon("ogerpon-b", "Teal Mask Ogerpon ex", 210, [[["Grass"], "30"]], "reviewed"), script: {} } as PoolRecord,
    mon("ionos-wattrel-1", "Iono's Wattrel", 60, [[["Lightning"], "20"]]),
    trainer("ultra-ball-1", "Ultra Ball", "Item"),
    trainer("bosss-orders-1", "Boss's Orders", "Supporter"),
  ];
  const match = idMatcher(pool, { "Bola Ultra": "Ultra Ball", "Perintah Bos (Ghetsis)": "Boss's Orders" });

  it("owner tags read as English owners", () => {
    expect(enPokemonName("Cramorant <Hop>")).toBe("Hop's Cramorant");
    expect(enPokemonName("Bellibolt <Mistika> ex")).toBe("Iono's Bellibolt ex");
  });

  it("matches a Pokémon by mechanics and name", () => {
    expect(match(idMon("Xatu", 90, [[["Psychic"], "40"]])).fid).toBe("xatu-1");
    expect(match(idMon("Wattrel <Mistika>", 60, [[["Lightning"], "20"]])).fid).toBe("ionos-wattrel-1");
  });

  it("same mechanics under an unrelated name is not a match", () => {
    const m = match(idMon("Natu Besar", 90, [[["Psychic"], "40"]]));
    expect(m.fid).toBeUndefined();
  });

  it("an owner is part of the card: plain Gible is not Cynthia's Gible", () => {
    expect(match(idMon("Gible", 70, [[["Colorless"], "10"]])).fid).toBe("gible-1");
  });

  it("a translated form name still matches its species; reprints with new wording pick the usable fid", () => {
    expect(match(idMon("Ogerpon Topeng Teal ex", 210, [[["Grass"], "30"]])).fid).toBe("ogerpon-b");
  });

  it("Trainers go through the dictionary, and the Trainer type must agree", () => {
    expect(match(idTrainer("Bola Ultra", "Item")).fid).toBe("ultra-ball-1");
    expect(match(idTrainer("Perintah Bos (Ghetsis)", "Supporter")).fid).toBe("bosss-orders-1");
    expect(match(idTrainer("Perintah Bos (Ghetsis)", "Item")).fid).toBeUndefined();
    expect(match(idTrainer("Kartu Baru", "Item")).why).toMatch(/names\.json/);
  });

  it("carries the Indonesian name and text onto the pool card", () => {
    const d = withIdText(pool[0].data, idMon("Xatu", 90, [[["Psychic"], "40"]])) as PokemonData;
    expect(d.nameId).toBe("Xatu");
    expect(d.attacks[0]).toMatchObject({ name: "A0", nameId: "Serangan 0", effectId: "efek 0", damage: "40" });
    const t = withIdText(pool[7].data as CardData, idTrainer("Bola Ultra", "Item"));
    expect(t).toMatchObject({ nameEn: "Ultra Ball", nameId: "Bola Ultra", effectId: "Ambil 1 kartu." });
  });

  it("takes Weakness, Resistance and Retreat from the Indonesian card (the English source can leave them out)", () => {
    // N's Zorua (svp-189): no Weakness in the English data; the Indonesian card prints Grass ×2.
    const printed = { ...idMon("Xatu", 90, [[["Psychic"], "40"]]), weakness: [{ type: "Grass" as const, value: "×2" }], resistance: [{ type: "Fighting" as const, value: "-30" }], retreat: 2 };
    const d = withIdText(pool[0].data, printed) as PokemonData;
    expect(d.weaknesses).toEqual([{ type: "Grass", value: "×2" }]);
    expect(d.resistances).toEqual([{ type: "Fighting", value: "-30" }]);
    expect(d.retreat).toBe(2);
  });
});

describe("same name and numbers, different cards", () => {
  // Pikachu's Thunder Shock and Spark: both LC, 20. Another Pokémon's printing teaches that
  // "Thunder Shock" is "Sengatan Listrik"; the Indonesian Pikachu with that attack is the Thunder Shock one.
  const named = (r: PoolRecord, name: string, effect: string) => {
    const d = r.data as PokemonData;
    return { ...r, data: { ...d, attacks: d.attacks.map((a) => ({ ...a, name, effect })) } } as PoolRecord;
  };
  const pool = [
    named(mon("pikachu-spark", "Pikachu", 70, [[["Lightning", "Colorless"], "20"]]), "Spark", "This attack also does 20 damage to 1 of your opponent's Benched Pokémon."),
    named(mon("pikachu-shock", "Pikachu", 70, [[["Lightning", "Colorless"], "20"]]), "Thunder Shock", "Flip a coin. If heads, your opponent's Active Pokémon is now Paralyzed."),
    named(mon("wattrel-shock", "Wattrel", 60, [[["Lightning"], "10"]]), "Thunder Shock", "Flip a coin. If heads, your opponent's Active Pokémon is now Paralyzed."),
  ];
  const printed = (name: string, hp: number, attack: string, cost: EnergyType[], damage: string): IdCard => ({
    ...idMon(name, hp, [[cost, damage]]), skills: [{ name: attack, ability: false, cost, damage, effect: "Lempar koin 1 kali." }],
  });
  const pika = printed("Pikachu", 70, "Sengatan Listrik", ["Lightning", "Colorless"], "20");
  const wattrel = printed("Wattrel", 60, "Sengatan Listrik", ["Lightning"], "10");

  it("is ambiguous without other printings to learn from", () => {
    expect(idMatcher(pool, {})(pika)).toMatchObject({ why: expect.stringMatching(/ambiguous/) });
  });

  it("learns attack names from unambiguous printings and picks the matching card", () => {
    expect(idMatcher(pool, {}, [pika, wattrel])(pika)).toEqual({ fid: "pikachu-shock" });
  });
});

describe("cards not out in English yet", () => {
  const stand = { ...mon("asia-card", "Single Strike Urshifu", 150, [[["Fighting"], "120+"]]), id: "asia-m7-044" } as PoolRecord;
  const printed = idMon("Urshifu <Serangan Tunggal>", 150, [[["Fighting"], "120+"]]);

  it("a form in <brackets> is not an owner", () => {
    expect(enPokemonName("Urshifu <Serangan Tunggal>")).toBe("Single Strike Urshifu");
    expect(enPokemonName("Urshifu <Serangan Beruntun>")).toBe("Rapid Strike Urshifu");
  });

  it("match the stand-in, until the official card is there", () => {
    expect(idMatcher([stand], {})(printed).fid).toBe("asia-card");
    const real = mon("real-card", "Single Strike Urshifu", 150, [[["Fighting"], "120+"]]);
    expect(idMatcher([stand, real], {})(printed).fid).toBe("real-card");
  });

  it("an empty row among the attacks is ignored", () => {
    const row = { name: "", ability: false, cost: [], damage: "", effect: " " };
    expect(idMatcher([stand], {})({ ...printed, skills: [...printed.skills, row] }).fid).toBe("asia-card");
  });
});
