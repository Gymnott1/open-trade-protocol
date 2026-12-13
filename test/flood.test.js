// Attacks on the jury line, at the default minimum deposit of scripts/deploy.js and a 2 ETH sale.
// Jurors are honest but slow: the last vote of every round arrives in the last second of its two one-hour windows.
import { expect } from "chai";
import { DAY, E, deployWith, ethers, networkHelpers, salt, skip } from "./helpers.js";

const { time } = networkHelpers;
const MIN = E("0.003");
const STAKE = E("0.001");
const PRICE = E("2");
const BOND = E("1");
const TWO_PERCENT = E("0.04");
const [VOID, PROVEN] = [0n, 1n];
const [AWAITING_DRAW, VOTING, DONE] = [2n, 3n, 4n];
// A jury is only drawn while 6 jurors are free, and each takes 2 hours
const juriesAtOnce = (jurors) => Math.floor((jurors - 3) / 3);
const weekOfJuries = (jurors) => ((7 * 24) / 2) * juriesAtOnce(jurors);
const WEEK_OF_JURIES = weekOfJuries(7);
const eth = ethers.formatEther;

describe("Flooding the jury line", function () {
  this.timeout(0);
  let w, x, y;
  const deploy = () => deployWith({ stake: STAKE, deposit: MIN });
  beforeEach(async () => {
    w = await networkHelpers.loadFixture(deploy);
    [x, y] = [w.signers[17], w.signers[18]]; // two wallets of the attacker
  });

  const openFake = async (deposit) => {
    await w.jury.connect(x).open(x.address, y.address, ethers.ZeroAddress, { value: deposit });
    return (await w.jury.nextId()) - 1n;
  };
  const fake = async (deposit) => {
    const id = await openFake(deposit);
    await w.jury.connect(y).respond(id, { value: deposit });
    return id;
  };
  const drop = async (id) => { for (const p of [x, y]) await w.jury.connect(p).drop(id); };
  const status = async (id) => (await w.jury.info(id)).status;

  /**
   * Seat as many juries as there are jurors for and let each use its whole two hours.
   * Real cases are proven, fakes are not. In a fake, jurors owned by the attacker vote along for a share
   * of the fee, but if they hold 2 of the 3 seats they stay silent: no verdict, so no deposit is lost.
   */
  const oneRound = async (real, owned = []) => {
    const cases = [];
    while ((await w.jury.nextCase()) !== 0n) {
      const id = await w.jury.nextCase();
      await w.seat(id);
      cases.push(id);
    }
    if (!cases.length) { // everyone in line has run out of time
      await skip(3600);
      return { cases, restaked: 0n };
    }
    const ballots = [];
    for (const id of cases) {
      const seated = await w.seatedOn(id);
      const silent = !real.includes(id) && seated.filter((j) => owned.includes(j)).length >= 2;
      const { attempt } = await w.jury.info(id);
      for (const j of seated) {
        if (silent && owned.includes(j)) continue;
        const [v, s] = [real.includes(id) ? 1 : 2, salt()];
        await w.jury.connect(j).commitVote(id, await w.jury.hashVote(id, attempt, j.address, v, s));
        ballots.push([id, j, v, s]);
      }
    }
    await time.increaseTo((await w.jury.info(cases.at(-1))).commitBy + 1n);
    for (const [id, j, v, s] of ballots) await w.jury.connect(j).revealVote(id, v, s);
    await time.increaseTo((await w.jury.info(cases.at(-1))).revealBy + 1n);
    for (const id of cases) await w.jury.tally(id);
    let restaked = 0n;
    for (const j of owned) if (!(await w.jury.registered(j.address))) {
      await w.jury.connect(j).register({ value: STAKE });
      restaked += STAKE;
    }
    return { cases, restaked };
  };

  /**
   * The seller sent bricks to `sales` buyers. All dispute, and only then the seller floods and answers last.
   * Runs until every real case is closed, then the attacker takes back whatever can be taken back.
   */
  const attack = async ({ fakes, deposit, sales = 1, price = PRICE, owned = [] }) => {
    const orders = [];
    for (let i = 0; i < sales; i++) orders.push(await w.deliveredOrder({ price, window: DAY }));
    for (const o of orders) o.caseId = await w.openDispute(o.id, o.buyer);
    const ids = [];
    for (let i = 0; i < fakes; i++) ids.push(await fake(deposit));
    for (const o of orders) await w.answer(o.caseId, o.seller);
    const real = orders.map((o) => o.caseId);
    let paid = BigInt(2 * fakes) * deposit;
    let rounds = 0;
    const waiting = async () => {
      for (const id of real) if ((await status(id)) !== DONE && (await time.latest()) <= Number((await w.jury.info(id)).deadline)) return true;
      return false;
    };
    while (await waiting()) {
      rounds++;
      paid += (await oneRound(real, owned)).restaked;
    }
    for (const id of real) if ((await status(id)) !== DONE) await w.jury.giveUp(id);
    for (const o of orders) await w.delivery.resolve(o.id);
    for (const id of ids) if ((await status(id)) === AWAITING_DRAW) {
      if ((await w.jury.info(id)).attempt === 0n) await drop(id);
      else {
        const { deadline } = await w.jury.info(id);
        if (deadline >= BigInt(await time.latest())) await time.increaseTo(deadline + 1n);
        await w.jury.giveUp(id);
      }
    }
    let back = 0n;
    for (const p of [x, y, ...owned]) back += await w.jury.balances(p.address);
    return { orders, rounds, lost: paid - back, rulings: await Promise.all(real.map(async (id) => (await w.jury.info(id)).ruling)) };
  };

  it("a week of fakes at the minimum deposit no longer delay a 2 ETH sale at all", async () => {
    const { orders: [o], rounds, rulings } = await attack({ fakes: WEEK_OF_JURIES, deposit: MIN });
    expect(rulings).to.deep.equal([PROVEN]);
    expect(rounds).to.equal(1);
    await w.expectBalances([[o.buyer, PRICE + BOND], [o.seller, 0n]]);
  });

  it("answering last does not help: the place in line counts from the day the dispute was opened", async () => {
    const o = await w.deliveredOrder();
    const caseId = await w.openDispute(o.id, o.buyer);
    for (let i = 0; i < 5; i++) await fake(TWO_PERCENT); // same deposit, answered at once
    await skip(3600);
    await w.answer(caseId, o.seller);
    expect(await w.jury.nextCase()).to.equal(caseId);
  });

  it("holding places with unanswered cases does not last: they are over after 24 hours", async () => {
    const held = await openFake(TWO_PERCENT); // opened before the dispute, so it would be ahead
    const o = await w.deliveredOrder({ window: DAY });
    const caseId = await w.openAndAnswer(o.id, o.buyer, o.seller);
    expect(await w.jury.nextCase()).to.equal(caseId);
    await skip(DAY + 1);
    await expect(w.jury.connect(y).respond(held, { value: TWO_PERCENT })).to.be.revertedWith("closed");
  });

  it("dropping fakes just before their draw cannot hold up the line for free", async () => {
    const o = await w.deliveredOrder();
    const caseId = await w.openAndAnswer(o.id, o.buyer, o.seller);
    // One pot of money, used over and over: put a slightly larger fake in front, and swap it for a
    // fresh one before it can be drawn. The buyer tries to move the line after every step.
    let current = await fake(TWO_PERCENT + 1n);
    for (let i = 0; i < 25; i++) {
      await w.push(o.buyer).catch(() => {});
      const next = await fake(TWO_PERCENT + 1n);
      await drop(current).catch(() => {});
      current = next;
      await w.push(o.buyer).catch(() => {});
    }
    const drawn = await w.jury.queryFilter(w.jury.filters.Drawn());
    expect(drawn.length, "juries seated").to.be.greaterThan(0);
    for (const e of drawn) // whoever got a jury can no longer take the deposit back
      if (e.args.id !== caseId) await expect(w.jury.connect(x).drop(e.args.id)).to.be.revertedWith("too late");
  });

  it("flooding one 2 ETH sale now costs more than the seller can gain", async () => {
    const { orders: [o], lost, rulings } = await attack({ fakes: WEEK_OF_JURIES, deposit: TWO_PERCENT + 1n });
    expect(rulings).to.deep.equal([VOID]); // it still works, at a loss
    await w.expectBalances([[o.buyer, 0n], [o.seller, PRICE + BOND]]);
    console.log(`      lost ${eth(lost)} ETH to keep a ${eth(PRICE)} ETH price and a ${eth(BOND)} ETH bond`);
    expect(lost).to.be.greaterThan(PRICE + BOND);
  });

  it("hundreds of overdue fakes left at the front do not make the next draw impossible", async () => {
    for (const j of w.jurors) await w.jury.connect(j).leave(); // nobody to judge them, so they all run out of time
    for (let i = 0; i < 300; i++) await fake(TWO_PERCENT + 1n);
    await skip(8 * DAY);
    for (const j of w.jurors) await w.jury.connect(j).register({ value: STAKE });
    const o = await w.deliveredOrder();
    const caseId = await w.openAndAnswer(o.id, o.buyer, o.seller);
    let pushes = 0;
    let gas = 0n;
    for (; (await w.jury.called()) !== caseId && pushes < 50; pushes++) {
      const used = (await (await w.push(o.buyer)).wait()).gasUsed;
      if (used > gas) gas = used;
    }
    console.log(`      ${pushes} pushes, the dearest ${gas} gas`);
    expect(gas).to.be.lessThan(3_000_000n); // the work of one push is limited
    expect(await w.jury.called()).to.equal(caseId);
    expect(await w.jury.balances(x.address)).to.equal(300n * (TWO_PERCENT + 1n)); // same as giveUp: deposits back
  });

  it("hundreds of fakes that rule out free jurors can no longer make a draw too dear: they are judged like any other", async () => {
    const o = await w.deliveredOrder({ window: DAY });
    const first = await fake(TWO_PERCENT + 1n);
    await w.seat(first); // 4 jurors left, so each fake below leaves fewer than 3 others
    const caseId = await w.openAndAnswer(o.id, o.buyer, o.seller);
    for (let i = 0; i < 350; i++) {
      const id = await w.jury.nextId();
      await w.jury.connect(x).open(w.jurors[0].address, y.address, w.jurors[1].address, { value: TWO_PERCENT + 1n });
      await w.jury.connect(y).respond(id, { value: TWO_PERCENT + 1n });
    }
    await expect(w.push(o.buyer)).to.be.revertedWith("needs 6 free jurors");
    await w.vote(first, await w.seatedOn(first), [2, 2, 2]);
    const gas = (await (await w.push(o.buyer)).wait()).gasUsed;
    const called = await w.jury.called();
    expect(called).to.be.greaterThan(caseId);
    await expect(w.jury.connect(y).drop(called)).to.be.revertedWith("too late"); // so its deposit is at risk
    console.log(`      calling a case with 350 of them in line: ${gas} gas`);
    expect(gas).to.be.lessThan(300_000n);
  });

  for (const jurorCount of [7, 12, 20])
    it(`what a flood costs with ${jurorCount} jurors`, async () => {
      w = await deployWith({ stake: STAKE, deposit: MIN, jurorCount });
      const fakes = weekOfJuries(jurorCount);
      const { lost, rounds, rulings: [ruling] } = await attack({ fakes, deposit: TWO_PERCENT + 1n });
      console.log(`      ${jurorCount} jurors: ${fakes} fakes in ${rounds} rounds, lost ${eth(lost)} ETH = ${(Number(eth(lost)) / 2).toFixed(2)} x the price; the real case was ${ruling === VOID ? "void" : "judged"}`);
      expect(ruling).to.equal(VOID);
      expect(lost).to.be.greaterThan(BigInt(fakes) * TWO_PERCENT - 1n);
    });

  it("with 7 jurors, 10% fewer fakes are not enough", async () => {
    const { rulings } = await attack({ fakes: Math.floor(WEEK_OF_JURIES * 0.9), deposit: TWO_PERCENT + 1n });
    expect(rulings).to.deep.equal([PROVEN]);
  });

  it("KNOWN GAP, NEW: with 7 jurors, two juries that disagree close the court", async () => {
    // Each juror in the minority loses the place. Two unclear fakes are enough to go below 6 jurors.
    const o = await w.deliveredOrder({ window: DAY });
    const caseId = await w.openDispute(o.id, o.buyer);
    for (let i = 0; i < 2; i++) {
      const id = await fake(TWO_PERCENT + 1n);
      await w.vote(id, await w.seat(id), [2, 2, 1]);
    }
    await w.answer(caseId, o.seller);
    await expect(w.push(o.buyer)).to.be.revertedWith("needs 6 free jurors");
    await skip(8 * DAY); // nobody registered again
    await w.jury.giveUp(caseId);
    await w.delivery.resolve(o.id);
    await w.expectBalances([[o.buyer, 0n], [o.seller, PRICE + BOND]]);
    const back = (await w.jury.balances(x.address)) + (await w.jury.balances(y.address)) - 0n;
    const lost = 4n * (TWO_PERCENT + 1n) - back;
    console.log(`      lost ${eth(lost)} ETH to keep ${eth(PRICE + BOND)} ETH`);
    expect(lost).to.be.lessThan(PRICE);
  });

  it("KNOWN GAP: a fake worth 1 wei more, opened later, still goes ahead of a waiting case", async () => {
    // So the attacker can add fakes one by one as they are needed, instead of locking up all the money at once.
    const o = await w.deliveredOrder();
    await w.openAndAnswer(o.id, o.buyer, o.seller);
    const late = await fake(TWO_PERCENT + 1n);
    expect(await w.jury.nextCase()).to.equal(late);
  });

  it("KNOWN GAP: one flood covers many sales, so cheating several buyers at once pays", async () => {
    const sales = 4;
    const { orders, lost, rulings } = await attack({ fakes: WEEK_OF_JURIES, deposit: TWO_PERCENT + 1n, sales });
    expect(rulings).to.deep.equal(Array(sales).fill(VOID));
    const kept = BigInt(sales) * (PRICE + BOND);
    await w.expectBalances([[orders[0].seller, kept]]);
    console.log(`      lost ${eth(lost)} ETH to keep ${eth(kept)} ETH from ${sales} sales`);
    expect(lost).to.be.lessThan(BigInt(sales) * PRICE);
  });

  it("KNOWN GAP: splitting one 2 ETH sale into 10 small ones makes the flood ten times cheaper", async () => {
    const [sales, price] = [10, E("0.2")];
    const { lost, rulings } = await attack({ fakes: WEEK_OF_JURIES, deposit: E("0.004") + 1n, sales, price });
    expect(rulings).to.deep.equal(Array(sales).fill(VOID));
    console.log(`      lost ${eth(lost)} ETH to keep prices of ${eth(BigInt(sales) * price)} ETH`);
    expect(lost).to.be.lessThan(BigInt(sales) * price);
  });

  it("KNOWN GAP, THE CHEAPEST ATTACK: fill the jury with your own wallets for a refundable 0.001 ETH each", async () => {
    const mine_ = [];
    for (let i = 0; i < 40; i++) {
      const wallet = ethers.Wallet.createRandom().connect(ethers.provider);
      await x.sendTransaction({ to: wallet.address, value: E("0.01") }); // gas and stake
      await w.jury.connect(wallet).register({ value: STAKE });
      mine_.push(wallet);
    }
    w.signers.push(...mine_); // so that the helpers can find them
    const tries = 10;
    let won = 0;
    for (let i = 0; i < tries; i++) {
      const snap = await networkHelpers.takeSnapshot();
      await networkHelpers.mine(1 + i); // another seed each time
      const o = await w.deliveredOrder({ window: DAY }); // the seller sent bricks and the buyer proves it
      const caseId = await w.openAndAnswer(o.id, o.buyer, o.seller);
      const seated = await w.seat(caseId);
      await w.vote(caseId, seated, seated.map((j) => (mine_.includes(j) ? 2 : 1)));
      await w.delivery.resolve(o.id);
      if ((await w.bal(o.seller)) === PRICE + BOND) won++;
      for (const j of mine_) if (await w.jury.registered(j.address)) await w.jury.connect(j).leave(); // stakes back
      await snap.restore();
    }
    console.log(`      ${mine_.length} wallets against ${w.jurors.length} honest jurors, ${eth(BigInt(mine_.length) * STAKE)} ETH of stakes: won ${won} of ${tries} false verdicts worth ${eth(PRICE)} ETH`);
    expect(won).to.be.greaterThan(tries / 2);
  });

  it("KNOWN GAP: an attacker who owns 3 of the 7 jurors floods at a discount", async () => {
    const full = BigInt(WEEK_OF_JURIES) * TWO_PERCENT;
    const { lost } = await attack({ fakes: WEEK_OF_JURIES, deposit: TWO_PERCENT + 1n, owned: w.jurors.slice(0, 3) });
    console.log(`      lost ${eth(lost)} ETH instead of ${eth(full)} ETH`);
    expect(lost).to.be.lessThan((full * 3n) / 4n);
  });

  it("KNOWN GAP: one slow juror makes a whole jury take its full two hours", async () => {
    const o = await w.deliveredOrder();
    const caseId = await w.openAndAnswer(o.id, o.buyer, o.seller);
    const [slow, ...quick] = await w.seat(caseId);
    const s = salt();
    for (const j of quick) await w.jury.connect(j).commitVote(caseId, await w.jury.hashVote(caseId, 0, j.address, 1, s));
    await expect(w.jury.connect(quick[0]).revealVote(caseId, 1, s)).to.be.revertedWith("others still voting");
    const { commitBy, revealBy } = await w.jury.info(caseId);
    await time.setNextBlockTimestamp(commitBy);
    await w.jury.connect(slow).commitVote(caseId, await w.jury.hashVote(caseId, 0, slow.address, 1, s));
    for (const j of quick) await w.jury.connect(j).revealVote(caseId, 1, s);
    await expect(w.jury.tally(caseId)).to.be.revertedWith("still revealing");
    await time.setNextBlockTimestamp(revealBy);
    await w.jury.connect(slow).revealVote(caseId, 1, s); // on time, with the majority: full pay
    await w.jury.tally(caseId);
    expect(await w.jury.balances(slow.address)).to.be.greaterThan(0n);
  });
});
