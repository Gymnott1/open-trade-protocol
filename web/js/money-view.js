// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Which test-money screen is shown, and what its buttons do. The engine (money.js) knows the games, the screens only draw.
import { STATE } from "./chain.js";
import { MOVE_NAMES, readAmount, readStake, reason, shares, URGENT } from "./money.js";
import * as show from "./money-screens.js";
import { randomHex } from "./protocol.js";
import { reminders } from "./reminder.js";
import { takeLink } from "./take-link.js";
export { readTakeLink, takeLink } from "./take-link.js";
import { ask, listen, report } from "./diagnostics.js";
import { answer, because, chooseAfresh, useNetwork } from "./wallet.js";

const GAME_JOBS = ["claim", "move", "reveal", "finish", "cancel"];
const NO_FILTER = { from: "", to: "", left: "", poster: "" };
/** The browser's secure randomness. One of 256 values is thrown away, because 256 can't be divided by 3. */
const randomMove = () => { let n; do { [n] = crypto.getRandomValues(new Uint8Array(1)); } while (n > 254); return MOVE_NAMES[1 + (n % 3)]; };

export class MoneyView {
  /** goto() brings the test-money page to the front; say(text) is read out by screen readers. */
  constructor({ money, wallets, deployment, changed, goto, say, copy = async () => true, save = () => true, share = null, site = globalThis.location }) {
    Object.assign(this, { money, wallets, deployment, changed, goto, say, copy, save, share, site });
    Object.assign(this, { at: "board", id: null, filter: { ...NO_FILTER }, sort: "new", turned: false, page: 1, minePage: 1, form: { move: null, stake: "0.001", other: false, window: 86400 }, chosen: {}, announced: new Set(), tried: new Set(), copied: false });
    /** wallet: the one in use. asking: the question in the middle of the page, about connecting. */
    Object.assign(this, { wallet: null, asking: null, turn: null });
  }

  open(at, more = {}) {
    Object.assign(this, { at, copied: false, reported: false, reminded: false, checking: false }, more);
    this.changed();
  }

  // ---- what must not be missed ----
  jobOf(id) { return GAME_JOBS.map((what) => this.money.jobs.get(`${what}:${id}`)).find((j) => j && (j.from === this.money.me || j.why === "account")); }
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

  /** A friend's link to one challenge. It is read by its number, so it opens even if newer challenges hide it on the board. */
  openLink({ chainId, board, id }) {
    const { deployment } = this;
    if (chainId !== deployment.chainId || board !== deployment.board.toLowerCase()) return this.open("other-link");
    this.open("take", { id, reading: null });
    this.reading = this.money.readGame(id).then((g) => { if (!g && this.id === id) this.open("no-game"); }, () => { if (this.id === id && this.at === "take") this.open("link-trouble"); });
    return this.reading;
  }
  inviteLink() { return takeLink(this.site, this.deployment, this.id); }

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
      mineBack: got ? (own ? got.poster : got.taker) : 0n, until: g.until && this.local(g.until), near: left < (g.is === "move" ? 300 : 3600), code: money.backup?.kind === "code" && own, reminded: this.reminded };
  }

  /** The screen beside or over the board, or null when there is none. */
  panel() {
    const { money } = this;
    const at = (key, html, kind = "") => ({ key, html: show.stage(kind, html) });
    const waiting = (job, g) => {
      const until = g?.until && this.local(g.until);
      const near = g && g.until - money.chain.now() < (job.what === "move" ? 300 : 3600);
      return job.step === "failed" ? at(`trouble ${job.key} ${job.why}`, show.trouble({ job, until, near, network: this.deployment.name, account: money.me, wallet: this.wallet?.name, reported: this.reported }))
        : at(`wait ${job.key} ${job.step}`, show.waiting({ job, until, near, link: this.link(job), slow: job.step === "wallet" && this.slow(job.since) }));
    };
    if (this.at === "form") return { key: "form", html: this.drawForm() };
    if (this.at === "filter") { const { list, ...counts } = this.found(); return { key: "filter", html: show.filter({ ...this.filter, wrong: this.wrongAmount(), shown: list.length, ...counts }) }; }
    const pay = { move: this.form.move, stake: readStake(this.form.stake).wei ?? 0n };
    if (this.at === "backup") return at("backup", show.backup.ask());
    if (this.at === "signing") return at(`signing ${this.n}`, show.backup.signing({ n: this.n, slow: this.slow(this.since), wallet: this.wallet?.name }));
    if (this.at === "sign-again") return at("sign-again", show.backup.again());
    if (this.at === "sign-trouble") return at(`sign-trouble ${this.why}`, show.backup.trouble({ wallet: this.wallet?.name, why: this.why, text: this.text, account: money.me, n: this.n, restoring: this.restoring, reported: this.reported }));
    if (this.at === "code") return at("code", show.backup.code({ code: money.backup.key, why: money.backup.why, copied: this.copied, safe: money.backup.safe, kept: this.kept }), "tight");
    if (this.at === "safe") return at("safe", show.backup.safe(pay));
    if (this.at === "poor") return at("poor", show.poor({ ...this.poor, address: money.me, copied: this.copied }));
    if (this.at === "job") {
      const job = money.jobs.get(this.key);
      if (job) return waiting(job);
      if (this.key === "post" && money.posted) { Object.assign(this, { at: "game", id: money.posted.id }); this.form.move = null; } else { this.at = "board"; if (this.key === "collect") this.say("Collected"); }
    }
    if (this.at === "invite" && this.raw()?.state !== STATE.POSTED) this.at = "game"; // taken or cancelled: the game says what is next
    if (this.at === "invite") return at(`invite ${this.id}`, show.invite({ hand: this.raw() && money.hidden(this.raw())?.move, link: this.inviteLink(), canShare: !!this.share, copied: this.copied }));
    if (["other-link", "no-game", "link-trouble"].includes(this.at)) return at(this.at, show.badLink(this.at));
    if (this.at === "take") {
      const game = money.games.get(this.id);
      if (!game) return at("opening", show.opening());
      const closed = game.poster !== money.me && game.state === STATE.POSTED && money.chain.now() > game.takeBy;
      if (closed) return at(`closed ${this.id}`, show.trouble({ job: { what: "claim", why: "closed" } }));
      if (game.state === STATE.POSTED && game.poster !== money.me) return at(`take ${this.id}`, show.take({ game, games: money.played().get(game.poster) ?? 0, until: this.local(game.takeBy), checking: this.checking }), "form");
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

  board(fit) {
    const { money } = this;
    const { list, ...counts } = this.found();
    const pages = Math.max(1, Math.ceil(list.length / fit.cards));
    this.page = Math.min(this.page, pages);
    const games = list.slice((this.page - 1) * fit.cards, this.page * fit.cards).map((g) => ({ ...g, own: g.poster === money.me, until: this.local(g.takeBy) }));
    return show.board({ games, ...counts, shown: list.length, filters: this.filters(), sort: this.sort, turned: this.turned, page: this.page, pages, count: money.mine().filter((g) => [...URGENT, "pot", "unwanted"].includes(g.is)).length, loaded: money.loaded, problem: money.problem });
  }

  found() { return this.money.list({ ...this.filter, sort: this.sort, turned: this.turned }); }
  wrongAmount() { return ["from", "to"].some((k) => !["empty", undefined].includes(readAmount(this.filter[k]).why)); }
  /** How many filters are on. An amount that can't be read filters nothing. */
  filters() { const { from, to, left, poster } = this.filter; return Number([from, to].some((x) => readAmount(x).wei !== undefined)) + Number(!!left) + Number(!!poster.trim()); }

  /** The form says right away what the stake costs and whether balance and fees allow it. Before the payment all of it is read from the chain once more. */
  drawForm() {
    const { money, form } = this, { wei, why } = readStake(form.stake);
    const fees = money.fees("post", "reveal");
    return show.form({ ...form, wei, why, fees, balance: money.me ? money.balance : null, checking: this.checking });
  }

  mine(fit) {
    const all = this.money.me ? this.money.mine() : [];
    const pages = Math.max(1, Math.ceil(all.length / fit.mine));
    this.minePage = Math.min(this.minePage, pages);
    return show.mine({ games: all.slice((this.minePage - 1) * fit.mine, this.minePage * fit.mine).map((g) => this.describe(g)).map((g) => ({ ...g, is: g.is === "lost" ? "reveal" : g.is })),
      page: this.minePage, pages, credit: this.money.credit, me: this.money.me, wallet: this.money.provider ? this.wallet?.name ?? "Wallet" : null, collecting: this.money.jobs.has("collect") });
  }

  // ---- the wallet ----
  /** Waiting long enough to say that the wallet may be locked or hidden. */
  slow(since) { return this.money.chain.clock() - since > this.money.patience.window / 12; }

  /** The window in the middle of the page, or null. */
  dialog() {
    const { asking: a } = this;
    if (!a) return null;
    const more = this.wallets.list().length > 1;
    return { key: `${a.step} ${a.why ?? ""}`, html: show.wallets[a.step]({ ...a, reported: this.reported, dapp: this.wallets.dapp, name: a.wallet?.name, slow: a.since && this.slow(a.since), network: this.deployment.name, more, names: this.names ?? [], now: this.money.provider ? this.names?.indexOf(this.wallet?.name) : -1 }) };
  }

  /** Runs `next` once a wallet on the right network is connected. If that took longer than a second, the player was asked something, and `next` runs only if it asks the wallet nothing:
   *  wallets open their window only right after a click on the page, so paying and signing then need a press of their own. */
  async withWallet(next, { asksNothing = false } = {}) {
    if (this.money.provider) return next();
    this.next = { run: next, asksNothing, at: this.money.chain.clock() };
    const list = this.wallets.list(), known = list.find((w) => w.id === this.money.saved.wallet);
    if (known || list.length === 1) return this.connect(known ?? list[0]);
    return this.choose(list);
  }

  choose(list = this.wallets.list()) {
    this.names = list.map((w) => w.name);
    this.asking = { step: list.length ? "choose" : "none" };
    this.changed();
  }

  /** `afresh`: the wallet forgets what it allowed before, and the player chooses the account again. */
  async connect(wallet, afresh = false) {
    const { money } = this, { provider } = wallet;
    const turn = this.asking = { step: "open", wallet, afresh, since: money.chain.clock() };
    this.reported = false;
    listen(provider);
    if (afresh) { this.next = null; money.use(null, null).catch(() => {}); } // until the wallet has answered, nothing is allowed
    const here = () => this.asking === turn; // not cancelled, and no other wallet chosen since
    this.changed();
    try {
      const first = await (afresh ? chooseAfresh(provider, money.patience) : answer(provider, "eth_requestAccounts", null, money.patience.window));
      if (!here()) return undefined;
      if (!first?.length) throw Object.assign(new Error("no account"), { why: "refused" });
      Object.assign(turn, { step: "network", since: money.chain.clock() });
      this.changed();
      if (await useNetwork(provider, this.deployment, money.patience)) {
        if (!here()) return undefined;
        Object.assign(turn, { step: "open", again: true, since: money.chain.clock() });
        this.changed();
        await chooseAfresh(provider, money.patience);
        if (!here()) return undefined;
        Object.assign(turn, { step: "network", since: money.chain.clock() });
        this.changed();
        if (await useNetwork(provider, this.deployment, money.patience)) throw because("network"); // left out in the wallet's window
      }
      // The account may have been changed while the network question was open. What counts is what the wallet allows now.
      const now = await answer(provider, "eth_accounts", null, money.patience.quick);
      if (!here()) return undefined;
      if (!now?.length) throw Object.assign(new Error("no account"), { why: "refused" });
      this.watch(wallet);
      const changed = now[0].toLowerCase() !== money.me;
      money.use(now[0], provider, wallet.id).catch(() => {});
      this.asking = null;
      for (const job of money.jobs.values()) if (job.step === "failed" && ["unapproved", "network"].includes(job.why)) job.why = job.from === money.me ? "reconnected" : "account";
      if (changed) this.leaveAccount(); else if (this.at === "sign-trouble" && this.why === "unapproved") this.open(this.restoring ? "game" : "backup");
      this.say(`${wallet.name} is connected`);
      this.changed();
      const { next } = this;
      this.next = null;
      const samePress = next && money.chain.clock() - next.at < 1;
      return samePress || next?.asksNothing ? await next.run(samePress) : undefined;
    } catch (e) {
      if (!here()) return undefined;
      this.asking = { step: "trouble", wallet, afresh, why: reason(e), text: e.message };
      return this.changed();
    }
  }

  /** On opening the page: if the wallet already knows this site, no question is asked. A locked wallet answers when it is unlocked, perhaps much later. */
  async reconnect() {
    const wallet = this.wallets.list().find((w) => w.id === this.money.saved.wallet);
    if (!wallet) return;
    const [address] = (await ask(wallet.provider, "eth_accounts").catch(() => null)) ?? [];
    if (!address || this.money.provider || this.asking) return;
    this.watch(wallet);
    await this.money.use(address, wallet.provider, wallet.id);
  }

  /** Listens to the wallet in use and to no other. Wallets report things by themselves, also long after the player has moved on. */
  watch(wallet) {
    this.wallet = wallet;
    listen(wallet.provider);
    if ((this.watched ??= new Set()).has(wallet.provider)) return;
    this.watched.add(wallet.provider);
    wallet.provider.on?.("accountsChanged", (list) => this.heard(wallet.provider, list));
  }

  heard(provider, list) {
    const { money } = this;
    if (provider !== this.wallet?.provider || this.asking?.wallet) return; // connect() asks again at its end
    const address = list?.[0]?.toLowerCase();
    if (!address) { money.use(null, null).catch(() => {}); return; } // locked or disconnected. The next step connects again.
    if (address === money.me && money.provider) return; // some wallets repeat themselves
    const other = address !== money.me;
    money.use(address, provider, this.wallet.id).catch(() => {});
    if (other) this.leaveAccount();
  }

  /** Backup, balance and payment belong to one account, so what was begun with another one stops here. */
  leaveAccount() {
    if (["signing", "sign-again", "safe", "code"].includes(this.at)) this.open("sign-trouble", { why: "account", restoring: false });
    else if (["backup", "poor"].includes(this.at)) this.open("form");
    else this.changed();
  }

  /** One signature for one press. Both must be equal. */
  async sign(n) {
    const { money } = this, turn = this.turn = {};
    const here = () => this.turn === turn && this.at === "signing";
    this.open("signing", { n, since: money.chain.clock(), restoring: false });
    try {
      if (n === 1 && !(await money.plainAccount())) { if (here()) { money.backupWithCode("wallet"); this.open("code", { kept: false }); } return; }
      const signed = await money.signature();
      if (!here()) return;
      if (n === 1) { this.first = signed; this.open("sign-again"); return; }
      const { kind } = money.backupWithSignatures(this.first, signed);
      this.first = null;
      this.open(kind === "wallet" ? "safe" : "code", { kept: false });
    } catch (e) { if (here()) this.open("sign-trouble", { why: reason(e), text: e.message }); }
  }

  /** Gets a hidden move back with the wallet that made the backup. */
  async restoreWithWallet() {
    const { money, id } = this, turn = this.turn = {};
    const here = () => this.turn === turn && this.at === "signing";
    this.open("signing", { n: 0, since: money.chain.clock(), restoring: true });
    try {
      const ok = await money.restoreWithWallet(this.raw());
      if (here()) this.open(ok ? "game" : "enter-code", { id, wrong: false });
    } catch (e) { if (here()) this.open("sign-trouble", { why: reason(e), text: e.message, restoring: true }); }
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

  /** In this order: wallet, balance, backup, and only then, with a press of its own, the payment. */
  async post(pressed = true) {
    const { money } = this, { move, window } = this.form, { wei: stake } = readStake(this.form.stake);
    if (!move || stake === undefined || this.checking) return undefined;
    if (!money.provider) return this.withWallet((samePress) => this.post(samePress), { asksNothing: true });
    if (!(await this.check(stake + stake / 10n, "post", ["post", "reveal"]))) return undefined;
    const { backup } = money;
    if (!backup?.safe) return backup?.kind === "code" ? this.open("code", { kept: false }) : this.open("backup");
    if (!pressed) return this.open("safe");
    this.open("job", { key: "post" });
    return money.post(move, stake, window).catch((e) => { const job = { key: "post", what: "post", from: money.me }; money.jobs.set("post", job); money.fail(job, reason(e), e.message); });
  }

  /** Copies what passed between this page and the wallet. If copying is not allowed, it is saved as a file. */
  async diagnose() {
    const { money, asking } = this;
    const job = this.at === "job" ? money.jobs.get(this.key) : this.at === "game" ? this.jobOf(this.id) : money.jobs.get("vote");
    const steps = [asking?.why && `Step: connecting, stopped as "${asking.why}"`, this.at === "sign-trouble" && `Step: signature, stopped as "${this.why}"`, job && `Step: ${job.what}, ${job.step} as "${job.why ?? ""}", begun with account ${job.from}`].filter(Boolean);
    const text = await report({ wallet: asking?.wallet ?? this.wallet, wallets: this.wallets.list(), page: globalThis.location?.origin ?? "test", steps, holds: money.me, chainId: money.chain.chainId, seconds: Math.min(1.5, money.patience.quick) });
    const copied = await this.copy(text);
    if (!copied) this.save("open-trade-diagnostics.txt", text);
    this.reported = copied ? "Copied" : "Saved as a file";
    this.say(this.reported);
    this.changed();
  }

  raw() { return this.money.games.get(this.id); }

  acts() {
    const { money } = this;
    const job = () => (this.at === "job" ? this.key : this.jobOf(this.id)?.key);
    const step = (f) => () => this.withWallet(() => { this.open("game", { id: this.id }); return f(this.raw()); });
    return {
      board: () => { const failed = this.at === "job" ? money.jobs.get(this.key) : this.jobOf(this.id); if (failed?.step === "failed") money.forget(failed.key); this.open("board"); },
      mine: () => this.open("mine"),
      filter: () => this.open("filter"),
      "clear-filter": () => { this.filter = { ...NO_FILTER }; this.page = 1; },
      sort: ({ value }) => { this.turned = this.sort === value && !this.turned; this.sort = value; this.page = 1; },
      left: ({ value }) => { this.filter.left = value; this.page = 1; },
      "only-poster": () => { this.filter = { ...NO_FILTER, poster: this.raw().poster }; this.page = 1; this.open("board"); },
      /** Something typed into a field that the page reads at once. */
      type: ({ field, value }) => { if (field === "stake") this.form.stake = value; else if (field in NO_FILTER) { this.filter[field] = value; this.page = 1; } },
      page: ({ what, value }) => { if (what === "board") this.page = Number(value); if (what === "mine") this.minePage = Number(value); },
      retry: () => money.readBoard(),
      open: ({ id }) => this.open("game", { id: Number(id) }),
      alert: () => { const a = this.alert(); if (a) { this.goto(); this.open("game", { id: a.id }); } },
      post: () => this.open("form"),
      choose: ({ move }) => { if (this.at === "form") this.form.move = move; else this.chosen[this.id] = move; },
      random: () => { const move = randomMove(); if (this.at === "form") this.form.move = move; else this.chosen[this.id] = move; this.say(`Chosen: ${move}`); },
      stake: ({ value }) => Object.assign(this.form, { stake: value, other: false }),
      "other-stake": () => Object.assign(this.form, { stake: "", other: true }),
      window: ({ value }) => { this.form.window = Number(value); },
      "send-post": () => this.post(),
      "backup-wallet": () => this.sign(1),
      "sign-again": () => this.sign(2),
      "backup-code": () => { money.backupWithCode(); this.open("code", { kept: false }); },
      "show-code": () => this.open("code", { kept: true }),
      "copy-code": async () => { if (await this.copy(money.backup.key)) { Object.assign(this, { copied: true, kept: true }); this.say("Copied"); this.changed(); } },
      "save-code": () => { if (this.save("open-trade-backup-code.txt", `${money.backup.key}\n\nOpens the hidden moves of ${money.me} on the test board ${money.chain.board}. Show it to nobody. It is not a wallet key.\n`)) { this.kept = true; this.changed(); } },
      "saved-code": () => { if (money.backup?.safe) return this.open("mine"); if (!this.kept) return undefined; money.backupSaved(); return this.open(this.form.move ? "safe" : "mine"); },
      take: ({ id }) => this.open("take", { id: Number(id) }),
      "invite-friend": () => this.open("invite"),
      "copy-invite": async () => { if (await this.copy(this.inviteLink())) { this.copied = true; this.say("Copied"); this.changed(); } },
      "share-invite": () => this.share?.(this.inviteLink()),
      "back-to-game": () => this.open("game"),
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
      remind: () => {
        const { id, window, takeBy } = this.raw(), { chainId, board } = money.chain, at = globalThis.location;
        this.reminded = this.save(`open-trade-reminders-${id}.ics`, reminders({ id, window, takeBy: this.local(takeBy), now: Math.floor(money.chain.clock()), chainId, board, url: at ? at.origin + at.pathname : "" }), "text/calendar");
        if (this.reminded) this.say("Saved. Open the file to add the reminders to your calendar.");
      },
      cancel: step((g) => money.cancel(g.id)),
      collect: () => this.withWallet(() => { this.open("job", { key: "collect" }); return money.collect(); }),
      recheck: async () => { const { what, amount, steps } = this.poor; if (await this.check(amount, what, steps)) { if (what === "post") return this.post(); this.open("take"); } },
      again: () => { const key = job(); if (key) return this.withWallet(() => money.again(key)); },
      "change-wallet": () => this.choose(),
      "close-ask": () => { this.asking = null; this.next = null; },
      "ask-again": () => (this.asking?.wallet ? this.connect(this.asking.wallet, this.asking.afresh || this.asking.why === "unapproved") : this.choose()),
      reconnect: () => (this.wallet ? this.connect(this.wallet, true) : this.choose()),
      diagnostics: () => this.diagnose(),
      "drop-job": () => { const key = job(); money.forget(key); if (key === "post") this.open("form"); else if (key?.startsWith("claim")) this.open(this.raw()?.state === STATE.POSTED ? "take" : "board"); else if (key === "collect") this.open("board"); },
      connect: () => this.withWallet(() => {}),
      wallet: ({ value }) => { const wallet = this.wallets.list()[Number(value)]; if (wallet) return this.connect(wallet); },
      switch: async () => {
        const failed = money.jobs.get(job());
        try { if (await useNetwork(money.provider, this.deployment, money.patience)) return this.connect(this.wallet, true); if (failed) failed.why = "switched"; } catch (e) { const why = reason(e); this.say("The network is still the wrong one"); if (failed && why === "slow") failed.why = "slow"; }
        this.changed();
      },
      "restore-wallet": () => this.withWallet(() => this.restoreWithWallet()),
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
