// Which test-money screen is shown, and what its buttons do. The engine (money.js) knows the games, the screens only draw.
import { STATE } from "./chain.js";
import { MOVE_NAMES, shares, URGENT } from "./money.js";
import * as show from "./money-screens.js";
import { randomHex } from "./protocol.js";
import { onNetwork, switchNetwork } from "./wallet.js";

const GAME_JOBS = ["claim", "move", "reveal", "finish", "cancel"];
const wei = (text) => BigInt(Math.round(Number(text) * 1e6)) * 10n ** 12n;
const randomMove = () => { let n; do { [n] = crypto.getRandomValues(new Uint8Array(1)); } while (n > 254); return MOVE_NAMES[1 + (n % 3)]; };

export class MoneyView {
  /** goto() brings the test-money page to the front; say(text) is read out by screen readers. */
  constructor({ money, wallets, deployment, changed, goto, say }) {
    Object.assign(this, { money, wallets, deployment, changed, goto, say });
    Object.assign(this, { at: "board", id: null, filter: "", page: 1, minePage: 1, form: { move: null, stake: "0.001", window: 86400 }, chosen: {}, announced: new Set(), tried: new Set(), copied: false });
  }

  open(at, more = {}) {
    Object.assign(this, { at, copied: false, checking: false }, more);
    this.changed();
  }

  // ---- what must not be missed ----
  jobOf(id) { return GAME_JOBS.map((what) => this.money.jobs.get(`${what}:${id}`)).find((j) => j && j.from === this.money.me); }
  claiming() { return [...this.money.jobs.values()].find((j) => j.what === "claim" && j.step !== "failed" && j.from === this.money.me); }

  alert() {
    const [first, ...more] = this.money.urgent();
    if (first) return { is: first.is, id: first.id, until: this.local(first.until), more: more.length };
    const job = this.claiming();
    return job ? { is: "claiming", id: job.id } : null;
  }

  /** Opens the most urgent game by itself: always when a move is due, and for a reveal when the player has just come back. */
  announce({ justCame, busy }) {
    const due = this.money.urgent().filter((g) => !this.announced.has(`${g.is}:${g.id}`));
    if (!due.length || busy) return;
    const first = due[0];
    if (first.is === "move" || justCame) {
      for (const g of due) this.announced.add(`${g.is}:${g.id}`);
      if (this.at === "game" && this.id === first.id) return;
      this.goto();
      this.open("game", { id: first.id });
    } else if (!this.told?.has(first.id)) { (this.told ??= new Set()).add(first.id); this.say("Someone played your challenge. Reveal now."); }
  }

  /** The page shows this device's clock, deadlines follow the chain's. */
  local(t) { return Math.round(t - this.money.chain.ahead); }
  link(job) { return this.deployment.explorer && job?.hash ? `${this.deployment.explorer}/tx/${job.hash}` : ""; }

  // ---- drawing ----
  describe(g) {
    const { money } = this;
    const own = g.own, raw = money.games.get(g.id);
    const hand = own ? money.hidden(g)?.move ?? MOVE_NAMES[g.shown] ?? null : MOVE_NAMES[g.move];
    const got = shares(raw);
    const left = (g.until ?? Infinity) - money.chain.now();
    return { ...g, is: g.is === "reveal" && !money.hidden(g) ? "lost" : g.is, hand, theirs: (own ? MOVE_NAMES[g.move] : MOVE_NAMES[g.shown]) ?? null, credit: money.credit, pot: 2n * g.stake + g.stake / 10n,
      mineBack: got ? (own ? got.poster : got.taker) : 0n, until: g.until && this.local(g.until), near: left < (g.is === "move" ? 300 : 3600), code: money.backup?.kind === "code" && own };
  }

  /** The screen beside or over the board, or null when there is none. */
  panel() {
    const { money } = this;
    const at = (key, html, kind = "") => ({ key, html: show.stage(kind, html) });
    const waiting = (job, g) => {
      const until = g?.until && this.local(g.until);
      const near = g && g.until - money.chain.now() < (job.what === "move" ? 300 : 3600);
      return job.step === "failed" ? at(`trouble ${job.key} ${job.why}`, show.trouble({ job, until, near, network: this.deployment.name }))
        : at(`wait ${job.key} ${job.step}`, show.waiting({ job, until, near, link: this.link(job), slow: job.step === "wallet" && money.chain.clock() - job.since > 10 }));
    };
    if (this.at === "form") return { key: "form", html: show.form({ ...this.form, checking: this.checking }) };
    if (this.at === "backup") return at("backup", show.backup.ask());
    if (this.at === "signing") return at("signing", show.backup.signing());
    if (this.at === "code") return at("code", show.backup.code({ code: money.backup.key, why: money.backup.why, copied: this.copied }), "tight");
    if (this.at === "wallet") return at(`wallet ${this.step}`, show.wallets[this.step]({ names: this.names ?? [], network: this.deployment.name }));
    if (this.at === "poor") return at("poor", show.poor({ ...this.poor, address: money.me, copied: this.copied }));
    if (this.at === "job") {
      const job = money.jobs.get(this.key);
      if (job) return waiting(job);
      if (this.key === "post" && money.posted) { Object.assign(this, { at: "game", id: money.posted.id }); this.form.move = null; } else { this.at = "board"; if (this.key === "collect") this.say("Collected"); }
    }
    if (this.at === "take") {
      const game = money.games.get(this.id);
      if (game?.state === STATE.POSTED) return at(`take ${this.id}`, show.take({ game, checking: this.checking }), "form");
      this.at = "game";
    }
    if (this.at !== "game" && this.at !== "enter-code") return null;
    const entry = money.mine().find((g) => g.id === this.id);
    const job = this.jobOf(this.id);
    if (job && this.at === "game") return waiting(job, entry);
    const due = entry ? null : money.urgent().find((g) => g.id === this.id);
    if (due) return at(`other ${due.id}`, show.otherAccount({ is: due.is, until: this.local(due.until), near: due.until - money.chain.now() < (due.is === "move" ? 300 : 3600), account: due.account }));
    if (!entry) return at("gone", show.trouble({ job: { what: "claim", why: this.raw() && !this.raw().taker ? "withdrawn" : "faster" } }));
    const g = this.describe(entry);
    if (g.is === "lost" && money.backup && !this.tried.has(g.id)) { this.tried.add(g.id); money.restore(money.games.get(g.id), money.backup.key).catch(() => {}); }
    if (this.at === "enter-code" && g.is === "lost") return at(`enter ${g.id}`, show.enterCode({ ...g, wrong: this.wrong }));
    if (g.is === "move") return at(`move ${g.id}`, show.move({ ...g, chosen: this.chosen[g.id] }), "form due");
    return at(`${g.is} ${g.id}`, show.game(g), show.kindOf(g));
  }

  board(fit, alert) {
    const { money } = this;
    const all = money.open(this.filter ? wei(this.filter) : null);
    const pages = Math.max(1, Math.ceil(all.length / fit.cards));
    this.page = Math.min(this.page, pages);
    const now = money.chain.now();
    const games = all.slice((this.page - 1) * fit.cards, this.page * fit.cards).map((g) => ({ ...g, own: g.poster === money.me, age: Math.max(0, now - (g.takeBy - (g.window === 14400 ? 14400 : 7 * 86400))) }));
    return show.board({ games, stake: this.filter, page: this.page, pages, count: money.mine().filter((g) => [...URGENT, "pot", "unwanted"].includes(g.is)).length, loaded: money.loaded, problem: money.problem, alert });
  }

  mine(fit, title) {
    const all = this.money.me ? this.money.mine() : [];
    const pages = Math.max(1, Math.ceil(all.length / fit.mine));
    this.minePage = Math.min(this.minePage, pages);
    return show.mine({ games: all.slice((this.minePage - 1) * fit.mine, this.minePage * fit.mine).map((g) => this.describe(g)).map((g) => ({ ...g, is: g.is === "lost" ? "reveal" : g.is })),
      page: this.minePage, pages, credit: this.money.credit, me: this.money.me, collecting: this.money.jobs.has("collect"), title });
  }

  // ---- the wallet ----
  /** Runs `next` once a wallet on the right network is connected. */
  async withWallet(next) {
    if (this.money.provider) return next();
    this.next = next;
    const list = this.wallets.list();
    this.names = list.map((w) => w.name);
    if (!list.length) return this.open("wallet", { step: "none" });
    const known = list.find((w) => w.id === this.money.saved.wallet);
    if (list.length > 1 && !known) return this.open("wallet", { step: "choose" });
    return this.connect(known ?? list[0]);
  }

  async connect(wallet) {
    this.candidate = wallet;
    const back = { at: this.at, id: this.id };
    this.open("wallet", { step: "open" });
    try {
      const [address] = await wallet.provider.request({ method: "eth_requestAccounts" });
      if (!address) throw new Error("no account");
      if (!(await onNetwork(wallet.provider, this.money.chain.chainId)) && !(await switchNetwork(wallet.provider, this.deployment))) return this.open("wallet", { step: "network" });
      this.watch(wallet.provider);
      await this.money.use(address, wallet.provider, wallet.id);
      if (this.at === "wallet") this.open(back.at === "wallet" ? "board" : back.at, { id: back.id });
      const { next } = this;
      this.next = null;
      await next?.();
    } catch { this.open("wallet", { step: "refused" }); }
  }

  /** On opening the page: if the wallet already knows this site, no question is asked. */
  async reconnect() {
    const wallet = this.wallets.list().find((w) => w.id === this.money.saved.wallet);
    if (!wallet) return;
    const [address] = await wallet.provider.request({ method: "eth_accounts" }).catch(() => []);
    if (!address) return;
    this.watch(wallet.provider);
    await this.money.use(address, wallet.provider, wallet.id);
  }

  watch(provider) {
    if (this.watched === provider) return;
    this.watched = provider;
    provider.on?.("accountsChanged", ([address]) => { this.money.use(address, provider); this.open("board"); });
  }

  /** Enough money for all steps? If not, says so before anything is paid. */
  async check(amount, what, steps) {
    this.checking = true;
    this.changed();
    try {
      const result = await this.money.afford(amount, ...steps);
      this.checking = false;
      if (!result.ok) this.open("poor", { poor: { ...result, what, amount, steps } });
      return result.ok;
    } catch {
      this.checking = false;
      this.say("The test network doesn't answer. Try again.");
      this.money.trouble(new Error("no answer"));
      return false;
    }
  }

  async post() {
    const { move, stake, window } = this.form;
    if (!move || this.checking) return;
    await this.withWallet(async () => {
      if (!(await this.check(wei(stake) * 11n / 10n, "post", ["post", "reveal"]))) return;
      if (!this.money.backup) return this.open("backup");
      this.open("job", { key: "post" });
      const sending = this.money.post(move, wei(stake), window);
      await sending.catch((e) => { const job = { key: "post", what: "post", from: this.money.me }; this.money.jobs.set("post", job); this.money.fail(job, e.why ?? "other", e.message); });
    });
  }

  raw() { return this.money.games.get(this.id); }

  acts() {
    const { money } = this;
    const job = () => (this.at === "job" ? this.key : this.jobOf(this.id)?.key);
    const step = (f) => () => this.withWallet(() => { this.open("game", { id: this.id }); return f(this.raw()); });
    return {
      board: () => { const failed = this.at === "job" ? money.jobs.get(this.key) : this.jobOf(this.id); if (failed?.step === "failed") money.forget(failed.key); this.open("board"); },
      mine: () => this.open("mine"),
      filter: ({ value }) => { this.filter = value; this.page = 1; },
      page: ({ what, value }) => { if (what === "board") this.page = Number(value); if (what === "mine") this.minePage = Number(value); },
      retry: () => money.readBoard(),
      open: ({ id }) => this.open("game", { id: Number(id) }),
      alert: () => { const a = this.alert(); if (a) { this.goto(); this.open("game", { id: a.id }); } },
      post: () => this.open("form"),
      choose: ({ move }) => { if (this.at === "form") this.form.move = move; else this.chosen[this.id] = move; },
      random: () => { const move = randomMove(); if (this.at === "form") this.form.move = move; else this.chosen[this.id] = move; this.say(`Chosen: ${move}`); },
      stake: ({ value }) => { this.form.stake = value; },
      window: ({ value }) => { this.form.window = Number(value); },
      "send-post": () => this.post(),
      "backup-wallet": async () => { this.open("signing"); try { const b = await money.backupWithWallet(); if (this.at !== "signing") return; if (b.kind === "code") this.open("code"); else await this.post(); } catch { if (this.at === "signing") this.open("backup"); } },
      "backup-code": () => { money.backupWithCode(); this.open("code"); },
      "show-code": () => this.open("code"),
      "saved-code": () => (this.form.move ? this.post() : this.open("mine")),
      take: ({ id }) => this.open("take", { id: Number(id) }),
      claim: () => { if (this.checking) return; const game = this.raw(); return this.withWallet(async () => {
        if (game.poster === money.me) return this.open("game", { id: game.id });
        this.open("take", { id: game.id });
        if (!(await this.check(game.stake, "claim", ["claim", "move"]))) return;
        this.open("game", { id: game.id });
        await money.claim(game);
      }); },
      "send-move": () => { const move = this.chosen[this.id]; if (move) return step(() => money.play(this.id, move))(); },
      reveal: step((g) => money.reveal(g)),
      finish: step((g) => money.finish(g.id)),
      cancel: step((g) => money.cancel(g.id)),
      collect: () => this.withWallet(() => { this.open("job", { key: "collect" }); return money.collect(); }),
      recheck: async () => { const { what, amount, steps } = this.poor; if (await this.check(amount, what, steps)) { if (what === "post") return this.post(); this.open("take"); } },
      again: () => { const key = job(); if (key) return this.withWallet(() => money.again(key)); },
      "drop-job": () => { const key = job(); money.forget(key); if (key === "post") this.open("form"); else if (key?.startsWith("claim")) this.open(this.raw()?.state === STATE.POSTED ? "take" : "board"); else if (key === "collect") this.open("board"); },
      connect: () => this.withWallet(() => {}),
      wallet: ({ value }) => this.connect(this.wallets.list()[Number(value)]),
      switch: async () => { const provider = money.provider ?? this.candidate?.provider; try { await switchNetwork(provider, this.deployment); } catch { return; } const key = job(); if (key) return money.again(key); return this.connect(this.candidate); },
      "restore-wallet": () => this.withWallet(async () => { const id = this.id; this.open("game", { id }); const ok = await money.restoreWithWallet(this.raw()).catch(() => false); if (!ok) this.open("enter-code", { id, wrong: false }); }),
      "enter-code": () => this.open("enter-code", { wrong: false }),
      "restore-code": async () => { const text = document.getElementById("code").value.trim().toLowerCase(); const ok = await money.restore(this.raw(), text).catch(() => false); this.open(ok ? "game" : "enter-code", { wrong: !ok }); },
    };
  }
}

/** Free votes: one key of its own, kept in this browser, so voting twice from here is not possible by accident. */
export function voteKey(store) {
  const saved = JSON.parse(store.get("vote") ?? "null");
  if (saved?.secret) return saved;
  return { secret: randomHex(), likes: null };
}
