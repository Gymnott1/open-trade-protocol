// The connection to relays, against real WebSocket relays on this computer. Run: npm run test:web
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { Relays } from "../web/js/relays.js";
import { newKey, publicKey, randomHex, sign } from "../web/js/protocol.js";
import { startRelay } from "../scripts/local/relay.js";

const open = [], running = [];
const relay = async (options) => { const r = await startRelay(options); running.push(r); open.push(() => r.stop()); return r; };
const until = async (test, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 20))) if (test()) return;
  assert.fail(`waited too long for ${test}`);
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const client = async (urls, wait = urls.length) => {
  const secret = newKey();
  const c = { secret, me: publicKey(secret), got: [] };
  c.net = new Relays({ urls, me: c.me, onMessage: (m) => c.got.push(m) });
  open.push(() => c.net.close());
  await until(() => c.net.connected >= wait);
  // Connected is not yet subscribed: wait until every relay knows what this client wants to hear.
  await until(() => running.filter((r) => urls.includes(r.url)).every((r) => [...r.clients.values()].every(Boolean)));
  return c;
};
afterEach(async () => { for (const stop of open.splice(0).reverse()) await stop(); });
const bye = () => ({ type: "bye", game: randomHex() });
const here = { type: "here", every: 25, seek: null };

describe("Relays", () => {
  it("a message sent over three relays arrives once", async () => {
    const relays = [await relay(), await relay(), await relay()];
    const [a, b] = [await client(relays.map((r) => r.url)), await client(relays.map((r) => r.url))];
    a.net.send(a.secret, b.me, bye());
    await until(() => b.got.length);
    await pause(200);
    assert.equal(b.got.length, 1);
    assert.deepEqual(relays.map((r) => r.events.length), [1, 1, 1]);
  });

  it("the lobby is read only when asked for, and nobody gets messages meant for others", async () => {
    const r = await relay();
    const [a, b, c] = [await client([r.url]), await client([r.url]), await client([r.url])];
    b.net.listen({ lobby: true });
    await pause(100);
    a.net.send(a.secret, null, here);
    a.net.send(a.secret, c.me, bye());
    await until(() => b.got.length && c.got.length);
    await pause(100);
    assert.deepEqual([b.got.map((m) => m.body.type), c.got.map((m) => m.body.type)], [["here"], ["bye"]]);
  });

  it("goes on when a relay dies, and comes back to it", async () => {
    const [dying, living] = [await relay(), await relay()];
    const urls = [dying.url, living.url];
    const [a, b] = [await client(urls), await client(urls)];
    await dying.stop();
    await until(() => a.net.connected === 1 && b.net.connected === 1);
    a.net.send(a.secret, b.me, bye());
    await until(() => b.got.length === 1);
    await relay({ port: dying.port });
    await until(() => a.net.connected === 2 && b.net.connected === 2);
    await living.stop();
    await until(() => a.net.connected === 1 && b.net.connected === 1);
    a.net.send(a.secret, b.me, bye());
    await until(() => b.got.length === 2); // subscribed again at the one that came back
  });

  it("when every relay is dead it says so and keeps trying", async () => {
    const r = await relay();
    const a = await client([r.url]);
    await r.stop();
    await until(() => a.net.connected === 0);
    a.net.send(a.secret, randomHex(), bye()); // must not throw
    await relay({ port: r.port });
    await until(() => a.net.connected === 1);
  });

  it("a relay that forges a message is dropped for good, and the message from the honest one still counts", async () => {
    const [liar, honest] = [await relay({ rule: () => false }), await relay({ rule: () => false })];
    const b = await client([liar.url, honest.url]);
    const key = newKey();
    const real = sign(key, b.me, bye(), Math.floor(Date.now() / 1000));
    liar.spread({ ...real, sig: "00".repeat(64) });
    await until(() => b.net.connected === 1);
    honest.spread(real);
    await until(() => b.got.length === 1);
    await pause(1500);
    assert.equal(b.net.connected, 1);
    assert.equal(liar.clients.size, 0);
  });

  it("junk from a relay does no harm", async () => {
    const r = await relay();
    const b = await client([r.url]);
    const [socket] = r.clients.keys();
    for (const junk of ["", "{", "null", "5", "[]", '["EVENT"]', '["EVENT","otp",null]', '["OK"]', '["NOTICE",{}]', "x".repeat(50_000)]) socket.send(junk);
    r.spread(sign(newKey(), b.me, bye(), Math.floor(Date.now() / 1000)));
    await until(() => b.got.length === 1);
    assert.equal(b.net.connected, 1);
  });

  it("a flood of lobby messages cannot freeze the page or block the opponent", async () => {
    const r = await relay();
    const b = await client([r.url]);
    const friend = newKey();
    b.net.opponent = publicKey(friend);
    b.net.listen({ lobby: true });
    await pause(100);
    const now = Math.floor(Date.now() / 1000);
    const key = newKey();
    const flood = Array.from({ length: 150 }, (_, i) => sign(key, null, { ...here, every: 20 + i }, now));
    const important = sign(friend, b.me, bye(), now);
    for (const event of flood) r.spread(event);
    r.spread(important);
    const start = performance.now();
    await until(() => b.got.some((m) => m.body.type === "bye"), 2500);
    const ms = performance.now() - start;
    assert.ok(b.got.length < 120, `${b.got.length} of 150 were checked`);
    assert.ok(ms < 1500, `${ms} ms`);
  });

  it("notices that this device's clock is wrong", async () => {
    const r = await relay({ ok: () => [false, "invalid: ephemeral event expired"] });
    const a = await client([r.url]);
    a.net.send(a.secret, null, here);
    await until(() => a.net.clockWrong);
    r.ok = () => [true, ""];
    a.net.send(a.secret, null, { ...here, every: 26 });
    await until(() => !a.net.clockWrong);
  });
});
