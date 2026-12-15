// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Inviting a friend to a staked challenge: a link that opens that one challenge, also for someone who has never been here. Run: npm run test:web
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ethers } from "ethers";
import { startChain } from "../scripts/local/chain.js";
import { Chain, STATE } from "../web/js/chain.js";
import { Money } from "../web/js/money.js";
import { MoneyView, readTakeLink, takeLink } from "../web/js/money-view.js";
import { metamaskLink } from "../web/js/wallet.js";

const E = ethers.parseEther, S = E("0.001");
const SITE = { origin: "https://example.org", pathname: "/otp/" };
let local;

/** A wallet that sends what it is asked to. */
const wallet = (key) => ({ request: async ({ method, params = [] }) => {
  if (method === "eth_accounts" || method === "eth_requestAccounts") return [key.address];
  if (method === "eth_sendTransaction") { const { gas, chainId, from, ...t } = params[0]; return (await key.sendTransaction({ ...t, gasLimit: gas })).hash; }
  return local.rpc.send(method, params);
} });
const memory = () => { const kept = new Map(); return { get: (k) => kept.get(k) ?? null, set: (k, v) => kept.set(k, v) }; };

/** A browser: engine and screens. `funded`: also a wallet with test ETH, connected. */
async function browser({ funded = false } = {}) {
  const money = new Money({ chain: new Chain({ ...local.deployment, clock: () => Date.now() / 1000 }), store: memory(), pause: async () => {} });
  const copied = [], shared = [];
  const view = new MoneyView({ money, wallets: { list: () => [] }, deployment: local.deployment, site: SITE, changed() {}, goto() {}, say() {},
    copy: async (t) => { copied.push(t); return true; }, share: async (url) => { shared.push(url); } });
  const b = { money, view, acts: view.acts(), copied, shared };
  if (funded) {
    const key = ethers.Wallet.createRandom().connect(local.rpc);
    await local.rpc.send("hardhat_setBalance", [key.address, ethers.toQuantity(E("1"))]);
    await money.use(key.address, wallet(key), "test");
  }
  return b;
}
const shown = (b) => b.view.panel()?.html.replace(/\s+/g, " ") ?? "";

describe("Invite a friend to a staked challenge", () => {
  let poster, id;
  before(async () => {
    local = await startChain({ seconds: 0 });
    poster = await browser({ funded: true });
    poster.money.backupWithCode();
    poster.money.backupSaved();
    await poster.money.post("rock", S, 86400);
    await poster.money.look();
    id = poster.money.posted.id;
  });
  after(() => local.stop());

  it("the link names the network, the board and the challenge, and is read back the same way", () => {
    const link = takeLink(SITE, local.deployment, 12);
    assert.equal(link, `https://example.org/otp/#take=${local.deployment.chainId}-${local.deployment.board.toLowerCase()}-12`);
    assert.deepEqual(readTakeLink(new URL(link).hash), { chainId: local.deployment.chainId, board: local.deployment.board.toLowerCase(), id: 12 });
    for (const junk of ["", "#join=abc", "#take=", "#take=1-0x12-3", `#take=x-${local.deployment.board}-3`, `#take=1-${local.deployment.board}-0`, `#take=1-${local.deployment.board}-3.5`]) assert.equal(readTakeLink(junk), null, junk);
  });

  it("after posting, the poster can invite a friend with Copy link and Share, and is told anyone can take it first", async () => {
    poster.view.open("game", { id });
    assert.match(shown(poster), /data-act="invite-friend"[^>]*>Invite a friend</);
    poster.acts["invite-friend"]();
    const html = shown(poster), link = takeLink(SITE, local.deployment, id);
    assert.match(html, /Anyone can take this first\./);
    assert.ok(html.includes(`value="${link}"`), "the link is shown");
    await poster.acts["copy-invite"]();
    await poster.acts["share-invite"]();
    assert.deepEqual([poster.copied, poster.shared], [[link], [link]]);
    assert.match(shown(poster), /Copied/);
    poster.acts["back-to-game"]();
    assert.match(shown(poster), /Posted/);
  });

  it("a first-time visitor without a wallet sees that exact challenge, read by its number and not from the board", async () => {
    const friend = await browser();
    friend.view.openLink(readTakeLink(new URL(takeLink(SITE, local.deployment, id)).hash));
    assert.match(shown(friend), /Opening the challenge/);
    await friend.view.reading;
    assert.equal(friend.money.loaded, false, "the board was never read");
    assert.match(shown(friend), /Claim it for 0\.001/);
    assert.match(shown(friend), /data-act="claim"/);
  });

  it("a visitor with a wallet takes it", async () => {
    const friend = await browser({ funded: true });
    friend.view.openLink(readTakeLink(new URL(takeLink(SITE, local.deployment, id)).hash));
    await friend.view.reading;
    await friend.acts.claim();
    await local.mine();
    await friend.money.look();
    assert.equal(friend.money.games.get(id).taker, friend.money.me);
    assert.equal(friend.money.mine().find((g) => g.id === id)?.is, "move");
    poster.view.open("invite");
    await poster.money.look();
    assert.match(shown(poster), /Someone claimed it/, "the invite gives way to the game once it is taken");
  });

  it("a link that is already taken, from another network or board, or to nothing, says so instead of offering it", async () => {
    const late = await browser();
    late.view.openLink({ ...local.deployment, board: local.deployment.board.toLowerCase(), id });
    await late.view.reading;
    assert.equal(late.money.games.get(id).state, STATE.ACTIVE);
    assert.doesNotMatch(shown(late), /data-act="claim"/);
    assert.match(shown(late), /faster/i);
    for (const other of [{ chainId: 1, board: local.deployment.board.toLowerCase() }, { chainId: local.deployment.chainId, board: `0x${"12".repeat(20)}` }]) {
      const b = await browser();
      b.view.openLink({ ...other, id });
      assert.match(shown(b), /another version of the game/, JSON.stringify(other));
    }
    const none = await browser();
    none.view.openLink({ chainId: local.deployment.chainId, board: local.deployment.board.toLowerCase(), id: 9999 });
    await none.view.reading;
    assert.match(shown(none), /No challenge with this number/);
  });

  it("the poster who opens their own link sees their game, not an offer to take it", async () => {
    const id2 = await poster.money.post("paper", S, 86400).then(() => poster.money.look()).then(() => poster.money.posted.id);
    poster.view.openLink({ chainId: local.deployment.chainId, board: local.deployment.board.toLowerCase(), id: id2 });
    await poster.view.reading;
    assert.match(shown(poster), /Posted/);
  });

  it("on a phone, Open in MetaMask keeps a challenge link but never a free invite's secret", () => {
    const at = (hash) => ({ location: { host: "example.org", pathname: "/otp/", search: "?x=1", hash }, navigator: { userAgent: "iPhone" }, matchMedia: () => ({ matches: false }) });
    const take = `#take=84532-0x${"b2".repeat(20)}-12`;
    assert.equal(metamaskLink(at(take)), `https://link.metamask.io/dapp/example.org/otp/${take}`);
    assert.equal(metamaskLink(at("#join=secret")), "https://link.metamask.io/dapp/example.org/otp/");
    assert.equal(metamaskLink(at(`${take}x`)), "https://link.metamask.io/dapp/example.org/otp/");
  });
});
