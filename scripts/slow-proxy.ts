/**
 * A bad network in front of the local room server, for testing the client.
 *
 *   npm run party:dev                      # room server on :8799
 *   npx tsx scripts/slow-proxy.ts          # proxy on :8800
 *   open http://localhost:3000/r/ABCDEF?party=localhost:8800   (dev builds only)
 *
 * Every WebSocket message is delayed by `delay` ms ± `jitter` in each
 * direction, keeping order like TCP does. Control it while playing:
 *
 *   curl 'localhost:8800/set?delay=600&jitter=300'   # latency per direction
 *   curl 'localhost:8800/drop'                       # cut every connection now
 *   curl 'localhost:8800/stall?ms=15000'             # freeze traffic (socket stays open)
 *   curl 'localhost:8800/'                           # current settings
 *
 * Usage: npx tsx scripts/slow-proxy.ts [port=8800] [upstream=localhost:8799] [delay=400] [jitter=150]
 */
import { createServer } from "node:http";
import { WebSocket, WebSocketServer, type RawData } from "ws";

const [port = "8800", upstream = "localhost:8799", d = "400", j = "150"] = process.argv.slice(2);
const cfg = { delay: Number(d), jitter: Number(j), stallUntil: 0 };
const pairs = new Set<{ client: WebSocket; server: WebSocket }>();

/** Sends `data` after the configured delay, never before the previous message on this pipe. */
function pipe(to: WebSocket) {
  let last = 0;
  return (data: RawData, binary: boolean) => {
    const wait = Math.max(0, cfg.delay + (Math.random() * 2 - 1) * cfg.jitter);
    const at = Math.max(Date.now() + wait, last, cfg.stallUntil);
    last = at;
    setTimeout(() => to.readyState === WebSocket.OPEN && to.send(data, { binary }), at - Date.now());
  };
}

const http = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname === "/set") {
    if (url.searchParams.has("delay")) cfg.delay = Number(url.searchParams.get("delay"));
    if (url.searchParams.has("jitter")) cfg.jitter = Number(url.searchParams.get("jitter"));
  } else if (url.pathname === "/drop") {
    for (const p of pairs) p.client.terminate();
  } else if (url.pathname === "/stall") {
    cfg.stallUntil = Date.now() + Number(url.searchParams.get("ms") ?? 10_000);
  }
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ ...cfg, stalledFor: Math.max(0, cfg.stallUntil - Date.now()), connections: pairs.size }) + "\n");
});

const wss = new WebSocketServer({ server: http });
wss.on("connection", (client, req) => {
  const server = new WebSocket(`ws://${upstream}${req.url}`);
  const pair = { client, server };
  pairs.add(pair);
  const early: [RawData, boolean][] = [];
  const toServer = pipe(server);
  client.on("message", (data, binary) => (server.readyState === WebSocket.OPEN ? toServer(data, binary) : early.push([data, binary])));
  server.on("open", () => early.splice(0).forEach(([data, binary]) => toServer(data, binary)));
  server.on("message", pipe(client));
  const close = () => {
    pairs.delete(pair);
    client.terminate();
    server.terminate();
  };
  client.on("close", close);
  server.on("close", close);
  client.on("error", close);
  server.on("error", close);
});

http.listen(Number(port), () => console.log(`slow proxy :${port} → ${upstream}, delay ${cfg.delay}±${cfg.jitter} ms`));
