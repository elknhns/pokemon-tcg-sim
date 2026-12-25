/**
 * Players looking for anyone to play ("Cari lawan"), transport-agnostic like room.ts.
 * The queue is nothing but the open sockets: whoever closes theirs has left it. Before two
 * are sent to a room, both are asked whether they're still there, so a phone that fell
 * asleep with its socket open is never someone's opponent.
 */

/** A player who doesn't answer the offer of an opponent within this long is taken out. */
export const ANSWER_MS = 4_000;

/** One waiting socket. Plain data: the transport keeps it on the socket itself. */
export interface Waiter {
  /** This socket. */
  key: string;
  /** This page: the same one again (it reconnected) replaces its old socket. */
  page: string;
  since: number;
  /** An opponent was offered and both are being asked. */
  offer?: { with: string; until: number; here: boolean };
}

/**
 * What the server tells a waiting page. It answers an offer with {"t":"here"}, and joins again after
 * "gone": it was silent (asleep) and lost its place. Said in words, as the close event can come much later.
 */
export type QueueMsg = { t: "offer" } | { t: "match"; code: string } | { t: "gone" };

export interface QueueResult {
  /** Who waits now. */
  queue: Waiter[];
  out: { to: string; msg: QueueMsg }[];
  /** Sockets to close: replaced by a newer one of the same page, or silent. */
  drop: string[];
}

/** Offer each other the two who have waited longest, as long as there are two. */
function pair(queue: Waiter[], now: number, drop: string[] = []): QueueResult {
  const free = queue.filter((w) => !w.offer).sort((a, b) => a.since - b.since);
  const next = new Map(queue.map((w) => [w.key, w]));
  const out: QueueResult["out"] = [];
  for (let i = 0; i + 1 < free.length; i += 2) {
    for (const [me, other] of [[free[i], free[i + 1]], [free[i + 1], free[i]]]) {
      next.set(me.key, { ...me, offer: { with: other.key, until: now + ANSWER_MS, here: false } });
      out.push({ to: me.key, msg: { t: "offer" } });
    }
  }
  return { queue: [...next.values()], out, drop };
}

/** Take `gone` out; whoever was being matched with one of them waits again, from the same place in line. */
const without = (queue: Waiter[], gone: string[]): Waiter[] => queue.filter((w) => !gone.includes(w.key))
  .map((w) => (w.offer && gone.includes(w.offer.with) ? { key: w.key, page: w.page, since: w.since } : w));

export function join(queue: Waiter[], key: string, page: string, now: number): QueueResult {
  const old = queue.filter((w) => w.page === page);
  // A reconnect keeps its place in line.
  const since = Math.min(now, ...old.map((w) => w.since));
  const gone = old.map((w) => w.key);
  return pair([...without(queue, gone), { key, page, since }], now, gone);
}

export const leave = (queue: Waiter[], key: string, now: number): QueueResult => pair(without(queue, [key]), now);

/** "Still here". Once both have said so, they get a room. */
export function answer(queue: Waiter[], key: string, newCode: () => string): QueueResult {
  const me = queue.find((w) => w.key === key);
  const other = queue.find((w) => w.key === me?.offer?.with);
  if (!me?.offer || !other?.offer) return { queue, out: [], drop: [] };
  if (!other.offer.here) return { queue: queue.map((w) => (w === me ? { ...me, offer: { ...me.offer!, here: true } } : w)), out: [], drop: [] };
  const msg: QueueMsg = { t: "match", code: newCode() };
  return { queue: queue.filter((w) => w !== me && w !== other), out: [me, other].map((w) => ({ to: w.key, msg })), drop: [] };
}

/** Offers that ran out: the silent go, those who answered wait on. */
export function expire(queue: Waiter[], now: number): QueueResult {
  const silent = queue.filter((w) => w.offer && w.offer.until <= now && !w.offer.here).map((w) => w.key);
  const r = pair(without(queue, silent), now, silent);
  return { ...r, out: [...silent.map((to) => ({ to, msg: { t: "gone" } as const })), ...r.out] };
}

/** When `expire` is next due, or null. */
export const nextExpiry = (queue: Waiter[]): number | null => {
  const due = queue.flatMap((w) => (w.offer ? [w.offer.until] : []));
  return due.length ? Math.min(...due) : null;
};
