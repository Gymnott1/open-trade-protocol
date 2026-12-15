// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Plays one full game on Base Sepolia between your wallet and a second test wallet kept in .player2/.
// Every step runs scripts/play.js, exactly as two people on two computers would.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ethers } from "ethers";
import { ROOT, STATE, TESTNET, UserError, connect, isLowFunds, readDeployment, writeDeployment } from "../lib/chain.js";

const STAKE = "0.0001";
const GAS = 500_000n; // more than player 2 uses in a whole game
const SECOND = path.join(STATE, ".player2");

function run(who, script, ...args) {
  console.log(`\n[${who}] node scripts/${script} ${args.join(" ")}`);
  const env = { ...process.env, STATE_DIR: who === "player 1" ? STATE : SECOND };
  delete env.PLAYER;
  delete env.PRIVATE_KEY; // each player reads only their own .env
  let status, stdout, stderr;
  for (let attempt = 0; attempt < 6; attempt++) {
    ({ status, stdout, stderr } = spawnSync(process.execPath, [path.join(ROOT, "scripts", script), ...args], { env, encoding: "utf8" }));
    process.stdout.write(stdout + stderr);
    // Only this error means that nothing was sent, so only then is it safe to repeat the step.
    if (status === 0 || !stderr.startsWith("No chain answers")) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
  }
  if (status !== 0) throw new UserError(`Stopped: ${who} could not run ${args[0] ?? script}.`);
  return stdout;
}

async function main() {
  const { provider, wallet, address, confirmations, link } = await connect({ testnet: true });
  let second;
  try {
    const record = readDeployment(TESTNET);
    if (!record) throw new UserError("Deploy first: npm run deploy:testnet");
    fs.mkdirSync(SECOND, { recursive: true, mode: 0o700 });
    writeDeployment(TESTNET, record, SECOND);
    second = /0x[0-9a-fA-F]{40}/.exec(run("player 2", "wallet.js"))[0];
    if (second === address) throw new UserError("Both players have the same wallet.");
    const has = await provider.getBalance(second);
    const needs = ethers.parseEther(STAKE) + GAS * (await provider.getFeeData()).maxFeePerGas;
    if (has < needs) {
      const sent = await wallet.sendTransaction({ to: second, value: needs - has });
      console.log(`\nSent player 2 ${ethers.formatEther(needs - has)} test ETH: ${link("tx", sent.hash)}`);
      await sent.wait(confirmations);
    }
  } finally {
    provider.destroy();
  }
  const id = /Created game (\d+)/.exec(run("player 1", "play.js", "new", second, "--stake", STAKE))[1];
  run("player 1", "play.js", "join", id);
  run("player 2", "play.js", "join", id);
  run("player 1", "play.js", "start", id);
  run("player 1", "play.js", "commit", id, "rock");
  run("player 2", "play.js", "commit", id, "scissors");
  run("player 1", "play.js", "reveal", id);
  run("player 2", "play.js", "reveal", id);
  run("player 1", "play.js", "resolve", id);
  run("player 1", "play.js", "withdraw");
  run("player 2", "play.js", "status", id);
}

main().catch((e) => {
  console.error(e instanceof UserError ? e.message
    : isLowFunds(e) ? "Your wallet does not have enough test ETH. See PLAY.md for faucets."
    : `Something went wrong: ${e.shortMessage ?? e.message}`);
  process.exitCode = 1;
});
