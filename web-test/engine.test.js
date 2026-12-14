// The free play engine and the message rules, with a made-up clock and network. Run: npm run test:web
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { FreePlay, PICK } from "../web/js/game.js";
import { KIND, LOBBY, MAX_AGE, commitment, compare, isGenuine, newKey, publicKey, randomHex, read, sign } from "../web/js/protocol.js";
import { RELAYS, relaysFor } from "../web/js/config.js";

/** Signs, delivers and checks messages like the real thing. `wire` may drop, repeat or delay them. */
class World {
  constructor() { Object.assign(this, { t: 1_800_000_000, queue: [], players: [], sent: [], wire: (m) => [m] }); }
  player(saved) {
    const world = this;
    let p = null; // the engine already saves while it is being made
    p = new FreePlay({
      now: () => world.t, save: (text) => { if (p) p.saved = text; },
      send: (to, body) => world.post(sign(p.secret, to, body, Math.floor(world.t))),
    });
    if (saved) p.restore(saved);
    this.players.push(p);
    return p;
  }
  post(event) { this.sent.push(event); this.queue.push(...this.wire(event)); }
  deliver() {
    for (let n = 0; this.queue.length && n < 5000; n++) {
      const event = this.queue.shift();
      const message = read(event, this.t);
      if (!message || !isGenuine(event)) continue;
      for (const p of [...this.players]) if (message.to === null || message.to === p.me) p.receive(message);
    }
  }
  run(seconds) {
    for (let i = 0; i < seconds * 2; i++) { this.deliver(); this.t += 0.5; for (const p of [...this.players]) p.tick(); }
    this.deliver();
  }
}

let w, a, b;
const matched = () => { for (const p of [a, b]) { p.setOpen(true); p.find(); } w.run(3); };
const round = (x, y) => { a.pick(x); b.pick(y); w.run(1); };
const bodies = (from, type) => w.sent.filter((e) => e.pubkey === from.me).map((e) => JSON.parse(e.content)).filter((m) => m.type === type);
/** What a cheating opponent sends: any message, correctly signed with b's key. */
const asB = (body, at = w.t) => { w.queue.push(sign(b.secret, a.me, body, Math.floor(at))); w.deliver(); };
const moveOf = (p, move, r = 1) => { const salt = randomHex(); return [r, commitment(p.game.id, r, p.me, move, salt), move, salt]; };
const onlyA = () => { w.players = [a]; }; // b's own page is off, the test answers for b
beforeEach(() => { w = new World(); a = w.player(); b = w.player(); });

describe("A free game", () => {
  it("rock, paper and scissors beat each other as they should", () => {
    const moves = ["rock", "paper", "scissors"];
    assert.deepEqual(moves.map((x) => moves.map((y) => compare(x, y))), [[0, -1, 1], [1, 0, -1], [-1, 1, 0]]);
  });

  it("two strangers find each other, play, and get opposite results", () => {
    matched();
    assert.deepEqual([a.phase, b.phase], ["pick", "pick"]);
    assert.equal(a.game.id, b.game.id);
    round("paper", "rock");
    assert.deepEqual([a.phase, b.phase], ["win", "lose"]);
  });

  it("a draw starts the next round by itself", () => {
    matched();
    round("rock", "rock");
    assert.deepEqual([a.phase, b.phase], ["draw", "draw"]);
    w.run(4);
    assert.deepEqual([a.phase, a.game.round, b.phase, b.game.round], ["pick", 2, "pick", 2]);
    round("rock", "scissors");
    assert.deepEqual([a.phase, b.phase], ["win", "lose"]);
  });

  it("a rematch starts only when both want it", () => {
    matched();
    round("paper", "rock");
    a.again();
    w.run(5);
    assert.deepEqual([a.phase, b.phase, b.game.theirNext], ["win", "lose", 2]);
    b.again();
    w.run(2);
    assert.deepEqual([a.phase, b.phase, a.game.round], ["pick", "pick", 2]);
    round("rock", "paper");
    assert.deepEqual([a.tally, b.tally], [{ win: 1, lose: 1, draw: 0 }, { win: 1, lose: 1, draw: 0 }]);
  });

  it("two people who both missed the other's first message still meet within 15 seconds", () => {
    w.wire = () => [];
    for (const p of [a, b]) { p.setOpen(true); p.find(); }
    w.wire = (m) => [m];
    w.run(15);
    assert.deepEqual([a.phase, b.phase], ["pick", "pick"]);
  });

  it("twelve people looking at once end up in six separate games", () => {
    const all = [a, b, ...Array.from({ length: 10 }, () => w.player())];
    for (const p of all) { p.setOpen(true); p.find(); }
    w.run(40);
    for (const p of all) {
      assert.ok(p.game, p.phase);
      const other = all.find((q) => q.me === p.game.peer);
      assert.equal(other.game.id, p.game.id);
    }
    assert.equal(new Set(all.map((p) => p.game.id)).size, 6);
  });

  it("still works when a third of the messages are lost and the rest arrive twice", () => {
    let n = 0;
    w.wire = (m) => (n++ % 3 === 0 ? [] : [m, m]);
    for (const p of [a, b]) { p.setOpen(true); p.find(); }
    w.run(40);
    assert.ok(a.game && b.game);
    for (const p of [a, b]) if (p.phase !== "pick") return; // too slow to choose is also an honest end
    round("scissors", "paper");
    w.run(8);
    assert.deepEqual([a.phase, b.phase], ["win", "lose"]);
  });
});

describe("A friend link", () => {
  it("brings two people together, and nobody else can use it afterwards", () => {
    a.inviteFriend();
    const link = `#${a.link}`;
    assert.equal(b.openLink(link), true);
    b.join();
    w.run(1);
    assert.deepEqual([a.phase, b.phase, a.game.friend], ["pick", "pick", true]);
    const late = w.player();
    late.openLink(link);
    late.join();
    w.run(1);
    assert.equal(late.phase, "full");
    assert.equal(a.game.peer, b.me);
  });

  it("someone who sees the messages but not the link cannot join", () => {
    a.inviteFriend();
    const spy = w.player();
    spy.openLink(`join=${a.me}.${randomHex()}`);
    spy.join();
    w.run(3);
    assert.equal(a.phase, "invite");
  });

  it("a broken link, or your own, is refused, and a closed page is noticed", () => {
    a.inviteFriend();
    for (const bad of ["", "#join=", "#join=abc.def", `#join=${a.me}`, `#${a.link}00`]) assert.equal(b.openLink(bad), false, bad);
    assert.equal(a.openLink(a.link), false);
    b.openLink(a.link);
    w.players = [b];
    b.join();
    w.run(22);
    assert.equal(b.phase, "absent");
  });
});

describe("Cheating with messages", () => {
  beforeEach(() => { matched(); onlyA(); w.sent = []; });

  it("no move is ever sent before the other one is locked in", () => {
    a.pick("rock");
    w.run(10);
    assert.ok(bodies(a, "play").length > 3);
    for (const m of bodies(a, "play")) for (const r of m.rounds) assert.equal(r.length, 2);
    assert.doesNotMatch(JSON.stringify(w.sent), /rock/);
    asB({ type: "play", game: a.game.id, next: 0, rounds: [moveOf(b, "paper").slice(0, 2)] });
    assert.equal(bodies(a, "play").at(-1).rounds[0][2], "rock"); // now it may be shown
  });

  it("changing the move after seeing ours is caught", () => {
    a.pick("rock");
    const locked = moveOf(b, "scissors");
    asB({ type: "play", game: a.game.id, next: 0, rounds: [locked.slice(0, 2)] });
    asB({ type: "play", game: a.game.id, next: 0, rounds: [[1, locked[1], "paper", locked[3]]] });
    assert.deepEqual([a.phase, a.why, a.tally.lose], ["cheat", "changed", 0]);
  });

  it("locking in a second move is caught", () => {
    a.pick("rock");
    asB({ type: "play", game: a.game.id, next: 0, rounds: [moveOf(b, "scissors").slice(0, 2)] });
    asB({ type: "play", game: a.game.id, next: 0, rounds: [moveOf(b, "paper")] });
    assert.deepEqual([a.phase, a.why], ["cheat", "two"]);
  });

  it("copying our locked move is useless", () => {
    a.pick("rock");
    const ours = a.game.rounds[1].mine;
    asB({ type: "play", game: a.game.id, next: 0, rounds: [[1, ours.commit]] });
    asB({ type: "play", game: a.game.id, next: 0, rounds: [[1, ours.commit, "rock", ours.salt]] });
    assert.equal(a.phase, "cheat");
  });

  it("forged messages are ignored", () => {
    a.pick("rock");
    const good = sign(b.secret, a.me, { type: "play", game: a.game.id, next: 0, rounds: [moveOf(b, "paper")] }, w.t);
    const thief = sign(newKey(), a.me, JSON.parse(good.content), w.t);
    const forgeries = [
      { ...good, content: good.content.replace("paper", "rock") },       // changed text
      { ...good, created_at: good.created_at + 1 },                       // changed time
      { ...thief, pubkey: b.me },                                         // someone else's signature
      { ...good, sig: `${good.sig.startsWith("00") ? "01" : "00"}${good.sig.slice(2)}` },
      { ...good, id: randomHex() },
    ];
    for (const f of forgeries) { assert.equal(isGenuine(f), false); w.queue.push(f); }
    w.queue.push(thief, sign(newKey(), a.me, { type: "bye", game: a.game.id }, w.t)); // genuine, but from a stranger
    w.deliver();
    assert.deepEqual([a.phase, a.game.rounds[1].theirs], ["locked", undefined]);
    assert.equal(isGenuine(good), true);
  });

  it("replayed messages do nothing: from another game, another round, or too old", () => {
    const old = moveOf(b, "scissors");
    a.pick("rock");
    asB({ type: "play", game: randomHex(), next: 0, rounds: [old] });          // another game
    asB({ type: "play", game: a.game.id, next: 0, rounds: [[7, old[1]]] });    // a round that is not on
    asB({ type: "play", game: a.game.id, next: 0, rounds: [old] }, w.t - MAX_AGE - 1);
    asB({ type: "play", game: a.game.id, next: 0, rounds: [old] }, w.t + 120); // from the future
    assert.deepEqual([a.phase, a.game.rounds[1].theirs], ["locked", undefined]);
    for (let i = 0; i < 5; i++) asB({ type: "play", game: a.game.id, next: 0, rounds: [old] }); // the same one five times
    assert.deepEqual([a.phase, a.tally.win], ["win", 1]);
    w.run(1);
    a.again();
    asB({ type: "play", game: a.game.id, next: 2, rounds: [] });
    a.pick("paper");
    asB({ type: "play", game: a.game.id, next: 2, rounds: [[2, old[1]], ] });  // round 1's move again in round 2
    asB({ type: "play", game: a.game.id, next: 2, rounds: [[2, old[1], old[2], old[3]]] });
    assert.equal(a.phase, "cheat");
  });

  it("an opponent who shows the move early gains nothing", () => {
    asB({ type: "play", game: a.game.id, next: 0, rounds: [moveOf(b, "scissors")] });
    assert.equal(a.game.rounds[1].theirs.move, undefined);
    assert.equal(a.phase, "pick");
  });

  it("KNOWN GAP: an opponent who sees a lost game can leave, and only loses the result", () => {
    a.pick("rock");
    asB({ type: "play", game: a.game.id, next: 0, rounds: [moveOf(b, "scissors").slice(0, 2)] });
    assert.equal(bodies(a, "play").at(-1).rounds[0][2], "rock"); // b now knows it lost
    w.run(22);
    assert.deepEqual([a.phase, a.tally], ["left", { win: 0, lose: 0, draw: 0 }]);
  });

  it("KNOWN GAP: one person can look like hundreds", () => {
    for (let i = 0; i < 300; i++) w.queue.push(sign(newKey(), null, { type: "here", every: 25, seek: null }, w.t));
    w.deliver();
    assert.ok(a.counts().online > 300);
  });
});

describe("Absent opponents", () => {
  it("choosing too late ends the game for both", () => {
    matched();
    a.pick("rock");
    w.run(PICK + 1);
    assert.deepEqual([a.phase, b.phase], ["left", "late"]);
  });

  it("an opponent whose page is gone is noticed", () => {
    matched();
    a.pick("rock");
    onlyA();
    w.run(26);
    assert.equal(a.phase, "left");
  });

  it("leaving tells the opponent at once, but does not undo a result", () => {
    matched();
    b.leave();
    w.deliver();
    assert.equal(a.phase, "left");
    matched();
    round("paper", "rock");
    b.leave();
    w.run(1);
    assert.deepEqual([a.phase, a.game.gone], ["win", true]);
  });

  it("someone who never answers is skipped for another opponent", () => {
    const ghost = w.player();
    ghost.setOpen(true);
    ghost.find();
    w.deliver();
    w.players = [a];
    a.setOpen(true);
    a.find();
    w.queue.push(sign(ghost.secret, null, { type: "here", every: 60, seek: ghost.seek }, w.t));
    w.run(14); // a asks the ghost and gives up
    assert.equal(a.phase, "seek");
    w.players = [a, b];
    b.setOpen(true);
    b.find();
    w.run(20);
    assert.equal(a.game?.peer, b.me);
  });
});

describe("Reloading the page", () => {
  const reload = (p) => { w.players = w.players.filter((x) => x !== p); w.run(2); return w.player(p.saved); };

  it("keeps the secret move and finishes the game", () => {
    matched();
    a.pick("paper");
    const { commit } = a.game.rounds[1].mine;
    a = reload(a);
    assert.deepEqual([a.phase, a.game.rounds[1].mine.commit], ["locked", commit]);
    b.pick("rock");
    w.run(3);
    assert.deepEqual([a.phase, b.phase], ["win", "lose"]);
  });

  it("works in every phase, for both players in turn", () => {
    matched();
    a = reload(a);
    assert.equal(a.phase, "pick");
    a.pick("rock");
    b = reload(b);
    b.pick("rock");
    w.run(1);
    a = reload(a);
    w.run(4);
    assert.deepEqual([a.game.round, b.game.round, a.tally.draw], [2, 2, 1]);
    round("rock", "scissors");
    b = reload(b);
    assert.deepEqual([a.phase, b.phase], ["win", "lose"]);
    a.again();
    b.again();
    w.run(3);
    assert.deepEqual([a.game.round, b.game.round], [3, 3]);
  });

  it("the secret is saved before anything about the move is sent", () => {
    matched();
    const order = [];
    const { save, send } = a;
    a.save = (t) => { if (t?.includes('"mine"')) order.push("saved"); save(t); };
    a.send = (to, m) => { if (m.rounds?.length) order.push("sent"); send(to, m); };
    a.pick("rock");
    assert.equal(order[0], "saved");
  });

  it("saved nonsense is ignored", () => {
    for (const bad of [null, "", "{", "{}", '{"v":2}']) assert.equal(a.restore(bad), false);
  });
});

describe("Message rules", () => {
  it("anything with an unexpected shape is dropped", () => {
    const key = newKey();
    const ok = { type: "play", game: randomHex(), next: 0, rounds: [] };
    const to = publicKey(newKey());
    const check = (body, change = {}) => read({ ...sign(key, body.type === "here" ? null : to, body, w.t), ...change }, w.t);
    assert.ok(check(ok));
    for (const bad of [{ ...ok, game: "x" }, { ...ok, next: -1 }, { ...ok, rounds: [[0, randomHex()]] }, { ...ok, rounds: Array(3).fill([1, randomHex()]) },
      { ...ok, rounds: [[1, randomHex(), "gun", randomHex()]] }, { type: "toString" }, { type: "constructor" }, { type: "here", every: 1, seek: null }, { type: "here", every: 25 }])
      assert.equal(check(bad), null, JSON.stringify(bad));
    assert.equal(check(ok, { content: "x".repeat(2000) }), null);
    assert.equal(check(ok, { kind: 1 }), null);
    assert.equal(check(ok, { tags: [["p", to], ["r", "wss://evil.example"]] }), null);
    assert.equal(check(ok, { tags: [["t", LOBBY]] }), null); // game messages never go to the lobby
    for (const junk of [null, 5, "x", [], {}]) assert.equal(read(junk, w.t), null);
    assert.ok(KIND >= 20000 && KIND < 30000);
  });

  it("nobody can make the site use another relay", () => {
    const evil = "?relays=wss://evil.example,ws://127.0.0.1:9999";
    assert.deepEqual(relaysFor({ hostname: "someone.github.io", search: evil }), RELAYS);
    assert.deepEqual(relaysFor({ hostname: "127.0.0.1", search: evil }), ["ws://127.0.0.1:9999"]);
    assert.deepEqual(relaysFor({ hostname: "localhost", search: "?relays=wss://evil.example" }), RELAYS);
  });
});
