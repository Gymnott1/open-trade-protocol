// Publishes the source code of the Base Sepolia contracts on Blockscout and Sourcify. No account needed.
import { spawnSync } from "node:child_process";
import { ROOT, TESTNET, readDeployment } from "../lib/chain.js";

const record = readDeployment(TESTNET);
if (!record) {
  console.error("Nothing is deployed to Base Sepolia yet. Run: npm run deploy:testnet");
  process.exit(1);
}
const failed = [];
for (const [name, address] of Object.entries(record.contracts))
  for (const explorer of ["blockscout", "sourcify"]) {
    console.log(`\n${name} on ${explorer}`);
    const result = spawnSync(process.platform === "win32" ? "npx.cmd" : "npx", ["hardhat", "verify", explorer, "--network", "baseSepolia",
      "--contract", `contracts/${name}.sol:${name}`, address, ...record.details[name].args], { cwd: ROOT, stdio: "inherit" });
    if (result.status !== 0) failed.push(`${name} on ${explorer}`);
  }
if (failed.length) {
  console.error(`\nNot verified: ${failed.join(", ")}. New contracts can take a minute to show up; run this again.`);
  process.exitCode = 1;
} else console.log("\nAll contracts are verified.");
