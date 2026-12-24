/** The computer opponent, thinking off the page's main thread so the board's animations stay smooth. */
import type { GameState, PlayerId } from "@/engine";
import { registerPinned, type PinnedDefs } from "@/engine/platform/cardpack";
import { Bot, type BotLimits } from "./bot";

export type BotRequest =
  | { t: "start"; me: PlayerId; seed: number; limits: BotLimits; pinned?: PinnedDefs }
  | { t: "choose"; id: number; state: GameState };
export interface BotAnswer { id: number; action: ReturnType<Bot["choose"]> }

let bot: Bot | null = null;
addEventListener("message", (e: MessageEvent<BotRequest>) => {
  const m = e.data;
  if (m.t === "start") {
    if (m.pinned) registerPinned(m.pinned);
    bot = new Bot(m.me, m.seed, m.limits);
  } else if (bot) postMessage({ id: m.id, action: bot.choose(m.state) } satisfies BotAnswer);
});
