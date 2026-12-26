import { describe, expect, it } from "vitest";
import { DECK_IDS, legalActions, type Action, type PlayerId } from "@/engine";
import { randomDeck } from "@/engine/platform/cardpack";
import { mulberry } from "@/engine/simulate";
import { CHAT_MAX, type ServerMsg } from "./protocol";
import { finishedMatch, CHAT_GAP_MS, CLOCK_MS, FORFEIT_MS, handleMessage, PACK, LOBBY_SEAT_TTL_MS, newRoom, nextAlarm, onAlarm, seatDisconnected, setWatchers, type Member, type Outgoing, type RoomEnv, type RoomState } from "./room";

let t = 1_000;
let tok = 0;
const env = (): RoomEnv => ({ now: t, newToken: () => `tok${tok++}`, newSeed: () => 42 });

/** What each socket received. "sender" messages go to the socket that sent. */
function deliver(out: Outgoing[], sender: Member | "x", inbox: Record<string, ServerMsg[]>) {
  for (const o of out) {
    const k = String(o.to === "sender" ? sender : o.to);
    (inbox[k] ??= []).push(o.msg);
  }
}
const last = <T extends ServerMsg["t"]>(msgs: ServerMsg[] | undefined, type: T) =>
  [...(msgs ?? [])].reverse().find((m) => m.t === type) as Extract<ServerMsg, { t: T }> | undefined;

function twoPlayers(): { r: RoomState; inbox: Record<string, ServerMsg[]>; tokens: string[] } {
  const r = newRoom("ABCDEF", t);
  const inbox: Record<string, ServerMsg[]> = {};
  const tokens: string[] = [];
  for (const name of ["Ana", "Budi"]) {
    const res = handleMessage(r, null, { t: "hello", name }, env());
    deliver(res.out, res.seat!, inbox);
    tokens.push(last(inbox[String(res.seat)], "welcome")!.token);
  }
  return { r, inbox, tokens };
}

function startGame() {
  const g = twoPlayers();
  const send = (seat: PlayerId, msg: unknown) => {
    const res = handleMessage(g.r, seat, msg, env());
    deliver(res.out, seat, g.inbox);
    return res;
  };
  send(0, { t: "pickDeck", deck: "charizard" });
  send(1, { t: "pickDeck", deck: "sharpedo" });
  send(0, { t: "ready", ready: true });
  send(1, { t: "ready", ready: true });
  return { ...g, send };
}

describe("lobby", () => {
  it("seats two players, a third watches", () => {
    const { r, inbox } = twoPlayers();
    expect(r.seats.map((s) => s?.name)).toEqual(["Ana", "Budi"]);
    expect(last(inbox["0"], "welcome")!.seat).toBe(0);
    const third = handleMessage(r, null, { t: "hello", name: "Cici" }, env());
    expect(third.seat).toBe("watch");
    expect(third.out[0].msg).toMatchObject({ t: "spectate" });
    expect(r.seats.map((s) => s?.name)).toEqual(["Ana", "Budi"]);
  });

  it("keeps the opponent's deck secret until the game starts", () => {
    const { r, inbox } = twoPlayers();
    deliver(handleMessage(r, 0, { t: "pickDeck", deck: "gardevoir" }, env()).out, 0, inbox);
    expect(last(inbox["0"], "room")!.room.seats[0]!.deck).toBe("gardevoir");
    expect(last(inbox["1"], "room")!.room.seats[0]).toMatchObject({ deck: null, hasDeck: true });
  });

  it("can't ready without a deck, or change deck while ready", () => {
    const { r } = twoPlayers();
    expect(handleMessage(r, 0, { t: "ready", ready: true }, env()).out[0].msg).toMatchObject({ t: "error" });
    handleMessage(r, 0, { t: "pickDeck", deck: "charizard" }, env());
    handleMessage(r, 0, { t: "ready", ready: true }, env());
    expect(handleMessage(r, 0, { t: "pickDeck", deck: "sharpedo" }, env()).out[0].msg).toMatchObject({ t: "error" });
  });

  it("lets a newcomer take a lobby seat abandoned for a while", () => {
    const { r } = twoPlayers();
    seatDisconnected(r, 1, t);
    t += LOBBY_SEAT_TTL_MS - 1;
    expect(handleMessage(r, null, { t: "hello", name: "Cici" }, env()).seat).toBe("watch");
    t += 1;
    const res = handleMessage(r, null, { t: "hello", name: "Cici" }, env());
    expect(res.seat).toBe(1);
    expect(r.seats[1]!.name).toBe("Cici");
  });

  it("rejects messages before hello and garbage", () => {
    const r = newRoom("X", t);
    expect(handleMessage(r, null, { t: "ready", ready: true }, env()).out[0].msg).toMatchObject({ t: "error" });
    expect(handleMessage(r, null, "nope", env()).out[0].msg).toMatchObject({ t: "error" });
  });
});

describe("game", () => {
  it("starts when both are ready and sends each player only their own view", () => {
    const { r, inbox } = startGame();
    expect(r.phase).toBe("playing");
    const g0 = last(inbox["0"], "game")!;
    const g1 = last(inbox["1"], "game")!;
    expect(g0.view.you).toBe(0);
    expect(g1.view.you).toBe(1);
    expect(JSON.stringify(inbox)).not.toContain('"rng"'); // GameState never leaves the room
    // Both boards must be set up before either player learns what the other is playing.
    expect(last(inbox["1"], "room")!.room.seats[0]!.deck).toBeNull();
    expect(last(inbox["0"], "room")!.room.seats[0]!.deck).toBe("charizard");
  });

  it("applies a legal action, echoes seq to the actor, and reports errors with seq", () => {
    const { r, inbox, send } = startGame();
    const pr = r.game!.pending[0];
    const legal = last(inbox[String(pr.player)], "game")!.legal.find((a) => a.type === "resolvePrompt")!;
    send(pr.player, { t: "action", seq: 7, action: legal });
    expect(last(inbox[String(pr.player)], "game")!.seq).toBe(7);
    const other = (1 - pr.player) as PlayerId;
    send(other, { t: "action", seq: 8, action: { type: "endTurn" } });
    expect(last(inbox[String(other)], "error")).toMatchObject({ seq: 8 });
  });

  it("survives malformed actions without changing state", () => {
    const { r, send, inbox } = startGame();
    const before = JSON.stringify(r.game);
    send(0, { t: "action", seq: 1, action: { type: "resolvePrompt", promptId: 1, choice: null } });
    send(0, { t: "action", seq: 2, action: { type: "attack" } });
    send(0, { t: "action", seq: 3, action: null });
    expect(JSON.stringify(r.game)).toBe(before);
    expect(inbox["0"].filter((m) => m.t === "error")).toHaveLength(3);
  });

  it("reconnect with the token returns the same seat and a full snapshot", () => {
    const { r, tokens, send } = startGame();
    const cf = r.game!.pending[0];
    send(cf.player, { t: "action", seq: 1, action: { type: "resolvePrompt", promptId: cf.id, choice: { kind: "chooseFirst", goFirst: true } } });
    seatDisconnected(r, 1, t);
    const inbox: Record<string, ServerMsg[]> = {};
    const res = handleMessage(r, null, { t: "hello", name: "?", token: tokens[1] }, env());
    deliver(res.out, res.seat!, inbox);
    expect(res.seat).toBe(1);
    expect(r.seats[1]!.disconnectedAt).toBeNull();
    const g = last(inbox["1"], "game")!;
    expect(g.version).toBe(r.game!.version);
    expect(g.events).toEqual([]);
    // The log comes back: the game's events so far, redacted for this seat (no opponent draws).
    expect(g.history!.length).toBe(r.history!.length);
    expect(g.history!.some((h) => h.e.t === "firstPlayer")).toBe(true);
    const oppDraws = g.history!.flatMap((h) => (h.e.t === "draw" && h.e.player === 0 ? h.e.cards : []));
    expect(oppDraws.length).toBeGreaterThan(0);
    expect(oppDraws.every((c) => c === "?")).toBe(true);
  });

  it("keeps a bounded event history and clears it on rematch", () => {
    const { r, send } = startGame();
    send(0, { t: "action", seq: 1, action: { type: "concede" } });
    expect(r.history!.at(-1)!.v).toBe(r.game!.version);
    expect(r.history!.length).toBeLessThanOrEqual(200);
    send(0, { t: "rematch" });
    send(1, { t: "rematch" });
    expect(r.phase).toBe("lobby");
    expect(r.history).toEqual([]);
  });

  it("a player away longer than the forfeit window loses; a quick return doesn't", () => {
    const { r } = startGame();
    seatDisconnected(r, 1, t);
    expect(nextAlarm(r)).toBe(t + FORFEIT_MS);
    expect(onAlarm(r, t + FORFEIT_MS - 1, true).dirty).toBe(false);
    const res = onAlarm(r, t + FORFEIT_MS, true);
    expect(res.dirty).toBe(true);
    expect(r.phase).toBe("finished");
    expect(r.game!.winner).toBe(0);
    expect(r.game!.winReason).toBe("concede");
  });

  it("idle empty rooms expire", () => {
    const r = newRoom("X", t);
    expect(onAlarm(r, nextAlarm(r)!, false).expired).toBe(true);
    expect(onAlarm(r, nextAlarm(r)!, true).expired).toBe(false);
  });

  it("rematch after a finished game returns to the lobby with the same decks", () => {
    const { r, send } = startGame();
    send(0, { t: "action", seq: 1, action: { type: "concede" } });
    expect(r.phase).toBe("finished");
    send(0, { t: "rematch" });
    expect(r.phase).toBe("finished");
    send(1, { t: "rematch" });
    expect(r.phase).toBe("lobby");
    expect(r.seats.map((s) => [s!.deck, s!.ready])).toEqual([["charizard", false], ["sharpedo", false]]);
  });

  it("a whole game can be played using only what the clients receive", () => {
    const { r, inbox, send } = startGame();
    let rnd = 7;
    const random = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 6000 && r.phase === "playing"; i++) {
      // Whoever has a non-concede legal action in their latest game message acts.
      const seat = ([0, 1] as PlayerId[]).find((p) => (last(inbox[String(p)], "game")?.legal ?? []).some((a) => a.type !== "concede"));
      if (seat === undefined) throw new Error("nobody can act");
      const legal = last(inbox[String(seat)], "game")!.legal.filter((a) => a.type !== "concede");
      const attack = legal.filter((a) => a.type === "attack");
      const pick: Action = attack.length && random() < 0.7 ? attack[0] : legal[Math.floor(random() * legal.length)];
      const res = send(seat, { t: "action", seq: i, action: pick });
      expect(res.out.some((o) => o.msg.t === "error")).toBe(false);
    }
    expect(r.phase).toBe("finished");
  });
});

describe("spectator", () => {
  function watching() {
    const g = startGame();
    const res = handleMessage(g.r, null, { t: "hello", name: "Cici" }, env());
    deliver(res.out, "watch", g.inbox);
    return g;
  }

  it("sees the board but neither hand, and can't act", () => {
    const { r, inbox, send } = watching();
    const cf = r.game!.pending[0];
    send(cf.player, { t: "action", seq: 1, action: { type: "resolvePrompt", promptId: cf.id, choice: { kind: "chooseFirst", goFirst: true } } });
    const g = last(inbox.watch, "game")!;
    expect(g.view.spectator).toBe(true);
    expect(g.view.players.map((p) => p.hand)).toEqual([null, null]);
    expect(g.view.players.every((p) => p.handCount > 0)).toBe(true);
    expect(g.legal).toEqual([]);
    const draws = g.events.flatMap((e) => (e.t === "draw" ? e.cards : []));
    expect(draws.length).toBeGreaterThan(0);
    expect(draws.every((c) => c === "?")).toBe(true);
    expect(last(inbox.watch, "room")!.room.you).toBeNull();
    const before = JSON.stringify(r.game);
    expect(handleMessage(r, "watch", { t: "action", seq: 1, action: { type: "concede" } }, env()).out[0].msg).toMatchObject({ t: "error" });
    expect(JSON.stringify(r.game)).toBe(before);
  });

  it("players see how many are watching", () => {
    const { r, inbox } = watching();
    deliver(setWatchers(r, 2), "x", inbox);
    expect(last(inbox["0"], "room")!.room.watchers).toBe(2);
    expect(last(inbox.watch, "room")!.room.watchers).toBe(2);
    expect(setWatchers(r, 2)).toEqual([]);
  });

  it("reads the chat but can't write", () => {
    const { r, inbox, send } = watching();
    t += CHAT_GAP_MS;
    send(0, { t: "chat", text: "halo" });
    expect(last(inbox.watch, "chat")!.lines[0]).toMatchObject({ from: 0, text: "halo" });
    expect(handleMessage(r, "watch", { t: "chat", text: "spam" }, env()).out[0].msg).toMatchObject({ t: "error" });
    expect(r.chat!.map((l) => l.text)).toEqual(["halo"]);
  });
});

describe("chess clock", () => {
  it("runs only the clock of whoever the game waits on", () => {
    const { r, inbox, send } = startGame();
    const cf = r.game!.pending[0];
    expect(r.clock).toMatchObject({ left: [CLOCK_MS, CLOCK_MS], who: cf.player });
    t += 10_000;
    send(cf.player, { t: "action", seq: 1, action: { type: "resolvePrompt", promptId: cf.id, choice: { kind: "chooseFirst", goFirst: true } } });
    expect(r.clock!.left[cf.player]).toBe(CLOCK_MS - 10_000);
    expect(r.clock!.left[1 - cf.player]).toBe(CLOCK_MS);
    expect(last(inbox["0"], "room")!.room.clock!.left[cf.player]).toBe(CLOCK_MS - 10_000);
  });

  it("running out loses on time; a client can't concede \"on time\"", () => {
    const { r, send } = startGame();
    send(0, { t: "action", seq: 1, action: { type: "concede", timeout: true } });
    expect(r.game!.winReason).toBe("concede");

    const g = startGame();
    const who = g.r.clock!.who!;
    expect(nextAlarm(g.r)).toBe(t + CLOCK_MS);
    expect(onAlarm(g.r, t + CLOCK_MS - 1, true).dirty).toBe(false);
    const res = onAlarm(g.r, t + CLOCK_MS, true);
    expect(res.dirty).toBe(true);
    expect(g.r.phase).toBe("finished");
    expect(g.r.game!.winner).toBe(1 - who);
    expect(g.r.game!.winReason).toBe("timeout");
    expect(g.r.clock!.who).toBeNull();
  });
});

describe("chat", () => {
  it("sends a line to both seats, cleaned up, and drops a second one sent too fast", () => {
    const { r, inbox, send } = startGame();
    send(0, { t: "chat", text: "  halo\n\u0007 semua  " });
    for (const p of ["0", "1"]) expect(last(inbox[p], "chat")!.lines).toEqual([{ id: 1, from: 0, at: t, text: "halo semua" }]);
    send(0, { t: "chat", emote: "gg" });
    expect(r.chat).toHaveLength(1); // same instant: dropped
    t += CHAT_GAP_MS;
    send(0, { t: "chat", emote: "gg", text: "ignored" });
    expect(r.chat!.at(-1)).toMatchObject({ id: 2, emote: "gg" });
    expect(r.chat!.at(-1)!.text).toBeUndefined();
  });

  it("refuses empty lines and unknown emotes, and cuts long text by character", () => {
    const { r, inbox, send } = startGame();
    send(1, { t: "chat", text: "   " });
    send(1, { t: "chat", emote: "nope" });
    expect(inbox["1"].filter((m) => m.t === "error")).toHaveLength(2);
    send(1, { t: "chat", text: "😀".repeat(CHAT_MAX + 5) });
    expect([...r.chat![0].text!]).toHaveLength(CHAT_MAX);
  });

  it("gives a reconnecting seat the recent chat", () => {
    const { r, tokens, send } = startGame();
    t += CHAT_GAP_MS;
    send(1, { t: "chat", emote: "hi" });
    const inbox: Record<string, ServerMsg[]> = {};
    const res = handleMessage(r, null, { t: "hello", name: "?", token: tokens[0] }, env());
    deliver(res.out, res.seat!, inbox);
    expect(last(inbox["0"], "chat")).toMatchObject({ reset: true, lines: [{ from: 1, emote: "hi" }] });
  });
});

describe("random deck", () => {
  it("keeps the pick a secret from both players and draws the deck when the game starts", () => {
    const { r, inbox, send } = (() => {
      const g = twoPlayers();
      const send = (seat: PlayerId, msg: unknown) => deliver(handleMessage(g.r, seat, msg, env()).out, seat, g.inbox);
      return { ...g, send };
    })();
    send(0, { t: "pickDeck", deck: "random" });
    send(1, { t: "pickDeck", deck: "sharpedo" });
    const mine = last(inbox["0"], "room")!.room.seats[0]!;
    expect(mine).toMatchObject({ deck: null, random: true, hasDeck: true });
    const theirs = last(inbox["1"], "room")!.room.seats[0]!;
    expect(theirs).toMatchObject({ deck: null, hasDeck: true });
    expect(theirs.random).toBeUndefined();
    send(0, { t: "ready", ready: true });
    send(1, { t: "ready", ready: true });
    expect(r.phase).toBe("playing");
    expect(DECK_IDS).toContain(r.seats[0]!.deck);
    expect(last(inbox["0"], "room")!.room.seats[0]!.deck).toBe(r.seats[0]!.deck);
    expect(last(inbox["1"], "room")!.room.seats[0]!.deck).toBeNull(); // until both boards are set up
  });
});

describe("custom deck (C4)", () => {
  const rnd = mulberry(11);
  const legal = { ...randomDeck(PACK, rnd), name: "Deck Ana" };
  const setup = () => {
    const g = twoPlayers();
    const send = (seat: PlayerId, msg: unknown) => deliver(handleMessage(g.r, seat, msg, env()).out, seat, g.inbox);
    return { ...g, send };
  };

  /** One random legal action by whoever can act. */
  const step = (r: RoomState, send: (seat: PlayerId, msg: unknown) => void) => {
    for (const p of [0, 1] as const) {
      const acts = legalActions(r.game!, p).filter((a) => a.type !== "concede");
      if (acts.length) return send(p, { t: "action", seq: 1, action: acts[Math.floor(rnd() * acts.length)] });
    }
  };

  it("refuses a list the pack doesn't hold or that breaks the deck rules", () => {
    const { inbox, send } = setup();
    send(0, { t: "pickDeck", deck: "custom", list: { name: "x", cards: [{ key: "nope", qty: 60 }] } });
    expect(last(inbox["0"], "error")!.reason).toBe("Deck belum legal: kartu tidak tersedia: nope");
    send(0, { t: "pickDeck", deck: "custom", list: { name: "x", cards: [{ key: "ultra-ball", qty: 4 }] } });
    expect(last(inbox["0"], "error")!.reason).toMatch(/^Deck belum legal: deck berisi 4 kartu/);
    send(0, { t: "pickDeck", deck: "custom", list: "garbage" });
    expect(last(inbox["0"], "error")!.reason).toBe("Daftar deck tidak valid");
  });

  it("keeps the opponent's deck secret until both boards are set up, and pins and sends the cards before the game", () => {
    const { r, inbox, send } = setup();
    send(0, { t: "pickDeck", deck: "custom", list: legal });
    send(1, { t: "pickDeck", deck: "sharpedo" });
    expect(last(inbox["0"], "room")!.room.seats[0]).toMatchObject({ hasDeck: true, custom: { name: "Deck Ana" } });
    expect(DECK_IDS).toContain(last(inbox["0"], "room")!.room.seats[0]!.deck);
    expect(last(inbox["1"], "room")!.room.seats[0]!.custom).toBeUndefined();

    send(0, { t: "ready", ready: true });
    send(1, { t: "ready", ready: true });
    expect(r.phase).toBe("playing");
    expect(r.pinned!.version).toBe(PACK.version);
    expect(last(inbox["1"], "room")!.room.seats[0]).toMatchObject({ deck: null, hasDeck: true });
    expect(last(inbox["1"], "room")!.room.seats[0]!.custom).toBeUndefined();
    expect(last(inbox["1"], "game")!.view.players[0]).not.toHaveProperty("deckId");
    expect(JSON.stringify(inbox["1"])).not.toContain("Deck Ana");
    const mine = inbox["0"].map((m) => m.t);
    expect(mine.indexOf("cards")).toBeGreaterThan(-1);
    expect(mine.indexOf("cards")).toBeLessThan(mine.indexOf("game"));
    // Scripted pool cards play under their content-addressed key.
    const keys = new Set(Object.values(r.game!.cards).filter((c) => c.owner === 0).map((c) => c.key));
    expect([...keys].some((k) => k.includes("@"))).toBe(true);
    expect(r.game!.players[0].deckName).toBe("Deck Ana");
    // Play on (random choices) until both boards are down: now the deck may show.
    for (let i = 0; i < 200 && !["playing", "finished"].includes(r.game!.phase); i++) step(r, send);
    expect(r.game!.phase).toBe("playing");
    const shown = last(inbox["1"], "room")!.room.seats[0]!.custom!;
    expect(shown.name).toBe("Deck Ana");
    expect(shown.cover?.image).toMatch(/^https?:|^\//); // its first Pokémon's art, for the result screen
    expect(last(inbox["1"], "game")!.view.players[0].deckName).toBe("Deck Ana");
  });

  it("shows the opponent a deck's card back once the cards are on the table, while the deck stays secret", () => {
    const { r, inbox, send } = setup();
    send(0, { t: "pickDeck", deck: "custom", list: { ...legal, back: "night" } });
    send(1, { t: "pickDeck", deck: "sharpedo" });
    expect(last(inbox["0"], "room")!.room.seats[0]!.back).toBe("night");
    expect(last(inbox["1"], "room")!.room.seats[0]).not.toHaveProperty("back");
    send(0, { t: "ready", ready: true });
    send(1, { t: "ready", ready: true });
    const seen = last(inbox["1"], "room")!.room.seats;
    expect(seen[0]).toMatchObject({ back: "night", deck: null });
    expect(seen[0]!.custom).toBeUndefined();
    expect(seen[1]).not.toHaveProperty("back");
    // A signed-in player's history keeps it, for the replay.
    r.seats[0]!.userId = "ana";
    for (let i = 0; i < 200 && r.game!.phase === "setup"; i++) step(r, send);
    send(0, { t: "action", seq: 1, action: { type: "concede", player: 0 } });
    expect(finishedMatch(r, 1)!.summary.seats[0].back).toBe("night");
  });

  it("sends an opponent's card definition only when a message first shows that card", () => {
    const { r, tokens, inbox, send } = setup();
    send(0, { t: "pickDeck", deck: "custom", list: legal });
    send(1, { t: "pickDeck", deck: "custom", list: { ...randomDeck(PACK, rnd), name: "Budi" } });
    send(0, { t: "ready", ready: true });
    send(1, { t: "ready", ready: true });
    for (let i = 0; i < 60 && r.phase === "playing"; i++) step(r, send);
    const pinned = new Set(r.pinned!.cards.map((c) => c.key));
    const total = new Set(Object.values(r.game!.cards).map((c) => c.key).filter((k) => pinned.has(k))).size;
    for (const p of [0, 1] as const) {
      const own = new Set(Object.values(r.game!.cards).filter((c) => c.owner === p).map((c) => c.key));
      const have = new Set<string>();
      for (const [i, m] of inbox[p].entries()) {
        if (m.t === "cards") {
          const next = JSON.stringify(inbox[p].slice(i + 1).find((x) => x.t === "game"));
          for (const c of m.cards) {
            expect(own.has(c.key) || next.includes(`"${c.key}"`)).toBe(true); // never ahead of time
            expect(have.has(c.key)).toBe(false); // never twice
            have.add(c.key);
          }
        }
        // Whatever a game message shows can be drawn.
        if (m.t === "game") for (const k of Object.values(m.view.cards)) if (pinned.has(k)) expect(have).toContain(k);
      }
      expect(have.size).toBeLessThan(total);
      // A refreshed page gets the same set back, no more.
      const again = handleMessage(JSON.parse(JSON.stringify(r)) as RoomState, null, { t: "hello", name: "x", token: tokens[p] }, env());
      const cards = again.out.find((o) => o.to === "sender" && o.msg.t === "cards")!.msg as Extract<ServerMsg, { t: "cards" }>;
      for (const k of have) expect(cards.cards.map((c) => c.key)).toContain(k);
      expect(cards.cards.length).toBeLessThan(total);
    }
  });

  it("gives a reconnecting seat the pinned cards again, from stored state", () => {
    const { r, tokens, send } = setup();
    send(0, { t: "pickDeck", deck: "custom", list: legal });
    send(1, { t: "pickDeck", deck: "custom", list: { ...randomDeck(PACK, rnd), name: "Budi" } });
    send(0, { t: "ready", ready: true });
    send(1, { t: "ready", ready: true });
    const stored = JSON.parse(JSON.stringify(r)) as RoomState; // what the Durable Object keeps
    const res = handleMessage(stored, null, { t: "hello", name: "Budi", token: tokens[1] }, env());
    const sent = res.out.filter((o) => o.to === "sender").map((o) => o.msg.t);
    expect(sent.indexOf("cards")).toBeGreaterThan(-1);
    expect(sent.indexOf("cards")).toBeLessThan(sent.indexOf("game"));
    const cards = res.out.find((o) => o.msg.t === "cards")!.msg as Extract<ServerMsg, { t: "cards" }>;
    const own = new Set(Object.values(stored.game!.cards).filter((c) => c.owner === 1).map((c) => c.key));
    expect(cards.cards.filter((c) => own.has(c.key)).length).toBe(stored.pinned!.cards.filter((c) => own.has(c.key)).length);
  });
});
