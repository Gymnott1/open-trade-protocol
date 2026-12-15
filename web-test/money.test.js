// The money part of the website without a screen, against the real contracts on a chain on this computer. Run: npm run test:web
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ethers } from "ethers";
import { startChain } from "../scripts/local/chain.js";
import { Chain, STATE } from "../web/js/chain.js";
import { LATE, Money, shares, status } from "../web/js/money.js";

const E = ethers.parseEther;
const S = E("0.001"), D = S / 10n, HOUR = 3600, WINDOW = 4 * HOUR;
let local;

/** A wallet as a website sees it. `mode`: send, refuse, drop (says sent, sends nothing) or hold (signs, does not send). */
class Wallet {
  constructor(signer) { Object.assign(this, { signer, mode: "send", asked: [], held: new Map() }); }
  async request({ method, params = [] }) {
    this.asked.push(method);
    if (method === "eth_accounts" || method === "eth_requestAccounts") return [this.signer.address]; // the account this wallet allows
    if (method === "eth_sendTransaction") {
      if (this.mode === "refuse") throw Object.assign(new Error("User rejected the request."), { code: 4001 });
      if (this.mode === "drop") return ethers.hexlify(ethers.randomBytes(32));
      if (this.mode === "hold") {
        const { gas, from, chainId, ...t } = params[0];
        const raw = await this.signer.signTransaction(await this.signer.populateTransaction({ ...t, gasLimit: gas }));
        const tx = ethers.Transaction.from(raw);
        const q = (x) => ethers.toQuantity(x);
        this.held.set(tx.hash, { hash: tx.hash, type: q(tx.type), chainId: q(tx.chainId), nonce: q(tx.nonce), maxFeePerGas: q(tx.maxFeePerGas), maxPriorityFeePerGas: q(tx.maxPriorityFeePerGas),
          gas: q(tx.gasLimit), to: tx.to, value: q(tx.value), input: tx.data, accessList: [], yParity: q(tx.signature.yParity), r: q(tx.signature.r), s: q(tx.signature.s), blockNumber: null });
        return tx.hash;
      }
      const { gas, chainId, from, ...t } = params[0];
      return (await this.signer.sendTransaction({ ...t, gasLimit: gas })).hash;
    }
    if (method === "personal_sign") {
      if (this.mode === "refuse") throw Object.assign(new Error("no"), { code: 4001 });
      return this.random ? ethers.hexlify(ethers.randomBytes(65)) : this.signer.signMessage(ethers.getBytes(params[0]));
    }
    if (method === "eth_getTransactionByHash" && (this.held.has(params[0]) || this.mode === "drop")) return this.held.get(params[0]) ?? null;
    return local.rpc.send(method, params);
  }
}

const memory = () => { const kept = new Map(); return { get: (k) => kept.get(k) ?? null, set: (k, v) => kept.set(k, v) }; };
/** A player with a browser: wallet, saved data and engine. `open()` is a reload or a new tab. */
async function player({ money = "1", store = memory(), fetch } = {}) {
  const key = ethers.Wallet.createRandom().connect(local.rpc);
  await local.rpc.send("hardhat_setBalance", [key.address, ethers.toQuantity(E(money))]);
  const p = { address: key.address.toLowerCase(), wallet: new Wallet(key), store, time: 0 };
  p.open = async (connected = true, more = {}) => {
    const chain = new Chain({ ...local.deployment, clock: () => Date.now() / 1000 + p.time, ...(fetch ? { fetch } : {}) });
    p.m = Object.assign(new Money({ chain, store, pause: async () => {} }), more);
    if (connected) await p.m.use(key.address, p.wallet, "test");
    await p.m.readBoard();
    await p.m.look();
    return p.m;
  };
  await p.open();
  return p;
}
const game = (p, id) => p.m.games.get(id);
const see = async (...ps) => { for (const p of ps) { await p.m.readBoard(); await p.m.look(); } };
const withCode = (p) => { p.m.backupWithCode(); p.m.backupSaved(); return p.m.backup; };
const withWallet = async (p) => p.m.backupWithSignatures(await p.m.signature(), await p.m.signature());
async function post(p, move = "rock", { stake = S, window = WINDOW } = {}) {
  if (!p.m.backup) withCode(p);
  await p.m.post(move, stake, window);
  await p.m.look();
  return p.m.posted.id;
}
async function claim(p, id) {
  await see(p);
  await p.m.claim(game(p, id));
  await local.mine();
  await p.m.look();
}
const is = (p, id) => p.m.mine().find((g) => g.id === id)?.is;

describe("Test money without a screen", () => {
  before(async () => { local = await startChain({ seconds: 0 }); });
  after(() => local.stop());

  it("all nine games: both sides see the right result, and it equals what the contract paid", async () => {
    const [a, b] = [await player(), await player()];
    const wins = { rock: "scissors", paper: "rock", scissors: "paper" };
    for (const mine of Object.keys(wins)) for (const theirs of Object.keys(wins)) {
      const before = [a.m.credit, b.m.credit];
      const id = await post(a, mine);
      assert.equal(is(a, id), "open");
      await claim(b, id);
      assert.equal(is(b, id), "move");
      await a.m.look();
      assert.equal(is(a, id), "claimed");
      await b.m.play(id, theirs);
      assert.equal(is(b, id), "wait");
      await a.m.look();
      assert.equal(is(a, id), "reveal");
      await a.m.reveal(game(a, id));
      await b.m.look();
      const [x, y] = mine === theirs ? ["draw", "draw"] : wins[mine] === theirs ? ["win", "lose"] : ["lose", "win"];
      assert.deepEqual([is(a, id), is(b, id)], [x, y], `${mine} ${theirs}`);
      const got = shares(game(a, id));
      assert.deepEqual([a.m.credit - before[0], b.m.credit - before[1]], [got.poster, got.taker]);
    }
    assert.equal(a.m.jobs.size + b.m.jobs.size, 0);
    const [pa, pb] = [a, b].map((p) => a.m.leaders().find((l) => l.who === p.address));
    assert.deepEqual([pa.games, pa.wins, pa.net, pb.wins, pb.net], [9, 3, 0n, 3, 0n]);
    await a.m.collect();
    await a.m.look();
    assert.equal(a.m.credit, 0n);
  });

  describe("the taker's second step", () => {
    it("is asked for only when the claim is in a block, and one block later", async () => {
      const [a, b] = [await player(), await player()];
      const id = await post(a);
      await see(b);
      await local.rpc.send("evm_setAutomine", [false]);
      try {
        await b.m.claim(game(b, id));
        assert.deepEqual([b.m.jobs.get(`claim:${id}`).step, b.m.urgent().length], ["sent", 0]); // waiting: no move asked for
        await local.mine();
        await b.m.look();
        assert.ok(b.m.jobs.has(`claim:${id}`), "in the block of the claim the contract would refuse the move");
        await local.mine();
        await b.m.look();
        assert.equal(b.m.jobs.size, 0);
        assert.deepEqual(b.m.urgent().map((g) => [g.id, g.is]), [[id, "move"]]);
        assert.ok(Math.abs(b.m.urgent()[0].until - b.m.chain.now() - 1800) < 10);
      } finally { await local.rpc.send("evm_setAutomine", [true]); }
    });

    it("comes back after a closed tab: during the claim, after it, and before the wallet is unlocked", async () => {
      const [a, b] = [await player(), await player()];
      const id = await post(a);
      await see(b);
      await local.rpc.send("evm_setAutomine", [false]);
      try {
        await b.m.claim(game(b, id));
        await b.open(); // closed and opened while the claim is on its way
        assert.equal(b.m.jobs.get(`claim:${id}`)?.step, "sent");
        await local.mine();
        await local.mine();
        await b.open(false); // opened again, the wallet is locked
        assert.equal(b.m.provider, null);
        assert.deepEqual(b.m.urgent().map((g) => g.id), [id]);
      } finally { await local.rpc.send("evm_setAutomine", [true]); }
      await b.m.play(id, "paper");
      assert.equal(b.m.jobs.get(`move:${id}`).why, "locked");
      await b.open();
      await b.m.play(id, "paper");
      assert.equal(is(b, id), "wait");
    });

    it("a move that is dropped on the way: says so after 15 seconds, and sending again works", async () => {
      const [a, b] = [await player(), await player()];
      const id = await post(a);
      await claim(b, id);
      b.wallet.mode = "drop";
      await b.m.play(id, "paper");
      const job = () => b.m.jobs.get(`move:${id}`);
      assert.equal(job().step, "sent");
      b.time = LATE + 1;
      await b.m.look();
      assert.deepEqual([job().step, job().ours], ["late", false]); // the wallet's provider does not hand it over
      await b.open(); // still known after a reload
      assert.deepEqual([job().step, job().move, is(b, id)], ["late", "paper", "move"]);
      b.wallet.mode = "send";
      await b.m.again(`move:${id}`);
      assert.equal(is(b, id), "wait");
      assert.equal(b.m.jobs.size, 0);
    });

    it("a move the wallet's provider holds back, but does show, goes out through our own connection by itself", async () => {
      const [a, b] = [await player(), await player()];
      const id = await post(a);
      await claim(b, id);
      b.wallet.mode = "hold";
      await b.m.play(id, "paper");
      assert.equal(is(b, id), "move");
      b.time = 6;
      await b.m.look(); // hands it over
      await b.m.look();
      assert.equal(is(b, id), "wait");
      assert.equal(b.wallet.asked.filter((m) => m === "eth_sendTransaction").length, 2); // claim and move: not asked again
    });

    it("the first and the second sending both arrive: only one counts", async () => {
      const [a, b] = [await player(), await player()];
      const id = await post(a);
      await claim(b, id);
      await local.rpc.send("evm_setAutomine", [false]);
      try {
        await b.m.play(id, "paper");
        await b.m.again(`move:${id}`);
        await local.mine();
      } finally { await local.rpc.send("evm_setAutomine", [true]); }
      await b.m.look();
      assert.deepEqual([is(b, id), game(b, id).move, b.m.jobs.size], ["wait", 2, 0]);
    });

    it("saying no in the wallet leaves the choice open, with the same deadline", async () => {
      const [a, b] = [await player(), await player()];
      const id = await post(a);
      await claim(b, id);
      const { until } = b.m.urgent()[0];
      b.wallet.mode = "refuse";
      await b.m.play(id, "rock");
      assert.equal(b.m.jobs.get(`move:${id}`).why, "refused");
      assert.equal(b.m.urgent()[0].until, until);
      b.wallet.mode = "send";
      await b.m.play(id, "scissors");
      assert.deepEqual([is(b, id), game(b, id).move], ["wait", 3]);
    });

    it("changing to another account in the wallet does not hide it, also after a closed tab", async () => {
      const [a, b, other] = [await player(), await player(), await player()];
      const id = await post(a);
      await claim(b, id);
      await b.m.use(other.address, other.wallet, "test");
      const due = (m) => m.urgent().map((g) => [g.id, g.is, g.account]);
      assert.deepEqual(due(b.m), [[id, "move", b.address]]);
      assert.equal(b.m.mine().length, 0);
      await b.open(false);
      assert.equal(b.m.me, other.address);
      assert.deepEqual(due(b.m), [[id, "move", b.address]]);
    });

    it("missing it costs the stake: the poster gets everything without revealing", async () => {
      const [a, b] = [await player(), await player()];
      const id = await post(a);
      await claim(b, id);
      await local.skip(1801);
      await see(a, b);
      assert.deepEqual([is(a, id), is(b, id), b.m.urgent().length], ["pot", "toolate", 0]);
      await a.m.finish(id);
      await b.m.look();
      assert.deepEqual([is(a, id), is(b, id), a.m.credit], ["missed-win", "missed-lose", 2n * S + D]);
    });
  });

  describe("fees are checked before the claim", () => {
    it("the stake alone is not enough, and nothing is sent", async () => {
      const b = await player({ money: "0.001" });
      const r = await b.m.afford(S, "claim", "move");
      assert.deepEqual([r.ok, r.short], [false, r.fees]);
      assert.ok(!b.wallet.asked.includes("eth_sendTransaction"));
    });

    it("whoever passes the check can really pay for both steps, at today's fee and at five times as much", async () => {
      for (const times of [1n, 5n]) {
        const a = await player();
        const id = await post(a);
        const b = await player();
        await see(b);
        const { need } = await b.m.afford(S, "claim", "move");
        await local.rpc.send("hardhat_setBalance", [b.address, ethers.toQuantity(need)]);
        assert.equal((await b.m.afford(S, "claim", "move")).ok, true);
        const base = BigInt((await local.rpc.send("eth_getBlockByNumber", ["latest", false])).baseFeePerGas);
        await claim(b, id);
        if (times > 1n) await local.rpc.send("hardhat_setNextBlockBaseFeePerGas", [ethers.toQuantity(base * times)]);
        await b.m.play(id, "paper");
        assert.equal(is(b, id), "wait", `fee times ${times}`);
      }
    });
  });

  describe("the poster comes back", () => {
    it("an empty page shows the reveal at once, with its deadline, before the wallet is unlocked", async () => {
      const [a, b] = [await player(), await player()];
      const id = await post(a, "scissors");
      await claim(b, id);
      await b.m.play(id, "paper");
      const m = await a.open(false);
      assert.deepEqual(m.urgent().map((g) => [g.id, g.is, g.own]), [[id, "reveal", true]]);
      assert.equal(m.hidden(game(a, id)).move, "scissors");
      await a.open();
      await a.m.reveal(game(a, id));
      assert.equal(is(a, id), "win");
    });

    it("never sends the secret before the taker's move is on the chain", async () => {
      const [a, b] = [await player(), await player()];
      const id = await post(a);
      await claim(b, id);
      const sent = () => a.wallet.asked.filter((m) => m === "eth_sendTransaction").length;
      const n = sent();
      await a.m.reveal({ ...game(a, id), move: 1 });
      assert.deepEqual([a.m.jobs.get(`reveal:${id}`).why, sent()], ["early", n]);
      // Our own connection lies and says there is a move: the wallet's connection disagrees, so still nothing is sent.
      const real = a.m.chain.fetch;
      const { Chain: C } = await import("../web/js/chain.js");
      const was = C.games;
      let first = true;
      C.games = (x) => was(x).map((g) => (first ? ((first = false), { ...g, move: 1 }) : g));
      try { await a.m.reveal(game(a, id)); } finally { C.games = was; a.m.chain.fetch = real; }
      assert.deepEqual([a.m.jobs.get(`reveal:${id}`).why, sent()], ["early", n]);
    });

    it("one lying server is not enough to get the secret, even if the wallet uses that same server", async () => {
      const [a, b] = [await player(), await player()];
      const id = await post(a);
      await claim(b, id);
      // The first server and the wallet, which asks that same server, both say: the taker moved. The second server tells the truth.
      const { chain } = a.m, { request } = a.wallet, real = globalThis.fetch;
      const { Chain: C } = await import("../web/js/chain.js");
      const [truth] = await chain.ask([chain.page(id + 1, 1)]);
      const words = truth.slice(2).match(/.{64}/g);
      words[2 + 7] = "1".padStart(64, "0");
      const lie = `0x${words.join("")}`; // two words describe the list, then the taker's move is the eighth field
      assert.deepEqual([C.games(truth)[0].move, C.games(lie)[0].move], [0, 1]);
      const down = new Set();
      chain.rpcs = ["http://liar.test", "http://honest.test"];
      chain.fetch = async (url, options) => {
        if (down.has(url)) throw new Error("down");
        if (url === "http://honest.test") return real(local.url, options);
        const asked = [JSON.parse(options.body)].flat();
        return { json: async () => asked.map((q) => ({ jsonrpc: "2.0", id: q.id, result: q.method === "eth_call" ? lie : { number: "0xffffff", timestamp: "0xffffffff" } })) };
      };
      a.wallet.request = async function (q) { return q.method === "eth_call" ? lie : request.call(this, q); };
      const sent = () => a.wallet.asked.filter((m) => m === "eth_sendTransaction").length;
      const n = sent();
      await a.m.reveal(game(a, id));
      assert.deepEqual([a.m.jobs.get(`reveal:${id}`).why, sent()], ["early", n]);
      // After a real move it works, also while one server is down and another stands still: a poster must not lose to an outage.
      await b.m.play(id, "scissors");
      a.wallet.request = request;
      down.add("http://liar.test");
      chain.rpcs.push("http://still.test");
      const honest = chain.fetch;
      chain.fetch = async (url, options) => (url !== "http://still.test" ? honest(url, options)
        : { json: async () => [JSON.parse(options.body)].flat().map((q) => ({ jsonrpc: "2.0", id: q.id, result: q.method === "eth_call" ? truth : { number: "0x1", timestamp: "0x1" } })) });
      await a.m.reveal(game(a, id));
      await see(b);
      assert.equal(is(b, id), "lose");
    });

    it("late: the taker collects, the poster sees what happened", async () => {
      const [a, b] = [await player(), await player()];
      const id = await post(a);
      await claim(b, id);
      await b.m.play(id, "rock");
      await local.skip(WINDOW + 1);
      await see(a, b);
      assert.deepEqual([is(a, id), is(b, id)], ["slept", "pot"]);
      await b.m.finish(id);
      await a.m.look();
      assert.deepEqual([is(a, id), is(b, id), b.m.credit], ["missed-lose", "missed-win", 2n * S + D]);
    });
  });

  describe("the hidden move on another device", () => {
    const elsewhere = async (a) => { a.m = new Money({ chain: new Chain(local.deployment), store: memory(), pause: async () => {} }); await a.m.use(a.address, a.wallet, "test"); await see(a); };

    it("the same wallet gets it back with a signature", async () => {
      const a = await player();
      assert.equal((await withWallet(a)).kind, "wallet");
      const id = await post(a, "paper");
      await elsewhere(a);
      assert.equal(a.m.hidden(game(a, id)), null);
      assert.equal(await a.m.restoreWithWallet(game(a, id)), true);
      assert.equal(a.m.hidden(game(a, id)).move, "paper");
    });

    it("a wallet that signs differently each time is noticed, and a backup code is used instead", async () => {
      const a = await player();
      a.wallet.random = true;
      const { kind, key, safe } = await withWallet(a);
      assert.deepEqual([kind, safe], ["code", false]);
      await assert.rejects(a.m.post("scissors", S, WINDOW), { why: "backup" }); // the code is not saved yet
      a.m.backupSaved();
      const id = await post(a, "scissors");
      await elsewhere(a);
      assert.equal(await a.m.restoreWithWallet(game(a, id)), false);
      assert.equal(await a.m.restore(game(a, id), `0x${"1".repeat(64)}`), false);
      assert.equal(await a.m.restore(game(a, id), "hello"), false);
      assert.equal(await a.m.restore(game(a, id), key), true);
      assert.equal(a.m.hidden(game(a, id)).move, "scissors");
    });

    it("a second tab that was open all along does not wipe out a hidden move", async () => {
      const a = await player();
      const tab = new Money({ chain: new Chain(local.deployment), store: a.store, pause: async () => {} });
      await tab.use(a.address, a.wallet, "test");
      const id = await post(a, "scissors");
      tab.keep(); // the older tab saves something of its own
      await a.open();
      assert.equal(a.m.hidden(game(a, id))?.move, "scissors");
      await see(a);
      await tab.readBoard();
      assert.equal(tab.hidden(tab.games.get(id))?.move, "scissors"); // and it can reveal too
      assert.equal(tab.backup.key, a.m.backup.key);
    });

    it("nothing is posted when the browser keeps nothing", async () => {
      const a = await player({ store: { get: () => null, set: () => {} } });
      withCode(a);
      await assert.rejects(a.m.post("rock", S, WINDOW), { why: "storage" });
      assert.ok(!a.wallet.asked.includes("eth_sendTransaction"));
    });

    it("two posts never share a secret, and nothing the chain shows gives the move away", async () => {
      const a = await player();
      const [x, y] = [await post(a, "rock"), await post(a, "rock")];
      const [p, q] = [x, y].map((id) => a.m.hidden(game(a, id)).secret);
      assert.notEqual(p, q);
      const label = await a.m.chain.label(game(a, x));
      for (const guess of [label, ethers.ZeroHash]) for (const move of [1, 2, 3])
        assert.notEqual(a.m.chain.fingerprint(a.address, WINDOW, move, guess), game(a, x).fingerprint);
    });
  });

  it("every number in the stats: one game of each kind, counted step by step", async () => {
    const [a, b, c] = [await player(), await player(), await player()];
    const change = async (f) => { await see(c); const x = c.m.stats(); await f(); await see(a, b, c); const y = c.m.stats(); return Object.fromEntries(Object.keys(y).filter((k) => typeof y[k] !== "object" && y[k] !== x[k]).map((k) => [k, y[k] - x[k]])); };
    const K = 7n * S, own = K + K / 10n; // a stake of its own, so nothing else explains it
    let id;
    const first = await change(async () => { id = await post(a, "rock", { stake: K }); });
    assert.deepEqual([first.open, first.openStakes, first.held, first.staked, first.wallets], [1, K, own, own, 1]);
    const claimed = await change(async () => { await claim(b, id); });
    assert.deepEqual(claimed, { open: -1, moving: 1, held: K, staked: K, openStakes: -K, wallets: 1, ...(claimed.biggestOpen ? { biggestOpen: claimed.biggestOpen } : {}) });
    assert.deepEqual(await change(() => b.m.play(id, "scissors")), { moving: -1, revealing: 1 }); // the move is on the chain, but counts only when both are shown
    assert.deepEqual(await change(() => a.m.reveal(game(a, id))), { revealing: -1, finished: 1, held: -(own + K), paid: own + K, rock: 1, scissors: 1 });
    assert.deepEqual(c.m.stats().latest, { won: "rock", lost: "scissors" });
    id = await post(a, "paper");
    await claim(b, id);
    await b.m.play(id, "paper");
    const draw = await change(() => a.m.reveal(game(a, id)));
    assert.deepEqual([draw.finished, draw.draws, draw.paper], [1, 1, 2]);
    assert.deepEqual(c.m.stats().latest, { draw: "paper" });
    id = await post(a, "rock");
    const back = await change(() => a.m.cancel(id));
    assert.deepEqual([back.open, back.cancelled, back.held, back.staked, back.paid], [-1, 1, -(S + D), -(S + D), undefined]); // money that came back unused was never played for
    await local.skip(1801); // so that no game of an earlier test runs out together with this one
    id = await post(a, "rock");
    await claim(b, id);
    const late = await change(() => local.skip(1801));
    assert.deepEqual([late.moving, late.missed], [-1, 1]);
    const settled = await change(() => a.m.finish(id));
    assert.deepEqual([settled.finished, settled.missed, settled.rock], [1, undefined, undefined]); // counted once, and a hidden move stays out of the numbers
    assert.deepEqual(c.m.stats().latest, { missed: true });
  });

  describe("the board", () => {
    it("shows open ones only, newest first, filtered by stake, and three of each wallet at most", async () => {
      const [a, b, c] = [await player(), await player(), await player()];
      const ids = [];
      for (const [p, stake] of [[a, S], [a, S], [b, E("0.01")], [a, S], [a, S], [b, S]]) ids.push(await post(p, "rock", { stake }));
      await a.m.cancel(ids[4]);
      await see(c);
      const shown = (stake) => c.m.list({ from: stake, to: stake }).list.map((g) => g.id).filter((id) => ids.includes(id));
      assert.deepEqual(shown(), [5, 3, 2, 1, 0].map((i) => ids[i]));
      assert.deepEqual(shown("0.01"), [ids[2]]);
      const more = [await post(a), await post(a)];
      await see(c);
      assert.deepEqual(c.m.list().list.filter((g) => g.poster === a.address).map((g) => g.id), [more[1], more[0], ids[3]]);
      await local.skip(WINDOW + 1);
      await see(c, a);
      assert.equal(c.m.list().list.filter((g) => g.window === WINDOW).length, 0);
      assert.equal(is(a, ids[0]), "unwanted");
    });

    it("someone was faster, or it was taken back: says which, and the stake is still there", async () => {
      const [a, b, c] = [await player(), await player(), await player()];
      const [x, y] = [await post(a), await post(a)];
      await see(b, c);
      await claim(b, x);
      await a.m.cancel(y);
      for (const [id, why] of [[x, "faster"], [y, "withdrawn"]]) {
        await c.m.claim(game(c, id));
        assert.equal(c.m.jobs.get(`claim:${id}`).why, why);
        assert.ok(!c.wallet.asked.includes("eth_sendTransaction")); // known before the wallet was asked
      }
      // The same, but it happens while the wallet window is open.
      const z = await post(a);
      await see(c);
      const ask = c.wallet.request.bind(c.wallet);
      c.wallet.request = async (q) => { if (q.method === "eth_sendTransaction") await a.m.cancel(z); return ask(q); };
      await c.m.claim(game(c, z));
      assert.equal(c.m.jobs.get(`claim:${z}`).why, "withdrawn");
      assert.ok(await local.rpc.getBalance(c.address) > E("0.99"));
    });

    it("burying: newer challenges, more than the site reads, don't hide a running game from the browser that posted or claimed it", async () => {
      const [a, b, flood] = [await player(), await player(), await player({ money: "10" })];
      const id = await post(a, "rock");
      await claim(b, id);
      const chain = flood.m.chain;
      for (let i = 0; i < 110; i++) { // the site reads 5,000; here it is told to read 100, so 110 newer ones bury the game
        const { gas, ...t } = chain.post(S, WINDOW, ethers.hexlify(ethers.randomBytes(32)), ethers.ZeroHash);
        await flood.wallet.signer.sendTransaction({ ...t, gasLimit: gas, nonce: i });
      }
      const few = { most: 100 };
      await b.open(true, few);
      assert.equal(is(b, id), "move", "the taker still sees the 30 minutes");
      await b.m.play(id, "paper");
      await a.open(true, few);
      assert.equal(is(a, id), "reveal", "the poster still sees the reveal");
      await a.m.reveal(game(a, id));
      await a.m.look();
      assert.deepEqual(JSON.parse(a.store.get("money")).running, [], "a finished game is forgotten");
      const elsewhere = await player();
      elsewhere.store.set("money", JSON.stringify({ me: a.address, known: [a.address] })); // the same wallet, in a browser that never played
      await elsewhere.open(false, few);
      assert.equal(elsewhere.m.games.has(id), false, "KNOWN GAP: on another device the buried game stays hidden");
    });

    it("reads 230 challenges in pages, and numbers add up", async () => {
      const a = await player({ money: "10" });
      withCode(a);
      const chain = a.m.chain;
      const label = ethers.ZeroHash;
      for (let i = 0; i < 230; i++) {
        const { gas, ...t } = chain.post(S, WINDOW, ethers.hexlify(ethers.randomBytes(32)), label);
        await a.wallet.signer.sendTransaction({ ...t, gasLimit: gas, nonce: i });
      }
      const c = await player();
      for (let i = 0; i < 100 && !c.m.complete; i++) await new Promise((r) => setTimeout(r, 50));
      assert.equal(c.m.complete, true);
      const last = Number(await local.contract("TradeCore", local.deployment.core, local.rpc).nextId()) - 1;
      assert.equal(c.m.games.size, last);
      assert.equal(c.m.list().list.filter((g) => g.poster === a.address).length, 3);
      assert.ok(c.m.stats().open >= 230);
      const held = await local.rpc.getBalance(local.deployment.core);
      let credits = 0n;
      const core = local.contract("TradeCore", local.deployment.core, local.rpc);
      for (const who of new Set([...c.m.games.values()].flatMap((g) => [g.poster, g.taker]).filter(Boolean))) credits += await core.balances(who);
      const s = c.m.stats();
      assert.equal(s.held + credits, held, "what the site calls held, plus what is ready to collect, is all the money in the contract");
      assert.equal(s.staked, s.paid + s.held);
      const all = [...c.m.games.values()], sum = (list, f) => list.reduce((n, g) => n + f(g), 0n);
      assert.equal(s.openStakes, sum(all.filter((g) => g.state === STATE.POSTED && g.takeBy >= c.m.chain.now()), (g) => g.stake));
      assert.equal(s.biggest, all.filter((g) => g.state !== STATE.CLOSED || g.taker).reduce((n, g) => (g.stake > n ? g.stake : n), 0n));
      assert.equal(s.open + s.moving + s.revealing + s.finished + s.cancelled + all.filter((g) => g.state === STATE.POSTED && g.takeBy < c.m.chain.now()).length + all.filter((g) => g.state === STATE.ACTIVE && g.due < c.m.chain.now()).length, all.length, "every challenge is counted once");
    });
  });

  it("nobody wins or loses more than was paid in: all nets together are zero", async () => {
    const c = await player();
    for (let i = 0; i < 100 && !c.m.complete; i++) await new Promise((r) => setTimeout(r, 50));
    const all = c.m.leaders();
    assert.ok(all.length >= 8);
    assert.equal(all.reduce((sum, p) => sum + p.net, 0n), 0n);
    assert.deepEqual(all.map((p) => p.rank), all.map((_, i) => i + 1));
    assert.ok(all.every((p, i) => !i || all[i - 1].net >= p.net));
    assert.equal(c.m.stats().finished * 2, all.reduce((sum, p) => sum + p.games, 0));
  });

  describe("a connection that fails or lies", () => {
    it("asks the next server, and says when none answers", async () => {
      const broken = new Set();
      const chain = new Chain({ ...local.deployment, rpcs: ["http://127.0.0.1:1", local.url], fetch: (u, o) => (broken.has(u) ? Promise.reject(new Error("down")) : fetch(u, o)) });
      const m = new Money({ chain, store: memory(), pause: async () => {} });
      await m.readBoard();
      assert.deepEqual([m.loaded, m.problem], [true, null]);
      broken.add(local.url);
      assert.equal(await m.look(), false);
      assert.ok(m.problem);
      broken.clear();
      assert.equal(await m.look(), true);
      assert.equal(m.problem, null);
    });

    it("old answers are ignored, a chain that stands still is noticed, and its old time does not stretch a deadline", () => {
      let t = 1000;
      const chain = new Chain({ ...local.deployment, clock: () => t });
      const block = (number, timestamp) => chain.seen({ number: `0x${number.toString(16)}`, timestamp: `0x${timestamp.toString(16)}` });
      assert.equal(block(50, 400), true); // the newest block is ten minutes old
      assert.equal(chain.now(), 1000);
      assert.equal(block(49, 1000), false);
      t = 1061;
      block(50, 400);
      assert.equal(chain.stopped, true);
      block(51, 1060);
      assert.deepEqual([chain.stopped, chain.now()], [false, 1061]);
      t = 2000;
      block(52, 1000); // this device's clock is 1000 seconds fast
      assert.equal(chain.now(), 1000);
    });

    it("a deadline is seen the same way as in the contract: the last second still counts", () => {
      const g = { state: STATE.ACTIVE, poster: "a", taker: "b", move: 0, due: 100 };
      assert.deepEqual([status(g, "b", 100).is, status(g, "b", 101).is, status(g, "a", 100).is, status(g, "a", 101).is], ["move", "toolate", "claimed", "pot"]);
      const h = { ...g, move: 2 };
      assert.deepEqual([status(h, "b", 100).is, status(h, "b", 101).is, status(h, "a", 100).is, status(h, "a", 101).is], ["wait", "pot", "reveal", "slept"]);
    });
  });

  it("the wallet vote: once per wallet, and the question on the chain is the one on the page", async () => {
    const a = await player();
    await a.m.vote(true);
    await a.m.look();
    assert.deepEqual([a.m.voted, a.m.jobs.size], [true, 0]);
    await a.m.readPoll();
    assert.deepEqual(a.m.poll, { yes: 1, no: 0 });
    await a.m.vote(false);
    await a.m.look();
    await a.m.readPoll();
    assert.deepEqual(a.m.poll, { yes: 1, no: 0 });
  });
});
