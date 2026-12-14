// Whole test-money games in real browsers, with the same parts as `npm run local`. Run: npm run test:web
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { ethers } from "ethers";
import { startLocal } from "../scripts/local.js";
import { chrome, firefox } from "./browser.js";
import { press } from "./wallet.js";

const shows = (p, text, ms = 20_000) => p.until(`[...document.querySelectorAll(".words h1, .stage > h1")].some((h) => h.textContent.includes(${JSON.stringify(text)}))`, ms);
const says = (p, text, ms = 20_000) => p.until(`document.body.innerText.includes(${JSON.stringify(text)})`, ms);
const open = async (p, mode = "money") => { await p.go(local.site.url); if (mode === "money") await p.click("[data-mode=money]"); };
let local, a, b; // a: the poster in Chrome, phone size. b: the taker in Firefox, wide.

/** Two signatures, each after a press of its own. Nothing is paid before "Backed up". */
async function backup(p) {
  await shows(p, "First, a backup");
  await p.click("[data-act=backup-wallet]");
  await press(p);
  await shows(p, "Sign once more");
  await p.click("[data-act=sign-again]");
  await press(p);
  await shows(p, "Backed up");
  await p.click("[data-act=send-post]");
}
/** Player 1 posts. The first time, the test wallet asks who you are and signs the backup. */
async function post(p, move, first = false, player = 1) {
  await p.click("[data-act=post]");
  await p.click(`[data-move=${move}]`);
  await p.click("[data-act=send-post]");
  if (first) { await press(p, String(player)); await backup(p); }
  await press(p);
  await shows(p, "Posted");
}
async function claim(p, player = null) {
  await p.click(".card [data-act=take]");
  await p.click("[data-act=claim]");
  if (player) await connectToClaim(p, player);
  await press(p);
}
/** Connects from the claim screen. After a slow answer the page wants a press of its own for the payment: a wallet opens its window only right after a click. */
async function connectToClaim(p, player) {
  await press(p, String(player));
  const asks = `document.querySelector("#test-wallet").shadowRoot.querySelector("dialog[open]")`;
  if (!(await p.until(asks, 2500).then(() => true, () => false))) await p.click("[data-act=claim]");
  await p.until(asks);
}
const noWallet = (p) => p.run(`!document.querySelector("#test-wallet").shadowRoot.querySelector("dialog[open]")`);

describe("Test money in two browsers", () => {
  before(async () => { local = await startLocal({ seconds: 1 }); a = await chrome({ size: [360, 727] }); b = await firefox({ size: [1200, 900] }); });
  after(async () => { for (const p of [a, b]) await p?.end(); await local?.stop(); });

  it("a whole game: post, claim, move, reveal, collect", async () => {
    await open(a);
    await post(a, "paper", true);
    await open(b);
    await b.click(".card [data-act=take]");
    assert.match(await b.text(), /You have 30 minutes/);
    assert.match(await b.text(), /you lose the 0\.001/);
    await b.click("[data-act=claim]");
    await connectToClaim(b, 2);
    assert.equal(await b.run("document.querySelectorAll('#side [data-act=choose]').length"), 0, "no move is asked for while the claim waits");
    await press(b);
    await shows(b, "Send your move");
    await says(b, "29:");
    await b.until("/^\\d\\d:\\d\\d · Send your move/.test(document.title)");
    await b.click("#side [data-move=rock]");
    await b.click("[data-act=send-move]");
    await press(b);
    await shows(b, "Your move is in");
    await shows(a, "Reveal now");
    await a.click("[data-act=reveal]");
    await press(a);
    await shows(a, "You win");
    await shows(b, "You lose");
    const before = await local.chain.rpc.getBalance(local.players[0]);
    await a.click("[data-act=collect]");
    await press(a);
    await says(a, "Open challenges");
    const gained = (await local.chain.rpc.getBalance(local.players[0])) - before;
    assert.ok(gained > ethers.parseEther("0.0015") && gained <= ethers.parseEther("0.0021"), String(gained));
  });

  it("the taker closes the page between the two steps: the browser asks first, and the page opens on the move", async () => {
    await open(b); // Firefox posts for the first time, Chrome takes
    await b.click("[data-act=post]");
    await b.click("[data-move=scissors]");
    await b.click("[data-act=send-post]");
    await backup(b);
    await press(b);
    await shows(b, "Posted");
    await open(a);
    await claim(a);
    await shows(a, "Send your move");
    const asked = a.seen.asked;
    await a.go("about:blank");
    await a.until("location.href === 'about:blank'");
    assert.equal(a.seen.asked, asked + 1, "the browser asked before leaving");
    await a.go(local.site.url); // the start page is free play, but this comes first
    await shows(a, "Send your move");
    assert.equal(await a.run("document.querySelector('[data-mode=money]').getAttribute('aria-pressed')"), "true");
  });

  it("on every other tab a bar with the countdown stays in sight and leads back", async () => {
    for (const tab of ["stats", "leaders", "vote"]) {
      await a.click(`[data-tab=${tab}]`);
      await a.until("/^Send your move \\d\\d:\\d\\d/.test(document.querySelector('.alert')?.innerText.replace(/\\s+/g, ' '))");
    }
    await a.click("[data-tab=play]");
    await a.click("[data-mode=free]");
    await a.click("[data-act=alert]");
    await shows(a, "Send your move");
  });

  it("changing accounts in the wallet does not hide the deadline", async () => {
    const be = async (player) => { await a.click("header .local"); await press(a, "who"); await press(a, player); };
    await be("3");
    await shows(a, "Change your account"); // by itself, with the countdown
    await be("1");
    await shows(a, "Send your move");
  });

  it("a move that gets lost: the page says so, sending again works, and a reload in between changes nothing", async () => {
    await a.click("[data-act=random]");
    await a.click("[data-move=rock]");
    await a.click("[data-act=send-move]");
    await press(a, "no");
    await shows(a, "You said no");
    await a.click("[data-act=diagnostics]");
    await a.until(`document.querySelector("[data-act=diagnostics]").textContent === "Copied"`);
    await a.click("[data-act=drop-job]");
    await a.click("[data-move=rock]");
    await a.click("[data-act=send-move]");
    await press(a, "lose");
    await shows(a, "On its way");
    await a.reload();
    await shows(a, "Your move hasn't arrived", 30_000);
    assert.match(await a.text(), /Time left/);
    await a.click("[data-act=again]");
    await press(a);
    await shows(a, "Your move is in");
  });

  it("the poster comes back much later: the page opens on the reveal, on any tab a bar says so", async () => {
    await b.go("about:blank");
    await local.chain.skip(20 * 3600);
    await b.go(local.site.url);
    await shows(b, "Reveal now");
    await says(b, "3 h ");
    await b.click("[data-tab=stats]");
    await b.until("/Reveal now/.test(document.querySelector('.alert')?.innerText)");
    await b.click("[data-act=alert]");
    await b.click("[data-act=reveal]");
    await press(b);
    await shows(b, "You lose");
    await shows(a, "You win");
  });

  it("too little money for both steps is said before the claim, and the wallet is not opened", async () => {
    await open(b);
    await post(b, "rock");
    await local.chain.rpc.send("hardhat_setBalance", [local.players[0], ethers.toQuantity(ethers.parseEther("0.001"))]);
    await open(a);
    await a.click(".card [data-act=take]");
    await a.click("[data-act=claim]");
    await shows(a, "Not enough test ETH");
    assert.ok(await noWallet(a));
    await local.chain.rpc.send("hardhat_setBalance", [local.players[0], ethers.toQuantity(ethers.parseEther("10"))]);
    await a.click("[data-act=recheck]");
    await shows(a, "Claim it for 0.001");
  });

  it("nobody moves in time: the poster settles without revealing and gets the pot", async () => {
    await a.click("[data-act=claim]");
    await press(a);
    await shows(a, "Send your move");
    await local.chain.skip(1501);
    await a.until("document.querySelector('.alarm.near')");
    await local.chain.skip(301);
    await shows(a, "Time ran out");
    await shows(b, "The pot is yours");
    await b.click("[data-act=finish]");
    await press(b);
    await b.until("/0\\.0021 is yours/.test(document.body.innerText)");
    await shows(a, "You missed it");
  });

  it("on another device the wallet brings the hidden move back", async () => {
    await open(a);
    await post(a, "paper");
    const c = await chrome();
    try {
      await open(b);
      await claim(b);
      await shows(b, "Send your move");
      await b.click("#side [data-move=paper]");
      await b.click("[data-act=send-move]");
      await press(b);
      await shows(b, "Your move is in");
      await open(c); // player 1 in a browser that has never been here
      await c.click("#side [data-act=connect]");
      await press(c, "1");
      await c.until("/Reveal now/.test(document.querySelector('#side').innerText)");
      await c.click("#side .urgent [data-act=open]");
      await shows(c, "Your move isn't in this browser");
      await c.click("[data-act=restore-wallet]");
      await press(c);
      await c.click("[data-act=reveal]");
      await press(c);
      await shows(c, "Draw");
      await shows(a, "Draw");
      assert.deepEqual(c.seen.errors, []);
    } finally { await c.end(); }
  });

  it("the backup code, with a wallet that never signs: saved as a file, then the move is posted", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "otp-code-"));
    const c = await chrome();
    try {
      await c.cdp("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: folder });
      await open(c);
      await c.click("[data-act=post]");
      await c.click("#side [data-move=rock]");
      await c.click("[data-act=send-post]");
      await press(c, "3");
      await shows(c, "First, a backup");
      await c.click("[data-act=backup-code]");
      await shows(c, "Keep this code");
      assert.ok(await noWallet(c));
      await c.click("[data-act=saved-code]"); // not saved yet
      await shows(c, "Keep this code");
      await c.click("[data-act=save-code]");
      await says(c, "I saved it");
      const code = await c.run("document.querySelector('#side .link').value");
      let saved = "";
      for (let i = 0; i < 50 && !saved; i++) { saved = await readFile(path.join(folder, "open-trade-backup-code.txt"), "utf8").catch(() => ""); await new Promise((r) => setTimeout(r, 100)); }
      assert.ok(saved.startsWith(code), "the file holds the code");
      await c.click("[data-act=saved-code]");
      await shows(c, "Backed up");
      await c.click("[data-act=send-post]");
      await press(c);
      await shows(c, "Posted");
      await c.click("[data-act=cancel]");
      await press(c);
      await shows(c, "Taken back");
      assert.deepEqual(c.seen.errors, []);
    } finally { await c.end(); await rm(folder, { recursive: true, force: true }); }
  });

  it("the wallet window is in the middle, Esc closes it, and nothing was asked", async () => {
    const c = await chrome({ size: [1200, 900] });
    try {
      await open(c);
      await c.run(`dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: { info: { uuid: "x", name: "Second Wallet", rdns: "second.test" }, provider: { request: () => new Promise(() => {}), on() {} } } })); 1`);
      await c.click("#side [data-act=connect]");
      await says(c, "Which wallet?");
      const [x, y] = await c.run("(() => { const r = document.querySelector('#ask').getBoundingClientRect(); return [r.x + r.width / 2 - innerWidth / 2, r.y + r.height / 2 - innerHeight / 2]; })()");
      assert.ok(Math.abs(x) < 10 && Math.abs(y) < 10, `${x} ${y}`);
      await c.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await c.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await c.until("!document.querySelector('#ask').open");
      assert.ok(await noWallet(c));
    } finally { await c.end(); }
  });

  it("cancel gives everything back, and a full board is filtered and paged", async () => {
    await open(a);
    await post(a, "rock");
    await a.click("[data-act=cancel]");
    await press(a);
    await shows(a, "Taken back");
    const core = local.chain.contract("TradeCore", local.chain.deployment.core, await local.chain.rpc.getSigner(5));
    const coder = ethers.AbiCoder.defaultAbiCoder();
    for (let i = 0; i < 12; i++) {
      const player = await local.chain.rpc.getSigner(5 + (i % 6));
      const stake = ethers.parseEther(i % 3 ? "0.001" : "0.01");
      await core.connect(player).post(local.chain.deployment.board, stake, coder.encode(["uint32", "bytes32", "bytes32"], [86400, ethers.hexlify(ethers.randomBytes(32)), ethers.ZeroHash]), { value: stake + stake / 10n });
    }
    await open(a);
    const stakes = (p) => p.run("[...document.querySelectorAll('.card b')].map((e) => e.textContent)");
    await a.until("document.querySelectorAll('.card').length === 5", 30_000);
    await says(a, "1/3");
    await says(a, "12 open · all loaded");
    assert.match(await a.run("document.querySelector('.card .clock').textContent"), /^(6 d 23|7 d 0) h$/);
    await a.click("[data-act=page][data-value='2']");
    await says(a, "2/3");
    await a.click("[data-act=sort][data-value=stake]");
    await says(a, "1/3");
    assert.deepEqual(await stakes(a), ["0.01", "0.01", "0.01", "0.01", "0.001"]);
    await a.click("[data-act=sort][data-value=stake]"); // the other way round
    assert.deepEqual(await stakes(a), Array(5).fill("0.001"));
    await a.click("[data-act=filter]");
    await a.click("#from");
    await a.keys("0.005");
    assert.deepEqual(await a.run("[document.activeElement.id, document.activeElement.value]"), ["from", "0.005"], "the field stays in use while the page counts");
    await says(a, "Show 4");
    await a.click("#poster");
    await a.keys((await local.chain.rpc.getSigner(5)).address.slice(0, 8));
    await says(a, "Show 2");
    await a.click("[data-act=board]");
    await a.until("document.querySelectorAll('.card').length === 2");
    assert.deepEqual(await stakes(a), ["0.01", "0.01"]);
    await a.click("[data-act=filter]");
    await a.click("[data-act=clear-filter]");
    await says(a, "Show 12");
    await a.click("[data-act=board]");
  });

  it("stats, ranking and both votes", async () => {
    await a.click("[data-mode=free]");
    await a.until("document.querySelector('.live')");
    assert.match(await a.run("document.querySelector('.live').innerText.replace(/\\s+/g, ' ')"), /people online ≈ \d+ open challenges 12 test ETH in them 0\.048 biggest open stake 0\.01 games finished 4 latest result Draw, both paper/);
    await a.click("[data-tab=stats]");
    const list = async (p) => Object.fromEntries(await p.run(`[...document.querySelectorAll(".group dl div")].map((d) => [d.querySelector("dt").textContent, d.querySelector("dd").textContent])`));
    assert.deepEqual(await list(a), { Open: "12", "Waiting for a move": "0", "Waiting for reveal": "0", Finished: "4", Draws: "1", "Missed deadlines": "1" });
    await a.click("[data-value=moves]");
    assert.deepEqual(await list(a), { Rock: "2", Paper: "3", Scissors: "1" });
    await a.click("[data-value=people]");
    await a.until("/Votes with a wallet\\s+0/.test(document.body.innerText) && /Free votes\\s+≈ 0/.test(document.body.innerText)");
    assert.match(await a.text(), /from the chain\. ≈ is approximate/i);
    await a.click("[data-tab=leaders]");
    await says(a, "2 wallets");
    const rows = await a.run("[...document.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent))");
    assert.deepEqual(rows.map((r) => [r[0], r[2], r[3], r[4]]), [["1", "+0.001", "4", "2"], ["2", "−0.001", "4", "1"]].map((r) => r));
    assert.match(await a.run("document.querySelector('tfoot').innerText"), /You/);
    await a.click("[data-tab=vote]");
    const { QUESTION } = { QUESTION: await local.chain.contract("Poll", local.chain.deployment.poll, local.chain.rpc).QUESTION() };
    assert.equal(await a.run("document.querySelector('.question').textContent"), QUESTION);
    assert.equal(await a.run("document.querySelectorAll('.actions [aria-pressed=true]').length"), 0);
    assert.doesNotMatch(await a.text(), /% yes/); // no results before voting
    await a.click("[data-act=yes]");
    await says(a, "1 vote found, unverified");
    await a.click("[data-act=vote-wallet]");
    await a.click("[data-act=no]");
    await press(a);
    await says(a, "1 vote, one per wallet");
    await a.reload();
    await a.click("[data-tab=vote]");
    await says(a, "Thanks for voting");
    assert.equal(local.relay.kept.size, 1);
  });

  it("a whole game for a stake typed by hand, in both browsers: below the least is refused, the rest is paid to the last digit", async () => {
    await open(b); // Firefox posts
    await b.click("[data-act=post]");
    await b.click("#side [data-move=rock]");
    await b.click("#side [data-act=other-stake]");
    await b.click("#stake");
    await b.keys("0.00005");
    await says(b, "The least is 0.0001");
    assert.equal(await b.run("document.querySelectorAll('#side [data-act=send-post]').length"), 0);
    await b.click("#side [data-act=stake]");
    await b.click("#side [data-act=other-stake]");
    await b.click("#stake");
    await b.keys("0.00137");
    assert.deepEqual(await b.run("[document.activeElement.id, document.activeElement.value]"), ["stake", "0.00137"]);
    await says(b, "You pay 0.001507 test ETH");
    await b.click("#side [data-act=send-post]");
    await press(b);
    await shows(b, "Posted");
    await open(a);
    await a.until("document.querySelector('.card b')?.textContent === '0.00137'");
    await a.click(".card [data-act=take]");
    await shows(a, "Claim it for 0.00137");
    assert.match(await a.text(), /(6 d 23|7 d 0) h left to take it/);
    await a.click("[data-act=claim]");
    await press(a);
    await shows(a, "Send your move");
    await a.click("[data-move=paper]");
    await a.click("[data-act=send-move]");
    await press(a);
    await shows(a, "Your move is in");
    await shows(b, "Reveal now");
    await b.click("[data-act=reveal]");
    await press(b);
    await shows(b, "You lose");
    await shows(a, "You win");
    const color = (p) => p.run("getComputedStyle(document.querySelector('.is-win h1, .is-lose h1')).color");
    assert.deepEqual([await color(a), await color(b)], ["rgb(79, 220, 134)", "rgb(255, 122, 122)"]);
    await says(a, "0.00274 is yours");
  });

  it("nothing broke the page's own rules, and only this computer was contacted", async () => {
    for (const p of [a, b]) {
      assert.deepEqual(p.seen.errors.filter((e) => !/WebSocket|can.t establish a connection|connection to ws/i.test(e)), [], p.name);
      for (const url of p.seen.urls) assert.match(url, /^(http|ws):\/\/127\.0\.0\.1:\d+\/|^about:blank|^data:/, p.name);
    }
  });
});
