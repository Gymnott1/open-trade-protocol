// Disputes wait in line for jurors, and an open dispute cannot be overridden by the trade's expiry.
import { expect } from "chai";
import {
  DAY, DEPOSIT, E, MAX_WAIT, STAKE, deployAll, ethers, eventId, mine, networkHelpers, skip,
} from "./helpers.js";

const [WAITING, VOTING, DONE] = [2n, 3n, 4n];
let w;
beforeEach(async () => { w = await networkHelpers.loadFixture(deployAll); });

const leave = async (jurors) => { for (const j of jurors) await w.jury.connect(j).leave(); };
const enrol = async (jurors) => { for (const j of jurors) await w.jury.connect(j).register({ value: STAKE }); };
const status = async (caseId) => (await w.jury.info(caseId)).status;

/** A delivered order whose buyer complained and whose seller answered: the case is now in line. */
async function waitingCase() {
  const o = await w.deliveredOrder();
  return { ...o, caseId: await w.openAndAnswer(o.id, o.buyer, o.seller) };
}

/** A case with no trade behind it, opened and answered by two wallets of one person. */
async function fakeCase(excluded = ethers.ZeroAddress, deposit = DEPOSIT) {
  const [x, y] = [w.signers[17], w.signers[18]];
  const id = await eventId(w.jury.connect(x).open(x.address, y.address, excluded, { value: deposit }), w.jury, "Opened");
  await w.jury.connect(y).respond(id, { value: deposit });
  return id;
}

describe("Queue: no free jurors", () => {
  it("the dispute is accepted, frozen for up to 7 days, then the void rule applies", async () => {
    const o = await w.deliveredOrder();
    await leave(w.jurors);
    const caseId = await w.openAndAnswer(o.id, o.buyer, o.seller);
    const queuedAt = await networkHelpers.time.latest();
    await expect(w.delivery.finalize(o.id)).to.be.revertedWith("not yet");
    await networkHelpers.time.setNextBlockTimestamp(queuedAt + MAX_WAIT);
    await expect(w.jury.giveUp(caseId)).to.be.revertedWith("not yet");
    await networkHelpers.time.setNextBlockTimestamp(queuedAt + MAX_WAIT + 1);
    await w.jury.giveUp(caseId);
    await w.delivery.resolve(o.id);
    await w.expectBalances([[o.buyer, 0n], [o.seller, E("3")], [o.rider, E("2.2")]]);
  });

  it("jurors who turn up on day 6 can still decide the case", async () => {
    const o = await w.deliveredOrder();
    await leave(w.jurors);
    const caseId = await w.openAndAnswer(o.id, o.buyer, o.seller);
    await skip(6 * DAY);
    await mine(6);
    await enrol(w.jurors.slice(0, 5));
    await expect(w.push()).to.be.revertedWith("needs 6 free jurors");
    await enrol(w.jurors.slice(5, 6));
    await w.vote(caseId, await w.seat(caseId), [1, 1, 1]);
    await w.delivery.resolve(o.id);
    await w.expectBalances([[o.buyer, E("3")], [o.seller, 0n], [o.rider, E("2.2")]]);
  });

  it("fake cases opened by the seller no longer stop the buyer's dispute", async () => {
    const o = await w.deliveredOrder();
    const fake = await fakeCase();
    const seated = await w.seat(fake); // too few jurors are left for another jury
    const caseId = await w.openAndAnswer(o.id, o.buyer, o.seller);
    const more = await fakeCase(); // the seller keeps going, but with the same deposit is behind the buyer
    await w.vote(fake, seated, [1, 1, 1]);
    expect(await w.jury.nextCase()).to.equal(caseId);
    expect(await status(more)).to.equal(WAITING);
    await w.vote(caseId, await w.seat(caseId), [1, 1, 1]);
    await w.delivery.resolve(o.id);
    await w.expectBalances([[o.buyer, E("3")], [o.seller, 0n]]);
  });
});

/** Call the next case and say which one it was. */
async function callNext(who) {
  await w.push(who);
  return w.jury.called();
}

describe("Queue: equal deposits are first come, first served", () => {
  it("nobody chooses the case: the line does, whoever pushes it", async () => {
    const [first, second] = [await waitingCase(), await waitingCase()];
    expect(await callNext(w.signers[9])).to.equal(first.caseId);
    await expect(w.push()).to.be.revertedWith("not ready");
    await mine(6);
    await w.push(w.signers[9]);
    expect(await status(first.caseId)).to.equal(VOTING);
    await w.vote(first.caseId, await w.seatedOn(first.caseId), [1, 1, 1]);
    expect(await callNext()).to.equal(second.caseId);
  });

  it("nothing can be called while nobody waits", async () => {
    await expect(w.push()).to.be.revertedWith("nothing to draw");
  });

  it("a called case whose seed became too old gets a new one and keeps its turn", async () => {
    const [first, second] = [await waitingCase(), await waitingCase()];
    await callNext();
    await mine(300);
    expect(await callNext()).to.equal(first.caseId); // new seed
    await expect(w.push()).to.be.revertedWith("not ready");
    await mine(6);
    await w.push();
    expect(await status(first.caseId)).to.equal(VOTING);
    expect(await status(second.caseId)).to.equal(WAITING);
  });

  it("a case whose jury failed returns to its own place, not to the end", async () => {
    const [first, second, third] = [await waitingCase(), await waitingCase(), await waitingCase()];
    await w.vote(first.caseId, await w.seat(first.caseId), [null, null, null]);
    expect(await w.jury.nextCase()).to.equal(0n); // 4 jurors are left
    await w.refill();
    for (const { caseId } of [first, second]) {
      expect(await w.jury.nextCase()).to.equal(caseId);
      await w.vote(caseId, await w.seat(caseId), [1, 1, 1]);
    }
    expect(await w.jury.nextCase()).to.equal(third.caseId);
  });

  it("COST: a retry with a small deposit goes behind a larger one that came later", async () => {
    const small = await waitingCase();
    const seated = await w.seat(small.caseId);
    const large = await fakeCase(undefined, DEPOSIT + 1n);
    await w.vote(small.caseId, seated, [null, null, null]);
    await w.refill();
    expect(await w.jury.nextCase()).to.equal(large);
  });
});

describe("Queue: a called case is fixed until its jury is drawn", () => {
  it("it cannot be dropped or given up, so its place and its deposits are really spent", async () => {
    const id = await fakeCase();
    expect(await callNext()).to.equal(id);
    for (const p of [17, 18]) await expect(w.jury.connect(w.signers[p]).drop(id)).to.be.revertedWith("too late");
    await skip(MAX_WAIT + 1);
    await expect(w.jury.giveUp(id)).to.be.revertedWith("not yet");
    await w.seat(id); // anyone can still finish the draw, however late
    expect(await status(id)).to.equal(VOTING);
  });

  it("no juror can leave before the draw, and all free ones can right after it", async () => {
    const id = await fakeCase();
    await callNext();
    for (const j of w.jurors) await expect(w.jury.connect(j).leave()).to.be.revertedWith("draw in progress");
    const seated = await w.seat(id);
    await leave(w.jurors.filter((j) => !seated.includes(j)));
  });

  it("a larger case that arrives after the call waits for the next turn", async () => {
    const first = await waitingCase();
    await callNext();
    const larger = await fakeCase(undefined, 2n * DEPOSIT);
    await mine(6);
    await w.push();
    expect(await status(first.caseId)).to.equal(VOTING);
    await w.vote(first.caseId, await w.seatedOn(first.caseId), [1, 1, 1]);
    expect(await callNext()).to.equal(larger);
  });
});

describe("Queue: cannot be stalled", () => {
  it("dropped, given-up and overdue cases do not block the line", async () => {
    const dropped = await fakeCase();
    const overdue = await fakeCase();
    await w.jury.connect(w.signers[17]).drop(dropped);
    await w.jury.connect(w.signers[18]).drop(dropped);
    await skip(MAX_WAIT + 1); // nobody calls giveUp on the overdue case
    const real = await waitingCase();
    expect(await callNext()).to.equal(real.caseId);
    expect(await status(overdue)).to.equal(DONE); // closed on the way, deposits back as with giveUp
    expect(await w.jury.balances(w.signers[17].address)).to.equal(2n * DEPOSIT);
    await w.seat(real.caseId);
  });

  it("nobody can be ruled out so often that a case has no jury: 6 free jurors always leave 3", async () => {
    await leave(w.jurors.slice(6)); // 6 free
    const [a, b, c, ...others] = w.jurors.slice(0, 6);
    const id = await w.jury.nextId();
    await w.jury.connect(a).open(a.address, b.address, c.address, { value: DEPOSIT });
    await w.jury.connect(b).respond(id, { value: DEPOSIT });
    expect(await w.seat(id)).to.have.members(others);
  });

  it("with 5 free jurors nothing is called, with 6 it is", async () => {
    const { caseId } = await waitingCase();
    await leave(w.jurors.slice(5));
    expect(await w.jury.nextCase()).to.equal(0n);
    await expect(w.push()).to.be.revertedWith("needs 6 free jurors");
    await enrol(w.jurors.slice(5, 6));
    expect(await w.jury.nextCase()).to.equal(caseId);
    expect(await callNext()).to.equal(caseId);
  });

  it("COST: with 7 jurors only one jury sits at a time", async () => {
    const [first] = [await waitingCase(), await waitingCase()];
    const seated = await w.seat(first.caseId);
    await expect(w.push()).to.be.revertedWith("needs 6 free jurors");
    await w.vote(first.caseId, seated, [1, 1, 1]);
    await w.push();
  });

  it("the order survives when cases are dropped from the middle of the line", async () => {
    const ids = {};
    for (const extra of [100n, 50n, 90n, 40n, 45n, 80n, 85n]) ids[extra] = await fakeCase(undefined, DEPOSIT + extra);
    const drop = async (id) => { for (const p of [17, 18]) await w.jury.connect(w.signers[p]).drop(id); };
    await drop(ids[40n]); // 85 fills its place, below 50, and has to climb
    for (const extra of [100n, 90n, 85n, 80n, 50n, 45n]) {
      expect(await w.jury.nextCase()).to.equal(ids[extra]);
      await drop(ids[extra]);
    }
    expect(await w.jury.nextCase()).to.equal(0n);
  });

  it("opening and dropping many cases for free does not make a draw dearer", async () => {
    const cost = async () => {
      const snap = await networkHelpers.takeSnapshot();
      await waitingCase();
      const call = (await (await w.push()).wait()).gasUsed;
      await mine(6);
      const draw = (await (await w.push()).wait()).gasUsed;
      await snap.restore();
      return Number(call + draw);
    };
    const before = await cost();
    for (let i = 0; i < 25; i++) { // which jurors are drawn moves the cost by up to 23,000
      const id = await fakeCase();
      await w.jury.connect(w.signers[17]).drop(id);
      await w.jury.connect(w.signers[18]).drop(id);
    }
    expect(await cost()).to.be.lessThan(before + 40_000);
  });

  it("200 waiting cases in front add little to the cost of opening, answering and drawing", async () => {
    const cost = async (deposit) => {
      const [x, y] = [w.signers[17], w.signers[18]];
      const snap = await networkHelpers.takeSnapshot();
      const id = await w.jury.nextId();
      await w.jury.connect(x).open(x.address, y.address, ethers.ZeroAddress, { value: deposit });
      const answer = (await (await w.jury.connect(y).respond(id, { value: deposit })).wait()).gasUsed;
      const call = (await (await w.push()).wait()).gasUsed;
      await snap.restore();
      return { answer: Number(answer), call: Number(call) };
    };
    await fakeCase();
    const before = await cost(DEPOSIT + 999n);
    for (let i = 0; i < 200; i++) await fakeCase(undefined, DEPOSIT + BigInt(i)); // worst case: each one climbs to the top
    const after = await cost(DEPOSIT + 999n);
    console.log(`      gas to answer ${before.answer} -> ${after.answer}, to call ${before.call} -> ${after.call}`);
    expect(after.answer).to.be.lessThan(before.answer + 120_000);
    expect(after.call).to.be.lessThan(before.call + 150_000);
  });
});

describe("Expiry cannot override an open dispute", () => {
  it("a thief cannot use expire() to get the bond back, and the dispute still finishes", async () => {
    const o = await w.pickedUpOrder(); // the rider kept the goods, disputed and then everyone slept
    const caseId = await w.openAndAnswer(o.id, o.rider, o.buyer);
    await skip(60 * DAY);
    await expect(w.core.connect(o.rider).expire(o.id)).to.be.revertedWith("dispute open");
    await w.jury.giveUp(caseId);
    await expect(w.core.connect(o.rider).expire(o.id)).to.be.revertedWith("dispute open");
    await w.delivery.resolve(o.id);
    await w.expectBalances([[o.buyer, E("2.2")], [o.seller, E("3")], [o.rider, 0n]]);
  });

  it("a trade without a dispute still expires, and only the rulebook can hold one", async () => {
    const o = await w.pickedUpOrder();
    for (const p of [o.rider, w.signers[9]])
      await expect(w.core.connect(p).hold(o.id)).to.be.revertedWith("not module");
    await skip(41 * DAY);
    await w.core.expire(o.id);
    await w.expectBalances([[o.buyer, E("2.2")], [o.seller, E("1")], [o.rider, E("2")]]);
  });

  it("everyone can still settle a held trade by agreement", async () => {
    const o = await w.pickedUpOrder();
    await w.openDispute(o.id, o.rider);
    for (const p of [o.buyer, o.seller, o.rider]) await w.offer(p, o.id, [E("2.2"), E("1"), E("2")]);
    expect(await w.core.isActive(o.id)).to.equal(false);
  });
});
