// The list of open challenges: order, filters, paging and what it says about itself. And stakes typed by hand. Run: npm run test:web
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ethers } from "ethers";
import { startChain } from "../scripts/local/chain.js";
import { Chain, MIN_STAKE, STATE } from "../web/js/chain.js";
import { Money, readStake } from "../web/js/money.js";
import * as show from "../web/js/money-screens.js";
import { MoneyView } from "../web/js/money-view.js";

const E = ethers.parseEther, NOW = 1_800_000_000, H = 3600;
const who = (n) => `0x${n.toString(16).padStart(2, "0").repeat(20)}`;
const chain = () => new Chain({ chainId: 1, rpcs: ["x"], core: who(1), board: who(2), poll: who(3), clock: () => NOW });
const challenge = (id, more = {}) => ({ id, state: STATE.POSTED, poster: who(id % 200 + 10), taker: null, stake: E("0.001"), window: 4 * H, takeBy: NOW + 4 * H - id, move: 0, shown: 0, due: 0, postedIn: 1, fingerprint: `0x${"1".repeat(64)}`, ...more });
function page(games, more = {}) {
  const money = new Money({ chain: chain(), store: { get: () => null, set() {} } });
  money.learn(games);
  Object.assign(money, { loaded: true, complete: true, ...more });
  const view = new MoneyView({ money, wallets: { list: () => [] }, deployment: { name: "Test" }, changed() {}, goto() {}, say() {} });
  return { money, view, acts: view.acts(), html: (fit = { cards: 10 }) => view.board(fit).replace(/\s+/g, " ") };
}
const ids = (list) => list.map((g) => g.id);

describe("The list of open challenges", () => {
  const A = who(1), B = who(2), C = who(3);
  const games = [
    challenge(1, { poster: A, stake: E("0.01"), takeBy: NOW + 6 * 24 * H }), challenge(2, { poster: B, stake: E("0.0001"), takeBy: NOW + 600 }), challenge(3, { poster: C, stake: E("0.0025"), takeBy: NOW + 5 * H }),
    challenge(4, { poster: B, takeBy: NOW + 2 * H }), challenge(5, { poster: A, takeBy: NOW - 1 }),
    challenge(6, { state: STATE.CLOSED, poster: B, taker: C, move: 1, shown: 2 }), challenge(7, { state: STATE.CLOSED, poster: B, taker: A, move: 1, shown: 4 }), challenge(8, { state: STATE.CLOSED, poster: A }),
  ];
  const ask = (q) => ids(page(games).money.list(q).list);

  it("orders by newest, time left, stake and the poster's finished games, and turns around", () => {
    assert.deepEqual(ask(), [4, 3, 2, 1]);
    assert.deepEqual(ask({ sort: "time" }), [2, 4, 3, 1]);
    assert.deepEqual(ask({ sort: "stake" }), [1, 3, 4, 2]);
    assert.deepEqual(ask({ sort: "games" }), [4, 2, 3, 1]); // B finished two; A and C one each; taken back does not count
    for (const sort of ["new", "time", "stake"]) assert.deepEqual(ask({ sort, turned: true }), ask({ sort }).reverse(), sort);
  });

  it("filters by stake, time left and poster, alone and together", () => {
    assert.deepEqual(ask({ from: "0.001" }), [4, 3, 1]);
    assert.deepEqual(ask({ from: "0.001", to: "0,0025" }), [4, 3], "both ends included, and a comma works");
    assert.deepEqual(ask({ left: "under 1 h" }), [2]);
    assert.deepEqual(ask({ left: "under 1 day" }), [4, 3, 2]);
    assert.deepEqual(ask({ left: "over 1 day" }), [1]);
    assert.deepEqual(ask({ poster: B.toUpperCase().replace("0X", "0x") }), [4, 2]);
    assert.deepEqual(ask({ poster: `${C.slice(0, 6)}…${C.slice(-4)}` }), [3], "the short form that the page shows");
    assert.deepEqual(ask({ poster: B, from: "0.001", left: "under 1 day" }), [4]);
    assert.deepEqual(ask({ poster: "nobody" }), []);
  });

  it("no wallet gets more than three places, in any order, and all of its challenges show up when asked for", () => {
    const flood = [...Array.from({ length: 40 }, (_, i) => challenge(100 + i, { poster: A, stake: E("5"), takeBy: NOW + 60 + i })), challenge(1, { poster: B })];
    const { money } = page(flood);
    for (const sort of ["new", "time", "stake", "games"]) for (const turned of [false, true]) {
      const { list, open } = money.list({ sort, turned });
      assert.deepEqual([list.filter((g) => g.poster === A).length, list.some((g) => g.poster === B), open], [3, true, 41], sort);
    }
    assert.equal(money.list({ poster: A }).list.length, 40);
  });

  it("KNOWN GAP: forty wallets get forty places, and finished games against yourself count", () => {
    const { money } = page(Array.from({ length: 40 }, (_, i) => challenge(i + 1, { poster: who(i + 10) })));
    assert.equal(money.list().list.length, 40);
    const cheat = page([challenge(1, { poster: A }), challenge(2, { poster: C }), ...Array.from({ length: 9 }, (_, i) => challenge(i + 3, { state: STATE.CLOSED, poster: A, taker: B, move: 1, shown: 1 }))]);
    assert.deepEqual(ids(cheat.money.list({ sort: "games" }).list), [1, 2]);
  });

  it("says what it covers: everything, what is loaded so far, or only the newest ones", () => {
    const many = Array.from({ length: 30 }, (_, i) => challenge(i + 1));
    assert.match(page(many).html(), /30 open · all loaded/);
    assert.match(page(many, { complete: false }).html(), /30 open so far · still loading older ones/);
    const p = page(many, { complete: false });
    p.money.most = 30;
    assert.match(p.html(), /30 open · only the newest 30 searched/);
    p.acts.type({ field: "poster", value: many[4].poster });
    assert.match(p.html(), /1 of 30 open · only the newest 30 searched/);
  });

  it("a filter or another order starts on page 1, and Clear removes the filters", () => {
    const p = page(Array.from({ length: 30 }, (_, i) => challenge(i + 1, { stake: E(i % 2 ? "0.01" : "0.001") })));
    p.acts.page({ what: "board", value: "3" });
    assert.match(p.html(), /Page 3 of 3/);
    p.acts.sort({ value: "stake" });
    assert.match(p.html(), /Page 1 of 3/);
    p.acts.page({ what: "board", value: "2" });
    p.acts.type({ field: "from", value: "0.01" });
    assert.match(p.html(), /Page 1 of 2/);
    assert.match(p.html(), /1 filter on/);
    p.acts["clear-filter"]();
    assert.match(p.html(), /Page 1 of 3/);
    p.acts.type({ field: "from", value: "5" });
    assert.match(p.html(), /Nothing fits your filter/);
  });

  it("pressing the order in use turns it around", () => {
    const p = page(games);
    p.acts.sort({ value: "stake" });
    assert.deepEqual([p.view.sort, p.view.turned], ["stake", false]);
    p.acts.sort({ value: "stake" });
    assert.deepEqual([p.view.sort, p.view.turned], ["stake", true]);
    assert.match(p.html(), /aria-pressed="true"[^>]*>Stake<svg[^>]*>.*?<\/svg><span class="hidden">, smallest first/);
  });

  it("every row has a live countdown to the moment it can't be taken any more, then it goes", () => {
    const { money, html } = page(games);
    assert.match(html(), new RegExp(`data-act="take" data-id="2".*?data-until="${NOW + 600}"`));
    money.chain.ahead = 601; // the chain's clock, not this device's
    assert.deepEqual(ids(money.list().list), [4, 3, 1]);
  });

  it("a challenge that runs out while its screen is open can't be claimed there", () => {
    const { money, view, acts } = page(games);
    acts.take({ id: "2" });
    assert.match(view.panel().html, /data-act="claim"/);
    assert.match(view.panel().html, new RegExp(`data-until="${NOW + 600}"`));
    money.chain.ahead = 601;
    assert.doesNotMatch(view.panel().html, /data-act="claim"/);
    assert.match(view.panel().html, /It just closed/);
  });

  it("many rows on every screen size", () => {
    const of = (w, h) => show.rows(w, h).cards;
    for (const [w, h, least] of [[360, 640, 5], [390, 844, 9], [768, 1024, 24], [1280, 720, 12], [1440, 900, 18], [1920, 1080, 26]]) assert.ok(of(w, h) >= least, `${w}x${h}: ${of(w, h)}`);
  });

  it("5,000 challenges are sorted and filtered in less than 50 ms", () => {
    const { money } = page(Array.from({ length: 5000 }, (_, i) => challenge(i + 1, i % 2 ? {} : { state: STATE.CLOSED, taker: A, move: 1, shown: 2 })));
    money.list({ sort: "games" });
    const start = performance.now();
    for (let i = 0; i < 10; i++) money.list({ sort: "games", from: "0.0001", left: "under 1 day" });
    const each = (performance.now() - start) / 10;
    assert.ok(each < 50, `${each.toFixed(1)} ms`);
  });
});

describe("Results have a colour and a word", () => {
  const g = (is) => ({ id: 1, is, stake: E("0.001"), hand: "rock", until: 1, pot: 1n, mineBack: 1n, credit: 0n });
  it("wins, losses and draws, in my list and on the result screen", () => {
    const html = show.mine({ games: ["win", "missed-win", "lose", "missed-lose", "toolate", "slept", "draw"].map(g), page: 1, pages: 1, credit: 0n, me: who(9) });
    const rows = [...html.matchAll(/<li class="mine (\w*)">.*?<b>(.*?)<\/b>/gs)].map(([, kind, title]) => [kind, title.replace(/<[^>]+>/g, ""), title.includes("<svg")]);
    assert.deepEqual(rows, [["win", "You won", true], ["win", "You won", true], ["lose", "You lost", true], ["lose", "You lost", true], ["lose", "You missed it", true], ["lose", "You missed it", true], ["draw", "Draw", true]]);
    assert.deepEqual(["win", "lose", "draw"].map((is) => show.kindOf({ is })), ["is-win", "is-lose", "is-draw"]);
  });
});

describe("A stake typed by hand", () => {
  let local;
  before(async () => { local = await startChain({ seconds: 0 }); });
  after(() => local.stop());

  it("is read exactly, never rounded", () => {
    for (const [text, wei] of [["0.0001", "0.0001"], ["0,0025", "0.0025"], [" .5 ", "0.5"], ["12", "12"], ["0.000137", "0.000137"], ["1234567.123456", "1234567.123456"], ["1.", "1"]]) assert.deepEqual(readStake(text), { wei: E(wei) }, text);
    for (const [text, why] of [["", "empty"], ["abc", "number"], ["-1", "number"], ["1e3", "number"], ["1,000.5", "number"], ["0x10", "number"], ["0.00005", "small"], ["0", "small"], ["0.0012345", "decimals"]]) assert.deepEqual(readStake(text), { why }, text);
  });

  it("the least is what the contract says, and the contract takes any amount above it", async () => {
    const signer = await local.rpc.getSigner(3), board = local.contract("OpenRps", local.deployment.board, signer);
    assert.equal(await board.MIN_STAKE(), MIN_STAKE);
    const c = new Chain(local.deployment);
    const post = (stake, n) => { const { gas, ...t } = c.post(stake, 4 * H, ethers.id(`p${n}`), ethers.id("l")); return signer.sendTransaction({ ...t, gasLimit: gas }); };
    for (const [n, text] of ["0.0001", "0.000137", "0.0025", "1.234567", "50"].entries()) await (await post(E(text), n)).wait();
    await assert.rejects(post(E("0.000099"), 9), /stake too small/);
  });

  const form = async (more) => {
    const p = page([]);
    Object.assign(p.money, { me: who(9), balance: E("0.01"), price: 1_000_000_000n, ...more });
    p.acts.post();
    p.acts.choose({ move: "rock" });
    p.acts["other-stake"]();
    return { ...p, type: (value) => { p.acts.type({ field: "stake", value }); return p.view.panel().html.replace(/\s+/g, " "); } };
  };

  it("the form says what is wrong with it, and can't be sent", async () => {
    const { type, view } = await form();
    const can = (html) => html.includes('data-act="send-post"');
    for (const [text, words] of [["0.00005", /The least is 0\.0001/], ["0.0012345", /At most 6 digits after the point/], ["abc", /Type a number, such as 0\.0025/], ["", /Type a number, such as 0\.0025/]]) {
      const html = type(text);
      assert.match(html, words, text);
      assert.ok(!can(html), text);
      await view.post();
      assert.equal(view.at, "form", "pressing Enter does not get around it");
    }
    const good = type("0.0025");
    assert.match(good, /You pay 0\.00275 test ETH: the stake and a 0\.00025 deposit/);
    assert.match(good, /You have 0\.01/);
    assert.ok(can(good));
  });

  it("the form says when balance and fees don't fit, before anything is asked", async () => {
    const { type } = await form();
    assert.match(type("0.01"), /Not enough: with fees 0\.0175, you have 0\.01/); // 0.011 and ten times today's fee for 650,000 gas
    const { type: unknown } = await form({ me: null, balance: null });
    const html = unknown("0.0025");
    assert.doesNotMatch(html, /Not enough|You have/);
    assert.match(html, /fees/);
  });

  it("quotes in what was typed stay text", async () => {
    const { type } = await form();
    assert.doesNotMatch(type('"><img src=x>'), /<img/);
  });
});
