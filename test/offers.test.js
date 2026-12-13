// agree() offers end at a deadline, and every step in the trade cancels them.
import { expect } from "chai";
import { DEPOSIT, E, ROCK, SCISSORS, deployAll, networkHelpers, salt } from "./helpers.js";

const EVEN = [E("1"), E("1")];
const SPLIT = [E("2.2"), E("1"), E("2")];
let w, a, b;
beforeEach(async () => {
  w = await networkHelpers.loadFixture(deployAll);
  [, a, b] = w.signers;
});

describe("Offers: deadline", () => {
  it("an offer can be accepted until its last second, not after", async () => {
    for (const [late, stillOpen] of [[0n, false], [1n, true]]) {
      const id = await w.newGame([a, b]);
      const until = BigInt(await networkHelpers.time.latest()) + 100n;
      await w.core.connect(a).agree(id, EVEN, until, await w.core.offerEpoch(id));
      const answer = await w.offerArgs(id, EVEN, 1000);
      await networkHelpers.time.setNextBlockTimestamp(until + late);
      await w.core.connect(b).agree(...answer);
      expect(await w.core.isActive(id)).to.equal(stillOpen);
    }
  });

  it("an offer that is already over is rejected", async () => {
    const id = await w.newGame([a, b]);
    await expect(w.offer(a, id, EVEN, 0)).to.be.revertedWith("offer expired");
  });
});

describe("Offers: cancelled when the trade moves on", () => {
  it("game: a loser cannot accept an old draw offer after seeing the moves", async () => {
    const id = await w.newGame([a, b]);
    const [sa, sb] = [salt(), salt()];
    await w.rps.connect(a).commit(id, await w.rps.hashMove(id, 1, a.address, ROCK, sa));
    await w.rps.connect(b).commit(id, await w.rps.hashMove(id, 1, b.address, SCISSORS, sb));
    await w.offer(a, id, EVEN);
    await w.rps.connect(a).reveal(id, ROCK, sa);
    await w.offer(b, id, EVEN); // b now knows it lost
    expect(await w.core.isActive(id)).to.equal(true);
    await w.rps.connect(b).reveal(id, SCISSORS, sb);
    await w.rps.resolve(id);
    await w.expectBalances([[a, E("2")], [b, 0n]]);
  });

  it("game: start, commit and a new round each cancel offers", async () => {
    const id = await w.createGame([a, b]);
    for (const p of [a, b]) await w.core.connect(p).fund(id, { value: E("1") });
    const salts = [salt(), salt()];
    const steps = [
      () => w.rps.start(id),
      async () => w.rps.connect(a).commit(id, await w.rps.hashMove(id, 1, a.address, ROCK, salts[0])),
      async () => w.rps.connect(b).commit(id, await w.rps.hashMove(id, 1, b.address, ROCK, salts[1])),
      () => w.rps.connect(a).reveal(id, ROCK, salts[0]),
      () => w.rps.connect(b).reveal(id, ROCK, salts[1]),
      () => w.rps.resolve(id),
    ];
    for (const [i, step] of steps.entries()) {
      await w.offer(a, id, EVEN);
      await step();
      await w.offer(b, id, EVEN);
      expect(await w.core.isActive(id), `step ${i}`).to.equal(true);
      await w.offer(b, id, [0n, E("2")]); // withdraw b's offer before the next step
    }
  });

  it("delivery: handover, pickup, delivery and dispute each cancel offers", async () => {
    const o = await w.newOrder();
    await w.core.connect(o.buyer).fund(o.id, { value: E("2.2") });
    await w.core.connect(o.seller).fund(o.id, { value: E("1") });
    await w.core.connect(o.rider).fund(o.id, { value: E("2") });
    const steps = [
      () => w.delivery.connect(o.seller).handOver(o.id),
      () => w.delivery.connect(o.rider).pickUp(o.id),
      () => w.delivery.connect(o.rider).deliver(o.id, o.code),
      () => w.delivery.connect(o.buyer).dispute(o.id, { value: DEPOSIT }),
    ];
    for (const [i, step] of steps.entries()) {
      for (const p of [o.buyer, o.seller]) await w.offer(p, o.id, SPLIT);
      await step();
      await w.offer(o.rider, o.id, SPLIT);
      expect(await w.core.isActive(o.id), `step ${i}`).to.equal(true);
      await w.offer(o.rider, o.id, [E("5.2"), 0n, 0n]); // withdraw the rider's offer before the next step
    }
    for (const p of [o.buyer, o.seller]) await w.offer(p, o.id, SPLIT);
    expect(await w.core.isActive(o.id)).to.equal(true);
    await w.offer(o.rider, o.id, SPLIT);
    expect(await w.core.isActive(o.id)).to.equal(false);
  });

  it("an acceptance that arrives after a step is rejected instead of becoming a new offer", async () => {
    const id = await w.newGame([a, b]);
    await w.offer(a, id, EVEN);
    const acceptance = await w.offerArgs(id, EVEN);
    await w.rps.connect(a).commit(id, salt());
    await expect(w.core.connect(b).agree(...acceptance)).to.be.revertedWith("trade moved on");
  });

  it("only the rulebook can cancel everyone's offers", async () => {
    const id = await w.newGame([a, b]);
    await expect(w.core.connect(b).clearOffers(id)).to.be.revertedWith("not module");
  });

  it("KNOWN GAP: votes revealed inside a running jury case do not cancel offers", async () => {
    const o = await w.deliveredOrder();
    const caseId = await w.openAndAnswer(o.id, o.buyer, o.seller);
    const seated = await w.seat(caseId);
    for (const p of [o.buyer, o.rider]) await w.offer(p, o.id, SPLIT); // the buyer offers to undo everything
    const salts = seated.map(salt);
    for (const [i, j] of seated.entries())
      await w.jury.connect(j).commitVote(caseId, await w.jury.hashVote(caseId, 0, j.address, 1, salts[i]));
    for (const [i, j] of seated.slice(0, 2).entries()) await w.jury.connect(j).revealVote(caseId, 1, salts[i]);
    await w.offer(o.seller, o.id, SPLIT); // sees the case is lost and keeps the 1 ETH bond
    await w.expectBalances([[o.buyer, E("2.2")], [o.seller, E("1")], [o.rider, E("2")]]);
  });
});
