// Whole games between separate browsers, over relays on this computer. Run: npm run test:web
import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { serve } from "../scripts/serve-web.js";
import { RELAYS } from "../web/js/config.js";
import deployment from "../web/js/deployment.js";
import { chrome, firefox } from "./browser.js";
import { startRelay } from "../scripts/local/relay.js";

/** Free play needs no chain, and tests must not ask the public one. */
const closed = { "/js/deployment.js": "export default null;" };
const pick = (p, move) => p.click(`[data-move=${move}]`);
const title = (p, text) => p.until(`document.querySelector("#stage h1")?.textContent.includes(${JSON.stringify(text)})`, 20_000);
const both = (f) => Promise.all([f(a), f(b)]);
let a, b, relays, site, home;

const games = (openSecond) => () => {
  before(async () => {
    relays = [await startRelay(), await startRelay()];
    site = await serve({ relays: relays.map((r) => r.url), files: closed });
    home = `${site.url}?relays=${relays.map((r) => r.url)}`;
    [a, b] = [await chrome(), await openSecond()];
  });
  after(async () => { for (const x of [a, b]) await x?.end(); await site?.stop(); for (const r of relays) await r.stop().catch(() => {}); });
  /** Forgets the last game. The page is left first, because a running page would save it again. */
  const forget = async (p) => {
    await p.go(`${site.url}icon.svg`);
    await p.until("location.pathname === '/icon.svg'");
    await p.run("sessionStorage.clear() ?? 1");
  };
  const fresh = () => both(async (p) => { await forget(p); await p.go(home); await title(p, "Beat a stranger"); });
  const match = async () => { await fresh(); await both((p) => p.click("[data-act=find]")); await both((p) => title(p, "Choose")); };

  it("strangers are matched, draw, play on, win and lose, and play a rematch", async () => {
    await match();
    await pick(a, "rock");
    await title(a, "Locked in");
    assert.doesNotMatch(await b.text(), /locked/i);
    await pick(b, "rock");
    await both((p) => title(p, "Draw"));
    await both((p) => title(p, "Round 2"));
    await pick(a, "paper");
    await pick(b, "rock");
    await title(a, "You win");
    await title(b, "You lose");
    await a.click("[data-act=again]");
    await b.until("/want a rematch/.test(document.body.innerText)");
    await b.click("[data-act=again]");
    await both((p) => title(p, "Round 3"));
    await pick(a, "paper");
    await pick(b, "scissors");
    await title(a, "You lose");
    await title(b, "You win");
  });

  it("a tap still counts when the screen changes while the finger is down", async () => {
    await both(forget);
    await a.go(home);
    await title(a, "Beat a stranger");
    const [x, y] = await a.run("(({ x, y, width, height }) => [x + width / 2, y + height / 2])(document.querySelector('[data-act=find]').getBoundingClientRect())");
    const mouse = (type) => a.cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await mouse("mousePressed");
    await b.go(home); // one more person here: the number on a's screen changes
    await title(b, "Beat a stranger");
    await new Promise((r) => setTimeout(r, 1000));
    await mouse("mouseReleased");
    await title(a, "Looking for someone");
  });

  it("a reload keeps the locked move, and the game ends as it should", async () => {
    await match();
    await pick(a, "scissors");
    await title(a, "Locked in");
    await a.reload();
    await title(a, "Locked in");
    await pick(b, "paper");
    await title(a, "You win");
    await title(b, "You lose");
  });

  it("a friend link works once", async () => {
    await fresh();
    await a.click("[data-act=invite]");
    const link = await a.run("document.querySelector('.link').value");
    await b.go("about:blank");
    await b.go(link);
    await title(b, "A friend wants to play");
    await b.click("[data-act=join]");
    await both((p) => title(p, "Choose"));
    assert.match(await a.text(), /your friend/);
    assert.equal(await b.run("location.hash"), "");
    await b.click("[data-act=leave]");
    await title(a, "They left");
  });

  it("the game goes on when one of two relays dies", async () => {
    await match();
    await pick(a, "rock");
    await relays[0].stop();
    await pick(b, "scissors");
    await title(a, "You win");
    await title(b, "You lose");
    relays[0] = await startRelay({ port: relays[0].port });
  });

  it("says so when every relay is dead, and recovers", async () => {
    await match();
    for (const r of relays) await r.stop();
    await both((p) => p.until("/Connection lost/.test(document.body.innerText)"));
    relays = [await startRelay({ port: relays[0].port }), await startRelay({ port: relays[1].port })];
    await both((p) => p.until("document.querySelector('#notice').textContent === ''", 30_000));
  });

  it("nothing broke the page's own security rules, and only this computer was contacted", async () => {
    for (const p of [a, b]) {
      assert.deepEqual(p.seen.errors.filter((e) => !/WebSocket|can.t establish a connection|connection to ws/i.test(e)), [], p.name);
      assert.ok(p.seen.urls.length);
      for (const url of p.seen.urls) assert.match(url, /^(http|ws):\/\/127\.0\.0\.1:\d+\/|^about:blank|^data:/, p.name);
    }
  });
};

describe("Chrome against another Chrome", games(() => chrome({ size: [360, 740] })));
describe("Chrome against Firefox", games(() => firefox()));

describe("One browser", () => {
  let p, server;
  before(async () => { server = await serve(); p = await chrome({ offline: true }); });
  after(async () => { await p?.end(); await server?.stop(); });

  it("the real page asks for the listed relays and chain servers and nothing else (blocked here, so nothing was sent)", async () => {
    await p.go(server.url);
    await p.until("document.querySelector('[data-act=find]')");
    await new Promise((r) => setTimeout(r, 1500));
    const elsewhere = new Set(p.seen.urls.filter((u) => !u.startsWith(server.url)).map((u) => u.replace(/\/$/, "")));
    assert.deepEqual([...elsewhere].sort(), [...RELAYS, ...deployment.rpcs].sort());
    assert.match(await p.text(), /Connecting…/);
  });

  it("a copied tab becomes another player", async () => {
    const relay = await startRelay();
    const local = await serve({ relays: [relay.url], files: closed });
    try {
      await p.go(`${local.url}?relays=${relay.url}`);
      await p.click("[data-act=invite]");
      const link = await p.run("document.querySelector('.link').value");
      const before = (await p.tabs()).map((t) => t.id);
      await p.cdp("Runtime.evaluate", { expression: "window.open(location.href, '_blank', 'opener')", userGesture: true }); // copies sessionStorage, like "Duplicate tab"
      let copied;
      for (let i = 0; i < 50 && !copied; i++) { await new Promise((r) => setTimeout(r, 100)); copied = (await p.tabs()).find((t) => !before.includes(t.id)); }
      const other = await p.attach(copied);
      await title(other, "Beat a stranger");
      assert.equal(await p.run("document.querySelector('.link').value"), link);
      await other.go(link.replace("#", "&x#"));
      await title(other, "A friend wants to play");
    } finally { await local.stop(); await relay.stop(); }
  });

  it("things move, unless the device asks for less motion", async () => {
    const moving = () => p.run("document.getAnimations().filter((x) => x.playState === 'running').length");
    await p.go(server.url);
    await p.click("[data-act=find]");
    await title(p, "Looking for someone");
    assert.ok(await moving() > 0);
    await p.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    assert.equal(await moving(), 0);
    await p.cdp("Emulation.setEmulatedMedia", { features: [] });
  });

  it("everything works with the keyboard, and the help closes", async () => {
    await p.cdp("Page.bringToFront");
    await p.go(server.url);
    await p.until("document.querySelector('[data-act=find]')");
    const key = async (name) => { for (const type of ["keyDown", "keyUp"]) await p.cdp("Input.dispatchKeyEvent", { type, key: name, code: name, text: name === "Enter" ? "\r" : undefined, windowsVirtualKeyCode: { Tab: 9, Enter: 13, Escape: 27 }[name] }); };
    const order = [];
    for (let i = 0; i < 9; i++) { await key("Tab"); order.push(await p.run("(({ act, tab, mode } = {}) => tab ?? mode ?? act)(document.activeElement.dataset)")); }
    assert.deepEqual(order, ["help", "play", "stats", "leaders", "vote", "free", "money", "find", "invite"]);
    assert.notEqual(await p.run("getComputedStyle(document.activeElement).outlineStyle"), "none");
    await key("Enter");
    await title(p, "Waiting for your friend");
    assert.equal(await p.run("document.activeElement.tagName"), "H1");
    await p.click("[data-act=help]");
    await p.until("document.querySelector('dialog').open");
    await p.click("dialog button");
    await p.until("!document.querySelector('dialog').open");
    assert.deepEqual(p.seen.errors, []);
  });
});
