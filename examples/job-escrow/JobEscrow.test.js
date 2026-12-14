// Run: npm run test:examples
import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();
const coder = ethers.AbiCoder.defaultAbiCoder();
const [PRICE, BOND, HOUR, DAY] = [ethers.parseEther("1"), ethers.parseEther("0.2"), 3600, 24 * 3600];
const [TERMS, WORK] = ["Draw a logo, 512 by 512, in two colours", "logo.svg"].map(ethers.id); // only hashes go on the chain
const DONE = 4n;
let core, jobs, client, worker, stranger;

const deploy = async () => {
  const core = await ethers.deployContract("TradeCore");
  return { core, jobs: await ethers.deployContract("JobEscrow", [core.target]), signers: await ethers.getSigners() };
};
const skip = (seconds) => networkHelpers.time.increase(seconds);
const post = async ({ price = PRICE, bond = BOND, terms = TERMS, workTime = DAY, reviewTime = DAY } = {}) => {
  const id = await core.nextId();
  await core.connect(client).post(jobs.target, bond, coder.encode(["bytes32", "uint32", "uint32"], [terms, workTime, reviewTime]), { value: price });
  return id;
};
const take = (id, terms = TERMS) => core.connect(worker).take(id, jobs.target, coder.encode(["bytes32"], [terms]), { value: BOND });
const taken = async () => { const id = await post(); await take(id); return id; };
const delivered = async () => { const id = await taken(); await jobs.connect(worker).deliver(id, WORK); return id; };
const owed = async () => [await core.balances(client.address), await core.balances(worker.address)];

describe("Example rulebook: job escrow", () => {
  beforeEach(async () => {
    let signers;
    ({ core, jobs, signers } = await networkHelpers.loadFixture(deploy));
    [, client, worker, stranger] = signers;
  });

  describe("who gets what", () => {
    it("approved: the worker gets the price and the bond, and can withdraw", async () => {
      const id = await delivered();
      await jobs.connect(client).approve(id);
      expect(await owed()).to.deep.equal([0n, PRICE + BOND]);
      await expect(core.connect(worker).withdraw()).to.changeEtherBalance(ethers, worker, PRICE + BOND);
    });

    it("the client stays silent: anyone can pay the worker after the review time", async () => {
      const id = await delivered();
      await expect(jobs.connect(stranger).finish(id)).to.be.revertedWith("not yet");
      await skip(DAY + 1);
      await jobs.connect(stranger).finish(id);
      expect(await owed()).to.deep.equal([0n, PRICE + BOND]);
    });

    it("nothing handed in: the client gets the price and the bond", async () => {
      const id = await taken();
      await skip(DAY + 1);
      await expect(jobs.connect(worker).deliver(id, WORK)).to.be.revertedWith("too late");
      await jobs.connect(stranger).finish(id);
      expect(await owed()).to.deep.equal([PRICE + BOND, 0n]);
    });

    it("nobody takes the job: the client gets the price back", async () => {
      const id = await post();
      await core.connect(client).cancel(id);
      expect(await owed()).to.deep.equal([PRICE, 0n]);
    });

    it("rejected: half the price each, and the bond goes back", async () => {
      const id = await delivered();
      await jobs.connect(client).reject(id);
      expect(await owed()).to.deep.equal([PRICE / 2n, PRICE / 2n + BOND]);
    });

    it("both agree on another split: no rule of this contract is needed", async () => {
      const id = await delivered();
      const args = [id, [PRICE / 4n, (PRICE * 3n) / 4n + BOND], (await networkHelpers.time.latest()) + HOUR, await core.offerEpoch(id)];
      await core.connect(client).agree(...args);
      await core.connect(worker).agree(...args);
      expect(await owed()).to.deep.equal([PRICE / 4n, (PRICE * 3n) / 4n + BOND]);
      await expect(jobs.connect(client).reject(id)).to.be.revertedWith("not active"); // the pot can't be divided twice
    });
  });

  describe("attacks that fail", () => {
    it("only TradeCore may say that someone paid", async () => {
      await expect(jobs.connect(stranger).onPost(9, stranger.address, PRICE, BOND, coder.encode(["bytes32", "uint32", "uint32"], [TERMS, DAY, DAY]))).to.be.revertedWith("only core");
      await expect(jobs.connect(stranger).onTake(9, stranger.address, coder.encode(["bytes32"], [TERMS]))).to.be.revertedWith("only core");
    });

    it("the worker names the job they read: other terms under that number are refused, and the bond stays theirs", async () => {
      const id = await post({ terms: ethers.id("Build a whole website") });
      await expect(take(id)).to.be.revertedWith("other terms");
      expect((await core.info(id)).pot).to.equal(PRICE);
    });

    it("nobody acts for someone else, out of turn, or twice", async () => {
      const id = await taken();
      await expect(jobs.connect(client).reject(id)).to.be.revertedWith("not your turn"); // not before there is work to look at
      await expect(jobs.connect(stranger).deliver(id, WORK)).to.be.revertedWith("not your turn");
      await jobs.connect(worker).deliver(id, WORK);
      for (const who of [worker, stranger]) await expect(jobs.connect(who).approve(id)).to.be.revertedWith("not your turn");
      await jobs.connect(client).approve(id);
      await expect(jobs.connect(client).approve(id)).to.be.revertedWith("not your turn");
      await expect(jobs.connect(stranger).finish(id)).to.be.revertedWith("nothing to finish");
    });

    it("the client can't reject after the review time, to take half from a worker who was already owed everything", async () => {
      const id = await delivered();
      await skip(DAY + 1);
      await expect(jobs.connect(client).reject(id)).to.be.revertedWith("too late");
    });

    it("an offer to split made before the work was handed in no longer counts afterwards", async () => {
      const id = await taken();
      const refund = [PRICE, BOND], until = (await networkHelpers.time.latest()) + DAY, epoch = await core.offerEpoch(id);
      await core.connect(worker).agree(id, refund, until, epoch);
      await jobs.connect(worker).deliver(id, WORK);
      await expect(core.connect(client).agree(id, refund, until, epoch)).to.be.revertedWith("trade moved on");
    });

    it("the safety exit opens only after every deadline", async () => {
      const id = await post({ workTime: 30 * DAY, reviewTime: 14 * DAY });
      await skip(7 * DAY - 60);
      await take(id); // as late as possible
      await skip(30 * DAY - 60);
      await jobs.connect(worker).deliver(id, WORK);
      await skip(14 * DAY + 1);
      await expect(core.connect(client).expire(id)).to.be.revertedWith("not expired");
      await jobs.connect(stranger).finish(id);
      expect(await owed()).to.deep.equal([0n, PRICE + BOND]);
    });

    it("bad terms are refused when posting", async () => {
      for (const [change, why] of [[{ terms: ethers.ZeroHash }, "no terms"], [{ price: 1n, bond: 1n }, "price too small"], [{ bond: PRICE / 20n }, "bond 10% to 100%"],
        [{ workTime: 60 }, "work time"], [{ reviewTime: HOUR }, "review time"]]) await expect(post(change)).to.be.revertedWith(why);
    });
  });

  describe("what cheating costs", () => {
    it("KNOWN GAP: a client who rejects good work keeps the hash's file and gets half the price back, for a fee", async () => {
      const id = await delivered();
      await jobs.connect(client).reject(id);
      expect((await owed())[0]).to.equal(PRICE / 2n);
    });

    it("KNOWN GAP: a worker who hands in rubbish gets half the price if the client looks, and all of it if not", async () => {
      const seen = await taken();
      await jobs.connect(worker).deliver(seen, ethers.id("rubbish"));
      await jobs.connect(client).reject(seen);
      expect((await owed())[1]).to.equal(PRICE / 2n + BOND);
      const missed = await taken();
      await jobs.connect(worker).deliver(missed, ethers.id("rubbish"));
      await skip(DAY + 1);
      await jobs.connect(worker).finish(missed);
      expect((await owed())[1]).to.equal(PRICE / 2n + BOND + PRICE + BOND);
    });

    it("taking a job only to block it costs the whole bond", async () => {
      const id = await taken();
      await skip(DAY + 1);
      await jobs.connect(client).finish(id);
      expect((await owed())[0] - PRICE).to.equal(BOND);
    });
  });

  it("whatever happens, the two players get exactly what they paid in", async () => {
    for (const end of ["approve", "reject", "silent", "late"]) {
      const before = (await owed()).reduce((a, b) => a + b);
      const price = PRICE + 1n, id = await post({ price }); // an odd amount
      await take(id);
      if (end !== "late") await jobs.connect(worker).deliver(id, WORK);
      if (end === "approve" || end === "reject") await jobs.connect(client)[end](id);
      else { await skip(DAY + 1); await jobs.connect(stranger).finish(id); }
      expect((await owed()).reduce((a, b) => a + b) - before).to.equal(price + BOND);
      expect((await jobs.job(id)).stage).to.equal(DONE);
    }
  });
});
