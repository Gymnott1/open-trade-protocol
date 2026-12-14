// The safety rules of the client, and that it fits our website. Run: npm run test:examples
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ethers } from "ethers";
import { startChain } from "../../scripts/local/chain.js";
import { Chain } from "../../web/js/chain.js";
import { Money } from "../../web/js/money.js";
import { HOURS4, MOVES, OpenRps, backupKey, backupMessage, current, deployments, fingerprint, randomMove, secretFor } from "./open-rps.js";

const STAKE = ethers.parseEther("0.0001");
let chain, where, poster, taker, stranger;
const kept = [];
const client = (signer, more = {}) => new OpenRps({ ...where, readers: [chain.rpc], signer, save: async (r) => { kept.push(r); }, ...more });

describe("Integration client", () => {
  before(async () => {
    chain = await startChain({ seconds: 0 });
    const { core, board, chainId } = chain.deployment;
    where = { core, board, chainId };
    [poster, taker, stranger] = await Promise.all([1, 2, 3].map((i) => chain.rpc.getSigner(i)));
  });
  after(() => chain.stop());
  const posted = async (move = MOVES.paper, key = ethers.id("key")) => client(poster).post({ move, stake: STAKE, window: HOURS4, key });

  it("makes the same message, secret and fingerprint as our website, so a move can be opened in either", async () => {
    const site = new Chain({ ...where, poll: where.board, rpcs: [chain.url] });
    const money = new Money({ chain: site, store: { get: () => null, set() {} } });
    assert.equal(backupMessage(where), money.message());
    const label = ethers.hexlify(ethers.randomBytes(32)), { key } = await backupKey(poster, where), secret = secretFor(key, label);
    assert.equal(fingerprint(where, poster.address, HOURS4, 2, secret), site.fingerprint(poster.address, HOURS4, 2, secret));
    assert.equal(fingerprint(where, poster.address, HOURS4, 2, secret), await chain.contract("OpenRps", where.board, poster).fingerprint(poster.address, HOURS4, 2, secret));
    const { id, move } = await posted(MOVES.scissors, key);
    money.me = poster.address.toLowerCase();
    const [answer] = await site.ask([site.page(Number(id) + 1, 1)]), game = Chain.games(answer)[0];
    assert.equal(await money.restore(game, key), true);
    assert.equal(money.hidden(game).move, Object.keys(MOVES).find((m) => MOVES[m] === move));
  });

  it("keeps the hidden move before anything is paid, and posts nothing if that fails", async () => {
    const next = await chain.contract("TradeCore", where.core, poster).nextId();
    await assert.rejects(client(poster, { save: async () => { throw new Error("disk full"); } }).post({ move: 1, stake: STAKE, key: ethers.id("k") }), /disk full/);
    await assert.rejects(client(poster, { save: null }).post({ move: 1, stake: STAKE, key: ethers.id("k") }), /save\(\) is needed/);
    assert.equal(await chain.contract("TradeCore", where.core, poster).nextId(), next);
  });

  it("never sends the secret before the taker's move, also when one server lies", async () => {
    const a = client(poster), b = client(taker), { id, move, secret } = await posted();
    await assert.rejects(a.reveal(id, move, secret), /too early/);
    const liar = client(poster, { readers: [chain.rpc, chain.rpc] });
    let asked = 0;
    const honest = liar.game.bind(liar);
    liar.game = async (n, reader) => ({ ...(await honest(n, reader)), ...(asked++ === 0 ? { move: 1 } : {}) });
    await assert.rejects(liar.reveal(id, move, secret), /too early/);
    await b.claim(await b.game(id));
    await assert.rejects(a.reveal(id, move, secret), /too early/);
    await chain.mine();
    await b.play(id, MOVES.rock);
    await a.reveal(id, move, secret);
    assert.equal((await a.game(id)).shown, MOVES.paper);
  });

  it("explains a refusal in the contract's words and sends nothing", async () => {
    const b = client(taker), { id } = await posted(), game = await b.game(id), before = await chain.rpc.getTransactionCount(taker.address);
    await assert.rejects(b.claim({ ...game, fingerprint: ethers.id("another") }), /not this challenge/);
    await assert.rejects(b.claim({ ...game, stake: game.stake - 1n }), /wrong amount/);
    await assert.rejects(client(poster).claim(game), /own offer/);
    await assert.rejects(b.play(id, 1), /claim first/);
    assert.equal(await chain.rpc.getTransactionCount(taker.address), before);
  });

  it("a wallet that signs differently each time gets a code instead", async () => {
    const changing = { signMessage: async () => ethers.hexlify(ethers.randomBytes(65)) };
    assert.equal((await backupKey(changing, where)).kind, "code");
    assert.equal((await backupKey(poster, where)).kind, "wallet");
  });

  it("a missed deadline can be finished by anyone, and an unclaimed challenge cancelled", async () => {
    const { id } = await posted();
    await client(taker).claim(await client(taker).game(id));
    await chain.skip(1801);
    await client(stranger).finish(id);
    assert.equal((await client(poster).game(id)).shown, 4);
    const other = await posted();
    await client(poster).cancel(other.id);
    assert.equal((await client(poster).game(other.id)).state, "closed");
    assert.equal((await client(taker).open()).some((g) => g.id === other.id), false);
  });

  it("random moves are even, and the addresses are those of the record", () => {
    const count = [0, 0, 0];
    for (let i = 0; i < 9000; i++) count[randomMove() - 1]++;
    assert.ok(count.every((n) => n > 2750 && n < 3250), String(count));
    const { core, board } = current(84532), { TradeCore, OpenRps: rules } = deployments.networks[84532].versions[0].contracts;
    assert.deepEqual([core, board], [TradeCore.address, rules.address]);
    assert.throws(() => current(1), /no deployment/); // not on any main network
  });
});
