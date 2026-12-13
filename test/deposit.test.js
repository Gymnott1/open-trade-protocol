// The deposit for a delivery dispute: 2% of the price, at least the Jury's minimum. Larger deposits are served first.
import { expect } from "chai";
import { E, deployWith, ethers, networkHelpers } from "./helpers.js";

const MIN = E("0.003");
let w;
const deploy = () => deployWith({ stake: E("0.001"), deposit: MIN });
// inside each describe: a hook at file level would run for every other test file too, with the wrong setup
const setUp = async () => { w = await networkHelpers.loadFixture(deploy); };

describe("Dispute deposit", () => {
  beforeEach(setUp);

  it("is 2% of the price, with a minimum of 0.003 ETH", async () => {
    for (const [price, deposit] of [["0.003", "0.003"], ["0.01", "0.003"], ["0.15", "0.003"], ["0.2", "0.004"], ["2", "0.04"], ["50", "1"]]) {
      const { id } = await w.newOrder({ price: E(price) });
      expect(await w.delivery.disputeDeposit(id), price).to.equal(E(deposit));
    }
  });

  it("must be exact: too little is refused, and a buyer cannot price the seller out with more", async () => {
    const o = await w.deliveredOrder();
    const dispute = (value) => w.delivery.connect(o.buyer).dispute(o.id, { value });
    for (const wrong of [MIN, E("0.04") - 1n, E("0.04") + 1n, E("40")]) await expect(dispute(wrong)).to.be.revertedWith("deposit");
    await dispute(E("0.04"));
    const { caseId } = await w.delivery.order(o.id);
    const respond = (value) => w.jury.connect(o.seller).respond(caseId, { value });
    for (const wrong of [MIN, E("0.04") + 1n]) await expect(respond(wrong)).to.be.revertedWith("respondent + deposit");
    await respond(E("0.04"));
  });

  it("a case opened straight on the Jury cannot go below the minimum", async () => {
    const [x, y] = w.signers.slice(17, 19);
    const open = (value) => w.jury.connect(x).open(x.address, y.address, ethers.ZeroAddress, { value });
    await expect(open(MIN - 1n)).to.be.revertedWith("deposit");
    await open(MIN);
  });

  it("goes back to the winner, and the loser's pays the jurors", async () => {
    const o = await w.deliveredOrder();
    const caseId = await w.openAndAnswer(o.id, o.buyer, o.seller);
    const seated = await w.seat(caseId);
    await w.vote(caseId, seated, [1, 1, 1]);
    expect(await w.jury.balances(o.buyer.address)).to.equal(E("0.04"));
    expect(await w.jury.balances(o.seller.address)).to.equal(0n);
    let fees = 0n;
    for (const j of seated) fees += await w.jury.balances(j.address);
    expect(fees).to.equal(E("0.04"));
  });
});

describe("Order of the line", () => {
  beforeEach(setUp);

  const waiting = async (price) => {
    const o = await w.deliveredOrder({ price: E(price) });
    return w.openAndAnswer(o.id, o.buyer, o.seller);
  };

  it("larger deposits first, then first come, first served", async () => {
    const [small1, large1, small2, large2, larger] =
      [await waiting("0.5"), await waiting("5"), await waiting("0.5"), await waiting("5"), await waiting("6")];
    const order = [];
    for (let id; (id = await w.jury.nextCase()) !== 0n; ) {
      order.push(id);
      const seated = await w.seat(id);
      await w.vote(id, seated, [1, 1, 1]);
    }
    expect(order).to.deep.equal([larger, large1, large2, small1, small2]);
  });

  it("COST: a small trade that came first waits behind every larger one", async () => {
    const small = await waiting("0.01");
    const large = await waiting("1");
    expect(await w.jury.nextCase()).to.equal(large);
    expect(small).to.be.lessThan(large);
  });
});
