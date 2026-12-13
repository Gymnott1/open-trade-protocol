// Randomised sequences. After every step each contract must hold exactly what it owes.
// Short by default; `npm run test:fuzz` goes deeper. Replay one: FUZZ_SEED=<n> FUZZ_RUNS=1
import { expect } from "chai";
import { DAY, DEPOSIT, E, MAX_WAIT, STAKE, deployAll, ethers, networkHelpers, mine, salt, skip } from "./helpers.js";

const RUNS = Number(process.env.FUZZ_RUNS ?? 1);
const STEPS = Number(process.env.FUZZ_STEPS ?? 100);
const SEED = Number(process.env.FUZZ_SEED ?? 1);
const [FUNDING, ACTIVE, CLOSED] = [1n, 2n, 3n];
const [AWAITING_RESPONSE, AWAITING_DRAW, VOTING, DONE] = [1n, 2n, 3n, 4n];

function rng(seed) { // mulberry32
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

class Fuzzer {
  constructor(world, seed, hits) {
    Object.assign(this, world);
    this.w = world;
    this.rand = rng(seed);
    this.hits = hits;
    this.people = world.signers.slice(1, 7);
    this.jurorPool = [...world.jurors, ...world.signers.slice(1, 4)]; // some parties are jurors too
    this.games = [];
    this.orders = [];
    this.secrets = new Map();
    this.outsider = world.signers[9];
    this.log = [];
    this.closed = new Set();
    this.watched = [...world.signers.slice(0, 7), this.outsider, ...world.jurors];
  }

  int(n) { return Math.floor(this.rand() * n); }
  pick(list) { return list[this.int(list.length)]; }
  shuffled(list) { return list.map((x) => [this.rand(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]); }

  /** Every possible action, aimed at one trade if `focus` is given. */
  async actionsFor(focus) {
    const { w, core, rps, jury, delivery } = this;
    const anyone = this.pick([...this.people, this.outsider]);
    const all = {
      newGame: async () => {
        const players = this.shuffled(this.people).slice(0, 2 + this.int(3));
        const id = await w.createGame(players, 1 + this.int(3));
        this.games.push({ id, players });
      },
      newOrder: async () => {
        const o = await w.newOrder({ riderBond: E("2") + BigInt(this.int(1e9)) });
        this.orders.push({ ...o, players: [o.buyer, o.seller, o.rider] });
      },
      register: () => jury.connect(this.pick(this.jurorPool)).register({ value: STAKE }),
      leave: () => jury.connect(this.pick(this.jurorPool)).leave(),
      withdrawCore: () => core.connect(anyone).withdraw(),
      withdrawJury: () => jury.connect(this.pick([...this.jurorPool, ...this.people])).withdraw(),
      wait: async () => skip(this.pick([5, 61, 61, 301, 601, 3601, 3601, DAY + 1, this.rand() < 0.1 ? 41 * DAY : 61])),
      blocks: async () => mine(this.pick([1, 6, 6, 6, 260])),
      blocks6: () => mine(6),
      ...Object.fromEntries([61, 301, 601, 3601, DAY + 1, 2 * DAY, MAX_WAIT + 1, 41 * DAY].map((t) => [`wait${t}`, () => skip(t)])),
    };
    const trade = focus ?? this.pick([...this.games, ...this.orders].slice(-6));
    if (trade) {
      const info = await core.info(trade.id);
      const payer = this.pick(trade.players);
      const amount = info.amounts[trade.players.indexOf(payer)];
      const pot = info.pot;
      const cut = pot === 0n ? 0n : (pot * BigInt(this.int(101))) / 100n;
      const shares = trade.players.map((_, i) => (i === 0 ? cut : i === 1 ? pot - cut : 0n));
      Object.assign(all, {
        fund: () => core.connect(payer).fund(trade.id, { value: amount }),
        fundAll: async () => { for (const [i, p] of trade.players.entries()) await core.connect(p).fund(trade.id, { value: info.amounts[i] }); },
        fundWrong: () => core.connect(payer).fund(trade.id, { value: amount + 1n }),
        agreeOne: () => w.offer(payer, trade.id, shares),
        agreeAll: async () => { if (focus || this.rand() < 0.15) for (const p of trade.players) await w.offer(p, trade.id, shares); else throw new Error("skipped"); },
        agreeTooMuch: async () => { for (const p of trade.players) await w.offer(p, trade.id, shares.map((s) => s + 1n)); },
        cancel: () => core.connect(anyone).cancel(trade.id),
        cancelPaid: () => core.connect(payer).cancel(trade.id),
        expire: () => core.connect(anyone).expire(trade.id),
        settleByOutsider: () => core.connect(anyone).settle(trade.id, shares),
      });
    }
    const game = focus ? (focus.code ? undefined : focus) : this.pick(this.games.slice(-3));
    if (game) {
      const { round } = await rps.game(game.id);
      const player = this.pick(game.players);
      const commit = async (p) => {
        const key = `g${game.id}-${round}-${p.address}`;
        const [move, s] = [1 + this.int(3), salt()];
        await rps.connect(p).commit(game.id, await rps.hashMove(game.id, round, p.address, move, s));
        this.secrets.set(key, [move, s]);
      };
      const reveal = (p) => rps.connect(p).reveal(game.id, ...(this.secrets.get(`g${game.id}-${round}-${p.address}`) ?? [1, salt()]));
      Object.assign(all, {
        start: () => rps.connect(anyone).start(game.id),
        commit: () => commit(player),
        commitAll: async () => { for (const p of game.players) if (await rps.alive(game.id, p.address)) await commit(p); },
        reveal: () => reveal(player),
        revealAll: async () => { for (const p of game.players) if (await rps.alive(game.id, p.address)) await reveal(p); },
        resolveGame: () => rps.connect(anyone).resolve(game.id),
      });
    }
    const o = focus ? (focus.code ? focus : undefined) : this.pick(this.orders.slice(-3));
    if (o) {
      const { caseId } = await delivery.order(o.id);
      Object.assign(all, {
        handOver: () => delivery.connect(o.seller).handOver(o.id),
        pickUp: () => delivery.connect(o.rider).pickUp(o.id),
        deliver: () => delivery.connect(o.rider).deliver(o.id, o.code),
        finalize: () => delivery.connect(anyone).finalize(o.id),
        claimLate: () => delivery.connect(anyone).claimLate(o.id),
        noPickup: () => delivery.connect(anyone).noPickup(o.id),
        buyerDispute: async () => delivery.connect(o.buyer).dispute(o.id, { value: await delivery.disputeDeposit(o.id) }),
        riderDispute: async () => delivery.connect(o.rider).dispute(o.id, { value: await delivery.disputeDeposit(o.id) }),
        resolveOrder: () => delivery.connect(anyone).resolve(o.id),
      });
      if (caseId !== 0n) {
        const k = await jury.info(caseId);
        const who = (addr) => this.signers.find((s) => s.address === addr);
        const voteOf = async (j) => {
          const [v, s] = [1 + this.int(2), salt()];
          await jury.connect(j).commitVote(caseId, await jury.hashVote(caseId, k.attempt, j.address, v, s));
          this.secrets.set(`v${caseId}-${k.attempt}-${j.address}`, [v, s]);
        };
        const show = (j) => jury.connect(j).revealVote(caseId, ...(this.secrets.get(`v${caseId}-${k.attempt}-${j.address}`) ?? [1, salt()]));
        const seated = k.jurors.map(who);
        Object.assign(all, {
          respond: () => jury.connect(who(k.respondent)).respond(caseId, { value: k.deposit }),
          respondAgain: () => jury.connect(who(k.respondent)).respond(caseId, { value: k.deposit }),
          defaultRuling: () => jury.connect(anyone).defaultRuling(caseId),
          drop: () => jury.connect(who(this.pick([k.claimant, k.respondent]))).drop(caseId),
          draw: () => jury.connect(anyone).draw(),
          leaveAll: async () => { for (const j of this.jurorPool) await jury.connect(j).leave().catch(() => {}); },
          giveUp: () => jury.connect(anyone).giveUp(caseId),
          tally: () => jury.connect(anyone).tally(caseId),
        });
        if (seated.length) Object.assign(all, {
          voteOne: () => voteOf(this.pick(seated)),
          voteAll: async () => { for (const j of seated) await voteOf(j); },
          showOne: () => show(this.pick(seated)),
          showAll: async () => { for (const j of seated) await show(j); },
        });
      }
    }
    return all;
  }

  /** A sensible next move for one trade, so runs get deep instead of bouncing off rejections. */
  async nextMoves(t) {
    const { core, rps, jury, delivery } = this;
    const { state, fundBy } = await core.info(t.id);
    const now = BigInt(await networkHelpers.time.latest());
    if (state === FUNDING && now > fundBy) return ["cancel"];
    if (state === FUNDING) return this.pick([...Array(9).fill(["fundAll"]), ["fund"], ["fund", `wait${DAY + 1}`, "cancel"], ["fund", "cancelPaid"]]);
    if (state === ACTIVE && this.rand() < 0.03) return [`wait${41 * DAY}`, "expire"];
    if (!t.code) {
      if (state === CLOSED) return [];
      const g = await rps.game(t.id);
      if (g.round === 0n) return ["start"];
      return this.pick([["commitAll", "revealAll", "resolveGame"], ["commitAll", "revealAll", "resolveGame"],
        ["commit", "wait61", "reveal", "wait61", "resolveGame"], ["commitAll", "reveal", "wait61", "wait61", "resolveGame"],
        ["agreeAll"]]);
    }
    const o = await delivery.order(t.id);
    if (now > o.deadline && o.stage <= 3n) return [["noPickup", "claimLate", "finalize"][Number(o.stage) - 1]];
    if (o.stage === 1n) return this.pick([...Array(9).fill(["handOver", "pickUp"]), [`wait${2 * DAY}`, "noPickup"]]);
    if (o.stage === 2n) return this.pick([["deliver"], ["deliver"], ["wait301", "riderDispute"], ["wait301", "riderDispute"], ["wait601", "claimLate"], ["agreeAll"]]);
    if (o.stage === 3n) return this.pick([["buyerDispute"], ["buyerDispute"], ["wait601", "finalize"]]);
    if (o.stage !== 4n) return [];
    const { status, deadline } = await jury.info(o.caseId);
    if (status === AWAITING_RESPONSE && now > deadline) return ["defaultRuling"];
    if (status === AWAITING_RESPONSE) return this.pick([["respond"], ["respond"], ["respond"], [`wait${DAY + 1}`, "defaultRuling"]]);
    if (status === AWAITING_DRAW) return this.pick([["draw", "blocks6", "draw"], ["draw", "blocks6", "draw"],
      ["blocks6", "draw"], ["drop", "drop"], [`wait${MAX_WAIT + 1}`, "giveUp"], ["agreeAll"]]);
    if (status === VOTING) return this.pick([["voteAll", "showAll", "tally"], ["voteAll", "showAll", "tally"],
      ["voteAll", "showOne", "wait3601", "wait3601", "tally"], ["voteOne", "wait3601", "showOne", "wait3601", "tally"], ["wait3601", "wait3601", "tally"]]);
    return ["resolveOrder"];
  }

  /** Perform one action and audit the books straight after it. */
  async perform(name, focus) {
    const actions = await this.actionsFor(focus);
    if (!actions[name]) return;
    this.log.push(name);
    try {
      await actions[name]();
      this.hits[name] = (this.hits[name] ?? 0) + 1;
    } catch (e) {
      if (!/revert|panic|skipped/i.test(e.message)) throw e; // a rejected move is fine, a broken test is not
    }
    try { await this.check(); } catch (e) { e.message += `\nafter: ${this.log.slice(-15).join(", ")}`; throw e; }
  }

  async step() {
    if (this.rand() < 0.3)
      return this.perform(this.pick(Object.keys(await this.actionsFor()).filter((n) => !/^wait./.test(n) && n !== "blocks6")));
    const open = [];
    for (const t of [...this.games, ...this.orders].slice(-12)) if ((await this.nextMoves(t)).length) open.push(t);
    if (open.length < 3) return this.perform(this.pick(["newGame", "newOrder", "newOrder"]));
    if ((await this.jury.freeJurors()) < 8n) await this.perform("register");
    if (!open.includes(this.current) || this.rand() < 0.2) this.current = this.pick(open); // mostly follow one trade
    const t = this.current;
    for (const name of await this.nextMoves(t)) await this.perform(name, t);
  }

  async check() {
    const { core, jury, watched: signers } = this;
    const sum = (list) => list.reduce((x, y) => x + y, 0n);
    const ids = [...this.games, ...this.orders].map((t) => t.id).filter((id) => !this.closed.has(id));
    const trades = await Promise.all(ids.map((id) => core.info(id)));
    trades.forEach((t, i) => t.state === CLOSED && this.closed.add(ids[i])); // closed trades owe nothing and cannot reopen
    const coreOwes = sum(await Promise.all(signers.map((s) => core.balances(s.address))))
      + sum(trades.filter((t) => t.state !== CLOSED).map((t) => t.pot));
    expect(await ethers.provider.getBalance(core.target), "core").to.equal(coreOwes);

    const cases = await Promise.all([...Array(Number(await jury.nextId()) - 1).keys()].map((i) => jury.info(i + 1)));
    await this.checkLine(cases);
    const juryOwes = sum(await Promise.all(signers.map((s) => jury.balances(s.address))))
      + sum((await Promise.all(signers.map((s) => jury.registered(s.address)))).map((r) => (r ? STAKE : 0n)))
      + sum(cases.filter((k) => k.status !== DONE).map((k) => k.pot + (k.status === AWAITING_RESPONSE ? 1n : 2n) * k.deposit));
    expect(await ethers.provider.getBalance(jury.target), "jury").to.equal(juryOwes);
    expect(await core.balances(this.outsider.address), "outsider").to.equal(0n);
  }

  /** nextCase() must be the waiting case with the largest deposit, then the one opened first. */
  async checkLine(cases) {
    const now = BigInt(await networkHelpers.time.latest());
    const free = await this.jury.freeJurors();
    const first = await this.jury.nextCase();
    const called = await this.jury.called();
    // a called case must stay seatable: it is out of the line and nobody can leave before its draw
    if (called !== 0n) {
      const k = cases[Number(called) - 1];
      expect(k.status, "called").to.equal(AWAITING_DRAW);
      expect(free, "called").to.be.greaterThanOrEqual(6n);
    }
    const ready = [];
    for (const [i, k] of cases.entries())
      if (k.status === AWAITING_DRAW && BigInt(i + 1) !== called) ready.push({ id: BigInt(i + 1), deposit: k.deposit, late: now > k.deadline });
    ready.sort((x, y) => Number(y.deposit - x.deposit || x.id - y.id));
    const none = !ready.length || free < 6n || ready[0].late;
    expect(first, "line").to.equal(none ? 0n : ready[0].id);
  }

  /** Time passes and people only use the public exits: every wei must come out. */
  async drain() {
    const { core, jury, delivery, signers } = this;
    await skip(41 * DAY);
    for (let i = 0; i < 3 && (await jury.called()) !== 0n; i++) { await mine(6); await jury.draw(); }
    for (let id = 1n; id < (await jury.nextId()); id++) {
      for (let status; (status = (await jury.info(id)).status) !== DONE; ) {
        await skip(8 * DAY);
        if (status === AWAITING_RESPONSE) await jury.defaultRuling(id);
        if (status === AWAITING_DRAW) await jury.giveUp(id);
        if (status === VOTING) await jury.tally(id);
      }
    }
    for (const { id } of this.orders) if ((await delivery.order(id)).stage === 4n) await delivery.resolve(id);
    for (const { id } of [...this.games, ...this.orders]) {
      const { state } = await core.info(id);
      if (state === FUNDING) await core.cancel(id);
      if (state === ACTIVE) await core.expire(id);
    }
    for (const s of signers) if (await jury.registered(s.address)) await jury.connect(s).leave();
    for (const contract of [core, jury]) {
      for (const s of signers) if ((await contract.balances(s.address)) > 0n) await contract.connect(s).withdraw();
      expect(await ethers.provider.getBalance(contract.target), "left behind").to.equal(0n);
    }
  }
}

describe("Randomised sequences", function () {
  this.timeout(0);
  const hits = {};

  for (let run = 0; run < RUNS; run++) {
    it(`seed ${SEED + run}: ${STEPS} steps, always solvent, then fully drained`, async () => {
      const f = new Fuzzer(await networkHelpers.loadFixture(deployAll), SEED + run, hits);
      for (let i = 0; i < STEPS; i++) await f.step();
      await f.drain();
    });
  }

  it("forbidden actions never succeeded and important ones did", () => {
    console.log("      successful actions:", Object.entries(hits).map(([k, v]) => `${k}:${v}`).join(" "));
    for (const bad of ["fundWrong", "settleByOutsider", "agreeTooMuch"]) expect(hits[bad] ?? 0, bad).to.equal(0);
    for (const good of ["resolveGame", "agreeAll", "cancel", "expire", "finalize", "claimLate", "noPickup",
      "buyerDispute", "riderDispute", "respond", "draw", "voteAll", "tally", "defaultRuling", "giveUp", "resolveOrder", "withdrawCore", "withdrawJury"])
      if (RUNS * STEPS >= 800) expect(hits[good] ?? 0, good).to.be.greaterThan(0);
  });
});

describe("Randomised jury line", function () {
  this.timeout(0);
  it("many waiting cases: money adds up, the order holds, and everything drains", async () => {
    const w = await networkHelpers.loadFixture(deployAll);
    const f = new Fuzzer(w, SEED, {});
    const { jury } = w;
    const [x, y] = [w.signers[17], w.signers[18]];
    f.watched.push(x, y);
    let longest = 0;
    const count = {};
    const seats = async (id) => (await jury.info(id)).jurors.map((a) => w.signers.find((s) => s.address === a));
    const anyCase = async () => BigInt(1 + f.int(Number(await jury.nextId()) - 1));
    const actions = {
      open: async () => {
        const excluded = f.rand() < 0.5 ? f.pick(w.jurors).address : ethers.ZeroAddress;
        const value = DEPOSIT + BigInt(f.int(4)); // ties and differences
        await jury.connect(x).open(x.address, y.address, excluded, { value });
        await jury.connect(y).respond((await jury.nextId()) - 1n, { value });
      },
      join: () => jury.connect(f.pick(w.jurors)).register({ value: STAKE }),
      joinAll: () => w.refill(), // a draw needs 6 free jurors, which single joins rarely reach
      leave: () => jury.connect(f.pick(w.jurors)).leave(),
      blocks: () => mine(6),
      oldSeeds: () => mine(260),
      draw: async () => {
        const [before, next] = [await jury.called(), await jury.nextCase()];
        await jury.draw();
        if (before === 0n && next !== 0n) expect(await jury.called(), "called out of turn").to.equal(next);
      },
      dropAny: async () => { const id = await anyCase(); await jury.connect(x).drop(id); await jury.connect(y).drop(id); },
      verdict: async () => { // take the next case all the way
        await w.refill();
        const next = async () => (await jury.called()) || (await jury.nextCase());
        if ((await next()) === 0n) await jury.draw(); // closes overdue cases at the front
        const id = await next();
        if (id === 0n) throw new Error("skipped");
        await w.vote(id, await w.seat(id), f.pick([[1, 1, 2], [2, 2, 2], [1, 2, null], [null, null, null]]));
      },
      giveUpAny: async () => jury.giveUp(await anyCase()),
      tallyAny: async () => {
        const id = await anyCase();
        if ((await jury.info(id)).status !== VOTING) throw new Error("skipped");
        await w.vote(id, await seats(id), f.pick([[1, 1, 2], [2, 2, 2], [1, 2, null], [null, null, null]]));
      },
      day: () => skip(DAY),
    };
    const names = Object.keys(actions).flatMap((n) => Array({ open: 3, join: 3, blocks: 2, draw: 4, tallyAny: 4, verdict: 5, joinAll: 2 }[n] ?? 1).fill(n));
    for (let i = 0; i < Math.max(STEPS * 2, 200); i++) {
      const name = f.pick(names);
      f.log.push(name);
      try { await actions[name](); count[name] = (count[name] ?? 0) + 1; }
      catch (e) { if (!/revert|skipped|out-of-bounds/i.test(e.message)) throw e; }
      try { await f.check(); } catch (e) { e.message += `\nafter: ${f.log.slice(-15).join(", ")}`; throw e; }
      let waiting = 0;
      for (let id = 1n; id < (await jury.nextId()); id++) if ((await jury.info(id)).status === AWAITING_DRAW) waiting++;
      longest = Math.max(longest, waiting);
    }
    console.log(`      longest line: ${longest}; successful actions:`, Object.entries(count).map(([k, v]) => `${k}:${v}`).join(" "));
    expect(longest).to.be.greaterThan(2);
    expect((count.verdict ?? 0) + (count.tallyAny ?? 0), "verdicts").to.be.greaterThan(2);
    await f.drain();
  });
});
