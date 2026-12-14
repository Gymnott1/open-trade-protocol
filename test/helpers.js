import { expect } from "chai";
import { network } from "hardhat";
import { newSecret } from "../lib/secrets.js";

export const { ethers, networkHelpers } = await network.create();
export const E = ethers.parseEther;
export const [ROCK, PAPER, SCISSORS] = [1, 2, 3];
export const STAKE = E("0.1");
export const DEPOSIT = E("0.3");
export const JURY_WINDOW = 3600;
export const ANSWER_WINDOW = 24 * 3600;
export const RIDER_WAIT = 300;
export const DAY = 24 * 3600;
export const MAX_WAIT = 7 * DAY; // longest a case may wait for jurors
export const salt = newSecret;
export const skip = (seconds) => networkHelpers.time.increase(seconds);
export const mine = (blocks) => networkHelpers.mine(blocks);

/** Read the `id` argument of a named event from a transaction. */
export async function eventId(txPromise, contract, name) {
  const receipt = await (await txPromise).wait();
  for (const log of receipt.logs) {
    const parsed = contract.interface.parseLog(log);
    if (parsed?.name === name) return parsed.args.id;
  }
  throw new Error(`event ${name} not found`);
}

/** Fresh contracts plus seven registered jurors. Use through `loadFixture`. */
export const deployAll = () => deployWith({});

export async function deployWith({ juryWindow = JURY_WINDOW, answerWindow = ANSWER_WINDOW, stake = STAKE, deposit = DEPOSIT, jurorCount = 7 }) {
  const signers = await ethers.getSigners();
  const core = await ethers.deployContract("TradeCore");
  const rps = await ethers.deployContract("RockPaperScissors", [core.target]);
  const board = await ethers.deployContract("OpenRps", [core.target]);
  const jury = await ethers.deployContract("Jury", [stake, deposit, juryWindow, answerWindow]);
  const delivery = await ethers.deployContract("Delivery", [core.target, jury.target, RIDER_WAIT]);
  const jurors = signers.slice(10, 17);
  while (jurors.length < jurorCount) { // Hardhat has only 20 accounts
    const wallet = ethers.Wallet.createRandom().connect(ethers.provider);
    await signers[0].sendTransaction({ to: wallet.address, value: E("1") });
    jurors.push(wallet);
    signers.push(wallet);
  }
  for (const j of jurors) await jury.connect(j).register({ value: stake });
  return new World({ signers, core, rps, board, jury, delivery, jurors, deposit });
}

export class World {
  constructor(parts) {
    Object.assign(this, parts);
  }

  bal(who) {
    return this.core.balances(who.address);
  }

  async expectBalances(pairs) {
    for (const [who, amount] of pairs) expect(await this.bal(who)).to.equal(amount);
  }

  /** Arguments for an `agree` call that is valid now. */
  async offerArgs(id, shares, seconds = 600) {
    return [id, shares, (await networkHelpers.time.latest()) + seconds, await this.core.offerEpoch(id)];
  }

  async offer(who, id, shares, seconds) {
    return this.core.connect(who).agree(...(await this.offerArgs(id, shares, seconds)));
  }

  async createGame(players, maxRounds = 3) {
    return eventId(this.rps.create(players.map((p) => p.address), E("1"), 60, maxRounds), this.rps, "Created");
  }

  async newGame(players, maxRounds = 3) {
    const id = await this.createGame(players, maxRounds);
    for (const p of players) await this.core.connect(p).fund(id, { value: E("1") });
    await this.rps.start(id);
    return id;
  }

  /** A null pick means that player stays silent. */
  async playRound(id, players, picks) {
    const { rps } = this;
    const { round } = await rps.game(id);
    const salts = players.map(salt);
    const anySilent = picks.some((x) => !x);
    for (const [i, p] of players.entries())
      if (picks[i]) await rps.connect(p).commit(id, await rps.hashMove(id, round, p.address, picks[i], salts[i]));
    if (anySilent) await skip(61);
    for (const [i, p] of players.entries()) if (picks[i]) await rps.connect(p).reveal(id, picks[i], salts[i]);
    if (anySilent) await skip(61);
    await rps.resolve(id);
  }

  /** Price 2, fee 0.2, seller bond 1, rider bond 2 by default. Not funded yet. */
  async newOrder({ price = E("2"), riderBond = price, window = 600, code = newSecret() } = {}) {
    const { delivery, signers } = this;
    const [, buyer, seller, rider] = signers;
    const id = await eventId(
      delivery.connect(buyer).create(
        seller.address, rider.address, price, E("0.2"), E("1"), riderBond, await delivery.hashCode(code), window),
      delivery, "Ordered");
    return { id, code, buyer, seller, rider, riderBond, price };
  }

  async fundedOrder(options) {
    const o = await this.newOrder(options);
    await this.core.connect(o.buyer).fund(o.id, { value: o.price + E("0.2") });
    await this.core.connect(o.seller).fund(o.id, { value: E("1") });
    await this.core.connect(o.rider).fund(o.id, { value: o.riderBond });
    await this.delivery.connect(o.seller).handOver(o.id);
    return o;
  }

  async pickedUpOrder(options) {
    const o = await this.fundedOrder(options);
    await this.delivery.connect(o.rider).pickUp(o.id);
    return o;
  }

  async deliveredOrder(options) {
    const o = await this.pickedUpOrder(options);
    await this.delivery.connect(o.rider).deliver(o.id, o.code);
    return o;
  }

  /** A rider's dispute first waits out the minimum time after pickup. */
  async openDispute(id, claimant) {
    if ((await this.delivery.order(id)).rider === claimant.address) await skip(RIDER_WAIT);
    await this.delivery.connect(claimant).dispute(id, { value: await this.disputeDeposit(id) });
    return (await this.delivery.order(id)).caseId;
  }

  disputeDeposit(id) {
    return this.delivery.disputeDeposit(id);
  }

  async answer(caseId, respondent) {
    const { deposit } = await this.jury.info(caseId);
    return this.jury.connect(respondent).respond(caseId, { value: deposit });
  }

  /** Every free juror leaves, so no jury can be seated and the case becomes void. */
  async voidCase(caseId) {
    for (const j of this.jurors) await this.jury.connect(j).leave();
    await skip(MAX_WAIT + 1);
    await this.jury.giveUp(caseId);
    expect((await this.jury.info(caseId)).ruling).to.equal(0n);
  }

  async openAndAnswer(id, claimant, respondent) {
    const caseId = await this.openDispute(id, claimant);
    await this.answer(caseId, respondent);
    return caseId;
  }

  /** One push of the line by anyone: calls the next case, or draws the jury of the case already called. */
  async push(who = this.signers[0]) {
    return this.jury.connect(who).draw();
  }

  /** Jurors who lost their place in a failed or split jury pay a new stake and come back. */
  async refill(stake = STAKE) {
    for (const j of this.jurors) if (!(await this.jury.registered(j.address))) await this.jury.connect(j).register({ value: stake });
  }

  async seatedOn(caseId) {
    return (await this.jury.info(caseId)).jurors.map((a) => this.signers.find((s) => s.address === a));
  }

  /** Push the line until this case has a jury. Cases ahead of it are seated first. */
  async seat(caseId) {
    for (let i = 0; i < 12; i++) {
      await mine(6);
      await this.push();
      if ((await this.jury.info(caseId)).status === 3n) return this.seatedOn(caseId);
    }
    throw new Error(`case ${caseId} never got a jury`);
  }

  /** Ballot: 1 proven, 2 not proven, null silent. */
  async vote(caseId, jurors, ballot) {
    const { jury } = this;
    const { attempt } = await jury.info(caseId);
    const salts = jurors.map(salt);
    const anySilent = ballot.some((x) => !x);
    for (const [i, j] of jurors.entries())
      if (ballot[i])
        await jury.connect(j).commitVote(caseId, await jury.hashVote(caseId, attempt, j.address, ballot[i], salts[i]));
    if (anySilent) await skip(JURY_WINDOW + 1);
    for (const [i, j] of jurors.entries()) if (ballot[i]) await jury.connect(j).revealVote(caseId, ballot[i], salts[i]);
    if (anySilent) await skip(JURY_WINDOW + 1);
    await jury.tally(caseId);
  }
}
