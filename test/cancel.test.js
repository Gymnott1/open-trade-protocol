// A player who paid can take the money back until everyone has paid. Nobody can after that.
import { expect } from "chai";
import { DAY, E, STAKE, deployAll, networkHelpers, ethers, skip } from "./helpers.js";

const ONE = E("1");
let w, a, b, c, outsider;
const load = async () => {
  w = await networkHelpers.loadFixture(deployAll);
  [a, b, c, outsider] = [...w.signers.slice(1, 4), w.signers[9]];
};
const fund = (who, id) => w.core.connect(who).fund(id, { value: ONE });
const cancel = (who, id) => w.core.connect(who).cancel(id);

/** Put two transactions in one block, in this order. Tells whether each worked. */
async function sameBlock(first, second) {
  await ethers.provider.send("evm_setAutomine", [false]);
  try {
    const sent = [];
    for (const [i, [who, call, args]] of [first, second].entries())
      sent.push(await w.core.connect(who)[call](...args.slice(0, -1), { ...args.at(-1), gasLimit: 500_000, maxPriorityFeePerGas: E("0.0000001") / BigInt(i + 1), maxFeePerGas: E("0.0000002") }));
    await networkHelpers.mine(1);
    const receipts = await Promise.all(sent.map((t) => ethers.provider.getTransactionReceipt(t.hash)));
    expect(receipts[0].blockNumber).to.equal(receipts[1].blockNumber);
    expect(receipts[0].index).to.be.lessThan(receipts[1].index);
    return receipts.map((r) => r.status === 1);
  } finally {
    await ethers.provider.send("evm_setAutomine", [true]);
  }
}

describe("Cancel before everyone has paid", () => {
  beforeEach(load);

  it("a player who paid gets the stake back at once, with no waiting time", async () => {
    const id = await w.createGame([a, b]);
    await fund(a, id);
    await cancel(a, id);
    await w.expectBalances([[a, ONE], [b, 0n]]);
    await expect(w.core.connect(a).withdraw()).to.changeEtherBalance(ethers, a, ONE);
    expect(await ethers.provider.getBalance(w.core.target)).to.equal(0n);
  });

  it("someone who has not paid cannot cancel early, but anyone can after the deadline", async () => {
    const id = await w.createGame([a, b]);
    await fund(a, id);
    for (const p of [b, outsider]) await expect(cancel(p, id)).to.be.revertedWith("cannot cancel");
    await skip(DAY + 1);
    await cancel(outsider, id);
    await w.expectBalances([[a, ONE], [b, 0n]]);
  });

  it("nobody can cancel once everyone has paid, before or after any deadline", async () => {
    const id = await w.newGame([a, b]);
    for (const p of [a, b, outsider]) await expect(cancel(p, id)).to.be.revertedWith("cannot cancel");
    await skip(31 * DAY);
    for (const p of [a, b, outsider]) await expect(cancel(p, id)).to.be.revertedWith("cannot cancel");
  });

  it("it pays back once, everyone who paid, and the trade stays closed", async () => {
    const id = await w.createGame([a, b, c]);
    for (const p of [a, b]) await fund(p, id);
    await cancel(b, id);
    await w.expectBalances([[a, ONE], [b, ONE], [c, 0n]]);
    for (const p of [a, b]) await expect(cancel(p, id)).to.be.revertedWith("cannot cancel");
    for (const p of [a, c]) await expect(fund(p, id)).to.be.revertedWith("not funding");
    await expect(w.rps.start(id)).to.be.revertedWith("cannot start");
    await expect(w.core.expire(id)).to.be.revertedWith("not expired");
  });

  it("a delivery order can be cancelled too, and cannot be handed over or picked up afterwards", async () => {
    const o = await w.newOrder();
    await w.core.connect(o.buyer).fund(o.id, { value: E("2.2") });
    await w.core.connect(o.seller).fund(o.id, { value: ONE });
    await cancel(o.buyer, o.id);
    await w.expectBalances([[o.buyer, E("2.2")], [o.seller, ONE], [o.rider, 0n]]);
    await expect(w.core.connect(o.rider).fund(o.id, { value: E("2") })).to.be.revertedWith("not funding");
    await expect(w.delivery.connect(o.seller).handOver(o.id)).to.be.revertedWith("not funded");
    await expect(w.delivery.connect(o.rider).pickUp(o.id)).to.be.revertedWith("not ready");
  });
});

describe("One cancels while another pays, in the same block", () => {
  beforeEach(load);

  it("cancel first: the late payment is refused and that player keeps the money", async () => {
    const id = await w.createGame([a, b]);
    await fund(a, id);
    const before = await ethers.provider.getBalance(w.core.target);
    expect(await sameBlock([a, "cancel", [id, {}]], [b, "fund", [id, { value: ONE }]])).to.deep.equal([true, false]);
    expect(await ethers.provider.getBalance(w.core.target)).to.equal(before);
    await w.expectBalances([[a, ONE], [b, 0n]]);
  });

  it("payment first: the game is on and the cancel is refused", async () => {
    const id = await w.createGame([a, b]);
    await fund(a, id);
    expect(await sameBlock([b, "fund", [id, { value: ONE }]], [a, "cancel", [id, {}]])).to.deep.equal([true, false]);
    expect(await w.core.isActive(id)).to.equal(true);
    await w.expectBalances([[a, 0n], [b, 0n]]);
  });

  it("three players, payment first but not the last one: both are paid back", async () => {
    const id = await w.createGame([a, b, c]);
    await fund(a, id);
    expect(await sameBlock([b, "fund", [id, { value: ONE }]], [a, "cancel", [id, {}]])).to.deep.equal([true, true]);
    await w.expectBalances([[a, ONE], [b, ONE]]);
  });

  it("THE CHEAPEST FOUL PLAY: cancelling under someone's payment wastes both sides' gas, never a stake", async () => {
    const id = await w.createGame([a, b]);
    const gas = async (p) => { const r = await ethers.provider.getTransactionReceipt(p); return r.gasUsed; };
    const paid = await gas((await fund(a, id)).hash);
    await sameBlock([a, "cancel", [id, {}]], [b, "fund", [id, { value: ONE }]]);
    const { transactions } = await ethers.provider.getBlock("latest");
    const [cancelled, refused] = [await gas(transactions[0]), await gas(transactions[1])];
    const out = await gas((await w.core.connect(a).withdraw()).hash);
    console.log(`      attacker ${paid + cancelled + out} gas, victim ${refused} gas`);
    expect(refused).to.be.lessThan(paid + cancelled + out);
  });
});

describe("Cancelled and Withdrawn events", () => {
  beforeEach(load);

  it("say who cancelled, and who took out how much", async () => {
    const id = await w.createGame([a, b]);
    await fund(a, id);
    await expect(cancel(a, id)).to.emit(w.core, "Cancelled").withArgs(id, a.address);
    await expect(w.core.connect(a).withdraw()).to.emit(w.core, "Withdrawn").withArgs(a.address, ONE);
  });

  it("the jury reports withdrawals too", async () => {
    await w.jury.connect(w.jurors[0]).leave();
    await expect(w.jury.connect(w.jurors[0]).withdraw()).to.emit(w.jury, "Withdrawn").withArgs(w.jurors[0].address, STAKE);
  });

  it("events alone now add up to the money in TradeCore", async () => {
    const [cancelled, finished, open] = [await w.createGame([a, b]), await w.newGame([a, b]), await w.createGame([b, c])];
    await fund(a, cancelled);
    await cancel(a, cancelled);
    await w.playRound(finished, [a, b], [1, 2]);
    await fund(b, open);
    await w.core.connect(a).withdraw();
    await w.core.connect(b).withdraw();
    await fund(c, open);
    const amounts = {};
    let held = 0n;
    for (const log of await w.core.queryFilter("*")) {
      if (log.fragment.name === "Opened") amounts[log.args.id] = Object.fromEntries(log.args.parties.map((p, i) => [p, log.args.amounts[i]]));
      if (log.fragment.name === "Funded") held += amounts[log.args.id][log.args.party];
      if (log.fragment.name === "Withdrawn") held -= log.args.amount;
    }
    expect(held).to.equal(await ethers.provider.getBalance(w.core.target));
    expect(held).to.equal(2n * ONE);
  });
});
