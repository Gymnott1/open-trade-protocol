// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Plays one full game of the open board on Base Sepolia, between your wallet (poster) and the test wallet in .player2/ (taker).
// It uses the website's own code for everything a player does, and continues a game that was interrupted.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { ethers } from "ethers";
import { ROOT, STATE, TESTNET, UserError, connect, isLowFunds, readDeployment } from "../lib/chain.js";
import { Chain, GAS, STATE as GAME } from "../web/js/chain.js";
import { HOURS4, Money, status } from "../web/js/money.js";

const STAKE = ethers.parseEther("0.0001");
const SECOND = path.join(STATE, ".player2");
const MOVES = { poster: "rock", taker: "paper" }; // the taker wins, so the poster gets the deposit back and both collect
const PATIENCE = 10 * 60_000;
const eth = ethers.formatEther;

/** Player 2's key stays in this process; nothing prints it. */
function secondWallet(provider) {
  fs.mkdirSync(SECOND, { recursive: true, mode: 0o700 });
  const env = { ...process.env, STATE_DIR: SECOND };
  const made = spawnSync(process.execPath, [path.join(ROOT, "scripts", "wallet.js")], { env, encoding: "utf8" });
  if (made.status !== 0) throw new UserError("Could not make or read the wallet of player 2.");
  return new ethers.Wallet(/^PRIVATE_KEY=[ \t]*["']?([^\s"'#]+)/m.exec(fs.readFileSync(path.join(SECOND, ".env"), "utf8"))[1], provider);
}

/** What a website sees of a browser wallet. */
const asWallet = (wallet, sent) => ({
  async request({ method, params = [] }) {
    if (method === "eth_accounts" || method === "eth_requestAccounts") return [wallet.address];
    if (method !== "eth_sendTransaction") return wallet.provider.send(method, params);
    const [{ gas, from, chainId, ...t }] = params;
    const { hash } = await wallet.sendTransaction({ ...t, gasLimit: gas });
    sent.push(hash);
    return hash;
  },
});

/** Hidden moves go to a file that git ignores and only this user can read. */
function keep(file) {
  const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  return {
    get: (name) => data[name] ?? null,
    set: (name, text) => {
      data[name] = text;
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(`${file}.new`, JSON.stringify(data), { mode: 0o600 });
      fs.renameSync(`${file}.new`, file);
    },
  };
}

async function main() {
  const stopAfter = process.argv.includes("--stop-after") ? process.argv[process.argv.indexOf("--stop-after") + 1] : null;
  const { provider, wallet, address, confirmations, link } = await connect({ testnet: true });
  try {
    const record = readDeployment(TESTNET);
    if (!record?.contracts.OpenRps) throw new UserError("Deploy first: npm run deploy:testnet");
    const { TradeCore: core, OpenRps: board, Poll: poll } = record.contracts;
    const second = secondWallet(provider);
    if (second.address === address) throw new UserError("Both players have the same wallet.");
    console.log(`Player 1: ${address} (poster)\nPlayer 2: ${second.address} (taker)`);

    const { maxFeePerGas } = await provider.getFeeData();
    const needs = STAKE + BigInt(GAS.claim + GAS.move + GAS.collect) * maxFeePerGas;
    const has = await provider.getBalance(second.address);
    if (has < needs) {
      const t = await wallet.sendTransaction({ to: second.address, value: needs - has });
      console.log(`Sent player 2 ${eth(needs - has)} test ETH: ${link("tx", t.hash)}`);
      await t.wait(confirmations);
    }

    const people = [];
    for (const [role, w] of [["poster", wallet], ["taker", second]]) {
      const sent = [];
      const money = new Money({ chain: new Chain({ chainId: TESTNET, rpcs: [process.env.RPC_URL || "https://sepolia.base.org"], core, board, poll }),
        store: keep(path.join(STATE, ".secrets", `board-${TESTNET}-${board}-${w.address}.json`.toLowerCase())) });
      await money.use(w.address, asWallet(w, sent), "script");
      people.push({ role, money, sent, me: w.address.toLowerCase(), steps: [] });
    }
    const [poster, taker] = people;
    const limit = Date.now() + PATIENCE;
    const look = async () => { for (const { money } of people) { await money.readBoard(); await money.look(); } };

    /** One step through the website's code, until the chain shows it. A failed sending is tried again, but first the chain is asked whether it arrived. */
    const step = async (who, name, key, start) => {
      await start();
      for (let tries = 1; ;) {
        await sleep(1000);
        await look();
        const job = who.money.jobs.get(key());
        if (!job) break;
        if (Date.now() > limit) throw new UserError(`Stopped: no answer after ${name}. Run this again to go on.`);
        if (job.step !== "failed") continue;
        if (job.why === "funds" || ++tries > 5) throw new UserError(`Stopped at ${name}: ${job.why} ${job.text}`);
        await sleep(5000);
        await look();
        if (who.money.jobs.has(key())) await (job.request ? who.money.again(key()) : start());
      }
      const hash = who.sent.at(-1);
      who.steps.push(hash);
      console.log(`  ${who.role.padEnd(7)} ${name.padEnd(8)} ${link("tx", hash)}`);
      if (stopAfter === name) throw new UserError(`Stopped after ${name}, as asked.`);
    };

    await look();
    const unfinished = () => [...poster.money.games.values()].find((g) => g.poster === poster.me && g.state !== GAME.CLOSED && poster.money.hidden(g)
      && (!g.taker || g.taker === taker.me) && ["open", "claimed", "reveal"].includes(status(g, poster.me, poster.money.chain.now()).is));
    const before = people.map(({ money }) => money.credit);
    let game = unfinished();
    if (game) console.log(`Going on with challenge ${game.id}`);
    else {
      if (!poster.money.backup) { poster.money.backupWithCode(); poster.money.backupSaved(); } // kept in .secrets/
      await step(poster, "post", () => "post", () => poster.money.post(MOVES.poster, STAKE, HOURS4));
      game = poster.money.games.get(poster.money.posted.id);
      console.log(`Challenge ${game.id}, stake ${eth(game.stake)} test ETH`);
    }
    const { id } = game;
    const now = (who) => { const g = who.money.games.get(id); return status(g, who.me, who.money.chain.now()).is; };
    if (now(taker) === "open") await step(taker, "claim", () => `claim:${id}`, () => taker.money.claim(taker.money.games.get(id)));
    if (now(taker) === "move") await step(taker, "move", () => `move:${id}`, () => taker.money.play(id, MOVES.taker));
    if (now(poster) === "reveal") await step(poster, "reveal", () => `reveal:${id}`, () => poster.money.reveal(poster.money.games.get(id)));
    const result = now(taker);
    if (!["win", "lose", "draw"].includes(result)) throw new UserError(`Stopped: the game ended as "${result}".`);
    console.log({ win: "Taker wins", lose: "Poster wins", draw: "Draw" }[result]);
    people.forEach((p, i) => console.log(`${p.role === "poster" ? "Poster" : "Taker"} got ${eth(p.money.credit - before[i])} test ETH`));
    for (const p of people) if (p.money.credit > 0n) await step(p, "collect", () => "collect", () => p.money.collect());
    for (const p of people) {
      const receipts = await Promise.all(p.steps.map((h) => provider.send("eth_getTransactionReceipt", [h])));
      console.log(`Fees of the ${p.role}: ${eth(receipts.reduce((sum, r) => sum + BigInt(r.gasUsed) * BigInt(r.effectiveGasPrice) + BigInt(r.l1Fee ?? 0), 0n))} test ETH in ${receipts.length} transactions`);
    }
  } finally {
    provider.destroy();
  }
}

main().catch((e) => {
  console.error(e instanceof UserError ? e.message
    : isLowFunds(e) ? "Your wallet does not have enough test ETH. See PLAY.md for faucets."
    : `Something went wrong: ${e.shortMessage ?? e.message}. Run this again to go on.`);
  process.exitCode = 1;
});
