// Disputes wait in line for jurors, and an open dispute cannot be overridden by the trade's expiry.
import { expect } from "chai";
import {
  DAY, DEPOSIT, E, MAX_WAIT, STAKE, deployAll, ethers, eventId, mine, networkHelpers, skip,
} from "./helpers.js";

const VOTING = 3n;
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
async function fakeCase(excluded = ethers.ZeroAddress) {
  const [x, y] = [w.signers[17], w.signers[18]];
  const id = await eventId(w.jury.connect(x).open(x.address, y.address, excluded, { value: DEPOSIT }), w.jury, "Opened");
  await w.jury.connect(y).respond(id, { value: DEPOSIT });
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
    await enrol(w.jurors.slice(0, 3));
    await w.jury.draw(caseId); // picks a seed these jurors could not have known
    await w.vote(caseId, await w.seat(caseId), [1, 1, 1]);
    await w.delivery.resolve(o.id);
    await w.expectBalances([[o.buyer, E("3")], [o.seller, 0n], [o.rider, E("2.2")]]);
  });

  it("fake cases opened by the seller no longer stop the buyer's dispute", async () => {
    const o = await w.deliveredOrder();
    for (let i = 0; i < 2; i++) await w.seat(await fakeCase()); // 6 of 7 jurors are busy
    const caseId = await w.openAndAnswer(o.id, o.buyer, o.seller);
    const more = await fakeCase(); // the seller keeps going, but is now behind the buyer
    for (const fake of [1n, 2n]) {
      const seated = (await w.jury.info(fake)).jurors.map((a) => w.signers.find((s) => s.address === a));
      await w.vote(fake, seated, [1, 1, 1]);
    }
    await mine(6);
    await expect(w.jury.draw(more)).to.be.revertedWith("not first in line");
    await w.jury.draw(caseId);
    await w.vote(caseId, await w.seat(caseId), [1, 1, 1]);
    await w.delivery.resolve(o.id);
    await w.expectBalances([[o.buyer, E("3")], [o.seller, 0n]]);
  });
});

describe("Queue: first come, first served", () => {
  it("a later case cannot be drawn first, and anyone may draw the first one", async () => {
    const [first, second] = [await waitingCase(), await waitingCase()];
    await mine(6);
    await expect(w.jury.draw(second.caseId)).to.be.revertedWith("not first in line");
    await w.jury.connect(w.signers[9]).draw(first.caseId);
    await w.jury.draw(second.caseId);
    expect(await status(second.caseId)).to.equal(VOTING);
  });

  it("a new case with a fresh seed cannot overtake one whose seed is too old", async () => {
    const first = await waitingCase();
    await leave(w.jurors);
    await mine(300);
    await enrol(w.jurors.slice(0, 4));
    const second = await waitingCase();
    await mine(6);
    await expect(w.jury.draw(second.caseId)).to.be.revertedWith("not first in line");
    await w.jury.draw(first.caseId); // new seed
    await expect(w.jury.draw(second.caseId)).to.be.revertedWith("not first in line");
    await w.seat(first.caseId);
    expect(await status(first.caseId)).to.equal(VOTING);
  });

  it("a case whose jury failed goes back to the front, not the end", async () => {
    const [first, second] = [await waitingCase(), await waitingCase()];
    await w.vote(first.caseId, await w.seat(first.caseId), [null, null, null]);
    await mine(6);
    await expect(w.jury.draw(second.caseId)).to.be.revertedWith("not first in line");
    await w.jury.draw(first.caseId);
    expect(await status(first.caseId)).to.equal(VOTING);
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
    await mine(6);
    await expect(w.jury.draw(overdue)).to.be.revertedWith("waited too long");
    await w.jury.draw(real.caseId);
    expect(await status(real.caseId)).to.equal(VOTING);
    await w.jury.giveUp(overdue);
  });

  it("a case that rules out the only free jurors is passed over, then served when it can be", async () => {
    await leave(w.jurors.slice(3)); // 3 free jurors
    const picky = await fakeCase(w.jurors[0].address); // needs 3 others
    const real = await waitingCase();
    await mine(6);
    await expect(w.jury.draw(picky)).to.be.revertedWith("not first in line");
    await w.jury.draw(real.caseId);
    await enrol(w.jurors.slice(3));
    const later = await waitingCase();
    await mine(6);
    await expect(w.jury.draw(later.caseId)).to.be.revertedWith("not first in line");
    await w.jury.draw(picky); // new seed
    await w.seat(picky);
    expect(await status(picky)).to.equal(VOTING);
  });

  it("opening and dropping many cases for free does not make a draw dearer", async () => {
    const cost = async () => {
      const snap = await networkHelpers.takeSnapshot();
      const real = await waitingCase();
      await mine(6);
      const gas = (await (await w.jury.draw(real.caseId)).wait()).gasUsed;
      await snap.restore();
      return Number(gas);
    };
    const before = await cost();
    for (let i = 0; i < 25; i++) { // stepping over 25 leftovers would cost over 100,000 gas; which jurors are drawn moves it by up to 23,000
      const id = await fakeCase();
      await w.jury.connect(w.signers[17]).drop(id);
      await w.jury.connect(w.signers[18]).drop(id);
    }
    expect(await cost()).to.be.lessThan(before + 40_000);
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
