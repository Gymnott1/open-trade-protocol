// Connecting, signing and paying with two wallets in one browser. Each test follows the buttons a player presses. Run: npm run test:web
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ethers } from "ethers";
import { startChain } from "../scripts/local/chain.js";
import { Chain } from "../web/js/chain.js";
import { MoneyView } from "../web/js/money-view.js";
import { Money } from "../web/js/money.js";
import { NOT_APPROVED, binance, metaMask } from "./two-wallets.js";

let local;
const until = async (f, what = f, ms = 4000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 5))) if (await f()) return; throw new Error(`waited too long for ${what}`); };
const funded = async () => { const s = ethers.Wallet.createRandom().connect(local.rpc); await local.rpc.send("hardhat_setBalance", [s.address, ethers.toQuantity(ethers.parseEther("1"))]); return s; };
const memory = () => { const kept = new Map(); return { get: (k) => kept.get(k) ?? null, set: (k, v) => kept.set(k, v) }; };

/** A page with both wallets. `store`: what the browser kept from an earlier visit. */
async function page({ store = memory(), mm, bn } = {}) {
  mm ??= metaMask({ rpc: local.rpc, signers: [await funded(), await funded()] });
  bn ??= binance({ rpc: local.rpc, signers: [await funded()] });
  const money = new Money({ chain: new Chain(local.deployment), store, pause: async () => {} });
  money.patience = { quick: 0.15, window: 0.6 };
  const said = [];
  const view = new MoneyView({ money, wallets: { list: () => [mm.entry, bn.entry] }, deployment: local.deployment, changed: () => {}, goto: () => {}, say: (t) => said.push(t) });
  const acts = view.acts();
  const p = { mm, bn, money, view, store, said,
    press: (act, data = {}) => { Promise.resolve(acts[act](data)).catch((e) => said.push(`BROKE: ${e.message}`)); },
    text: () => `${view.dialog?.()?.html ?? ""} ${view.panel()?.html ?? ""}`.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "),
    sees: (words, ms) => until(() => p.text().includes(words), () => `"${words}"`, ms).catch(() => { throw new Error(`waited for "${words}". On screen: ${p.text()}`); }),
    opens: async (wallet, method) => { await until(() => wallet.windows.some((w) => w.method === method), `${wallet.info.name} to open ${method}. On screen: ${p.text()}`); return wallet.windows.find((w) => w.method === method); },
    quiet: async (ms = 120) => { await new Promise((r) => setTimeout(r, ms)); } };
  await money.readBoard();
  return p;
}
const choose = (p, wallet) => p.press("wallet", { value: String(wallet === p.mm ? 0 : 1) });
async function form(p, move = "paper") { p.press("post"); p.press("choose", { move }); p.press("send-post"); }
/** Connects MetaMask from the form, including the new network. */
async function connected(p, move) {
  await form(p, move);
  await p.sees("Which wallet?");
  choose(p, p.mm);
  await (await p.opens(p.mm, "eth_requestAccounts")).yes();
  await (await p.opens(p.mm, "wallet_addEthereumChain")).yes();
  await p.sees("First, a backup");
}
const posted = (p) => [...p.money.games.values()].filter((g) => g.poster === p.money.me);

describe("Two wallets in one browser", () => {
  before(async () => { local = await startChain({ seconds: 0 }); });
  after(() => local.stop());

  it("backs up with two signatures, each after its own click, and only then can something be paid", async () => {
    const p = await page();
    await connected(p);
    p.press("backup-wallet");
    await (await p.opens(p.mm, "personal_sign")).yes();
    await p.sees("Sign once more");
    await p.quiet();
    assert.equal(p.mm.count("personal_sign"), 1, "MetaMask opens no window without a click, so the page must wait for one");
    p.press("sign-again");
    await (await p.opens(p.mm, "personal_sign")).yes();
    await p.sees("Backed up");
    await p.quiet();
    assert.equal(p.mm.count("eth_sendTransaction"), 0);
    p.press("send-post");
    await (await p.opens(p.mm, "eth_sendTransaction")).yes();
    await p.sees("Posted");
    assert.equal(posted(p).length, 1);
    assert.deepEqual([p.bn.count("personal_sign"), p.bn.count("eth_sendTransaction")], [0, 0]);
  });

  it("the account is changed while the network window is open: the page uses the account that is approved now", async () => {
    const p = await page();
    await form(p);
    await p.sees("Which wallet?");
    choose(p, p.mm);
    await (await p.opens(p.mm, "eth_requestAccounts")).yes(0);
    const network = await p.opens(p.mm, "wallet_addEthereumChain");
    p.mm.approve(p.mm.address(1)); // the player swaps the approved account in MetaMask
    await network.yes();
    await p.sees("First, a backup");
    p.press("backup-code");
    await p.sees("Keep this code");
    p.press("copy-code");
    await p.sees("Copied");
    p.press("saved-code");
    await p.sees("Backed up");
    p.press("send-post");
    await (await p.opens(p.mm, "eth_sendTransaction")).yes();
    await p.sees("Posted");
    assert.equal(posted(p)[0].poster, p.mm.address(1));
    assert.ok(!p.text().includes(NOT_APPROVED));
  });

  it("the approval changes without a word from the wallet: the page notices before it signs or pays", async () => {
    const p = await page();
    await connected(p);
    p.mm.approved = [p.mm.address(1)]; // no event: the connection between page and wallet was interrupted
    p.press("backup-wallet");
    await p.sees("Your account changed");
    assert.equal(p.mm.count("personal_sign"), 0);
    assert.equal(p.money.me, p.mm.address(1));
    p.press("send-post");
    await p.sees("First, a backup");
    p.press("backup-wallet");
    await p.opens(p.mm, "personal_sign");
  });

  it("the backup code needs no signature at all, and nothing can be paid before it is saved", async () => {
    const p = await page();
    await connected(p);
    p.press("backup-code");
    await p.sees("Keep this code");
    p.press("saved-code"); // not copied and not downloaded yet
    await p.quiet();
    assert.match(p.text(), /Keep this code/);
    p.press("board");
    await form(p);
    await p.sees("Keep this code"); // leaving and coming back is no way around it
    await assert.rejects(p.money.post("rock", ethers.parseEther("0.0001"), 14400), /backup/);
    assert.equal(p.mm.count("eth_sendTransaction"), 0);
    p.press("copy-code");
    await p.sees("Copied");
    p.press("saved-code");
    await p.sees("Backed up");
    p.press("send-post");
    await (await p.opens(p.mm, "eth_sendTransaction")).yes();
    await p.sees("Posted");
    assert.equal(p.mm.count("personal_sign"), 0);
  });

  for (const [what, method, start] of [
    ["connecting", "eth_requestAccounts", async (p) => { await form(p); await p.sees("Which wallet?"); p.mm.deaf = true; choose(p, p.mm); }],
    ["signing", "personal_sign", async (p) => { await connected(p); p.mm.locked = true; p.press("backup-wallet"); }],
    ["paying", "eth_sendTransaction", async (p) => { await connected(p); p.press("backup-code"); p.press("copy-code"); await p.sees("Copied"); p.press("saved-code"); await p.sees("Backed up"); p.mm.locked = true; p.press("send-post"); }],
  ]) it(`a locked or silent wallet while ${what} (${method}): a hint, a way out, and an end to the waiting`, async () => {
    const p = await page();
    await start(p);
    await p.quiet(40);
    assert.match(p.text(), /Cancel|Stop waiting/);
    await p.sees("locked");
    await p.sees("didn't answer", 3000);
    assert.match(p.text(), /Click its icon/);
    assert.match(p.text(), /Try again|Ask again/);
    assert.ok(posted(p).length === 0);
  });

  it("after unlocking, trying again works", async () => {
    const p = await page();
    await connected(p);
    p.mm.locked = true;
    p.press("backup-wallet");
    await p.sees("didn't answer", 3000);
    p.mm.locked = false;
    p.press("backup-wallet");
    await (await p.opens(p.mm, "personal_sign")).yes();
    await p.sees("Sign once more");
  });

  it("cancelled: what the wallet says later about connecting changes nothing", async () => {
    const p = await page();
    await form(p);
    await p.sees("Which wallet?");
    choose(p, p.bn);
    const late = await p.opens(p.bn, "eth_requestAccounts");
    p.press("close-ask");
    assert.doesNotMatch(p.text(), /Open Binance/);
    p.press("send-post");
    await p.sees("Which wallet?");
    choose(p, p.mm);
    await (await p.opens(p.mm, "eth_requestAccounts")).yes();
    await (await p.opens(p.mm, "wallet_addEthereumChain")).yes();
    await p.sees("First, a backup");
    await late.yes();
    await p.quiet();
    assert.deepEqual([p.money.me, p.money.provider === p.mm.provider], [p.mm.address(0), true]);
  });

  it("from Binance Wallet to MetaMask: from then on only MetaMask is asked, whatever Binance Wallet reports", async () => {
    const p = await page();
    p.bn.knows.add(`0x${local.deployment.chainId.toString(16)}`);
    await form(p);
    await p.sees("Which wallet?");
    choose(p, p.bn);
    await (await p.opens(p.bn, "eth_requestAccounts")).yes();
    await p.sees("First, a backup");
    p.press("change-wallet");
    await p.sees("Which wallet?");
    choose(p, p.mm);
    await (await p.opens(p.mm, "eth_requestAccounts")).yes();
    await (await p.opens(p.mm, "wallet_addEthereumChain")).yes();
    await until(() => p.money.provider === p.mm.provider, "MetaMask to be in use");
    p.bn.tell("disconnect");
    p.bn.tell("accountsChanged", []);
    p.bn.tell("accountsChanged", [p.bn.address(0)]);
    assert.deepEqual([p.money.me, p.money.provider === p.mm.provider, p.money.saved.wallet], [p.mm.address(0), true, "io.metamask"]);
    const before = p.bn.asked.length;
    await form(p);
    await p.sees("First, a backup");
    p.press("backup-wallet");
    await (await p.opens(p.mm, "personal_sign")).yes();
    assert.equal(p.bn.asked.length, before);
  });

  it("MetaMask repeats the same account in the middle of a backup: nothing is interrupted", async () => {
    const p = await page();
    await connected(p);
    p.press("backup-wallet");
    const w = await p.opens(p.mm, "personal_sign");
    p.mm.tell("accountsChanged", [ethers.getAddress(p.mm.address(0))]);
    await w.yes();
    await p.sees("Sign once more");
  });

  it("another account in the middle of a backup: the first signature is thrown away, and the new account gets its own backup", async () => {
    const p = await page();
    await connected(p);
    p.press("backup-wallet");
    const w = await p.opens(p.mm, "personal_sign");
    p.mm.approve(p.mm.address(1));
    await w.yes();
    await p.quiet();
    assert.doesNotMatch(p.text(), /Sign once more/);
    assert.match(p.text(), /Your account changed/);
    assert.equal(p.money.backup, null);
  });

  it("a wallet that signs differently each time gets a code instead", async () => {
    const p = await page();
    await connected(p);
    p.mm.signers[0].signMessage = async () => ethers.hexlify(ethers.randomBytes(65));
    p.press("backup-wallet");
    await (await p.opens(p.mm, "personal_sign")).yes();
    await p.sees("Sign once more");
    p.press("sign-again");
    await (await p.opens(p.mm, "personal_sign")).yes();
    await p.sees("Keep this code");
    assert.match(p.text(), /can't make the backup/);
  });

  it("no is an answer, in every window", async () => {
    const p = await page();
    await form(p);
    await p.sees("Which wallet?");
    choose(p, p.mm);
    (await p.opens(p.mm, "eth_requestAccounts")).no();
    await p.sees("You said no");
    p.press("ask-again");
    await (await p.opens(p.mm, "eth_requestAccounts")).yes();
    (await p.opens(p.mm, "wallet_addEthereumChain")).no();
    await p.sees("You said no");
    p.press("ask-again");
    await (await p.opens(p.mm, "wallet_addEthereumChain")).yes();
    await p.sees("First, a backup");
    p.press("backup-wallet");
    (await p.opens(p.mm, "personal_sign")).no();
    await p.sees("You said no");
    assert.match(p.text(), /Use a code instead/);
  });

  it("a payment approved after the page stopped waiting still counts, once", async () => {
    const p = await page();
    await connected(p);
    p.press("backup-code");
    p.press("copy-code");
    await p.sees("Copied");
    p.press("saved-code");
    await p.sees("Backed up");
    p.press("send-post");
    const w = await p.opens(p.mm, "eth_sendTransaction");
    await p.sees("didn't answer", 3000);
    await w.yes();
    await p.sees("Posted");
    assert.equal(posted(p).length, 1);
  });

  it("a press right after a reload is not forgotten: the wallet answers by itself, and the payment follows that same press", async () => {
    const first = await page();
    await connected(first);
    first.press("backup-code");
    first.press("copy-code");
    await first.sees("Copied");
    first.press("saved-code");
    await first.sees("Backed up");
    const p = await page({ store: first.store, mm: first.mm, bn: first.bn }); // the page doesn't know its wallet yet
    await form(p);
    await (await p.opens(p.mm, "eth_sendTransaction")).yes();
    await p.sees("Posted");
  });

  it("the same identifier twice: both wallets can be chosen", async () => {
    const { Wallets } = await import("../web/js/wallet.js");
    const bus = new EventTarget(), one = { request() {} }, two = { request() {} };
    const w = new Wallets(Object.assign(bus, {}));
    for (const [provider, name] of [[one, "MetaMask"], [one, "MetaMask"], [two, "Other"]]) bus.dispatchEvent(Object.assign(new Event("eip6963:announceProvider"), { detail: { info: { rdns: "io.metamask", name }, provider } }));
    assert.deepEqual(w.list().map((x) => [x.provider === one, x.name]), [[true, "MetaMask"], [false, "Other"]]);
    assert.notEqual(w.list()[0].id, w.list()[1].id);
  });
});
