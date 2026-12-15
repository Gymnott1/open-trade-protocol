// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Makes a new test-only wallet in .env, or shows the address of the one already there. Never prints the key.
import fs from "node:fs";
import { ethers } from "ethers";
import { ENV_FILE, TESTNET_RPC } from "../lib/chain.js";

const text = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, "utf8") : `RPC_URL=${TESTNET_RPC}\nPRIVATE_KEY=\n`;
const key = /^PRIVATE_KEY=[ \t]*["']?([^\s"'#]+)/m.exec(text)?.[1];

if (key) {
  try {
    console.log(`Your test wallet: ${new ethers.Wallet(key).address}`);
  } catch {
    console.error(`PRIVATE_KEY in ${ENV_FILE} is not a valid key.`);
    process.exitCode = 1;
  }
} else {
  const wallet = ethers.Wallet.createRandom();
  const line = `PRIVATE_KEY=${wallet.privateKey}`;
  const updated = /^PRIVATE_KEY=.*$/m.test(text) ? text.replace(/^PRIVATE_KEY=.*$/m, line) : `${text.trimEnd()}\n${line}\n`;
  fs.writeFileSync(ENV_FILE, updated, { mode: 0o600 });
  fs.chmodSync(ENV_FILE, 0o600);
  console.log(`New test wallet: ${wallet.address}`);
  console.log(`Its key is in ${ENV_FILE}. Never share that file or send real money to this wallet.`);
}
