// The open board: post a hidden move, someone claims the seat, then moves, then the move is revealed.
import { expect } from "chai";
import { DAY, E, PAPER, ROCK, SCISSORS, deployAll, ethers, eventId, networkHelpers, salt, skip } from "./helpers.js";

const S = E("0.001");
const D = S / 10n;
const HOUR = 3600;
const MOVE_TIME = 1800;
const MOVES = [ROCK, PAPER, SCISSORS];
const coder = ethers.AbiCoder.defaultAbiCoder();
const NONE = ethers.ZeroHash;
let w, core, board, poster, taker, second, stranger;

const load = async () => {
  w = await networkHelpers.loadFixture(deployAll);
  ({ core, board } = w);
  [poster, taker, second, stranger] = w.signers.slice(1, 5);
};
const now = () => networkHelpers.time.latest();
const at = (t) => networkHelpers.time.setNextBlockTimestamp(t);

async function offer({ who = poster, move = ROCK, secret = salt(), window = 4 * HOUR, stake = S, paid = stake + stake / 10n, label = NONE, print, rulebook = board } = {}) {
  print ??= await board.fingerprint(who.address, window, move, secret);
  return { who, move, secret, window, stake, paid, print, rulebook, args: [rulebook.target, stake, coder.encode(["uint32", "bytes32", "bytes32"], [window, print, label]), { value: paid }] };
}
async function post(options) {
  const o = await offer(options);
  return { ...o, id: await eventId(core.connect(o.who).post(...o.args), core, "Posted") };
}
const takeArgs = (g, more = {}) => [g.id, board.target, coder.encode(["bytes32"], [g.print]), { value: g.stake, ...more }];
const claim = (g, who = taker) => core.connect(who).take(...takeArgs(g));
const play = (g, move, who = taker) => board.connect(who).play(g.id, move);
const reveal = (g, who = poster, move = g.move, secret = g.secret) => board.connect(who).reveal(g.id, move, secret);
const finish = (g, who = stranger) => board.connect(who).finish(g.id);
const cancel = (g, who = poster) => core.connect(who).cancel(g.id);
const ready = async (options) => { const g = await post(options); await claim(g); return g; };
const played = async (options, move = PAPER) => { const g = await ready(options); await play(g, move); return g; };
const due = async (g) => Number((await board.game(g.id)).due);

/** Several transactions in one block, in this order. Each is [wallet, contract, function, arguments]. Tells which worked. */
async function sameBlock(...calls) {
  await ethers.provider.send("evm_setAutomine", [false]);
  try {
    const sent = [];
    for (const [i, [who, contract, name, args]] of calls.entries()) {
      const last = args.at(-1);
      const options = last !== null && typeof last === "object" && !Array.isArray(last) ? last : {};
      sent.push(await contract.connect(who)[name](...(options === last ? args.slice(0, -1) : args),
        { ...options, gasLimit: 600_000, maxPriorityFeePerGas: E("0.000001") / BigInt(i + 1), maxFeePerGas: E("0.000002") }));
    }
    await networkHelpers.mine(1);
    const receipts = await Promise.all(sent.map((t) => ethers.provider.getTransactionReceipt(t.hash)));
    receipts.forEach((r, i) => { expect(r.blockNumber).to.equal(receipts[0].blockNumber); if (i) expect(r.index).to.be.greaterThan(receipts[i - 1].index); });
    return receipts.map((r) => r.status === 1);
  } finally {
    await ethers.provider.send("evm_setAutomine", [true]);
  }
}

describe("Open board: money", () => {
  beforeEach(load);

  const beats = (a, b) => (a - b + 3) % 3 === 1;
  for (const mine of MOVES) for (const theirs of MOVES) {
    const [title, p, t] = mine === theirs ? ["draw", S + D, S] : beats(mine, theirs) ? ["poster wins", 2n * S + D, 0n] : ["taker wins", D, 2n * S];
    it(`${mine} against ${theirs}: ${title}`, async () => {
      const g = await played({ move: mine }, theirs);
      await reveal(g);
      await w.expectBalances([[poster, p], [taker, t]]);
      for (const x of [p && poster, t && taker].filter(Boolean)) await core.connect(x).withdraw();
      expect(await ethers.provider.getBalance(core.target)).to.equal(0n);
    });
  }

  it("the taker never moves: the poster gets everything back plus the taker's stake, without revealing", async () => {
    const g = await ready();
    await skip(MOVE_TIME + 1);
    await finish(g);
    await w.expectBalances([[poster, 2n * S + D], [taker, 0n], [stranger, 0n]]);
  });

  it("the poster never reveals: the taker gets everything, also when the poster had won", async () => {
    const g = await played({ move: ROCK }, SCISSORS);
    await skip(4 * HOUR + 1);
    await finish(g);
    await w.expectBalances([[poster, 0n], [taker, 2n * S + D], [stranger, 0n]]);
  });

  it("the deposit is exactly 10% and the stake at least 0.0001", async () => {
    for (const paid of [S, S + D - 1n, S + D + 1n, 2n * S])
      await expect(post({ paid })).to.be.revertedWith("stake plus 10% deposit");
    await expect(post({ stake: E("0.0001") - 1n })).to.be.revertedWith("stake too small");
    await post({ stake: E("0.0001") });
    const odd = E("0.0001") + 9n; // not divisible by ten: the deposit is rounded down
    const g = await played({ stake: odd }, ROCK);
    await reveal(g);
    await w.expectBalances([[poster, odd + odd / 10n], [taker, odd]]);
  });

  it("the taker pays exactly the stake", async () => {
    const g = await post();
    for (const value of [0n, S - 1n, S + 1n, S + D]) await expect(core.connect(taker).take(...takeArgs(g, { value }))).to.be.revertedWith("wrong amount");
  });
});

describe("Open board: posting, cancelling and claiming", () => {
  beforeEach(load);

  it("only windows of 4 or 24 hours, closing after 4 hours or 7 days", async () => {
    for (const window of [0, 300, HOUR, 4 * HOUR - 1, 4 * HOUR + 1, 23 * HOUR, 48 * HOUR]) await expect(post({ window })).to.be.revertedWith("4 or 24 hours");
    for (const [window, open] of [[4 * HOUR, 4 * HOUR], [DAY, 7 * DAY]]) {
      const [g, late] = [await post({ window }), await post({ window })];
      const [first, closes] = [g, late].map((x) => core.info(x.id));
      expect(Number((await first).fundBy) + 1).to.be.lessThanOrEqual(Number((await closes).fundBy));
      expect(Number((await closes).fundBy)).to.equal((await now()) + open);
      await at(Number((await first).fundBy));
      await claim(g); // the last second still counts
      await at(Number((await closes).fundBy) + 1);
      await expect(claim(late)).to.be.revertedWith("not open");
    }
  });

  it("the poster can cancel until someone claims; a stranger only after it closed", async () => {
    const g = await post();
    for (const x of [taker, stranger]) await expect(cancel(g, x)).to.be.revertedWith("cannot cancel");
    await cancel(g);
    await w.expectBalances([[poster, S + D]]);
    await expect(cancel(g)).to.be.revertedWith("cannot cancel");
    await expect(claim(g)).to.be.revertedWith("not open");
    const old = await post();
    await skip(4 * HOUR + 1);
    await cancel(old, stranger);
    await w.expectBalances([[poster, 2n * (S + D)], [stranger, 0n]]);
  });

  it("a claimed challenge cannot be cancelled or claimed again, at any later time", async () => {
    const g = await ready();
    const check = async () => {
      for (const x of [poster, taker, stranger]) await expect(cancel(g, x)).to.be.revertedWith("cannot cancel");
      for (const x of [second, taker]) await expect(claim(g, x)).to.be.revertedWith("not open");
      await expect(core.connect(second).fund(g.id, { value: S })).to.be.revertedWith("not funding");
    };
    await check();
    await play(g, PAPER);
    await check();
    await skip(31 * DAY);
    await check();
  });

  it("cancel and claim in one block: the first one counts and nobody loses money", async () => {
    let g = await post();
    expect(await sameBlock([poster, core, "cancel", [g.id]], [taker, core, "take", takeArgs(g)])).to.deep.equal([true, false]);
    await w.expectBalances([[poster, S + D], [taker, 0n]]);
    g = await post();
    expect(await sameBlock([taker, core, "take", takeArgs(g)], [poster, core, "cancel", [g.id]])).to.deep.equal([true, false]);
    expect((await core.info(g.id)).parties[1]).to.equal(taker.address);
    expect(await ethers.provider.getBalance(core.target)).to.equal(S + D + 2n * S + D);
  });

  it("two people claim in one block: the first gets the seat, the second keeps the money", async () => {
    const g = await post();
    expect(await sameBlock([second, core, "take", takeArgs(g)], [taker, core, "take", takeArgs(g)])).to.deep.equal([true, false]);
    expect(await ethers.provider.getBalance(core.target)).to.equal(2n * S + D);
  });

  it("the poster cannot use the same address twice", async () => {
    await expect(claim(await post(), poster)).to.be.revertedWith("own offer");
  });

  it("one fingerprint cannot be posted twice, but a stranger who copies it cannot block the poster", async () => {
    const o = await offer();
    await core.connect(stranger).post(...o.args); // saw the poster's transaction waiting and was faster
    await core.connect(poster).post(...o.args);
    await expect(core.connect(poster).post(...o.args)).to.be.revertedWith("fingerprint used");
    await expect(post({ print: NONE })).to.be.revertedWith("fingerprint used");
  });

  it("a claim names the exact challenge: another rulebook or other terms under that number are refused", async () => {
    const [g, other] = [await post(), await post({ who: second, window: DAY })];
    const data = (p) => coder.encode(["bytes32"], [p]);
    await expect(core.connect(taker).take(other.id, board.target, data(g.print), { value: S })).to.be.revertedWith("not this challenge");
    await expect(core.connect(taker).take(g.id, w.rps.target, data(g.print), { value: S })).to.be.revertedWith("other rulebook");
  });

  it("only TradeCore can tell the rulebook that someone posted or claimed", async () => {
    const g = await post();
    const data = coder.encode(["bytes32"], [g.print]);
    await expect(board.connect(taker).onTake(g.id, taker.address, data)).to.be.revertedWith("only core");
    await expect(board.connect(taker).onPost(99, taker.address, S + D, S, g.args[2])).to.be.revertedWith("only core");
  });
});

describe("Open board: move and reveal", () => {
  beforeEach(load);

  it("the board shows how every game ended, so stats need no event search", async () => {
    const shown = async (g) => Number((await board.page(g.id + 1n, 1))[0].shown);
    for (const move of MOVES) {
      const g = await played({ move }, ROCK);
      expect(await shown(g)).to.equal(0);
      await reveal(g);
      expect(await shown(g)).to.equal(move);
    }
    const lazyTaker = await ready();
    const lazyPoster = await played();
    const cancelled = await post();
    await cancel(cancelled);
    await skip(4 * HOUR + 1);
    for (const g of [lazyTaker, lazyPoster]) { await finish(g); expect(await shown(g)).to.equal(4); }
    expect(await shown(cancelled)).to.equal(0);
    const agreed = await ready();
    await w.offer(taker, agreed.id, [S + D, S]);
    await w.offer(poster, agreed.id, [S + D, S]);
    expect(await core.isActive(agreed.id)).to.equal(false);
    expect(await shown(agreed)).to.equal(0); // the two agreed on something, nobody won
  });

  it("the move must come within 30 minutes; no moment belongs to both sides or to neither", async () => {
    let g = await ready();
    expect(await due(g)).to.equal((await now()) + MOVE_TIME);
    await at(await due(g));
    await expect(finish(g)).to.be.revertedWith("not yet");
    g = await ready();
    await at(await due(g));
    await play(g, PAPER);
    g = await ready();
    await at((await due(g)) + 1);
    await expect(play(g, PAPER)).to.be.revertedWith("too late to move");
    await finish(g);
  });

  it("the reveal window starts when the move arrives, not at the claim", async () => {
    for (const window of [4 * HOUR, DAY]) {
      let g = await ready({ window });
      await skip(200);
      await play(g, PAPER);
      expect(await due(g)).to.equal((await now()) + window);
      await at(await due(g));
      await reveal(g); // the last second still counts
      g = await played({ window });
      await at(await due(g));
      await expect(finish(g)).to.be.revertedWith("not yet");
      await at((await due(g)) + 1);
      await expect(reveal(g)).to.be.revertedWith("too late to reveal");
      await finish(g);
    }
  });

  it("only the taker moves, once, with a real move", async () => {
    const g = await post();
    await expect(play(g, PAPER)).to.be.revertedWith("not your move");
    await claim(g);
    for (const x of [poster, stranger]) await expect(play(g, PAPER, x)).to.be.revertedWith("not your move");
    for (const bad of [0, 4, 255]) await expect(play(g, bad)).to.be.revertedWith("bad move");
    await play(g, PAPER);
    await expect(play(g, ROCK)).to.be.revertedWith("not your move");
  });

  it("nothing can be revealed before the taker's move", async () => {
    const g = await post();
    await expect(reveal(g)).to.be.revertedWith("nothing to reveal");
    await claim(g);
    for (const x of [poster, taker, stranger]) await expect(reveal(g, x)).to.be.revertedWith("nothing to reveal");
  });

  it("only the true move and secret fit, whoever sends them", async () => {
    const g = await played({ move: ROCK }, PAPER);
    await expect(reveal(g, poster, SCISSORS)).to.be.revertedWith("does not fit");
    await expect(reveal(g, poster, ROCK, salt())).to.be.revertedWith("does not fit");
    await reveal(g, stranger);
    await w.expectBalances([[poster, D], [taker, 2n * S], [stranger, 0n]]); // the helper gets nothing
    await expect(reveal(g)).to.be.revertedWith("nothing to reveal");
    await expect(finish(g)).to.be.revertedWith("not yet");
  });

  it("a hidden move that is not a move can never be revealed, so the poster loses", async () => {
    const g = await played({ move: 4 }, PAPER);
    await expect(reveal(g)).to.be.revertedWith("bad move");
    await skip(4 * HOUR + 1);
    await finish(g);
    await w.expectBalances([[poster, 0n], [taker, 2n * S + D]]);
  });

  it("a copied fingerprint is useless: the copier cannot reveal even with the poster's secret", async () => {
    const o = await offer();
    const copy = { ...o, who: stranger, id: await eventId(core.connect(stranger).post(...o.args), core, "Posted") };
    await claim(copy);
    await play(copy, SCISSORS);
    await expect(reveal(copy, stranger)).to.be.revertedWith("does not fit");
  });

  it("someone copies a waiting reveal and is faster: same result, the poster loses only the fee", async () => {
    const g = await played({ move: SCISSORS }, PAPER);
    const args = [g.id, g.move, g.secret];
    expect(await sameBlock([stranger, board, "reveal", args], [poster, board, "reveal", args])).to.deep.equal([true, false]);
    await w.expectBalances([[poster, 2n * S + D], [taker, 0n], [stranger, 0n]]);
  });

  it("the 30 day exit comes long after every deadline, and finishing still works until then", async () => {
    const g = await played();
    await expect(core.expire(g.id)).to.be.revertedWith("not expired");
    await skip(4 * HOUR + 1);
    await expect(core.expire(g.id)).to.be.revertedWith("not expired");
    await skip(29 * DAY);
    await expect(core.expire(g.id)).to.be.revertedWith("not expired");
    await finish(g);
    const left = await played();
    await skip(31 * DAY);
    await core.expire(left.id);
    await w.expectBalances([[poster, S + D], [taker, 2n * S + D + S]]);
    await expect(finish(left)).to.be.revertedWith("not active");
  });

  it("stats and lists can be read without a server: newest first, in pages", async () => {
    const games = [];
    for (let i = 0; i < 5; i++) games.push(await post({ window: i % 2 ? DAY : 4 * HOUR }));
    const old = await w.createGame([poster, taker]); // another kind of trade in between
    games.push(await ready());
    const all = await board.page(0, 100);
    expect(all.map((x) => x.id)).to.deep.equal(games.map((g) => g.id).reverse());
    expect(all.map((x) => x.id)).to.not.include(old);
    expect((await board.page(games[3].id, 2)).map((x) => x.id)).to.deep.equal([games[2].id, games[1].id]);
    expect(await board.page(1, 10)).to.deep.equal([]);
    const [newest] = all;
    expect([newest.poster, newest.taker, newest.stake, newest.window, newest.fingerprint]).to.deep.equal([poster.address, taker.address, S, BigInt(4 * HOUR), games[5].print]);
  });
});

describe("Open board: dodging", () => {
  beforeEach(load);

  /**
   * The strongest dodger: sees every waiting transaction, always gets in first, and has a second wallet.
   * Plays all nine pairs of moves once and adds up what the poster's two wallets win or lose.
   */
  async function dodge(how, { oneStep }) {
    const rulebook = oneStep ? await ethers.deployContract("OneStepRps", [core.target]) : board;
    const worth = async () => (await w.bal(poster)) + (await w.bal(second));
    let total = 0n;
    for (const mine of MOVES) for (const theirs of MOVES) {
      const before = await worth();
      const g = await post({ move: mine, rulebook });
      let spent = S + D;
      const data = oneStep ? coder.encode(["uint8"], [theirs]) : coder.encode(["bytes32"], [g.print]);
      const honest = [g.id, rulebook.target, data, { value: S }];
      // What the waiting transaction tells the poster. In two steps it names the challenge and nothing else.
      const seen = oneStep ? Number(coder.decode(["uint8"], data)[0]) : null;
      const losing = seen !== null && (seen - mine + 3) % 3 === 1;
      const attack = how === "cancel" ? [poster, core, "cancel", [g.id]] : [second, core, "take", [g.id, rulebook.target, data, { value: S }]];
      const calls = [[taker, core, "take", honest]];
      if (losing) calls.unshift(attack);
      const worked = await sameBlock(...calls);
      const dodged = losing && worked[0];
      if (dodged && how === "second wallet") spent += S;
      if (dodged && how === "cancel") { total += (await worth()) - before - spent; continue; }
      if (oneStep) await rulebook.reveal(g.id, mine, S, D);
      else {
        // Now the move itself is waiting and visible, and the dodger tries everything that exists, first in line.
        const shares = [S + D, S];
        const tries = [[poster, core, "cancel", [g.id]], [second, core, "take", honest], [second, board, "play", [g.id, mine]],
          [poster, board, "finish", [g.id]], [poster, core, "expire", [g.id]], [poster, core, "settle", [g.id, shares]]];
        const result = await sameBlock(...tries, [taker, board, "play", [g.id, theirs]]);
        expect(result).to.deep.equal([...tries.map(() => false), true]);
        await reveal(g);
      }
      total += (await worth()) - before - spent;
    }
    return total;
  }

  for (const how of ["cancel", "second wallet"]) {
    it(`by ${how}: gains one third of a stake per game if the claim shows the move`, async () => {
      expect(await dodge(how, { oneStep: true })).to.equal(3n * S); // 9 games
    });
    it(`by ${how}: gains nothing with a separate claim and move`, async () => {
      expect(await dodge(how, { oneStep: false })).to.equal(0n);
    });
  }

  it("the claim is the same bytes whatever the taker will play", async () => {
    const g = await post();
    const claims = MOVES.map(() => core.interface.encodeFunctionData("take", takeArgs(g).slice(0, 3)));
    expect(new Set(claims).size).to.equal(1);
  });

  it("claim and move in one transaction, or in one block, is refused: it would show the move too early", async () => {
    const g = await post();
    const hasty = await ethers.deployContract("HastyWallet");
    const move = board.interface.encodeFunctionData("play", [g.id, PAPER]);
    await expect(hasty.connect(taker).both(core.target, board.target, g.id, coder.encode(["bytes32"], [g.print]), move, { value: S })).to.be.revertedWith("claim first");
    await cancel(g); // the whole transaction failed, so the seat is still free
    const h = await post();
    expect(await sameBlock([taker, core, "take", takeArgs(h)], [taker, board, "play", [h.id, PAPER]])).to.deep.equal([true, false]);
    await play(h, PAPER); // nothing is lost: the next block is in time
  });

  it("an old offer to split cannot be used once the move is known", async () => {
    const g = await ready({ move: ROCK });
    await w.offer(taker, g.id, [S + D, S], 3000); // the taker offered a refund before moving
    const args = await w.offerArgs(g.id, [S + D, S]);
    await play(g, PAPER); // and then plays the winning move
    await expect(core.connect(poster).agree(...args)).to.be.revertedWith("trade moved on");
    await w.offer(poster, g.id, [S + D, S]);
    expect(await core.isActive(g.id)).to.equal(true);
  });

  it("KNOWN GAP: a poster who sees who is claiming can avoid someone who always plays the same", async () => {
    // The claim shows the address. This taker always plays rock, and the poster knows it.
    let net = 0n;
    for (const mine of MOVES) {
      const before = await w.bal(poster);
      const g = await post({ move: mine });
      if (mine === SCISSORS) { // would lose to rock
        expect(await sameBlock([poster, core, "cancel", [g.id]], [taker, core, "take", takeArgs(g)])).to.deep.equal([true, false]);
      } else { await claim(g); await play(g, ROCK); await reveal(g); }
      net += (await w.bal(poster)) - before - S - D;
    }
    expect(net).to.equal(S); // one stake in three games
  });
});

describe("Open board: other attacks", () => {
  beforeEach(load);

  it("claiming and never moving costs the whole stake and locks the poster for 30 minutes", async () => {
    const g = await ready();
    const claimed = await now();
    await at((await due(g)) + 1);
    await finish(g);
    expect((await now()) - claimed).to.equal(MOVE_TIME + 1);
    await w.expectBalances([[poster, 2n * S + D], [taker, 0n]]);
  });

  it("KNOWN GAP: an honest taker whose move is held back for 30 minutes loses the whole stake", async () => {
    const g = await ready({ move: ROCK });
    await skip(MOVE_TIME + 1); // the wallet's provider was down, the chain stopped, or someone dropped it
    await expect(play(g, PAPER)).to.be.revertedWith("too late to move");
    await finish(g);
    await w.expectBalances([[poster, 2n * S + D], [taker, 0n]]);
  });

  it("the 30 minutes survive a 29-minute stop of the chain, but not one of 33 minutes like in August 2025", async () => {
    let g = await ready({ move: ROCK });
    await skip(29 * 60);
    await play(g, PAPER);
    await reveal(g);
    await w.expectBalances([[poster, D], [taker, 2n * S]]);
    g = await ready({ move: ROCK });
    await skip(33 * 60);
    await expect(play(g, PAPER)).to.be.revertedWith("too late to move");
  });

  it("KNOWN GAP: a poster who forgets loses 1.1 stakes, even after winning", async () => {
    const g = await played({ move: PAPER }, ROCK);
    await skip(4 * HOUR + 1);
    await finish(g, taker);
    await w.expectBalances([[poster, 0n], [taker, 2n * S + D]]);
  });

  it("KNOWN GAP: a fake win against yourself costs only fees", async () => {
    let gas = 0n;
    const count = async (tx) => { gas += (await (await tx).wait()).gasUsed; };
    const o = await offer({ move: PAPER });
    const sent = core.connect(poster).post(...o.args);
    await count(sent);
    const g = { ...o, id: await eventId(sent, core, "Posted") };
    await count(claim(g, second));
    await count(play(g, ROCK, second));
    await count(reveal(g));
    await count(core.connect(poster).withdraw());
    console.log(`      one fake win: ${gas} gas, ${ethers.formatEther(gas * 6_000_000n)} ETH at 0.006 gwei`);
    expect(await ethers.provider.getBalance(core.target)).to.equal(0n);
  });

  it("no fee is large enough to make refusing to reveal worth it at the smallest stake", async () => {
    const stake = E("0.0001");
    const g = await played({ stake, move: ROCK }, PAPER);
    const { gasUsed } = await (await reveal(g)).wait();
    const times = Number(stake / 10n) / Number(gasUsed * 6_000_000n);
    console.log(`      reveal: ${gasUsed} gas; the deposit is ${times.toFixed(1)} times the fee at 0.006 gwei`);
    expect(times).to.be.greaterThan(5);
    await w.expectBalances([[poster, stake / 10n], [taker, 2n * stake]]);
  });

  it("gas of every step", async () => {
    const used = async (name, tx) => console.log(`      ${name.padEnd(16)} ${(await (await tx).wait()).gasUsed}`);
    const o = await offer();
    const sent = core.connect(poster).post(...o.args);
    await used("post", sent);
    const g = { ...o, id: await eventId(sent, core, "Posted") };
    await used("claim", claim(g));
    await used("move", play(g, PAPER));
    await used("reveal", reveal(g));
    await used("withdraw", core.connect(taker).withdraw());
    await used("cancel", cancel(await post()));
    const lazy = await ready();
    await skip(MOVE_TIME + 1);
    await used("finish", finish(lazy));
  });

  it("300 cheap challenges from one person: the board stays readable and everything can be cancelled", async function () {
    this.timeout(120_000);
    const honest = await post({ who: second });
    const ids = [];
    for (let i = 0; i < 300; i++) ids.push((await post({ stake: E("0.0001") })).id);
    const page = await board.page(0, 100);
    expect(page.length).to.equal(100);
    console.log(`      reading 100 challenges: ${await board.page.estimateGas(0, 100)} gas, which is free to read`);
    let [before, found] = [0n, false];
    for (let i = 0; i < 4 && !found; i++) { const p = await board.page(before, 100); found = p.some((x) => x.id === honest.id); before = p.at(-1).id; }
    expect(found).to.equal(true);
    for (const id of ids) await core.connect(poster).cancel(id);
    expect(await w.bal(poster)).to.equal(300n * E("0.00011"));
  });
});

describe("Open board: hostile contracts", () => {
  let bad;
  beforeEach(async () => {
    await load();
    bad = await ethers.deployContract("HostileRulebook", [core.target]);
    await bad.setTimes((await now()) + DAY, (await now()) + 40 * DAY);
  });
  const enc = (name, args) => core.interface.encodeFunctionData(name, args);
  const postBad = async () => eventId(core.connect(poster).post(bad.target, S, "0x", { value: S + D }), core, "Posted");
  const takeBad = (id) => core.connect(taker).take(id, bad.target, "0x", { value: S });

  it("a taker who refuses money cannot stop the reveal", async () => {
    const puppet = await ethers.deployContract("Puppet");
    await puppet.setRefuse(true);
    const g = await post({ move: ROCK });
    await puppet.exec(core.target, S, enc("take", takeArgs(g).slice(0, 3)), { value: S });
    await puppet.exec(board.target, 0, board.interface.encodeFunctionData("play", [g.id, SCISSORS]));
    await reveal(g);
    await w.expectBalances([[poster, 2n * S + D]]);
  });

  it("a rulebook cannot touch the money while a trade is being posted", async () => {
    await bad.setCalls([enc("settle", [1, [S + D, 0]]), enc("settle", [1, [0, S + D]]), enc("cancel", [1]), enc("expire", [1]), enc("withdraw", [])]);
    const id = await postBad();
    expect(id).to.equal(1n);
    expect(await bad.worked()).to.equal(0n);
    await core.connect(poster).cancel(id);
    await w.expectBalances([[poster, S + D]]);
  });

  it("it cannot divide an offer nobody has taken, pay an outsider, or pay twice", async () => {
    const id = await postBad();
    const split = (shares) => enc("settle", [id, shares]);
    await bad.setCalls([split([S + D, 0n]), split([0n, S + D])]);
    await bad.run();
    expect(await bad.worked()).to.equal(0n);
    // While the seat is being taken: three shares, too much, too little, then a valid split twice, then everything else.
    await bad.setCalls([split([0n, 0n, 2n * S + D]), split([2n * S + D, 1n]), split([0n, 0n]), split([1n, 2n * S + D - 1n]), split([2n * S + D, 0n]),
      enc("cancel", [id]), enc("expire", [id]), enc("withdraw", [])]);
    await takeBad(id);
    expect(await bad.worked()).to.equal(1n);
    await w.expectBalances([[poster, 1n], [taker, 2n * S + D - 1n]]);
    expect(await core.balances(bad.target)).to.equal(0n);
    expect(await ethers.provider.getBalance(core.target)).to.equal(2n * S + D);
  });

  it("it cannot set impossible times, and an address without code is not a rulebook", async () => {
    const t = await now();
    for (const [takeBy, expiry] of [[t - 1, t + DAY], [t + DAY, t + DAY], [t + DAY, t]]) {
      await bad.setTimes(takeBy, expiry);
      await expect(postBad()).to.be.revertedWith("deadlines");
    }
    await expect(core.connect(poster).post(stranger.address, S, "0x", { value: S + D })).to.revert(ethers);
    for (const [wanted, value] of [[0n, S], [S, 0n]]) await expect(core.connect(poster).post(bad.target, wanted, "0x", { value })).to.be.revertedWith("zero amount");
  });

  it("if the rulebook is stuck, everyone gets their own money back after the expiry", async () => {
    const id = await postBad();
    await takeBad(id);
    await skip(41 * DAY);
    await core.connect(stranger).expire(id);
    await w.expectBalances([[poster, S + D], [taker, S]]);
  });
});

describe("Open board: random games against a model", function () {
  this.timeout(0);
  const STEPS = Number(process.env.BOARD_STEPS ?? 600);
  const SEEDS = (process.env.BOARD_SEEDS ?? "1,2").split(",").map(Number);
  for (const seed of SEEDS) it(`seed ${seed}: ${STEPS} steps, every call does what the rules say, and no money is left over`, async () => {
    await load();
    let x = seed;
    const int = (n) => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return (x >> 8) % n; };
    const any = (list) => list[int(list.length)];
    const people = w.signers.slice(1, 6);
    const credit = new Map(people.map((p) => [p.address, 0n]));
    const add = (p, v) => credit.set(p.address, credit.get(p.address) + v);
    const games = [];
    const done = {};
    let t;
    /** Sends a call at a known second and compares with what the model expects. */
    const attempt = async (name, allowed, call, effect) => {
      let worked = true;
      try { await (await call()).wait(); } catch (e) { if (!/revert/i.test(e.message)) throw e; worked = false; }
      expect(worked, `${name} at step ${done.steps}`).to.equal(allowed);
      if (worked) effect();
      const key = `${name}:${worked ? "ok" : "refused"}`;
      done[key] = (done[key] ?? 0) + 1;
    };
    for (done.steps = 0; done.steps < STEPS; done.steps++) {
      t = (await now()) + any([1, 1, 2, 60, 1799, 1800, 1801, HOUR, 4 * HOUR, 4 * HOUR + 1, DAY]);
      const p = any(people);
      const g = any(games.slice(-4));
      if (!g || int(5) === 0) {
        const stake = E("0.0001") + BigInt(int(1e9));
        await at(t);
        const made = await post({ who: p, move: 1 + int(3), window: any([4 * HOUR, DAY]), stake });
        const time = await now(); // making the fingerprint does not use a block
        games.push({ ...made, stage: "open", due: time + (made.window === DAY ? 7 * DAY : 4 * HOUR), pot: made.paid });
        continue;
      }
      // Mostly soon, sometimes at the exact edge of this game's deadline, sometimes much later.
      const when = int(10);
      if (when < 6) t = (await now()) + 1 + int(20);
      else if (when < 9 && g.stage !== "closed") t = Math.max((await now()) + 1, g.due + int(2));
      await at(t);
      const close = (a, b) => { add(g.who, a); if (g.taker) add(g.taker, b); g.stage = "closed"; g.pot = 0n; };
      const intime = t <= g.due;
      // Half of the time the sensible next step, by the right person. Otherwise anything, by anyone.
      const sensible = int(2) && { open: ["claim", p], claimed: ["play", g.taker], played: ["reveal", g.who] }[g.stage];
      const action = sensible ? sensible[0] : any(["claim", "play", "reveal", "finish", "cancel"]);
      const actor = sensible ? sensible[1] : any([g.who, g.taker ?? p, p]);
      if (action === "claim") await attempt(action, g.stage === "open" && intime && actor !== g.who, () => claim(g, actor),
        () => Object.assign(g, { stage: "claimed", taker: actor, due: t + MOVE_TIME, pot: 2n * g.stake + g.stake / 10n }));
      if (action === "play") { const m = sensible ? 1 + int(3) : int(5); await attempt(action, g.stage === "claimed" && intime && actor === g.taker && m >= 1 && m <= 3, () => play(g, m, actor),
        () => Object.assign(g, { stage: "played", theirs: m, due: t + g.window })); }
      if (action === "reveal") await attempt(action, g.stage === "played" && intime, () => reveal(g, actor), () => {
        const [s, d, r] = [g.stake, g.stake / 10n, (g.move - g.theirs + 3) % 3];
        close(...(r === 0 ? [s + d, s] : r === 1 ? [2n * s + d, 0n] : [d, 2n * s]));
      });
      if (action === "finish") await attempt(action, ["claimed", "played"].includes(g.stage) && !intime, () => finish(g, actor),
        () => (g.stage === "claimed" ? close(g.pot, 0n) : close(0n, g.pot)));
      if (action === "cancel") await attempt(action, g.stage === "open" && (actor === g.who || !intime), () => cancel(g, actor), () => close(g.pot, 0n));
      if (int(10) === 0 && credit.get(p.address)) { await core.connect(p).withdraw(); credit.set(p.address, 0n); }
      const owed = [...credit.values(), ...games.map((y) => y.pot)].reduce((a, b) => a + b, 0n);
      for (const q of people) expect(await w.bal(q)).to.equal(credit.get(q.address));
      expect(await ethers.provider.getBalance(core.target)).to.equal(owed);
    }
    console.log("      ", Object.entries(done).map(([k, v]) => `${k} ${v}`).join(", "));
    for (const name of ["claim", "play", "reveal", "finish", "cancel"]) for (const r of ["ok", "refused"]) expect(done[`${name}:${r}`] ?? 0, `${name}:${r}`).to.be.greaterThan(0);
    await skip(60 * DAY);
    for (const g of games) { if (g.stage === "open") await cancel(g, stranger); else if (g.stage !== "closed") await finish(g); }
    for (const p of people) if (await w.bal(p)) await core.connect(p).withdraw();
    expect(await ethers.provider.getBalance(core.target)).to.equal(0n);
  });
});
