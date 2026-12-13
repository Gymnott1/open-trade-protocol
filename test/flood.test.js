// Flooding the jury line with fake cases, at the default deposit of scripts/deploy.js.
// Jurors are honest but slow: the last vote of every round arrives in the last second of its two one-hour windows.
import { expect } from "chai";
import { E, JURY_WINDOW, deployWith, ethers, eventId, mine, networkHelpers, salt, skip } from "./helpers.js";

const DEPOSIT = E("0.003");
const PRICE = E("2");
const VOTING = 3n;
const DONE = 4n;
const HOURS_PER_JURY = 2;

describe("Flooding the jury line", function () {
  this.timeout(0);
  let w, x, y;
  const deploy = () => deployWith({ stake: E("0.001"), deposit: DEPOSIT });
  beforeEach(async () => {
    w = await networkHelpers.loadFixture(deploy);
    [x, y] = [w.signers[17], w.signers[18]]; // two wallets of the seller
  });

  /** Opened straight on the Jury: there is no trade behind it. Returns the gas the attacker paid. */
  const fakeCase = async () => {
    const open = await (await w.jury.connect(x).open(x.address, y.address, ethers.ZeroAddress, { value: DEPOSIT })).wait();
    const id = (await w.jury.nextId()) - 1n;
    const answer = await (await w.jury.connect(y).respond(id, { value: DEPOSIT })).wait();
    return open.gasUsed + answer.gasUsed;
  };

  /** Seat as many juries as the pool allows, then let each use its whole two hours and reject the claim. */
  const oneRound = async () => {
    const cases = [];
    for (let id; (id = await w.jury.nextCase()) !== 0n; cases.push(id)) {
      await w.jury.draw(id); // may only pick a new seed
      if ((await w.jury.info(id)).status !== VOTING) {
        await mine(6);
        await w.jury.draw(id);
      }
    }
    const ballots = [];
    for (const id of cases)
      for (const a of (await w.jury.info(id)).jurors) {
        const [juror, s] = [w.signers.find((z) => z.address === a), salt()];
        await w.jury.connect(juror).commitVote(id, await w.jury.hashVote(id, 0, a, 2, s));
        ballots.push([id, juror, s]);
      }
    await skip(JURY_WINDOW + 1);
    for (const [id, juror, s] of ballots.slice(0, -1)) await w.jury.connect(juror).revealVote(id, 2, s);
    const [id, juror, s] = ballots.at(-1);
    await networkHelpers.time.setNextBlockTimestamp((await w.jury.info(id)).revealBy); // the very last second
    await w.jury.connect(juror).revealVote(id, 2, s);
    for (const k of cases) await w.jury.tally(k);
    return cases;
  };

  /** The seller sent a brick. The buyer disputes; only then the seller floods, and answers last. */
  const attack = async (fakes) => {
    const o = await w.deliveredOrder();
    const caseId = await w.openDispute(o.id, o.buyer);
    let gas = 0n;
    for (let i = 0; i < fakes; i++) gas += await fakeCase();
    await w.jury.connect(o.seller).respond(caseId, { value: DEPOSIT });
    let rounds = 0;
    while (Number((await w.jury.info(caseId)).deadline) >= (await networkHelpers.time.latest())) {
      rounds++;
      if ((await oneRound()).includes(caseId)) break;
    }
    if ((await w.jury.info(caseId)).status !== DONE) await w.jury.giveUp(caseId);
    await w.delivery.resolve(o.id);
    const returned = (await w.jury.balances(x.address)) + (await w.jury.balances(y.address));
    return { o, caseId, rounds, gas, lost: BigInt(2 * fakes) * DEPOSIT - returned };
  };

  it("a small flood fails: the jury still reaches the buyer's case", async () => {
    const { caseId, rounds } = await attack(20);
    expect((await w.jury.info(caseId)).ruling).to.equal(2n); // decided by jurors (they reject everything here), not void
    expect(rounds).to.equal(11);
  });

  it("KNOWN GAP: 7 days of fake cases turn the buyer's dispute void, and the seller is paid for a brick", async () => {
    const fakes = (7 * 24 / HOURS_PER_JURY) * 2; // 7 jurors make 2 juries at a time
    const { o, caseId, gas, lost } = await attack(fakes);
    expect((await w.jury.info(caseId)).ruling).to.equal(0n); // void
    await w.expectBalances([[o.buyer, 0n], [o.seller, PRICE + E("1")]]);
    expect(lost).to.equal(BigInt(fakes) * DEPOSIT);
    expect(lost).to.be.lessThan(PRICE);
    console.log(`      ${fakes} fake cases: locked ${ethers.formatEther(BigInt(2 * fakes) * DEPOSIT)} ETH, `
      + `lost ${ethers.formatEther(lost)} ETH, ${gas / BigInt(fakes)} gas each, to keep a ${ethers.formatEther(PRICE)} ETH price`);
  });

  it("KNOWN GAP: a fake trade worth a few wei gets into the line as well", async () => {
    // So accepting cases only from rulebooks, or a deposit tied to the price, does not stop a flood by itself.
    const [a, b, c] = w.signers.slice(4, 7);
    let gas = 0n;
    const pay = async (tx) => { const receipt = await (await tx).wait(); gas += receipt.gasUsed; return receipt; };
    const code = salt();
    const create = w.delivery.connect(a).create(b.address, c.address, 1n, 0n, 1n, 1n, await w.delivery.hashCode(code), 600);
    const id = await eventId(create, w.delivery, "Ordered");
    await pay(create);
    for (const p of [a, b, c]) await pay(w.core.connect(p).fund(id, { value: 1n }));
    await pay(w.delivery.connect(b).handOver(id));
    await pay(w.delivery.connect(c).pickUp(id));
    await pay(w.delivery.connect(c).deliver(id, code));
    await pay(w.delivery.connect(a).dispute(id, { value: DEPOSIT }));
    const { caseId } = await w.delivery.order(id);
    await pay(w.jury.connect(b).respond(caseId, { value: DEPOSIT }));
    expect(await w.jury.nextCase()).to.equal(caseId);
    console.log(`      a fake 1-wei trade costs ${gas} gas to bring into the line`);
  });
});
