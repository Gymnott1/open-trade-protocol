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
const ID = "0x7a69"; // the test chain, 31337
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
  const copies = [];
  const view = new MoneyView({ money, wallets: { list: () => [mm.entry, bn.entry] }, deployment: local.deployment, changed: () => {}, goto: () => {}, say: (t) => said.push(t), copy: async (t) => { copies.push(t); return true; } });
  const acts = view.acts();
  const p = { mm, bn, money, view, store, said, copies,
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
  await (await p.opens(p.mm, "wallet_requestPermissions")).yes(); // the network is new, so MetaMask allows no account on it yet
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
    await (await p.opens(p.mm, "wallet_requestPermissions")).yes(1);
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
    await (await p.opens(p.mm, "wallet_requestPermissions")).yes();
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
    await (await p.opens(p.mm, "wallet_requestPermissions")).yes();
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
    await (await p.opens(p.mm, "wallet_requestPermissions")).yes();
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

  /** Backed up with a code and at the payment, which the wallet then refuses with `error`. The reason is not known here: only what the page does with it is tested. */
  const refused = async (error) => {
    const p = await page();
    await connected(p);
    p.press("backup-code");
    p.press("copy-code");
    await p.sees("Copied");
    p.press("saved-code");
    await p.sees("Backed up");
    p.mm.fails = { eth_sendTransaction: error };
    p.press("send-post");
    await p.sees("Your wallet refused this account");
    return p;
  };
  const unauthorized = (more = "") => Object.assign(new Error(NOT_APPROVED + more), { code: 4100, data: { cause: { code: -32000, message: `inner reason ${more}` } } });

  it("a network that is new to MetaMask: the page asks for the account again, says why, and signing and paying work", async () => {
    const p = await page();
    await form(p);
    await p.sees("Which wallet?");
    choose(p, p.mm);
    await (await p.opens(p.mm, "eth_requestAccounts")).yes();
    await (await p.opens(p.mm, "wallet_addEthereumChain")).yes();
    const again = await p.opens(p.mm, "wallet_requestPermissions");
    assert.match(p.text(), /The network is new there, so it asks once more/);
    assert.equal(p.mm.approved.length, 0, "the old permission is gone");
    await again.yes();
    await p.sees("First, a backup");
    const sign = { method: "personal_sign", params: ["0x61", p.mm.address()] };
    const signed = p.mm.provider.request(sign);
    await (await p.opens(p.mm, "personal_sign")).yes();
    assert.match(await signed, /^0x/);
  });

  it("a network MetaMask already allows: one window, not two", async () => {
    const p = await page({ mm: metaMask({ rpc: local.rpc, signers: [await funded()], knows: ["0x1", ID] }) });
    await form(p);
    await p.sees("Which wallet?");
    choose(p, p.mm);
    await (await p.opens(p.mm, "eth_requestAccounts")).yes();
    await p.sees("First, a backup");
    assert.deepEqual([p.mm.count("wallet_addEthereumChain"), p.mm.count("wallet_requestPermissions"), p.mm.count("wallet_revokePermissions")], [0, 0, 0]);
  });

  it("the player leaves the test network out in MetaMask's window: the page says so and does not go on", async () => {
    const p = await page();
    await form(p);
    await p.sees("Which wallet?");
    choose(p, p.mm);
    await (await p.opens(p.mm, "eth_requestAccounts")).yes();
    await (await p.opens(p.mm, "wallet_addEthereumChain")).yes();
    await (await p.opens(p.mm, "wallet_requestPermissions")).yes(0, ID);
    await p.sees("Try again");
    assert.equal(p.money.me, null);
    assert.equal(p.mm.count("personal_sign") + p.mm.count("eth_sendTransaction"), 0);
    p.press("ask-again");
    await (await p.opens(p.mm, "wallet_requestPermissions")).yes();
    await p.sees("First, a backup");
  });

  it("the state a player was stuck in: the account is listed but the network allows none. One refusal, then Connect again cures it", async () => {
    const p = await page();
    await p.mm.provider.request({ method: "eth_accounts" });
    p.mm.knows.add(ID); p.mm.allowed = new Map([["0x1", [p.mm.address()]], [ID, []]]); p.mm.chainId = ID;
    await form(p);
    await p.sees("Which wallet?");
    choose(p, p.mm);
    await p.sees("First, a backup");
    p.press("backup-wallet");
    await p.sees("Your wallet refused this account");
    p.press("reconnect");
    await (await p.opens(p.mm, "wallet_requestPermissions")).yes();
    await p.sees("First, a backup");
    p.press("backup-code");
    p.press("copy-code");
    await p.sees("Copied");
    p.press("saved-code");
    await p.sees("Backed up");
    p.press("send-post");
    await (await p.opens(p.mm, "eth_sendTransaction")).yes();
    await p.sees("Posted");
  });

  it("Copy diagnostics: everything needed to find the cause, and no secrets", async () => {
    const secretLike = `0x${"ab".repeat(32)}`;
    const p = await refused(unauthorized(` ${secretLike}`));
    assert.match(p.text(), /Copy diagnostics/);
    const windows = p.mm.windows.length, others = p.bn.asked.length;
    p.press("diagnostics");
    await until(() => p.copies.length === 2, "the copy");
    const [code, text] = p.copies;
    for (const part of ["MetaMask (io.metamask)", "Binance Wallet (com.binance.wallet)", "MetaMask/v1.2.3", `page holds: ${p.money.me}`, `returns now: ${p.mm.address(0)}`, `0x${local.deployment.chainId.toString(16)}`, "restrictNetworkSwitching",
      "Step: post", "eth_sendTransaction", "error 4100", NOT_APPROVED, "-32000", "inner reason", "eth_requestAccounts", "accounts changed"]) assert.ok(text.includes(part), `${part} is missing in:\n${text}`);
    const [hidden] = Object.values(p.money.saved.moves);
    for (const secret of [code, code.slice(2, 30), hidden.secret, hidden.secret.slice(2, 30), Object.keys(p.money.saved.moves)[0], secretLike, "paper", "rock", "scissors"]) assert.ok(!text.toLowerCase().includes(secret.toLowerCase()), `contains ${secret}`);
    assert.doesNotMatch(text, /0x[0-9a-f]{41}/i, "nothing longer than an address");
    assert.deepEqual([p.mm.windows.length, p.bn.asked.length], [windows, others], "no window opens and the other wallet is not asked");
    await p.sees("Copied");
  });

  it("Copy diagnostics with a signature in it, a wallet that is silent, and while connecting", async () => {
    const p = await page();
    await connected(p);
    p.press("backup-wallet");
    const w = await p.opens(p.mm, "personal_sign");
    await w.yes();
    await p.sees("Sign once more");
    p.mm.fails = { personal_sign: unauthorized() };
    p.press("sign-again");
    await p.sees("Your wallet refused this account");
    p.mm.deaf = true;
    p.press("diagnostics");
    await until(() => p.copies.length === 1, "the copy");
    assert.match(p.copies[0], /returns now: no answer/);
    assert.ok(!p.copies[0].includes(p.view.first?.slice(2, 40) ?? "0x-nothing"));
    assert.doesNotMatch(p.copies[0], /0x[0-9a-f]{41}/i);
    const q = await page();
    await form(q);
    await q.sees("Which wallet?");
    q.mm.fails = { eth_requestAccounts: unauthorized() };
    choose(q, q.mm);
    await q.sees("Copy diagnostics");
    q.press("diagnostics");
    await until(() => q.copies.length === 1, "the copy");
    assert.match(q.copies[0], /page holds: none/);
  });

  it("Connect again drops the old permission, lets the player choose afresh, and the payment goes on", async () => {
    const p = await refused(unauthorized());
    p.mm.fails = null;
    const before = p.mm.asked.length;
    p.press("reconnect");
    const w = await p.opens(p.mm, "wallet_requestPermissions");
    assert.deepEqual(p.mm.asked.slice(before, before + 2), ["wallet_revokePermissions", "wallet_requestPermissions"]);
    assert.deepEqual([p.mm.approved, p.money.provider], [[], null]);
    await w.yes(0);
    await p.sees("Connected again");
    p.press("again");
    await (await p.opens(p.mm, "eth_sendTransaction")).yes();
    await p.sees("Posted");
    assert.equal(posted(p).length, 1);
  });

  it("Connect again with another account: nothing made with the old one is sent", async () => {
    const p = await refused(unauthorized());
    p.mm.fails = null;
    p.press("reconnect");
    await (await p.opens(p.mm, "wallet_requestPermissions")).yes(1);
    await p.sees("Your account changed");
    p.press("drop-job");
    p.press("send-post");
    await p.sees("First, a backup");
    assert.deepEqual([p.money.me, p.mm.count("eth_sendTransaction")], [p.mm.address(1), 1]);
  });

  it("Connect again: saying no leaves the page disconnected, and a wallet that can't drop permissions is asked the old way", async () => {
    const p = await refused(unauthorized());
    p.mm.fails = null;
    p.press("reconnect");
    (await p.opens(p.mm, "wallet_requestPermissions")).no();
    await p.sees("You said no");
    assert.equal(p.money.provider, null);
    const unknown = Object.assign(new Error("not supported"), { code: -32601 });
    p.mm.fails = { wallet_revokePermissions: unknown, wallet_requestPermissions: unknown };
    p.press("ask-again");
    await (await p.opens(p.mm, "eth_requestAccounts")).yes(0);
    await p.sees("Connected again");
  });

  it("the reveal right after the taker's move works, although MetaMask still answers from an older block", async () => {
    const p = await page();
    await connected(p, "rock");
    p.press("backup-code");
    p.press("copy-code");
    await p.sees("Copied");
    p.press("saved-code");
    await p.sees("Backed up");
    p.press("send-post");
    await (await p.opens(p.mm, "eth_sendTransaction")).yes();
    await p.sees("Posted");
    const [{ id }] = posted(p);
    p.mm.seen = await local.rpc.send("eth_blockNumber", []); // before the taker came
    const signer = await funded(), taker = new Money({ chain: new Chain(local.deployment), store: memory(), pause: async () => {} });
    await taker.use(signer.address, { request: async ({ method, params = [] }) => {
      if (/ccounts/.test(method)) return [signer.address];
      if (method !== "eth_sendTransaction") return local.rpc.send(method, params);
      const { gas, from, chainId, ...t } = params[0];
      return (await signer.sendTransaction({ ...t, gasLimit: gas })).hash;
    } }, "script");
    await taker.readBoard();
    await taker.claim(taker.games.get(id));
    await p.money.readBoard();
    p.press("reveal");
    await p.sees("Not yet");
    assert.equal(p.mm.count("eth_sendTransaction"), 1, "no move yet, so the secret is not even shown to the wallet");
    await taker.play(id, "scissors");
    await p.money.readBoard();
    p.press("reveal");
    await (await p.opens(p.mm, "eth_sendTransaction")).yes();
    await p.sees("You win");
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
