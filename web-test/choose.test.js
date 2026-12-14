// "Choose for me", and the reminders after posting. Run: npm run test:web
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { STATE } from "../web/js/chain.js";
import { Chain } from "../web/js/chain.js";
import { Money } from "../web/js/money.js";
import * as show from "../web/js/money-screens.js";
import { MoneyView } from "../web/js/money-view.js";
import { reminders } from "../web/js/reminder.js";
import { metamaskLink } from "../web/js/wallet.js";

process.env.TZ = "America/New_York"; // a place that changes its clocks
const H = 3600, NOW = 1_800_000_000, ME = `0x${"a7".repeat(20)}`, BOARD = `0x${"b2".repeat(20)}`;
const text = (html) => html.replace(/\s+/g, " ");
const first = (html) => /<button[^>]*class="button strong[^"]*" data-act="([\w-]+)"[^>]*>([^<]*)</.exec(html)?.slice(1);

function page() {
  const saved = [];
  const money = new Money({ chain: new Chain({ chainId: 84532, rpcs: ["x"], core: BOARD, board: BOARD, poll: BOARD, clock: () => NOW }), store: { get: () => null, set() {} } });
  money.me = ME;
  const view = new MoneyView({ money, wallets: { list: () => [] }, deployment: { name: "Test" }, changed() {}, goto() {}, say() {}, save: (...a) => { saved.push(a); return true; } });
  return { money, view, acts: view.acts(), saved };
}
const challenge = (more) => ({ id: 12, state: STATE.POSTED, poster: ME, taker: null, stake: 10n ** 15n, window: 24 * H, takeBy: NOW + 7 * 24 * H, move: 0, shown: 0, due: 0, postedIn: 1, fingerprint: `0x${"1".repeat(64)}`, ...more });

describe("Choose for me", () => {
  const real = crypto.getRandomValues, chance = Math.random;
  afterEach(() => { crypto.getRandomValues = real; Math.random = chance; });

  it("is the main button until a move is chosen, when posting and when taking", () => {
    const { view, acts } = page();
    acts.post();
    assert.deepEqual(first(view.panel().html), ["random", "Choose for me"]);
    acts.random();
    assert.match(first(view.panel().html).join(), /^send-post,Post (rock|paper|scissors)$/);
    assert.match(view.panel().html, /data-act="random"/, "and it can be pressed again");
    const move = { until: 1, stake: 10n ** 15n, chosen: null };
    assert.deepEqual(first(show.move(move)), ["random", "Choose for me"]);
    assert.deepEqual(first(show.move({ ...move, chosen: "rock" })), ["send-move", "Send rock"]);
  });

  it("takes its moves from the browser's secure randomness, and from nothing else", () => {
    Math.random = () => { throw new Error("guessable"); };
    const { view, acts } = page();
    acts.post();
    const draw = (...bytes) => { const left = [...bytes]; crypto.getRandomValues = (a) => { a[0] = left.shift(); return a; }; acts.random(); assert.equal(left.length, 0); return view.form.move; };
    assert.deepEqual([draw(0), draw(1), draw(2), draw(254)], ["rock", "paper", "scissors", "scissors"]);
    assert.equal(draw(255, 4), "paper", "255 is thrown away: it would make rock more likely");
    const n = { rock: 0, paper: 0, scissors: 0 };
    for (let b = 0; b < 255; b++) n[draw(b)]++;
    assert.deepEqual(n, { rock: 85, paper: 85, scissors: 85 });
  });
});

describe("Reminders", () => {
  const times = (file) => [...file.matchAll(/DTSTART:(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/g)].map(([, y, mo, d, h, mi, s]) => Date.UTC(y, mo - 1, d, h, mi, s) / 1000);
  const make = (window, now) => reminders({ id: 12, board: BOARD, chainId: 84532, window, takeBy: now + (window === 4 * H ? 4 * H : 7 * 24 * H), now, url: "https://example.org/otp/" });

  it("whenever the challenge is played, a reminder follows with time to spare before the deadline", () => {
    for (const [window, spare] of [[4 * H, 2 * H], [24 * H, 11 * H]]) for (let i = 0; i < 400; i++) {
      const now = NOW + i * 21 * H + i * 977, at = times(make(window, now)), last = now + (window === 4 * H ? 4 * H : 7 * 24 * H) + 1800; // half an hour to move after the last claim
      for (let moved = now; moved <= last; moved += 600) {
        const next = at.find((t) => t >= moved);
        assert.ok(next && moved + window - next >= spare, `window ${window / H}, posted ${new Date(now * 1000).toISOString()}, moved after ${(moved - now) / H} h`);
      }
      assert.ok(at.length <= 16 && at.every((t) => t > now), `${at.length} reminders`);
    }
  });

  it("for a 24-hour challenge they come at 9 in the morning and 9 in the evening, on the player's own clock", () => {
    for (const now of [NOW, NOW + 60 * 24 * H]) for (const t of times(make(24 * H, now))) assert.ok([9, 21].includes(new Date(t * 1000).getHours()) && new Date(t * 1000).getMinutes() === 0);
  });

  it("is a file that calendars can read", () => {
    const file = make(24 * H, NOW), lines = file.split("\r\n");
    assert.deepEqual([lines[0], lines[1], lines.at(-2), lines.at(-1)], ["BEGIN:VCALENDAR", "VERSION:2.0", "END:VCALENDAR", ""]);
    assert.ok(lines.every((l) => Buffer.byteLength(l) <= 75 && !l.includes("\n")));
    const ids = file.match(/UID:.*/g);
    assert.ok(ids.length > 10 && new Set(ids).size === ids.length);
    for (const what of ["BEGIN:VEVENT", "END:VEVENT", "DTSTAMP:", "DURATION:PT15M", "SUMMARY:Check your challenge 12", "BEGIN:VALARM"]) assert.equal(file.split(what).length - 1, ids.length, what);
  });

  it("the Posted screen offers it, and the file holds no move, code or address", () => {
    const { money, view, acts, saved } = page();
    const g = challenge();
    money.learn([g]);
    money.saved.moves[g.fingerprint] = { move: "scissors", secret: `0x${"5e".repeat(32)}`, at: 1 };
    acts.open({ id: "12" });
    assert.match(text(view.panel().html), /data-act="remind">Add reminders</);
    acts.remind();
    const [[name, file, type]] = saved;
    assert.deepEqual([name, type], ["open-trade-reminders-12.ics", "text/calendar"]);
    assert.doesNotMatch(file, /rock|paper|scissors|5e5e|0xa7a7/i);
    assert.match(text(view.panel().html), /data-act="remind">Saved, now open it</);
  });
});

describe("No wallet found", () => {
  const AT = { host: "gymnott1.github.io", pathname: "/open-trade-protocol/", search: "?x=1", hash: "#join=secret" };
  const device = (userAgent, coarse = false) => ({ location: AT, navigator: { userAgent }, matchMedia: () => ({ matches: coarse }) });
  const LINK = "https://link.metamask.io/dapp/gymnott1.github.io/open-trade-protocol/";

  it("on a phone or tablet there is a link that opens this site in MetaMask, without the rest of the address", () => {
    assert.equal(metamaskLink(device("Mozilla/5.0 (Linux; Android 14; K) Mobile")), LINK);
    assert.equal(metamaskLink(device("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")), LINK);
    assert.equal(metamaskLink(device("Mozilla/5.0 (X11; Linux x86_64)", true)), LINK, "a phone that asks for the desktop site");
    assert.equal(metamaskLink(device("Mozilla/5.0 (X11; Linux x86_64)")), null);
  });

  it("the window offers MetaMask first on a phone, names other wallets, and always offers free play", () => {
    const phone = show.wallets.none({ dapp: LINK }), desktop = show.wallets.none({ dapp: null });
    assert.match(phone, /<a class="button strong" href="https:\/\/link\.metamask\.io\/dapp\/gymnott1\.github\.io\/open-trade-protocol\/"[^>]*>Open in MetaMask<\/a>/);
    assert.match(phone, /open this page in your wallet app's browser/i);
    assert.doesNotMatch(desktop, /Open in MetaMask|wallet app/);
    for (const html of [phone, desktop]) { assert.match(html, /data-act="play-free"[^>]*>Play free</); assert.match(html, /data-act="ask-again"/); }
  });

  it("the page passes the link on when it finds no wallet", () => {
    const { view } = page();
    view.wallets.dapp = LINK;
    view.choose();
    assert.match(view.dialog().html, /Open in MetaMask/);
  });
});
