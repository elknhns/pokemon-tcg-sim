import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { timeline, legMs } from "./flights";
import { awaitCard, useHandCount } from "./hand-count";
import type { GameEvent } from "@/engine";

it("renders the final count where nothing is flying", () => {
  const C = () => createElement("b", null, useHandCount(1, 3));
  expect(renderToString(createElement(C))).toBe("<b>3</b>");
});

it("settles once, even if a flight ends twice", () => {
  const done = awaitCard(1, true), left = awaitCard(1, false);
  done(); done(); left(); left();
  const C = () => createElement("b", null, useHandCount(1, 3));
  expect(renderToString(createElement(C))).toBe("<b>3</b>");
});

it("Special Red Card: the hand is all in the deck before the 3 new cards take off", () => {
  const events = [
    { t: "move", player: 1, from: "hand", to: "deckBottom", cards: ["a", "b", "c", "d", "e"], keys: [] },
    { t: "draw", player: 1, cards: ["?", "?", "?"] },
  ] as unknown as GameEvent[];
  expect(timeline(events).at).toEqual([0, legMs(5)]);
});
