import { describe, expect, it } from "vitest";
import { applyAction, createGame, DECK_IDS, legalActions, viewFor, type GameState, type PlayerId } from "@/engine";
import { attack, board } from "@/engine/effects/testkit";
import { invariants, mulberry, playRandomGame } from "@/engine/simulate";
import { actorOf, Bot, imagine, LEVELS } from "./bot";

/** One game against a player who develops and attacks at random; returns whether the bot won. */
function play(seed: number, me: PlayerId, tries: number): boolean {
  let s: GameState = createGame({ decks: [DECK_IDS[seed % 4], DECK_IDS[(seed + 1) % 4]], seed }).state;
  const bot = new Bot(me, seed, { tries });
  const rnd = mulberry(seed);
  const any = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  for (let i = 0; s.phase !== "finished"; i++) {
    expect(i).toBeLessThan(2000);
    const who = actorOf(s);
    const legal = legalActions(s, who).filter((a) => a.type !== "concede");
    const attacks = legal.filter((a) => a.type === "attack");
    const develop = legal.filter((a) => !["attack", "endTurn", "retreat"].includes(a.type));
    const a = who === me ? bot.choose(s) : develop.length && rnd() < 0.8 ? any(develop) : any(attacks.length ? attacks : legal);
    const r = applyAction(s, who, a);
    if (!r.ok) throw new Error(`${JSON.stringify(a)}: ${r.error}`);
    s = r.state;
    expect(invariants(s)).toEqual([]);
  }
  return s.winner === me;
}

describe("the computer opponent", () => {
  it("only plays legal moves, finishes its games and beats random play", () => {
    const won = [0, 1, 2, 3, 4, 5].filter((i) => play(40 + i, (i % 2) as PlayerId, 20)).length;
    expect(won).toBeGreaterThanOrEqual(4);
  }, 60_000);

  it("takes the Knock Out that wins the game", () => {
    // 20 damage is just enough: the last Prize card.
    const s = board({ active: { key: "charmander", energy: "R" }, bench: ["ralts"], prizes: 1 }, { active: { key: "ralts", damage: 60 }, bench: ["ralts"] });
    const a = new Bot(s.current, 1, { tries: 60 }).choose(s);
    expect(a.type).toBe("attack");
    expect(attack(s, 0).phase === "finished" || attack(s, 0).pending[0].kind === "takePrize").toBe(true);
  });

  it("attaches an Energy it has in hand before it attacks", () => {
    const s = board({ active: { key: "charmander", energy: "R" }, bench: ["mega-charizard-x-ex"], hand: ["fire-energy"] }, { active: { key: "ralts" }, bench: ["ralts"] });
    for (const seed of [1, 2, 3]) expect(new Bot(s.current, seed, LEVELS.medium).choose(s).type).toBe("attachEnergy");
  });

  it("thinks with cards it can't see dealt again, and nothing it can see changed", () => {
    const { state: s } = playRandomGame({ decks: ["charizard", "sharpedo"], seed: 11, maxActions: 40 });
    expect(s.pending).toEqual([]);
    const me = s.current, foe = (1 - me) as PlayerId;
    const dreams = Array.from({ length: 8 }, (_, i) => imagine(s, me, mulberry(i)));
    for (const d of dreams) {
      expect(invariants(d)).toEqual([]);
      // What the player sees is the same…
      const seen = (x: GameState) => { const v = viewFor(x, me); return { hand: v.players[me].hand, mine: v.players[me].active, theirs: v.players[foe].active, trash: v.players[foe].discard, count: v.players[foe].handCount }; };
      expect(seen(d)).toEqual(seen(s));
    }
    // …and the opponent's hand is a guess, not the real one.
    expect(dreams.some((d) => d.players[foe].hand.join() !== s.players[foe].hand.join())).toBe(true);
  });
});
