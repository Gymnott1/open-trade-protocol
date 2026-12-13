// Each flaw found in the original contracts. These tests failed before the fix and pass after it.
import { expect } from "chai";
import {
  ANSWER_WINDOW, DAY, DEPOSIT, E, RIDER_WAIT, STAKE, deployAll, deployWith, ethers, mine, networkHelpers, skip,
} from "./helpers.js";

const { time } = networkHelpers;
const load = () => networkHelpers.loadFixture(deployAll);

describe("Flaw 1: a void jury case rewarded theft", () => {
  it("code not submitted: seller gets the price from the rider's bond, buyer is refunded", async () => {
    const w = await load();
    const { id, buyer, seller, rider } = await w.pickedUpOrder({ riderBond: E("2.5") });
    const caseId = await w.openAndAnswer(id, rider, buyer);
    await w.voidCase(caseId);
    await w.delivery.resolve(id);
    await w.expectBalances([[buyer, E("2.2")], [seller, E("3")], [rider, E("0.5")]]);
    for (const p of [buyer, rider]) expect(await w.jury.balances(p.address)).to.equal(DEPOSIT);
  });

  it("code already submitted: pays as a successful delivery", async () => {
    const w = await load();
    const { id, buyer, seller, rider } = await w.deliveredOrder();
    const caseId = await w.openAndAnswer(id, buyer, seller);
    await w.voidCase(caseId);
    await w.delivery.resolve(id);
    await w.expectBalances([[buyer, 0n], [seller, E("3")], [rider, E("2.2")]]);
    for (const p of [buyer, seller]) expect(await w.jury.balances(p.address)).to.equal(DEPOSIT);
  });

  it("unchanged: no pickup refunds everyone", async () => {
    const w = await load();
    const { id, buyer, seller, rider } = await w.fundedOrder();
    await skip(2 * DAY + 1);
    await w.delivery.noPickup(id);
    await w.expectBalances([[buyer, E("2.2")], [seller, E("1")], [rider, E("2")]]);
  });
});

describe("Flaw 2: an offline buyer could lose everything", () => {
  it("the rider must wait after pickup before disputing", async () => {
    const w = await load();
    const { id, rider } = await w.pickedUpOrder();
    const pickedUpAt = await time.latest();
    await time.setNextBlockTimestamp(pickedUpAt + RIDER_WAIT - 1);
    await expect(w.delivery.connect(rider).dispute(id, { value: DEPOSIT })).to.be.revertedWith("too early");
    await time.setNextBlockTimestamp(pickedUpAt + RIDER_WAIT);
    await w.delivery.connect(rider).dispute(id, { value: DEPOSIT });
  });

  it("the respondent can answer until the last second of 24 hours", async () => {
    const w = await load();
    const { id, buyer, rider } = await w.pickedUpOrder();
    const caseId = await w.openDispute(id, rider);
    const openedAt = await time.latest();
    await time.increaseTo(openedAt + ANSWER_WINDOW - 1);
    await expect(w.jury.defaultRuling(caseId)).to.be.revertedWith("not yet");
    const w2 = await load();
    const o = await w2.pickedUpOrder();
    const case2 = await w2.openDispute(o.id, o.rider);
    await time.setNextBlockTimestamp((await time.latest()) + ANSWER_WINDOW);
    await w2.jury.connect(buyer).respond(case2, { value: DEPOSIT });
  });

  it("the rider can dispute until the last second before claimLate opens", async () => {
    const w = await load();
    const { id, rider } = await w.pickedUpOrder();
    const { deadline } = await w.delivery.order(id);
    await time.setNextBlockTimestamp(deadline);
    await w.delivery.connect(rider).dispute(id, { value: DEPOSIT });
    await skip(1);
    await expect(w.delivery.claimLate(id)).to.be.revertedWith("not yet");
  });

  it("an order that leaves the rider too little time to dispute is rejected", async () => {
    const w = await load();
    await expect(w.newOrder({ window: 2 * RIDER_WAIT - 1 })).to.be.revertedWith("window");
    await w.newOrder({ window: 2 * RIDER_WAIT });
  });

  it("a jury too slow for the 40-day expiry cannot be used", async () => {
    await expect(deployWith({ juryWindow: 187201 })).to.be.revertedWith("jury too slow");
  });

  it("the slowest possible dispute still settles before the 40-day expiry", async () => {
    const w = await deployWith({ juryWindow: 187200 });
    const { id, code, buyer, seller, rider } = await w.fundedOrder({ window: DAY });
    const last = async () => time.setNextBlockTimestamp((await w.delivery.order(id)).deadline);
    await last();
    await w.delivery.connect(rider).pickUp(id);
    await last();
    await w.delivery.connect(rider).deliver(id, code);
    await last();
    await w.delivery.connect(buyer).dispute(id, { value: DEPOSIT });
    const { caseId } = await w.delivery.order(id);
    await time.setNextBlockTimestamp((await w.jury.info(caseId)).deadline);
    await w.jury.connect(seller).respond(caseId, { value: DEPOSIT });
    for (let attempt = 0; attempt < 3; attempt++) {
      await time.setNextBlockTimestamp((await w.jury.info(caseId)).deadline);
      await w.push(); // called at the last second, drawn as soon as the seed is known
      await mine(6);
      await w.push();
      const seated = await w.seatedOn(caseId);
      await time.setNextBlockTimestamp((await w.jury.info(caseId)).revealBy + 1n);
      await w.jury.tally(caseId);
      // silent jurors were slashed and removed; refill the pool
      // (the first draw already used up the 7 days in line)
      if (attempt < 2) for (const j of seated) await w.jury.connect(j).register({ value: STAKE });
    }
    await w.delivery.resolve(id);
    const { expiry } = await w.core.info(id);
    const spare = Number(expiry) - (await time.latest());
    console.log(`      slowest dispute finished ${(spare / DAY).toFixed(2)} days before expiry`);
    expect(spare).to.be.greaterThan(1.9 * DAY);
    await w.expectBalances([[buyer, 0n], [seller, E("3")], [rider, E("2.2")]]);
  });
});

describe("Flaw 3: a delivery code could be used twice", () => {
  it("a code hash that was used before is rejected, even after the first order closed", async () => {
    const w = await load();
    const { id, code } = await w.deliveredOrder(); // the code is now public
    await skip(601);
    await w.delivery.finalize(id);
    await expect(w.newOrder({ code })).to.be.revertedWith("code already used");
    await w.newOrder();
  });
});

describe("Flaw 4: disputes could open on closed trades", () => {
  it("a dispute is rejected once the trade was settled by agreement", async () => {
    const w = await load();
    const { id, buyer, seller, rider } = await w.pickedUpOrder();
    for (const p of [buyer, seller, rider]) await w.offer(p, id, [E("2.2"), E("1"), E("2")]);
    await skip(RIDER_WAIT);
    await expect(w.delivery.connect(rider).dispute(id, { value: DEPOSIT })).to.be.revertedWith("trade closed");
  });
});

describe("Flaw 5: the jury could be steered after the seed was public", () => {
  let w, caseId, snapshot;
  const redraw = async () => {
    await w.push();
    const seated = (await w.seatedOn(caseId)).map((s) => s.address);
    await snapshot.restore();
    return seated;
  };
  beforeEach(async () => {
    w = await load();
    const { id, buyer, rider } = await w.pickedUpOrder();
    caseId = await w.openAndAnswer(id, rider, buyer);
    await w.push(); // the case is called and its seed block fixed
    await mine(6); // blockhash(seedBlock) is now known to everyone
    snapshot = await networkHelpers.takeSnapshot();
  });

  it("a wallet searched for after the seed is public, with a winning score, still cannot sit", async () => {
    const before = await redraw();
    const { seedBlock } = await w.jury.info(caseId);
    const { hash } = await ethers.provider.getBlock(seedBlock);
    const score = (who) => BigInt(ethers.keccak256(
      ethers.AbiCoder.defaultAbiCoder().encode(["bytes32", "uint256", "address"], [hash, caseId, who])));
    const lowest = before.map(score).reduce((x, y) => (x < y ? x : y));
    let found;
    do found = ethers.Wallet.createRandom(); while (score(found.address) >= lowest);
    await w.signers[17].sendTransaction({ to: found.address, value: 2n * STAKE });
    await w.jury.connect(found.connect(ethers.provider)).register({ value: STAKE });
    expect(await redraw()).to.deep.equal(before);
  });

  it("registering extra jurors after the seed does not change who is drawn", async () => {
    const before = await redraw();
    for (let extra = 1; extra <= 3; extra++) {
      for (const s of w.signers.slice(17, 17 + extra)) await w.jury.connect(s).register({ value: STAKE });
      expect(await redraw(), `${extra} late jurors`).to.deep.equal(before);
    }
  });

  it("no juror can leave once the case is called, so leaving cannot change the jury either", async () => {
    for (const j of w.jurors) await expect(w.jury.connect(j).leave()).to.be.revertedWith("draw in progress");
  });
});
