// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// A small Nostr relay on this computer, for tests and `npm run local`. `rule(event)` may return false (drop), or a number (delay in ms).
import { WebSocketServer } from "ws";

export async function startRelay({ port = 0, rule = () => true, ok = () => [true, ""] } = {}) {
  const server = new WebSocketServer({ host: "127.0.0.1", port });
  await new Promise((done, fail) => { server.once("listening", done); server.once("error", fail); });
  const relay = { port: server.address().port, rule, ok, events: [], kept: new Map(), clients: new Map() };
  relay.url = `ws://127.0.0.1:${relay.port}`;
  const fits = (event, filters) => filters.some((f) => f.kinds.includes(event.kind) && event.created_at >= (f.since ?? 0)
    && Object.entries(f).every(([k, v]) => k[0] !== "#" || event.tags.some(([n, x]) => n === k[1] && v.includes(x))));
  /** Passes an event on to everyone who asked for it, without checking it. */
  relay.spread = (event) => {
    for (const [socket, filters] of relay.clients)
      if (filters && fits(event, filters)) socket.send(JSON.stringify(["EVENT", "otp", event]));
  };
  server.on("connection", (socket) => {
    relay.clients.set(socket, null);
    socket.on("close", () => relay.clients.delete(socket));
    socket.on("message", (data) => {
      const [type, a, ...rest] = JSON.parse(data);
      if (type === "REQ") {
        relay.clients.set(socket, rest);
        for (const event of relay.kept.values()) if (fits(event, rest)) socket.send(JSON.stringify(["EVENT", a, event]));
        socket.send(JSON.stringify(["EOSE", a]));
      }
      if (type !== "EVENT") return;
      const [good, why] = relay.ok(a);
      socket.send(JSON.stringify(["OK", a.id, good, why]));
      if (!good) return;
      relay.events.push(a);
      const verdict = relay.rule(a);
      if (verdict === false) return;
      // Kinds from 30000 are kept: the newest of each author and name, as the Nostr rules say.
      const name = `${a.pubkey} ${a.kind} ${a.tags.find(([t]) => t === "d")?.[1]}`;
      if (a.kind >= 30000 && !(relay.kept.get(name)?.created_at > a.created_at)) relay.kept.set(name, a);
      if (typeof verdict === "number") setTimeout(() => relay.spread(a), verdict);
      else relay.spread(a);
    });
  });
  relay.stop = () => new Promise((done) => { for (const s of relay.clients.keys()) s.terminate(); server.close(done); });
  return relay;
}
