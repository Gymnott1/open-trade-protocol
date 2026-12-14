// Test money: challenges on the chain, seen from one player. Knows nothing about the screen.
// The chain is the only truth. What is saved here is the hidden move, and which transactions are on their way.
import { Chain, DAY, GAS, HOURS4, MISSED, STATE, hashText, hex } from "./chain.js";

export const MOVE_IDS = { rock: 1, paper: 2, scissors: 3 };
export const MOVE_NAMES = [null, "rock", "paper", "scissors"];
const PAGE = 100;           // challenges per question
const MOST = 5000;          // how far back stats and ranking go
const PER_WALLET = 3;       // open challenges of one wallet on the board
const FORWARD = 5;          // seconds before a signed transaction also goes through our own connection
export const LATE = 15;     // seconds before we say that something has not arrived
export const RESERVE = 10_000_000_000_000n; // 0.00001: kept for fees even when they are nearly zero
const FAST = 2, SLOW = 8;

const random32 = () => hex32(crypto.getRandomValues(new Uint8Array(32)));
const hex32 = (bytes) => `0x${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
const isKey = (x) => typeof x === "string" && /^0x[0-9a-f]{64}$/.test(x);

/** What is going on in a game, seen by one player. `until` is the deadline that matters now. */
export function status(g, me, now) {
  const poster = g.poster === me;
  if (g.state === STATE.POSTED) return now <= g.takeBy ? { is: "open", until: g.takeBy } : { is: "unwanted" };
  const other = poster ? g.taker : g.poster;
  if (g.state === STATE.ACTIVE) {
    const late = now > g.due;
    if (!g.move) return poster ? (late ? { is: "pot", why: "move" } : { is: "claimed", until: g.due }) : late ? { is: "toolate" } : { is: "move", until: g.due };
    return poster ? (late ? { is: "slept" } : { is: "reveal", until: g.due }) : late ? { is: "pot", why: "reveal" } : { is: "wait", until: g.due };
  }
  if (!g.taker) return { is: "cancelled" };
  if (!g.shown) return { is: "agreed", other };
  if (g.shown === MISSED) return { is: (g.move === 0) === poster ? "missed-win" : "missed-lose" };
  const result = (g.shown - g.move + 3) % 3; // seen by the poster: 0 draw, 1 win, 2 lose
  return { is: result === 0 ? "draw" : (result === 1) === poster ? "win" : "lose" };
}

/** What each player gets at the end, the same division as in the contract. Null when the game has no result. */
export function shares(g) {
  if (g.state !== STATE.CLOSED || !g.taker || !g.shown) return null;
  const pot = 2n * g.stake + g.stake / 10n;
  const result = (g.shown - g.move + 3) % 3;
  const toTaker = g.shown === MISSED ? (g.move ? pot : 0n) : result === 0 ? g.stake : result === 1 ? 0n : 2n * g.stake;
  return { poster: pot - toTaker, taker: toTaker, pot };
}

export const URGENT = ["move", "reveal"];
const ORDER = ["move", "reveal", "pot", "unwanted", "claimed", "wait", "open", "toolate", "slept"];

export class Money {
  /** `store` keeps text for a name, also after the page is closed: { get(name), set(name, text) }. */
  constructor({ chain, store, changed = () => {}, pause = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
    Object.assign(this, { chain, store, changed, pause, me: null, provider: null, problem: null, loaded: false, complete: false });
    Object.assign(this, { games: new Map(), jobs: new Map(), balance: null, credit: 0n, price: 0n, poll: null, boardAt: 0, oldest: 0, running: false, asked: false });
    this.saved = { moves: {}, keys: {}, jobs: [], me: null, wallet: null, known: [], ...this.kept() };
    this.saved.jobs.forEach((j) => this.jobs.set(j.key, j));
    this.me = this.saved.me;
  }

  kept() { return JSON.parse(this.store.get("money") ?? "{}"); }

  /** Another tab may have saved a hidden move or a backup since this one was opened. Losing those loses money. */
  merge() {
    const { moves, keys, known } = this.kept();
    this.saved.moves = { ...moves, ...this.saved.moves };
    this.saved.keys = { ...this.saved.keys, ...keys };
    this.saved.known = [...new Set([...this.saved.known, ...(known ?? [])])].slice(-5);
  }

  keep() {
    this.merge();
    this.saved.jobs = [...this.jobs.values()].filter((j) => j.hash && j.step !== "failed");
    this.store.set("money", JSON.stringify(this.saved));
  }

  // ---- who is playing ----
  /** The address is remembered, so that deadlines show up even before the wallet is unlocked. */
  use(address, provider, wallet) {
    const me = address?.toLowerCase() ?? this.me;
    if (me !== this.me) { this.balance = null; this.credit = 0n; this.voted = undefined; }
    Object.assign(this, { me, provider: address ? provider : null });
    Object.assign(this.saved, { me, wallet: wallet ?? this.saved.wallet, known: me ? [...new Set([...this.saved.known, me])] : this.saved.known });
    this.keep();
    this.asked = false;
    this.changed();
    return this.look();
  }

  // ---- reading ----
  learn(list) { for (const g of list) this.games.set(g.id, g); }

  /** The quick look: the newest block, my money, my running games and what is on its way. */
  async look() {
    const { chain, me } = this;
    const running = [...this.games.values()].filter((g) => g.state !== STATE.CLOSED && [g.poster, g.taker].some((p) => p && this.accounts().includes(p))).map((g) => g.id);
    const ids = [...new Set([...running, ...[...this.jobs.values()].map((j) => j.id).filter(Boolean)])].slice(-60);
    const jobs = [...this.jobs.values()].filter((j) => j.hash);
    const questions = [["eth_getBlockByNumber", "latest", false], ["eth_gasPrice"],
      ...(me ? [["eth_getBalance", me, "latest"], chain.view(chain.core, "balances(address)", me), chain.view(chain.poll, "voted(address)", me)] : []),
      ...jobs.map((j) => ["eth_getTransactionReceipt", j.hash]), ...ids.map((id) => chain.page(id + 1, 1))];
    let answers;
    try { answers = await chain.ask(questions); } catch (e) { return this.trouble(e); }
    const [block, price, ...rest] = answers;
    if (block instanceof Error || !block) return this.trouble(block);
    if (me !== this.me || !chain.seen(block)) return false;
    const good = (x) => x !== undefined && !(x instanceof Error);
    if (good(price)) this.price = BigInt(price);
    if (me) {
      const [balance, credit, voted] = rest.splice(0, 3);
      if (good(balance)) this.balance = BigInt(balance);
      if (good(credit)) this.credit = BigInt(credit);
      if (good(voted)) this.voted = BigInt(voted) === 1n;
    }
    const receipts = new Map(jobs.map((j, i) => [j, rest[i]]));
    for (const answer of rest.slice(jobs.length)) if (good(answer)) this.learn(Chain.games(answer));
    this.problem = null;
    for (const j of [...this.jobs.values()]) await this.check(j, good(receipts.get(j)) ? receipts.get(j) : null);
    this.changed();
    return true;
  }

  trouble(e) {
    this.problem = e?.message ?? "no answer";
    this.changed();
    return false;
  }

  /** The newest challenges, and older ones that are still running. */
  async readBoard() {
    this.boardAt = this.chain.clock();
    const { chain } = this;
    const newest = Math.max(0, ...this.games.keys());
    const parts = new Set([...this.games.values()].filter((g) => g.state !== STATE.CLOSED && g.id <= newest - PAGE).map((g) => Math.ceil(g.id / PAGE) * PAGE + 1));
    const older = [...parts].sort((a, b) => b - a);
    this.turn = (this.turn ?? -4) + 4 < older.length ? (this.turn ?? -4) + 4 : 0;
    const some = older.slice(this.turn, this.turn + 4);
    try {
      const [block, first, ...others] = await chain.ask([["eth_getBlockByNumber", "latest", false], chain.page(0, PAGE), ...some.map((b) => chain.page(b, PAGE))]);
      if (first instanceof Error) throw first;
      if (!chain.seen(block)) return;
      const list = Chain.games(first);
      this.learn(list);
      for (const o of others) if (!(o instanceof Error)) this.learn(Chain.games(o));
      const last = list.at(-1)?.id ?? 1;
      if (!this.loaded || last > newest + 1) Object.assign(this, { oldest: last, complete: list.length < PAGE }); // the second case: more than a page was posted meanwhile
      this.loaded = true;
      this.problem = null;
      this.changed();
      if (!this.complete) this.readHistory();
    } catch (e) { this.trouble(e); }
  }

  /** Everything older, once. Nobody has to search for events: every challenge says how it ended. */
  async readHistory() {
    if (this.reading) return;
    this.reading = true;
    try {
      while (!this.complete && this.games.size < MOST) {
        const [answer] = await this.chain.ask([this.chain.page(this.oldest, PAGE)]);
        if (answer instanceof Error) throw answer;
        const list = Chain.games(answer);
        this.learn(list);
        if (list.length) this.oldest = list.at(-1).id;
        if (list.length < PAGE) this.complete = true;
        this.changed();
        await this.pause(250);
      }
    } catch { /* the next board reading goes on from here */ } finally { this.reading = false; }
  }

  async readPoll() {
    const { chain } = this;
    const [yes, no] = await chain.ask([chain.view(chain.poll, "yes()"), chain.view(chain.poll, "no()")]);
    if (yes instanceof Error || no instanceof Error) throw new Error("no answer");
    this.poll = { yes: Number(yes), no: Number(no) };
    this.changed();
  }

  /** Call often. It decides itself when to ask the chain. */
  async tick(visible = true) {
    const now = this.chain.clock();
    const hurry = this.jobs.size > 0 || this.urgent().length > 0;
    if (this.running || now - (this.lookAt ?? 0) < (visible ? (hurry ? FAST : 5) : 15)) return;
    this.running = true;
    this.lookAt = now;
    try {
      if (!this.loaded || now - this.boardAt >= (visible ? SLOW : 60)) await this.readBoard();
      await this.look();
    } finally { this.running = false; }
  }

  // ---- what the screens show ----
  mine() {
    const now = this.chain.now();
    const all = [...this.games.values()].filter((g) => g.poster === this.me || g.taker === this.me).map((g) => ({ ...g, ...status(g, this.me, now), own: g.poster === this.me }));
    const rank = (g) => { const i = ORDER.indexOf(g.is); return i < 0 ? 99 : i; };
    return all.sort((a, b) => rank(a) - rank(b) || (URGENT.includes(a.is) ? a.until - b.until : b.id - a.id));
  }

  /** The accounts used in this browser, the present one first. */
  accounts() { return [...new Set([this.me, ...this.saved.known])].filter(Boolean); }

  /** Also for the other accounts: whoever changes accounts in the wallet must not miss a deadline of the first one. */
  urgent() {
    const now = this.chain.now();
    return this.accounts().flatMap((account) => [...this.games.values()].filter((g) => g.poster === account || g.taker === account)
      .map((g) => ({ ...g, ...status(g, account, now), own: g.poster === account, account }))).filter((g) => URGENT.includes(g.is)).sort((a, b) => a.until - b.until);
  }

  /** The board: open ones, newest first. No more than three of each wallet, so one wallet cannot bury the others. */
  open(stake = null) {
    const now = this.chain.now();
    const per = new Map();
    return [...this.games.values()].filter((g) => g.state === STATE.POSTED && now <= g.takeBy).sort((a, b) => b.id - a.id)
      .filter((g) => { const n = (per.get(g.poster) ?? 0) + 1; per.set(g.poster, n); return n <= PER_WALLET; })
      .filter((g) => stake === null || g.stake === stake);
  }

  stats() {
    const now = this.chain.now();
    const s = { open: 0, playing: 0, finished: 0, missed: 0, locked: 0n, staked: 0n, cancelled: 0 };
    for (const g of this.games.values()) {
      const pot = 2n * g.stake + g.stake / 10n;
      if (g.state === STATE.POSTED) { if (now <= g.takeBy) s.open++; s.locked += g.stake + g.stake / 10n; }
      else if (g.state === STATE.ACTIVE) { s.playing++; s.locked += pot; s.staked += pot; }
      else if (g.taker) { s.staked += pot; if (g.shown) s.finished++; if (g.shown === MISSED) s.missed++; }
      else s.cancelled++;
    }
    return s;
  }

  /** Finished games only. Net is what came back minus what was paid in, without fees. */
  leaders() {
    const players = new Map();
    for (const g of this.games.values()) {
      const got = shares(g);
      if (!got) continue;
      for (const [who, paid, back] of [[g.poster, g.stake + g.stake / 10n, got.poster], [g.taker, g.stake, got.taker]]) {
        const p = players.get(who) ?? { who, net: 0n, games: 0, wins: 0 };
        p.net += back - paid;
        p.games++;
        if (back > paid) p.wins++;
        players.set(who, p);
      }
    }
    return [...players.values()].sort((a, b) => (a.net === b.net ? b.wins - a.wins || (a.who < b.who ? -1 : 1) : a.net < b.net ? 1 : -1)).map((p, i) => ({ ...p, rank: i + 1 }));
  }

  // ---- money ----
  /** Enough for these steps at ten times today's fee, so that a taker who claims can also pay for the move. */
  fees(...steps) {
    const now = steps.reduce((sum, s) => sum + BigInt(GAS[s]), 0n) * this.price * 10n;
    return now > RESERVE ? now : RESERVE;
  }

  /** Looks up the balance again, because it may have changed in another tab. */
  async afford(amount, ...steps) {
    const [balance, price] = await this.chain.ask([["eth_getBalance", this.me, "latest"], ["eth_gasPrice"]]);
    if (balance instanceof Error) throw balance;
    this.balance = BigInt(balance);
    if (!(price instanceof Error)) this.price = BigInt(price);
    const fees = this.fees(...steps);
    const need = amount + fees;
    return { ok: this.balance >= need, need, fees, have: this.balance, short: need > this.balance ? need - this.balance : 0n };
  }

  // ---- sending ----
  /** Asks the wallet. `key` says what it is for, such as "move:7": one of each at a time. */
  async send(key, request, more = {}) {
    const job = { key, what: key.split(":")[0], id: Number(key.split(":")[1]) || null, request, step: "wallet", since: this.chain.clock(), from: this.me, ...more };
    this.jobs.set(key, job);
    this.changed();
    const current = () => this.jobs.get(key) === job;
    try {
      if (!this.provider) throw Object.assign(new Error("no wallet"), { why: "locked" });
      const on = Number(await this.provider.request({ method: "eth_chainId" }));
      if (on !== this.chain.chainId) throw Object.assign(new Error("other network"), { why: "network" });
      const { gas, ...rest } = request;
      const hash = await this.provider.request({ method: "eth_sendTransaction", params: [{ from: this.me, value: "0x0", ...rest, gas: hex(gas), chainId: hex(this.chain.chainId) }] });
      // Also when the player went elsewhere on the page meanwhile: what the wallet sent is on its way.
      Object.assign(job, { hash, step: "sent", at: this.chain.clock(), forwarded: false });
      if (!current()) { const other = this.jobs.get(key); if (other?.hash) return; this.jobs.set(key, job); }
      this.keep();
      this.changed();
      await this.look();
    } catch (e) {
      if (!current()) return;
      this.fail(job, e.why ?? reason(e), e.message);
      if (job.why === "other") await this.look(); // the chain may explain it, for example that someone was faster
    }
  }

  fail(job, why, text = "") {
    Object.assign(job, { step: "failed", why, text: String(text).slice(0, 140) });
    this.keep();
    this.changed();
  }

  forget(key) {
    this.jobs.delete(key);
    this.keep();
    this.changed();
  }

  /** Has it happened on the chain? Our own connection answers, not the wallet. */
  async check(job, receipt) {
    if (job.from !== this.me) return;
    const g = job.id ? this.games.get(job.id) : null;
    const reverted = receipt && Number(receipt.status) === 0;
    const end = () => { this.jobs.delete(job.key); this.keep(); };
    const now = this.chain.now();
    let done = false;
    if (job.what === "post") {
      if (receipt && !reverted) {
        const log = receipt.logs.find((l) => l.address.toLowerCase() === this.chain.core);
        job.id = Number(log.topics[1]);
        const [answer] = await this.chain.ask([this.chain.page(job.id + 1, 1)]);
        if (!(answer instanceof Error)) this.learn(Chain.games(answer));
      }
      const mine = [...this.games.values()].find((x) => x.fingerprint === job.print && x.poster === this.me);
      if (mine) { this.posted = { print: job.print, id: mine.id }; done = true; }
    } else if (job.what === "claim" && g) {
      // The contract refuses a move in the block of the claim, and wallets try a transaction out on the newest block. So wait for one more.
      if (g.taker === this.me) {
        job.taken ??= receipt ? Number(receipt.blockNumber) : this.chain.block + 1;
        done = this.chain.block > job.taken;
      }
      else if (g.state !== STATE.POSTED) return job.step === "failed" && job.why !== "other" ? undefined : this.fail(job, g.taker ? "faster" : "withdrawn");
      else if (now > g.takeBy && !receipt && job.step !== "wallet") return this.fail(job, "closed");
    } else if (job.what === "move" && g) {
      done = g.move > 0;
      if (!done && now > g.due) return end();
    } else if (job.what === "reveal" && g) {
      done = g.state === STATE.CLOSED;
      if (!done && now > g.due) return end();
    } else if (job.what === "finish" && g) done = g.state === STATE.CLOSED;
    else if (job.what === "cancel" && g) {
      done = g.state === STATE.CLOSED;
      if (g.taker) return job.step === "failed" && job.why !== "other" ? undefined : this.fail(job, "taken");
    } else if (job.what === "collect") done = receipt && !reverted;
    else if (job.what === "vote") { done = this.voted === true; if (done) this.poll = null; }
    if (done) return end();
    if (!job.hash || job.step === "failed") return;
    if (reverted) return this.fail(job, "refused-by-chain");
    if (receipt) return;
    const waited = this.chain.clock() - job.at;
    if (waited >= LATE && job.step === "sent") job.step = "late";
    if (waited >= FORWARD && !job.forwarded && this.provider) {
      job.forwarded = true;
      job.ours = await this.chain.forward(this.provider, job.hash).catch(() => false);
    }
    if (waited > DAY) end();
  }

  /** Asks the wallet again for the same thing. If both arrive, the contract refuses the second one. */
  again(key) {
    const { request, what, id, step, hash, at, since, why, text, forwarded, ours, taken, ...more } = this.jobs.get(key);
    return this.send(key, request, more);
  }

  // ---- the steps of a game ----
  /** Looks first, so nobody is asked to pay for a seat that is already gone. */
  async claim(game) {
    const [answer] = await this.chain.ask([this.chain.page(game.id + 1, 1)]).catch(() => []);
    if (typeof answer === "string") this.learn(Chain.games(answer));
    const now = this.games.get(game.id) ?? game;
    if (now.state !== STATE.POSTED) {
      const key = `claim:${game.id}`;
      this.jobs.set(key, { key, what: "claim", id: game.id, from: this.me });
      return this.fail(this.jobs.get(key), now.taker ? "faster" : "withdrawn");
    }
    return this.send(`claim:${game.id}`, this.chain.take(game), { stake: String(game.stake) });
  }
  play(id, move) { return this.send(`move:${id}`, this.chain.play(id, MOVE_IDS[move]), { move }); }
  finish(id) { return this.send(`finish:${id}`, this.chain.finish(id)); }
  cancel(id) { return this.send(`cancel:${id}`, this.chain.cancel(id)); }
  collect() { return this.send("collect", this.chain.withdraw(), { amount: String(this.credit) }); }
  vote(likes) { return this.send("vote", this.chain.vote(likes), { likes }); }

  /** The move is saved before anything is sent. Without it the poster would lose by deadline. */
  async post(move, stake, window) {
    const key = this.saved.keys[this.me]?.key;
    if (!key) throw new Error("set up the backup first");
    const label = random32();
    const secret = secretFor(key, label);
    const print = this.chain.fingerprint(this.me, window, MOVE_IDS[move], secret);
    this.saved.moves[print] = { move, secret, at: Math.floor(this.chain.clock()) };
    this.keep();
    if (this.kept().moves?.[print]?.secret !== secret) throw Object.assign(new Error("this browser keeps nothing"), { why: "storage" });
    this.posted = null;
    return this.send("post", this.chain.post(stake, window, print, label), { print, move, stake: String(stake), window });
  }

  /** The hidden move of my own challenge, if this device knows it. */
  hidden(game) {
    if (!this.saved.moves[game.fingerprint]) this.merge();
    return this.saved.moves[game.fingerprint] ?? null;
  }

  /** Never before the taker's move is on the chain: whoever sees the secret earlier can choose the winning move.
   *  All our servers and the wallet must show the move. The wallet often uses one of the same servers, so it is not enough to ask one of ours. */
  async reveal(game) {
    const mine = this.hidden(game);
    const key = `reveal:${game.id}`;
    const failed = (why) => { const job = { key, what: "reveal", id: game.id, from: this.me }; this.jobs.set(key, job); this.fail(job, why); };
    if (!this.provider) return failed("locked");
    try {
      const own = await this.chain.askAll(this.chain.page(game.id + 1, 1));
      const { to, data } = this.chain.view(this.chain.board, "page(uint256,uint256)", game.id + 1, 1)[1];
      const other = await this.provider.request({ method: "eth_call", params: [{ to, data }, "latest"] });
      if (!own.length || ![...own, other].every((x) => typeof x === "string" && Chain.games(x)[0]?.move > 0)) return failed("early");
    } catch (e) { return failed(reason(e) === "other" ? "early" : reason(e)); }
    return this.send(key, this.chain.reveal(game.id, MOVE_IDS[mine.move], mine.secret), { move: mine.move });
  }

  // ---- getting a hidden move back on another device ----
  get backup() {
    if (!this.saved.keys[this.me]) this.merge();
    return this.saved.keys[this.me] ?? null;
  }

  message() {
    return `Open Trade Protocol, test network\n\nThis opens my hidden moves.\n\nSign it only on the site where you play. Whoever has this signature can see your hidden moves and beat you. It cannot move money out of your wallet.\n\nBoard ${this.chain.board} on chain ${this.chain.chainId}`;
  }

  async signature() {
    const text = `0x${[...new TextEncoder().encode(this.message())].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    return this.provider.request({ method: "personal_sign", params: [text, this.me] });
  }

  /** Two signatures of the same text must be equal, or the wallet cannot bring the secret back later. */
  async backupWithWallet() {
    const [account] = await this.chain.ask([["eth_getCode", this.me, "latest"]]);
    if (account !== "0x") return this.backupWithCode("wallet");
    const [one, two] = [await this.signature(), await this.signature()];
    if (one !== two) return this.backupWithCode("wallet");
    this.saveKey({ key: hashText(one), kind: "wallet" });
    return this.backup;
  }

  backupWithCode(why = null) {
    this.saveKey({ key: random32(), kind: "code", why });
    return this.backup;
  }

  saveKey(entry) {
    if (!this.backup) this.saved.keys[this.me] = entry; // one for good: an earlier code must go on working
    this.keep();
    this.changed();
  }

  /** Tries a key on my own challenge: from a signature, or a backup code. */
  async restore(game, key) {
    if (!isKey(key)) return false;
    const label = await this.chain.label(game);
    if (!label) return false;
    const secret = secretFor(key, label);
    const move = Object.keys(MOVE_IDS).find((m) => this.chain.fingerprint(game.poster, game.window, MOVE_IDS[m], secret) === game.fingerprint);
    if (!move) return false;
    this.saved.moves[game.fingerprint] = { move, secret, at: Math.floor(this.chain.clock()) };
    if (!this.backup) this.saved.keys[this.me] = { key, kind: "code", why: "restored" };
    this.keep();
    this.changed();
    return true;
  }

  async restoreWithWallet(game) { return this.restore(game, hashText(await this.signature())); }
}

const secretFor = (key, label) => hashText(`${key} ${label}`);

/** Why a wallet did not send something. */
export function reason(e) {
  const text = `${e?.message} ${e?.data?.message ?? ""}`;
  if (e?.code === 4001 || /user (rejected|denied)|rejected the request/i.test(text)) return "refused";
  if (/insufficient funds|enough funds/i.test(text)) return "funds";
  if (e?.code === 4900 || e?.code === 4901) return "network";
  return "other";
}
export { DAY, HOURS4, STATE };
