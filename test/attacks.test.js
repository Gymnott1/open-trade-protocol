// Attacks on the contracts. "KNOWN GAP" tests pass while the weakness still exists: they record it, they do not bless it.
import { expect } from "chai";
import {
  ANSWER_WINDOW, DEPOSIT, E, JURY_WINDOW, PAPER, ROCK, SCISSORS, STAKE,
  deployAll, ethers, eventId, mine, networkHelpers, salt, skip,
} from "./helpers.js";

const { time } = networkHelpers;
let w, a, b, c, outsider;
beforeEach(async () => {
  w = await networkHelpers.loadFixture(deployAll);
  [, a, b, c] = w.signers;
  outsider = w.signers[9];
});

const puppet = () => ethers.deployContract("Puppet");
const exec = (p, contract, fn, args = [], value = 0n) =>
  p.exec(contract.target, value, contract.interface.encodeFunctionData(fn, args), { value });
const held = (contract) => ethers.provider.getBalance(contract.target);

describe("Attack: reentrancy on withdraw", () => {
  it("TradeCore pays a re-entering contract once", async () => {
    const p = await puppet();
    const other = await w.newGame([b, c]); // someone else's 2 ETH is at risk
    const id = await eventId(w.rps.create([p.target, a.address], E("1"), 60, 1), w.rps, "Created");
    await exec(p, w.core, "fund", [id], E("1"));
    await w.core.connect(a).fund(id, { value: E("1") });
    await exec(p, w.core, "agree", [id, [E("1"), E("1")]]);
    await w.core.connect(a).agree(id, [E("1"), E("1")]);
    await p.arm(w.core.target, w.core.interface.encodeFunctionData("withdraw"));
    await exec(p, w.core, "withdraw");
    expect(await p.attempts()).to.equal(1n);
    expect(await p.successes()).to.equal(0n);
    expect(await ethers.provider.getBalance(p.target)).to.equal(E("1"));
    expect(await held(w.core)).to.equal(E("3"));
    expect(await w.core.isActive(other)).to.equal(true);
  });

  it("Jury pays a re-entering contract once", async () => {
    const p = await puppet();
    await exec(p, w.jury, "register", [], STAKE);
    await exec(p, w.jury, "leave");
    await p.arm(w.jury.target, w.jury.interface.encodeFunctionData("withdraw"));
    const before = await held(w.jury);
    await exec(p, w.jury, "withdraw");
    expect(await p.attempts()).to.equal(1n);
    expect(await p.successes()).to.equal(0n);
    expect(await held(w.jury)).to.equal(before - STAKE);
  });

  it("a player that refuses money only blocks itself", async () => {
    const p = await puppet();
    const id = await eventId(w.rps.create([p.target, a.address], E("1"), 60, 1), w.rps, "Created");
    await exec(p, w.core, "fund", [id], E("1"));
    await w.core.connect(a).fund(id, { value: E("1") });
    await exec(p, w.core, "agree", [id, [E("1"), E("1")]]);
    await w.core.connect(a).agree(id, [E("1"), E("1")]);
    await p.setRefuse(true);
    await expect(exec(p, w.core, "withdraw")).to.be.revertedWith("send failed");
    expect(await w.core.balances(p.target)).to.equal(E("1"));
    await w.core.connect(a).withdraw();
  });
});

describe("Attack: copied and replayed commits", () => {
  it("a move commit cannot be replayed in a later round or another game", async () => {
    const id = await w.newGame([a, b]);
    const s = salt();
    const round1 = await w.rps.hashMove(id, 1, a.address, ROCK, s);
    const sb = salt();
    await w.rps.connect(a).commit(id, round1);
    await expect(w.rps.connect(a).commit(id, round1)).to.be.revertedWith("already committed");
    await w.rps.connect(b).commit(id, await w.rps.hashMove(id, 1, b.address, ROCK, sb));
    await w.rps.connect(a).reveal(id, ROCK, s);
    await w.rps.connect(b).reveal(id, ROCK, sb);
    await w.rps.resolve(id);
    await w.rps.connect(a).commit(id, round1);
    await skip(61);
    await expect(w.rps.connect(a).reveal(id, ROCK, s)).to.be.revertedWith("hash mismatch");
    const id2 = await w.newGame([a, b]);
    await w.rps.connect(a).commit(id2, round1);
    await skip(61);
    await expect(w.rps.connect(a).reveal(id2, ROCK, s)).to.be.revertedWith("hash mismatch");
  });

  it("a move from outside 1-3 cannot be revealed", async () => {
    const id = await w.newGame([a, b]);
    const s = salt();
    await w.rps.connect(a).commit(id, await w.rps.hashMove(id, 1, a.address, 4, s));
    await skip(61);
    await expect(w.rps.connect(a).reveal(id, 4, s)).to.be.revertedWith("bad move");
  });

  it("a juror cannot copy another juror's vote or replay it in the next jury", async () => {
    const { id, buyer, rider } = await w.pickedUpOrder();
    const caseId = await w.openAndAnswer(id, rider, buyer);
    const [j0, j1] = await w.seat(caseId);
    const s = salt();
    const h = await w.jury.hashVote(caseId, 0, j0.address, 1, s);
    await w.jury.connect(j0).commitVote(caseId, h);
    await w.jury.connect(j1).commitVote(caseId, h);
    await skip(JURY_WINDOW + 1);
    await expect(w.jury.connect(j1).revealVote(caseId, 1, s)).to.be.revertedWith("hash mismatch");
    await w.jury.connect(j0).revealVote(caseId, 1, s);
    await skip(JURY_WINDOW + 1);
    await w.jury.tally(caseId); // 1 vote: no majority
    for (const j of w.jurors) // leave exactly 3 jurors, including j0
      if (j !== j0 && (await w.jury.registered(j.address)) && (await w.jury.freeJurors(rider.address, buyer.address, c.address)) > 3n)
        await w.jury.connect(j).leave();
    expect(await w.seat(caseId)).to.include(j0);
    await w.jury.connect(j0).commitVote(caseId, h);
    await skip(JURY_WINDOW + 1);
    await expect(w.jury.connect(j0).revealVote(caseId, 1, s)).to.be.revertedWith("hash mismatch");
  });
});

describe("Attack: acting outside deadlines", () => {
  it("game: no late funding, early start, late commit, early reveal, late reveal or early resolve", async () => {
    const late = await w.createGame([a, b]);
    await expect(w.rps.start(late)).to.be.revertedWith("cannot start");
    const { fundBy } = await w.core.info(late);
    await time.setNextBlockTimestamp(fundBy + 1n);
    await expect(w.core.connect(a).fund(late, { value: E("1") })).to.be.revertedWith("not funding");

    const id = await w.newGame([a, b]);
    await expect(w.rps.start(id)).to.be.revertedWith("cannot start");
    const s = salt();
    await w.rps.connect(a).commit(id, await w.rps.hashMove(id, 1, a.address, ROCK, s));
    await expect(w.rps.connect(a).reveal(id, ROCK, s)).to.be.revertedWith("others still committing");
    await expect(w.rps.resolve(id)).to.be.revertedWith("still revealing");
    const { commitBy, revealBy } = await w.rps.game(id);
    await time.setNextBlockTimestamp(commitBy + 1n);
    await expect(w.rps.connect(b).commit(id, salt())).to.be.revertedWith("not commit phase");
    await time.setNextBlockTimestamp(revealBy + 1n);
    await expect(w.rps.connect(a).reveal(id, ROCK, s)).to.be.revertedWith("not reveal phase");
  });

  it("delivery: no late pickup, late code, late dispute or repeated payout", async () => {
    const o = await w.fundedOrder();
    await time.setNextBlockTimestamp((await w.delivery.order(o.id)).deadline + 1n);
    await expect(w.delivery.connect(o.rider).pickUp(o.id)).to.be.revertedWith("not funded or late");

    const p = await w.pickedUpOrder();
    const { deadline } = await w.delivery.order(p.id);
    await time.setNextBlockTimestamp(deadline + 1n);
    await expect(w.delivery.connect(p.rider).deliver(p.id, p.code)).to.be.revertedWith("late");
    await expect(w.delivery.connect(p.rider).dispute(p.id, { value: DEPOSIT })).to.be.revertedWith("window closed");
    await w.delivery.claimLate(p.id);
    await expect(w.delivery.claimLate(p.id)).to.be.revertedWith("not yet");

    const d = await w.deliveredOrder();
    await skip(601);
    await expect(w.delivery.connect(d.buyer).dispute(d.id, { value: DEPOSIT })).to.be.revertedWith("window closed");
  });

  it("jury: no late answer, late vote, late reveal, early tally or late drop", async () => {
    const { id, buyer, rider } = await w.pickedUpOrder();
    const unanswered = await w.openDispute(id, rider);
    await skip(ANSWER_WINDOW + 1);
    await expect(w.jury.connect(buyer).respond(unanswered, { value: DEPOSIT })).to.be.revertedWith("closed");

    const o = await w.pickedUpOrder();
    const caseId = await w.openAndAnswer(o.id, o.rider, o.buyer);
    await expect(w.jury.draw(caseId)).to.be.revertedWith("not ready");
    await expect(w.jury.giveUp(caseId)).to.be.revertedWith("not yet");
    const [j0, j1] = await w.seat(caseId);
    await expect(w.jury.connect(o.rider).drop(caseId)).to.be.revertedWith("too late");
    await expect(w.jury.connect(outsider).commitVote(caseId, salt())).to.be.revertedWith("not a juror");
    const s = salt();
    await w.jury.connect(j0).commitVote(caseId, await w.jury.hashVote(caseId, 0, j0.address, 1, s));
    await expect(w.jury.connect(j0).revealVote(caseId, 1, s)).to.be.revertedWith("others still voting");
    await expect(w.jury.tally(caseId)).to.be.revertedWith("still revealing");
    const { commitBy, revealBy } = await w.jury.info(caseId);
    await time.setNextBlockTimestamp(commitBy + 1n);
    await expect(w.jury.connect(j1).commitVote(caseId, salt())).to.be.revertedWith("not commit phase");
    await time.setNextBlockTimestamp(revealBy + 1n);
    await expect(w.jury.connect(j0).revealVote(caseId, 1, s)).to.be.revertedWith("not reveal phase");
  });
});

describe("Attack: a juror who is a party", () => {
  it("buyer, seller and rider are never seated on their own case", async () => {
    const o = await w.pickedUpOrder();
    for (const p of [o.buyer, o.seller, o.rider]) await w.jury.connect(p).register({ value: STAKE });
    for (const j of w.jurors.slice(3)) await w.jury.connect(j).leave(); // 3 neutral + 3 parties in the pool
    const caseId = await w.openAndAnswer(o.id, o.rider, o.buyer);
    expect(await w.seat(caseId)).to.have.members(w.jurors.slice(0, 3));
  });

  it("a seated juror cannot leave to escape slashing or sit on two juries", async () => {
    const o = await w.pickedUpOrder();
    const caseId = await w.openAndAnswer(o.id, o.rider, o.buyer);
    const seated = await w.seat(caseId);
    for (const j of seated) {
      await expect(w.jury.connect(j).leave()).to.be.revertedWith("not free");
      await expect(w.jury.connect(j).register({ value: STAKE })).to.be.revertedWith("already");
    }
    const o2 = await w.pickedUpOrder();
    const second = await w.seat(await w.openAndAnswer(o2.id, o2.rider, o2.buyer));
    expect(second.filter((j) => seated.includes(j))).to.have.length(0);
  });

  it("KNOWN GAP: a thief who secretly owns the jurors wins a false claim", async () => {
    const o = await w.pickedUpOrder(); // the rider keeps the goods and lies
    const caseId = await w.openAndAnswer(o.id, o.rider, o.buyer);
    const secretlyRiders = await w.seat(caseId); // the contract cannot tell these wallets are the rider's
    await w.vote(caseId, secretlyRiders, [1, 1, 1]);
    await w.delivery.resolve(o.id);
    await w.expectBalances([[o.buyer, 0n], [o.rider, E("2.2")]]);
  });
});

describe("Attack: draining or locking money", () => {
  it("agree: rejects splits that do not equal the pot, outsiders and closed trades", async () => {
    const id = await w.newGame([a, b]);
    await expect(w.core.connect(outsider).agree(id, [E("1"), E("1")])).to.be.revertedWith("not a party");
    for (const [shares, why] of [[[E("2"), E("1")], "must split whole pot"], [[E("1"), 0n], "must split whole pot"], [[E("2")], "length"]]) {
      await w.core.connect(a).agree(id, shares);
      await expect(w.core.connect(b).agree(id, shares)).to.be.revertedWith(why);
    }
    const huge = ethers.MaxUint256;
    await w.core.connect(a).agree(id, [huge, E("2") + 1n]); // would wrap around to 2 ETH without overflow checks
    await expect(w.core.connect(b).agree(id, [huge, E("2") + 1n])).to.be.revertedWithPanic(0x11);
    for (const p of [a, b]) await w.core.connect(p).agree(id, [E("1"), E("1")]);
    await expect(w.core.connect(a).agree(id, [E("1"), E("1")])).to.be.revertedWith("not active");
  });

  it("expire and cancel: pay once, only at the right time", async () => {
    const id = await w.newGame([a, b]);
    await expect(w.core.expire(id)).to.be.revertedWith("not expired");
    await expect(w.core.cancel(id)).to.be.revertedWith("cannot cancel");
    await skip(31 * 24 * 3600);
    await expect(w.core.cancel(id)).to.be.revertedWith("cannot cancel");
    await w.core.expire(id);
    await expect(w.core.expire(id)).to.be.revertedWith("not expired");
    await w.expectBalances([[a, E("1")], [b, E("1")]]);

    const half = await w.createGame([a, c]);
    await w.core.connect(c).fund(half, { value: E("1") });
    await skip(24 * 3600 + 1);
    await w.core.cancel(half);
    await expect(w.core.cancel(half)).to.be.revertedWith("cannot cancel");
    await expect(w.core.expire(half)).to.be.revertedWith("not expired");
    await w.expectBalances([[a, E("1")], [c, E("1")]]);
  });

  it("a hostile rulebook cannot take more than the pot or touch another trade", async () => {
    const victim = await w.newGame([b, c]);
    const now = await time.latest();
    const args = [[a.address, outsider.address], [1n, 1n], now + 100, now + 200];
    const id = await eventId(w.core.connect(outsider).open(...args), w.core, "Opened"); // outsider is the rulebook
    await w.core.connect(a).fund(id, { value: 1n });
    await expect(w.core.connect(outsider).settle(id, [1n, 1n])).to.be.revertedWith("not active");
    await w.core.connect(outsider).fund(id, { value: 1n });
    await expect(w.core.connect(outsider).settle(id, [0n, E("1")])).to.be.revertedWith("must split whole pot");
    await expect(w.core.connect(outsider).settle(victim, [E("1"), E("1")])).to.be.revertedWith("not module");
    await w.core.connect(outsider).settle(id, [1n, 1n]);
    await expect(w.core.connect(outsider).settle(id, [1n, 1n])).to.be.revertedWith("not active");
  });

  it("settling by agreement during a dispute does not pay twice or trap the jury deposits", async () => {
    const o = await w.pickedUpOrder();
    const caseId = await w.openAndAnswer(o.id, o.rider, o.buyer);
    for (const p of [o.buyer, o.seller, o.rider]) await w.core.connect(p).agree(o.id, [E("2.2"), E("1"), E("2")]);
    await w.vote(caseId, await w.seat(caseId), [1, 1, 1]);
    await w.delivery.resolve(o.id);
    await w.expectBalances([[o.buyer, E("2.2")], [o.seller, E("1")], [o.rider, E("2")]]);
    expect(await w.jury.balances(o.rider.address)).to.equal(DEPOSIT);
  });

  it("jurors who register late can still rescue a case after a reseed", async () => {
    const o = await w.pickedUpOrder();
    const caseId = await w.openAndAnswer(o.id, o.rider, o.buyer);
    for (const j of w.jurors) await w.jury.connect(j).leave();
    await mine(6);
    for (const j of w.jurors.slice(0, 3)) await w.jury.connect(j).register({ value: STAKE });
    await expect(w.jury.draw(caseId)).to.be.revertedWith("not enough jurors");
    await mine(256);
    await w.jury.draw(caseId); // seed too old: picks a new one
    expect(await w.seat(caseId)).to.have.length(3);
  });

  it("KNOWN GAP: a seller can fill the jury with fake cases so the buyer cannot dispute", async () => {
    const o = await w.deliveredOrder(); // the seller sent a brick
    const [x, y] = [w.signers[17], w.signers[18]]; // two wallets the seller owns
    const before = await held(w.jury);
    const fakes = [];
    for (let i = 0; i < 2; i++) {
      const caseId = await eventId(
        w.jury.connect(x).open(x.address, y.address, ethers.ZeroAddress, { value: DEPOSIT }), w.jury, "Opened");
      await w.jury.connect(y).respond(caseId, { value: DEPOSIT });
      fakes.push(caseId);
    }
    for (const f of fakes) await w.seat(f);
    expect((await held(w.jury)) - before).to.equal(4n * DEPOSIT);
    await expect(w.delivery.connect(o.buyer).dispute(o.id, { value: DEPOSIT })).to.be.revertedWith("not enough jurors");
    await skip(601);
    await w.delivery.finalize(o.id);
    await w.expectBalances([[o.buyer, 0n], [o.seller, E("3")]]);
  });

  it("KNOWN GAP: a loser can accept an old draw offer after seeing the moves", async () => {
    const id = await w.newGame([a, b]);
    const even = [E("1"), E("1")];
    await w.core.connect(a).agree(id, even); // offered before playing, never accepted
    const [sa, sb] = [salt(), salt()];
    await w.rps.connect(a).commit(id, await w.rps.hashMove(id, 1, a.address, ROCK, sa));
    await w.rps.connect(b).commit(id, await w.rps.hashMove(id, 1, b.address, SCISSORS, sb));
    await w.rps.connect(a).reveal(id, ROCK, sa);
    await w.core.connect(b).agree(id, even); // b sees the loss coming and takes the old offer
    await w.expectBalances([[a, E("1")], [b, E("1")]]);
  });

  it("an offer can be replaced, which withdraws it", async () => {
    const id = await w.newGame([a, b]);
    await w.core.connect(a).agree(id, [E("1"), E("1")]);
    await w.core.connect(a).agree(id, [E("2"), 0n]);
    await w.core.connect(b).agree(id, [E("1"), E("1")]);
    expect(await w.core.isActive(id)).to.equal(true);
  });
});

describe("Attack: friends ganging up in a 3-player game", () => {
  it("KNOWN GAP: one friend hides a move so the other wins instead of replaying", async () => {
    const [friend1, friend2, honest] = [a, b, c];
    const play = async (picks) => {
      const snap = await networkHelpers.takeSnapshot();
      const id = await w.newGame([friend1, friend2, honest]);
      await w.playRound(id, [friend1, friend2, honest], picks);
      const done = (await w.rps.game(id)).done;
      const pots = await Promise.all([friend1, friend2, honest].map((p) => w.bal(p)));
      await snap.restore();
      return { done, pots };
    };
    // All three moves shown: a replay, the honest player is still in.
    expect((await play([SCISSORS, ROCK, PAPER])).done).to.equal(false);
    // Same moves, but friend2 sees paper and stays silent: friend1 takes all 3 ETH.
    expect((await play([SCISSORS, null, PAPER])).pots).to.deep.equal([E("3"), 0n, 0n]);
  });
});
