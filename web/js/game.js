// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Free play: finding an opponent and playing, with no referee. Knows nothing about the screen or the network:
// it gets a clock, a place to send messages and a place to save. Call `receive` for every genuine message and `tick` twice a second.
import { MOVES, commitment, compare, gameId, inviteProof, newKey, publicKey, randomHex } from "./protocol.js";

export const PICK = 30;      // seconds to choose
const GRACE = 10;            // more seconds before the other player counts as gone
const SHOW = 20;             // seconds to show a move after both are locked in
const QUIET = 25;            // seconds without any message from the opponent
const NEXT_ROUND = 3;        // seconds a draw stays on screen
const RESEND = 2;
const HERE = 25;             // seconds between "I am here" messages, more when many people are here
const MAX_PEERS = 1000;

export class FreePlay {
  /** send(to, body); now() in seconds, may be a fraction; save(text or null) */
  constructor({ send, now, save = () => {}, changed = () => {} }) {
    Object.assign(this, { send, now, save, changed });
    this.tally = { win: 0, lose: 0, draw: 0 };
    this.history = [];
    this.peers = new Map();
    this.open = false;             // the Play tab is on screen
    this.useKey(newKey());
    this.home();
  }

  useKey(secret) {
    this.secret = secret;
    this.me = publicKey(secret);
  }

  // ---- what the screen shows ----
  go(phase, more = {}) {
    Object.assign(this, { phase, until: null }, more);
    this.store();
    this.changed();
  }

  home() {
    Object.assign(this, { seek: null, asking: null, pending: null, game: null, invite: null, joining: null, skip: new Map() });
    this.go("home");
  }

  /** People on the Play page, and those looking for a game. Anyone can make up as many as they like. */
  counts() {
    const now = this.now();
    let [online, looking] = [this.open ? 1 : 0, this.phase === "seek" ? 1 : 0];
    for (const [key, p] of this.peers) {
      if (now - p.at > 2.2 * p.every) { this.peers.delete(key); continue; }
      online++;
      if (p.seek) looking++;
    }
    return { online, looking, full: this.peers.size >= MAX_PEERS };
  }

  // ---- presence ----
  setOpen(open) {
    this.open = open;
    if (open) this.sayHere();
  }

  sayHere() {
    const every = Math.min(600, Math.max(HERE, Math.round((HERE * this.peers.size) / 100)));
    const wait = this.phase === "seek" ? every / 5 : every; // who is looking says so more often, in case it got lost
    this.hereAt = this.now() + wait * (0.9 + Math.random() * 0.2);
    this.send(null, { type: "here", every, seek: this.phase === "seek" && !this.pending ? this.seek : null });
  }

  // ---- strangers ----
  find() {
    const skip = this.skip ?? new Map();
    this.leave();
    Object.assign(this, { seek: randomHex(), seekAt: this.now(), skip });
    this.go("seek");
    this.sayHere();
    this.askSomeone();
  }

  /** Normally the smaller key asks, so that two people do not ask each other. After a while anyone may. */
  askSomeone() {
    if (this.phase !== "seek" || this.asking || this.pending) return;
    const now = this.now();
    const may = [...this.peers].filter(([key, p]) => p.seek && now - p.at <= 2.2 * p.every
      && !(this.skip.get(key)?.until > now) && (this.me < key || now - this.seekAt > 6));
    if (!may.length) return;
    const [to, p] = may[Math.floor(Math.random() * may.length)];
    this.asking = { to, seek: p.seek, since: now, sent: now, wait: 1 + 2 * Math.random() };
    this.send(to, { type: "ask", mine: this.seek, yours: p.seek });
  }

  /** Someone who did not answer may just have been busy, so wait longer each time: 5, 20, 80, 320 seconds. */
  avoid(key) {
    const wait = Math.min(320, (this.skip.get(key)?.wait ?? 1.25) * 4);
    this.skip.set(key, { wait, until: this.now() + wait });
  }

  // ---- friends ----
  inviteFriend() {
    this.leave();
    this.invite = randomHex();
    this.go("invite");
  }

  /** What goes after the # of a friend link. Browsers do not send that part to the website's host. */
  get link() { return `join=${this.me}.${this.invite}`; }

  openLink(hash) {
    const found = /^#?join=([0-9a-f]{64})\.([0-9a-f]{64})$/.exec(hash);
    if (!found || found[1] === this.me) return false;
    this.leave();
    this.joining = { to: found[1], secret: found[2], number: randomHex() };
    this.go("join");
    return true;
  }

  join() {
    if (this.phase !== "join") return;
    this.joining.since = this.now();
    this.go("joining");
    this.sendJoin();
  }

  sendJoin() {
    const { to, secret, number } = this.joining;
    this.sentAt = this.now();
    this.send(to, { type: "join", number, proof: inviteProof(secret, this.me, number) });
  }

  // ---- a game ----
  begin(peer, id, friend) {
    Object.assign(this, { seek: null, asking: null, pending: null, invite: null, joining: null });
    this.game = { id, peer, friend, round: 0, rounds: {}, heard: this.now(), next: 0, theirNext: 0, over: false };
    this.startRound(1);
    if (this.open) this.sayHere(); // no longer looking
  }

  startRound(round) {
    const g = this.game;
    g.round = round;
    g.rounds = Object.fromEntries(Object.entries(g.rounds).filter(([r]) => r >= round - 1)); // the last one may still be needed by the opponent
    g.rounds[round] ??= {};
    g.over = false;
    this.go("pick", { until: this.now() + PICK });
    this.sync();
  }

  pick(move) {
    if (this.phase !== "pick" || !MOVES.includes(move)) return;
    const g = this.game;
    const salt = randomHex();
    g.rounds[g.round].mine = { move, salt, commit: commitment(g.id, g.round, this.me, move, salt) };
    this.go("locked", { until: this.until }); // saves the secret before anything is sent
    this.advance();
    this.sync();
  }

  /** Everything the opponent may need, every time. Repeats are harmless, so lost messages do not matter. */
  sync() {
    const g = this.game;
    this.sentAt = this.now();
    const rounds = [g.round - 1, g.round].filter((r) => g.rounds[r]?.mine).map((r) => {
      const { mine, theirs } = g.rounds[r];
      return theirs ? [r, mine.commit, mine.move, mine.salt] : [r, mine.commit]; // the move only once theirs is locked in
    });
    this.send(g.peer, { type: "play", game: g.id, next: g.next, rounds });
  }

  advance() {
    const g = this.game;
    const { mine, theirs } = g.rounds[g.round];
    if (!mine || !theirs) return;
    if (this.phase === "locked") this.go("show", { until: this.now() + SHOW });
    if (!theirs.move) return;
    const result = ["draw", "win", "lose"].at(compare(mine.move, theirs.move));
    g.over = true;
    this.tally[result]++;
    this.history = [{ mine: mine.move, theirs: theirs.move, result }, ...this.history].slice(0, 20);
    this.go(result, result === "draw" ? { until: this.now() + NEXT_ROUND } : {});
  }

  again() {
    const g = this.game;
    if (!g?.over || !["win", "lose"].includes(this.phase)) return;
    g.next = g.round + 1;
    this.store();
    this.changed();
    this.sync();
    this.maybeNext();
  }

  maybeNext() {
    const g = this.game;
    if (["win", "lose"].includes(this.phase) && g.next === g.round + 1 && g.theirNext === g.next) this.startRound(g.next);
  }

  /** Stop whatever is going on, and tell the opponent. */
  leave() {
    if (this.game && !["left", "cheat"].includes(this.phase)) this.send(this.game.peer, { type: "bye", game: this.game.id });
    this.home();
  }

  // ---- messages. They are already checked for shape, age and signature. ----
  receive({ from, to, body }) {
    if (from === this.me || (to !== null && to !== this.me)) return;
    const g = this.game;
    const now = this.now();
    if (body.type === "here") {
      if (!this.peers.has(from) && this.peers.size >= MAX_PEERS) return;
      this.peers.set(from, { at: now, every: body.every, seek: body.seek });
      this.askSomeone();
      this.changed();
    } else if (body.type === "ask") {
      if (this.phase !== "seek" || body.yours !== this.seek) return;
      const repeated = this.pending?.from === from && this.pending.theirs === body.mine;
      if (!repeated) {
        if (this.pending) return;
        // Both asked each other: the smaller key's question counts. Asked someone else: give them a moment to answer first.
        if (this.asking && (this.asking.to === from ? this.me < from : now - this.asking.since < this.asking.wait)) return;
        this.asking = null;
        this.pending = { from, theirs: body.mine, since: now, id: gameId(this.me, this.seek, from, body.mine) };
      }
      this.send(from, { type: "yes", mine: this.seek, yours: body.mine });
    } else if (body.type === "yes") {
      if (this.phase !== "seek" || this.asking?.to !== from || body.yours !== this.seek || body.mine !== this.asking.seek) return;
      this.begin(from, gameId(this.me, this.seek, from, body.mine), false);
    } else if (body.type === "join") {
      if (this.phase === "invite" && body.proof === inviteProof(this.invite, from, body.number))
        this.begin(from, gameId(this.me, this.invite, from, body.number), true);
      else if (this.game?.peer !== from) this.send(from, { type: "full", number: body.number });
    } else if (body.type === "full") {
      if (this.phase === "joining" && this.joining.to === from && this.joining.number === body.number) this.go("full");
    } else if (body.type === "play") {
      if (this.phase === "seek" && this.pending?.from === from && this.pending.id === body.game) this.begin(from, body.game, false);
      else if (this.phase === "joining" && this.joining.to === from
        && gameId(from, this.joining.secret, this.me, this.joining.number) === body.game) this.begin(from, body.game, true);
      if (this.game?.peer === from && this.game.id === body.game) this.played(body);
    } else if (body.type === "bye") {
      if (g?.peer === from && g.id === body.game && !["left", "cheat", "late"].includes(this.phase)) {
        g.gone = true;
        if (g.over && this.phase !== "draw") this.changed(); // the result stands, only a rematch is off
        else this.go("left");
      }
    }
  }

  played({ rounds, next }) {
    const g = this.game;
    if (["left", "cheat", "late"].includes(this.phase)) return;
    g.heard = this.now();
    if (next === g.round + 1 && g.theirNext !== next) { g.theirNext = next; this.changed(); }
    for (const [r, commit, move, salt] of [...rounds].sort((x, y) => x[0] - y[0])) {
      if (r !== g.round && r !== g.round + 1) continue;
      const round = (g.rounds[r] ??= {});
      if (round.theirs && round.theirs.commit !== commit) return this.go("cheat", { why: "two" });
      round.theirs ??= { commit };
      if (move && round.mine && !round.theirs.move) { // a move shown before ours is locked in is not looked at
        if (commitment(g.id, r, g.peer, move, salt) !== commit) return this.go("cheat", { why: "changed" });
        round.theirs.move = move;
      }
    }
    if (this.phase === "locked" || this.phase === "show") {
      const before = this.phase;
      this.advance();
      if (before === "locked") this.sync(); // show our move at once
    }
    this.store();
    this.maybeNext();
  }

  // ---- time ----
  tick() {
    const now = this.now();
    const g = this.game;
    if (this.open && now >= this.hereAt) this.sayHere();
    if (this.phase === "seek") {
      if (this.asking && now - this.asking.since > 5) { this.avoid(this.asking.to); this.asking = null; }
      if (this.pending && now - this.pending.since > 6) { this.avoid(this.pending.from); this.pending = null; }
      if (this.asking && now - this.asking.sent >= RESEND) {
        this.asking.sent = now;
        this.send(this.asking.to, { type: "ask", mine: this.seek, yours: this.asking.seek });
      }
      this.askSomeone();
    } else if (this.phase === "joining") {
      if (now - this.joining.since > 20) this.go("absent");
      else if (now - this.sentAt >= RESEND) this.sendJoin();
    } else if (g && !g.gone) {
      if (this.phase === "pick" && now >= this.until) {
        this.send(g.peer, { type: "bye", game: g.id });
        return this.go("late");
      }
      if (this.phase === "locked" && (now >= this.until + GRACE || now - g.heard > QUIET)) return this.go("left");
      if (this.phase === "show" && now >= this.until) return this.go("left");
      if (this.phase === "draw" && now >= this.until) return this.startRound(g.round + 1);
      if (["win", "lose"].includes(this.phase) && now - g.heard > QUIET) { g.gone = true; this.changed(); }
      if (["pick", "locked", "show", "draw", "win", "lose"].includes(this.phase) && now - this.sentAt >= RESEND) this.sync();
    }
  }

  // ---- reload ----
  store() {
    const keep = this.game || this.phase === "invite";
    this.save(keep ? JSON.stringify({ v: 1, secret: this.secret, phase: this.phase, until: this.until, why: this.why, game: this.game,
      invite: this.invite, tally: this.tally, history: this.history }) : null);
  }

  restore(text) {
    let s;
    try { s = JSON.parse(text); } catch { return false; }
    if (s?.v !== 1) return false;
    this.useKey(s.secret);
    const { phase, until, why, game, invite, tally, history } = s;
    Object.assign(this, { phase, until, why, game, invite, tally, history });
    if (game) game.heard = this.now();
    this.store();
    this.changed();
    return true;
  }
}
