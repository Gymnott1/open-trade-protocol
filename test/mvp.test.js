// Port of the 14 draft tests in the MVP.md appendix. Every test starts from a fresh deployment.
import { expect } from "chai";
import {
  ANSWER_WINDOW, DEPOSIT, E, PAPER, ROCK, SCISSORS, STAKE, deployAll, ethers, networkHelpers, salt, skip,
} from "./helpers.js";

let w, a, b, c, d;
beforeEach(async () => {
  w = await networkHelpers.loadFixture(deployAll);
  [, a, b, c, d] = w.signers;
});

describe("Rock paper scissors", () => {
  it("winner takes the pot and can withdraw once", async () => {
    const id = await w.newGame([a, b]);
    await w.playRound(id, [a, b], [ROCK, SCISSORS]);
    await w.expectBalances([[a, E("2")], [b, 0n]]);
    await expect(w.core.connect(a).withdraw()).to.changeEtherBalances(ethers, [a, w.core], [E("2"), -E("2")]);
    await expect(w.core.connect(a).withdraw()).to.be.revertedWith("nothing");
  });

  it("draw replays, then winner", async () => {
    const id = await w.newGame([a, b]);
    await w.playRound(id, [a, b], [ROCK, ROCK]);
    expect((await w.rps.game(id)).round).to.equal(2n);
    await w.playRound(id, [a, b], [PAPER, ROCK]);
    await w.expectBalances([[a, E("2")]]);
  });

  it("four players, knockout over rounds", async () => {
    const id = await w.newGame([a, b, c, d]);
    await w.playRound(id, [a, b, c, d], [ROCK, ROCK, SCISSORS, SCISSORS]);
    await w.playRound(id, [a, b], [PAPER, ROCK]);
    await w.expectBalances([[a, E("4")]]);
  });

  it("max rounds reached, survivors split", async () => {
    const id = await w.newGame([a, b], 1);
    await w.playRound(id, [a, b], [ROCK, ROCK]);
    await w.expectBalances([[a, E("1")], [b, E("1")]]);
  });

  it("quitting does not save a loser", async () => {
    const id = await w.newGame([a, b]);
    await w.playRound(id, [a, b], [ROCK, null]);
    await w.expectBalances([[a, E("2")], [b, 0n]]);
  });

  it("copied commit and changed move are rejected", async () => {
    const id = await w.newGame([a, b]);
    const s = salt();
    const h = await w.rps.hashMove(id, 1, a.address, ROCK, s);
    await w.rps.connect(a).commit(id, h);
    await w.rps.connect(b).commit(id, h);
    await expect(w.rps.connect(b).reveal(id, ROCK, s)).to.be.revertedWith("hash mismatch");
    await expect(w.rps.connect(a).reveal(id, PAPER, s)).to.be.revertedWith("hash mismatch");
    await expect(w.rps.connect(w.signers[5]).commit(id, h)).to.be.revertedWith("not in game");
  });
});

describe("Core", () => {
  it("unfunded trade refunds; outsiders cannot settle", async () => {
    const id = await w.createGame([a, b], 1);
    await w.core.connect(a).fund(id, { value: E("1") });
    await expect(w.core.cancel(id)).to.be.revertedWith("cannot cancel");
    await skip(86401);
    await w.core.cancel(id);
    await w.expectBalances([[a, E("1")], [b, 0n]]);
    const id2 = await w.newGame([a, b]);
    await expect(w.core.settle(id2, [E("2"), 0n])).to.be.revertedWith("not module");
  });

  it("refund needs everyone to agree", async () => {
    const id = await w.newGame([a, b]);
    await w.core.connect(a).agree(id, [E("1"), E("1")]);
    await w.expectBalances([[a, 0n]]);
    await w.core.connect(b).agree(id, [E("1"), E("1")]);
    await w.expectBalances([[a, E("1")], [b, E("1")]]);
  });
});

describe("Delivery", () => {
  it("code releases payment after the objection window", async () => {
    const { id, code, buyer, seller, rider } = await w.pickedUpOrder();
    await expect(w.delivery.connect(rider).deliver(id, salt())).to.be.revertedWith("wrong code");
    await w.delivery.connect(rider).deliver(id, code);
    await expect(w.delivery.finalize(id)).to.be.revertedWith("not yet");
    await skip(601);
    await w.delivery.finalize(id);
    await w.expectBalances([[buyer, 0n], [seller, E("3")], [rider, E("2.2")]]);
  });

  it("rider vanishes, buyer and seller are covered", async () => {
    const { id, buyer, seller, rider } = await w.pickedUpOrder();
    await skip(601);
    await w.delivery.claimLate(id);
    await w.expectBalances([[buyer, E("2.2")], [seller, E("3")], [rider, 0n]]);
  });
});

describe("Disputes", () => {
  it("wrong goods proven; the juror in the minority loses half", async () => {
    const { id, code, buyer, seller, rider } = await w.pickedUpOrder();
    await w.delivery.connect(rider).deliver(id, code);
    const caseId = await w.openAndAnswer(id, buyer, seller);
    const j = await w.seat(caseId);
    await w.vote(caseId, j, [1, 1, 2]);
    await w.delivery.resolve(id);
    await w.expectBalances([[buyer, E("3")], [seller, 0n], [rider, E("2.2")]]);
    expect(await w.jury.balances(buyer.address)).to.equal(DEPOSIT);
    expect(await w.jury.balances(j[0].address)).to.equal(E("0.175"));
    expect(await w.jury.balances(j[2].address)).to.equal(E("0.05"));
  });

  it("silent jury is slashed and replaced", async () => {
    const { id, buyer, seller, rider } = await w.pickedUpOrder();
    const caseId = await w.openAndAnswer(id, rider, buyer);
    const first = await w.seat(caseId);
    await w.vote(caseId, first, [null, null, null]);
    for (const x of first) expect(await w.jury.registered(x.address)).to.equal(false);
    expect((await w.jury.info(caseId)).attempt).to.equal(1n);
    for (const x of first) await w.jury.connect(x).register({ value: STAKE });
    await w.vote(caseId, await w.seat(caseId), [2, 2, 2]);
    await w.delivery.resolve(id);
    await w.expectBalances([[buyer, E("2.2")], [seller, E("3")], [rider, 0n]]);
  });

  it("no answer means the claim stands", async () => {
    const { id, rider, seller } = await w.pickedUpOrder();
    const caseId = await w.openDispute(id, rider);
    await skip(ANSWER_WINDOW + 1);
    await w.jury.defaultRuling(caseId);
    await w.delivery.resolve(id);
    await w.expectBalances([[rider, E("2.2")], [seller, E("3")]]);
  });
});

describe("Accounting", () => {
  it("contracts hold exactly what they owe after a game and a slashed, re-drawn dispute", async () => {
    const game = await w.newGame([a, b, c], 1);
    await w.playRound(game, [a, b, c], [ROCK, PAPER, SCISSORS]);
    await w.expectBalances([[a, E("1")], [b, E("1")], [c, E("1")]]);

    const { id, buyer, rider } = await w.pickedUpOrder();
    const caseId = await w.openAndAnswer(id, rider, buyer);
    await w.vote(caseId, await w.seat(caseId), [1, 2, null]); // no majority, one slashed
    await w.vote(caseId, await w.seat(caseId), [2, 2, 1]);
    await w.delivery.resolve(id);

    for (const x of w.jurors) if (await w.jury.registered(x.address)) await w.jury.connect(x).leave();
    for (const contract of [w.core, w.jury]) {
      let owed = 0n;
      for (const s of w.signers) owed += await contract.balances(s.address);
      expect(owed).to.be.greaterThan(0n);
      expect(await ethers.provider.getBalance(contract.target)).to.equal(owed);
    }
  });
});
