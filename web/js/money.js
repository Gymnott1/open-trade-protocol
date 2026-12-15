// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Test money: challenges on the chain, seen from one player. Knows nothing about the screen.
// The chain is the only truth. What is saved here is the hidden move, and which transactions are on their way.
import { Chain, DAY, GAS, HOURS4, MIN_STAKE, MISSED, STATE, hashText, hex } from "./chain.js";
import { ask } from "./diagnostics.js";
import { answer, because } from "./wallet.js";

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

/** An amount as a player types it, read digit by digit so that nothing is rounded. A comma counts as a point. */
export function readAmount(text) {
  const [, whole, part = ""] = /^(\d{0,9})(?:[.,](\d*))?$/.exec(String(text).trim()) ?? [null, ""];
  if (!String(text).trim()) return { why: "empty" };
  if (!whole && !part) return { why: "number" };
  return part.length > 6 ? { why: "decimals" } : { wei: BigInt(whole || 0) * 10n ** 18n + BigInt(part.padEnd(18, "0")) };
}
export const readStake = (text) => { const a = readAmount(text); return a.wei < MIN_STAKE ? { why: "small" } : a; };

/** Time left on an open challenge, in seconds. */
const LEFT = { "under 1 h": (s) => s < 3600, "under 1 day": (s) => s < DAY, "over 1 day": (s) => s >= DAY };
/** Is this the wallet that was typed? Also knows the short form 0x1234…abcd. */
function isWallet(who, text) {
  const [a, z = ""] = text.trim().toLowerCase().split(/…|\.{2,}/);
  return who.startsWith(a.startsWith("0x") ? a : `0x${a}`) && who.endsWith(z);
}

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
    Object.assign(this, { chain, store, changed, pause, most: MOST, me: null, provider: null, problem: null, loaded: false, complete: false });
    Object.assign(this, { games: new Map(), jobs: new Map(), balance: null, credit: 0n, price: 0n, poll: null, boardAt: 0, oldest: 0, running: false, asked: false });
    this.patience = { quick: 2, window: 120 }; // seconds to wait for a wallet: for a fact, and for a decision of the player
    this.saved = { moves: {}, keys: {}, jobs: [], me: null, wallet: null, known: [], running: [], ...this.kept() };
    this.saved.jobs.forEach((j) => this.jobs.set(j.key, j));
    this.me = this.saved.me;
  }

  kept() { return JSON.parse(this.store.get("money") ?? "{}"); }

  /** Another tab may have saved a hidden move or a backup since this one was opened. Losing those loses money. */
  merge() {
    const { moves, keys, known, running } = this.kept();
    this.saved.moves = { ...moves, ...this.saved.moves };
    for (const [who, entry] of Object.entries(keys ?? {})) {
      const mine = this.saved.keys[who];
      if (!mine || entry.safe !== false) this.saved.keys[who] = { ...entry, safe: entry.safe ?? (mine?.key === entry.key ? mine.safe : undefined) };
    }
    this.saved.known = [...new Set([...this.saved.known, ...(known ?? [])])].slice(-5);
    this.saved.running = [...new Set([...this.saved.running, ...(running ?? []).filter((id) => this.games.get(id)?.state !== STATE.CLOSED)])].slice(-60);
  }

  /** The numbers of my running games are kept on this device, and asked for one by one. So no number of newer challenges can push them out of sight. */
  remember() {
    const own = (g) => [g.poster, g.taker].some((p) => p && this.accounts().includes(p));
    const running = [...new Set([...this.saved.running, ...[...this.games.values()].filter(own).map((g) => g.id)])]
      .filter((id) => { const g = this.games.get(id); return !g || (own(g) && g.state !== STATE.CLOSED); }).slice(-60);
    if (running.join() === this.saved.running.join()) return;
    this.saved.running = running;
    this.keep();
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
    const ids = [...new Set([...running, ...this.saved.running, ...[...this.jobs.values()].map((j) => j.id).filter(Boolean)])].slice(-60);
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
    this.remember();
    this.problem = null;
    for (const j of [...this.jobs.values()]) await this.check(j, good(receipts.get(j)) ? receipts.get(j) : null);
    this.changed();
    return true;
  }

  /** One challenge by its number, for a link that opens it. Works without the board, so a buried challenge opens too. null: there is none. */
  async readGame(id) {
    const [next] = await this.chain.ask([this.chain.view(this.chain.core, "nextId()")]);
    if (next instanceof Error) throw next;
    if (id >= Number(next)) { this.changed(); return null; } // not posted yet; asking for it would search all the way down
    const [answer] = await this.chain.ask([this.chain.page(id + 1, 1)]);
    if (answer instanceof Error) throw answer;
    const [game] = Chain.games(answer).filter((g) => g.id === id);
    if (game) this.learn([game]);
    this.changed();
    return game ?? null;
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
      while (!this.complete && this.games.size < this.most) {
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

  /** The board: open ones that fit the filter, in the order asked for. No more than three of each wallet, so one wallet cannot bury the others, unless the player asks for that wallet.
   *  Covers only what is loaded, so it also says how much that is. `from`, `to`: the stake as typed. `left`: a key of LEFT. `turned`: the other way round. */
  list({ from = "", to = "", left = "", poster = "", sort = "new", turned = false } = {}) {
    const now = this.chain.now();
    const [least, most] = [readAmount(from).wei, readAmount(to).wei];
    const open = [...this.games.values()].filter((g) => g.state === STATE.POSTED && now <= g.takeBy);
    const fits = open.filter((g) => (least === undefined || g.stake >= least) && (most === undefined || g.stake <= most) && (!left || LEFT[left](g.takeBy - now)) && (!poster.trim() || isWallet(g.poster, poster)));
    const played = this.played();
    const big = (a, b) => (a < b ? 1 : a > b ? -1 : 0);
    const order = { new: () => 0, time: (a, b) => a.takeBy - b.takeBy, stake: (a, b) => big(a.stake, b.stake), games: (a, b) => (played.get(b.poster) ?? 0) - (played.get(a.poster) ?? 0) }[sort];
    const per = new Map(), way = turned ? -1 : 1;
    const list = fits.sort((a, b) => way * (order(a, b) || b.id - a.id))
      .filter((g) => { const n = (per.get(g.poster) ?? 0) + 1; per.set(g.poster, n); return poster.trim() || n <= PER_WALLET; })
      .map((g) => ({ ...g, games: played.get(g.poster) ?? 0 }));
    return { list, open: open.length, fits: fits.length, known: this.games.size, covers: this.complete ? "all" : this.games.size >= this.most ? "newest" : "so far" };
  }

  /** Finished games of every wallet, as in the ranking. Playing against yourself counts too, so it proves little. */
  played() {
    const n = new Map();
    for (const g of this.games.values()) if (g.state === STATE.CLOSED && g.taker && g.shown) for (const who of [g.poster, g.taker]) n.set(who, (n.get(who) ?? 0) + 1);
    return n;
  }

  /** Everything here is counted from the challenges on the chain. Staked = paid out + held. Challenges taken back are left out of the money. */
  stats() {
    const now = this.chain.now();
    const s = { open: 0, moving: 0, revealing: 0, finished: 0, draws: 0, missed: 0, cancelled: 0, staked: 0n, paid: 0n, held: 0n, openStakes: 0n, biggest: 0n, biggestOpen: 0n, rock: 0, paper: 0, scissors: 0, wallets: 0, latest: null };
    const wallets = new Set();
    const larger = (a, b) => (a > b ? a : b);
    let newest = -1;
    for (const g of this.games.values()) {
      wallets.add(g.poster);
      if (g.taker) wallets.add(g.taker);
      const mine = g.stake + g.stake / 10n, pot = mine + g.stake;
      if (g.state === STATE.CLOSED && !g.taker) { s.cancelled++; continue; }
      s.biggest = larger(s.biggest, g.stake);
      if (g.state === STATE.POSTED) {
        s.held += mine;
        if (now <= g.takeBy) { s.open++; s.openStakes += g.stake; s.biggestOpen = larger(s.biggestOpen, g.stake); }
      } else if (g.state === STATE.ACTIVE) {
        s.held += pot;
        if (now > g.due) s.missed++; else if (g.move) s.revealing++; else s.moving++;
      } else {
        s.paid += pot;
        if (!g.shown) continue; // ended by agreement
        s.finished++;
        if (g.shown === MISSED) s.missed++;
        else {
          if (g.shown === g.move) s.draws++;
          for (const m of [g.move, g.shown]) s[MOVE_NAMES[m]]++;
        }
        const when = g.shown === MISSED ? g.due : g.due - g.window; // the moment of the taker's move, or of the missed deadline
        if (when > newest || (when === newest && g.id > s.latest.id)) { newest = when; s.latest = g; }
      }
    }
    s.staked = s.paid + s.held;
    s.wallets = wallets.size;
    if (s.latest) {
      const { shown, move } = s.latest, result = (shown - move + 3) % 3;
      s.latest = shown === MISSED ? { missed: true } : result === 0 ? { draw: MOVE_NAMES[move] } : { won: MOVE_NAMES[result === 1 ? shown : move], lost: MOVE_NAMES[result === 1 ? move : shown] };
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
  /** Wallets approve accounts for each site, and that can change at any moment. So before every signature and payment: may I still use this account?
   *  If the wallet now allows another one, the page changes to it and stops, because backup and balance belong to an account. */
  async allowed() {
    const { provider, patience } = this;
    if (!provider) throw because("locked");
    const same = (e) => (e.why === "slow" ? [] : Promise.reject(e)); // a locked wallet does not answer this, but it opens for the next question
    let list = await answer(provider, "eth_accounts", null, patience.quick).catch(same);
    if (!list?.length) list = await answer(provider, "eth_requestAccounts", null, patience.window);
    if (provider !== this.provider) throw because("account");
    const now = (list ?? []).map((a) => a.toLowerCase());
    if (now.includes(this.me)) return;
    if (!now.length) throw because("locked");
    this.use(now[0], provider).catch(() => {});
    throw because("account");
  }

  /** Asks the wallet. `key` says what it is for, such as "move:7": one of each at a time. */
  async send(key, request, more = {}) {
    const job = { key, what: key.split(":")[0], id: Number(key.split(":")[1]) || null, request, step: "wallet", since: this.chain.clock(), from: this.me, ...more };
    this.jobs.set(key, job);
    this.changed();
    const current = () => this.jobs.get(key) === job;
    /** Also when the page stopped waiting, or the player went elsewhere: what the wallet sent is on its way. */
    const sent = (hash) => {
      if (!current()) { if (this.jobs.get(key)?.hash) return undefined; this.jobs.set(key, job); }
      Object.assign(job, { hash, step: "sent", at: this.chain.clock(), forwarded: false, why: undefined });
      this.keep();
      this.changed();
      return this.look();
    };
    try {
      const { provider, patience } = this;
      await this.allowed();
      if (Number(await answer(provider, "eth_chainId", null, patience.quick)) !== this.chain.chainId) throw because("network");
      if (!current()) return undefined;
      const { gas, ...rest } = request;
      const asked = ask(provider, "eth_sendTransaction", [{ from: this.me, value: "0x0", ...rest, gas: hex(gas), chainId: hex(this.chain.chainId) }]).then(sent);
      asked.catch(() => {});
      let timer;
      const late = new Promise((_, no) => { timer = setTimeout(() => no(because("slow")), patience.window * 1000); });
      return await Promise.race([asked, late]).finally(() => clearTimeout(timer));
    } catch (e) {
      if (!current() || job.hash) return undefined;
      this.fail(job, reason(e), e.message);
      if (job.why === "other") await this.look(); // the chain may explain it, for example that someone was faster
      return undefined;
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
    const why = now.state !== STATE.POSTED ? (now.taker ? "faster" : "withdrawn") : this.chain.now() > now.takeBy ? "closed" : null;
    if (why) {
      const key = `claim:${game.id}`;
      this.jobs.set(key, { key, what: "claim", id: game.id, from: this.me });
      return this.fail(this.jobs.get(key), why);
    }
    return this.send(`claim:${game.id}`, this.chain.take(game), { stake: String(game.stake) });
  }
  play(id, move) { return this.send(`move:${id}`, this.chain.play(id, MOVE_IDS[move]), { move }); }
  finish(id) { return this.send(`finish:${id}`, this.chain.finish(id)); }
  cancel(id) { return this.send(`cancel:${id}`, this.chain.cancel(id)); }
  collect() { return this.send("collect", this.chain.withdraw(), { amount: String(this.credit) }); }
  vote(likes) { return this.send("vote", this.chain.vote(likes), { likes }); }

  /** The move is saved before anything is sent, and only with a backup the player has confirmed. Without it the poster would lose by deadline. */
  async post(move, stake, window) {
    const { key, safe } = this.backup ?? {};
    if (!key || !safe) throw Object.assign(new Error("set up the backup first"), { why: "backup" });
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
   *  All our servers and the wallet must show the move. The wallet often uses one of the same servers, so it is not enough to ask one of ours.
   *  MetaMask answers "latest" from a block up to 20 seconds old, but a block asked by its number at once. So the number of our oldest server comes first. */
  async reveal(game) {
    const mine = this.hidden(game);
    const key = `reveal:${game.id}`;
    const failed = (why) => { const job = { key, what: "reveal", id: game.id, from: this.me }; this.jobs.set(key, job); this.fail(job, why); };
    if (!this.provider) return failed("locked");
    try {
      const own = await this.chain.askAll(this.chain.page(game.id + 1, 1));
      const { to, data } = this.chain.view(this.chain.board, "page(uint256,uint256)", game.id + 1, 1)[1];
      const moved = (x) => typeof x === "string" && Chain.games(x)[0]?.move > 0;
      if (!own.length || !own.every((x) => moved(x.answer))) return failed("early");
      const wallet = (block) => answer(this.provider, "eth_call", [{ to, data }, block], 15);
      const oldest = own.map((x) => x.block).sort((a, b) => Number(a) - Number(b))[0];
      if (!moved(await wallet(oldest).catch(() => null)) && !moved(await wallet("latest"))) return failed("early");
    } catch (e) { return failed(reason(e) === "other" ? "early" : reason(e)); }
    return this.send(key, this.chain.reveal(game.id, MOVE_IDS[mine.move], mine.secret), { move: mine.move });
  }

  // ---- getting a hidden move back on another device ----
  /** `safe`: the player has confirmed that it is kept somewhere else too, or the wallet can make it again. */
  get backup() {
    if (!this.saved.keys[this.me]) this.merge();
    const b = this.saved.keys[this.me];
    return b ? { ...b, safe: b.safe ?? b.kind === "wallet" } : null;
  }

  message() {
    return `Open Trade Protocol, test network\n\nThis opens my hidden moves.\n\nSign it only on the site where you play. Whoever has this signature can see your hidden moves and beat you. It cannot move money out of your wallet.\n\nBoard ${this.chain.board} on chain ${this.chain.chainId}`;
  }

  async signature() {
    const { me } = this;
    await this.allowed();
    const text = `0x${[...new TextEncoder().encode(this.message())].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    const signed = await answer(this.provider, "personal_sign", [text, me], this.patience.window);
    if (me !== this.me) throw because("account");
    return signed;
  }

  /** Accounts that are contracts cannot give the same signature again. Asks our own server, not the wallet. */
  async plainAccount() {
    const [code] = await this.chain.ask([["eth_getCode", this.me, "latest"]]);
    return code === "0x";
  }

  /** Two signatures of the same text must be equal, or the wallet cannot bring the secret back later. */
  backupWithSignatures(one, two) {
    if (one !== two) return this.backupWithCode("wallet");
    this.saveKey({ key: hashText(one), kind: "wallet", safe: true });
    return this.backup;
  }

  /** Needs no wallet at all. Nothing can be posted with it until backupSaved(). */
  backupWithCode(why = null) {
    this.saveKey({ key: random32(), kind: "code", why, safe: false });
    return this.backup;
  }

  backupSaved() {
    const entry = this.saved.keys[this.me];
    if (entry) entry.safe = true;
    this.keep();
    this.changed();
  }

  saveKey(entry) {
    const now = this.backup && this.saved.keys[this.me];
    // One for good: an earlier code must go on working. Only a code that was never confirmed has opened nothing yet, so a wallet may take its place.
    if (!now || (now.safe === false && entry.kind === "wallet")) this.saved.keys[this.me] = entry;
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
    if (!this.backup) this.saved.keys[this.me] = { key, kind: "code", why: "restored", safe: true };
    this.keep();
    this.changed();
    return true;
  }

  async restoreWithWallet(game) { return this.restore(game, hashText(await this.signature())); }
}

const secretFor = (key, label) => hashText(`${key} ${label}`);

/** Why a wallet did not do something. */
export function reason(e) {
  const text = `${e?.message} ${e?.data?.message ?? ""}`;
  if (e?.why) return e.why;
  if (e?.code === 4001 || /user (rejected|denied|declined)|rejected the request/i.test(text)) return "refused";
  if (e?.code === 4100 || /not been authorized|unauthorized/i.test(text)) return "unapproved";
  if (/already (pending|processing)/i.test(text)) return "busy";
  if (/insufficient funds|enough funds/i.test(text)) return "funds";
  if (e?.code === 4900 || e?.code === 4901) return "network";
  return "other";
}
export { DAY, HOURS4, STATE };
// otp-pqnaqc6q0zwnf5
