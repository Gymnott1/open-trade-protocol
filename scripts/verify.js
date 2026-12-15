// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Publishes the source code of the Base Sepolia contracts on Blockscout and Sourcify. No account needed.
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { ROOT, TESTNET, readDeployment } from "../lib/chain.js";

const record = readDeployment(TESTNET);
if (!record) {
  console.error("Nothing is deployed to Base Sepolia yet. Run: npm run deploy:testnet");
  process.exit(1);
}
// Explorers limit how often they can be asked, so go slowly and retry only what failed.
const PAUSE = 15_000;
const ROUNDS = 5;
let jobs = Object.entries(record.contracts).flatMap(([name, address]) =>
  ["blockscout", "sourcify"].map((explorer) => ({ name, address, explorer })));
for (let round = 1; jobs.length && round <= ROUNDS; round++) {
  if (round > 1) {
    console.log(`\nTrying ${jobs.length} again in ${round - 1} minute(s).`);
    await sleep((round - 1) * 60_000);
  }
  const failed = [];
  for (const job of jobs) {
    console.log(`\n${job.name} on ${job.explorer}`);
    const result = spawnSync(process.platform === "win32" ? "npx.cmd" : "npx", ["hardhat", "verify", job.explorer,
      "--network", "baseSepolia", "--contract", `contracts/${job.name}.sol:${job.name}`, job.address,
      ...record.details[job.name].args], { cwd: ROOT, stdio: "inherit" });
    if (result.status !== 0) failed.push(job);
    await sleep(PAUSE);
  }
  jobs = failed;
}
if (jobs.length) {
  console.error(`\nNot verified: ${jobs.map((j) => `${j.name} on ${j.explorer}`).join(", ")}. Run this again later.`);
  process.exitCode = 1;
} else console.log("\nAll contracts are verified.");
