// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Writes the files other software loads: abi/*.json from the compiled contracts and deployments.json from deployments/. With --check it only compares.
import fs from "node:fs";
import path from "node:path";
import { ROOT, artifact } from "../lib/chain.js";

const CONTRACTS = ["TradeCore", "OpenRps", "Poll", "RockPaperScissors", "Jury", "Delivery"];
const read = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, "deployments", file), "utf8"));

const version = (file, name, status) => {
  const { deployedAt, contracts, details, settings } = read(file);
  return {
    version: name, status, gitTag: name, deployedAt, audited: false,
    contracts: Object.fromEntries(Object.entries(contracts).map(([contract, address]) => [contract, {
      address, deployedInBlock: details[contract].block, transaction: details[contract].transaction, constructorArgs: details[contract].args,
      ...(status === "current" ? { abi: `abi/${contract}.json` } : {}),
    }])),
    settings,
  };
};

const files = Object.fromEntries(CONTRACTS.map((name) => [`abi/${name}.json`, artifact(name).abi]));
files["deployments.json"] = {
  protocol: "Open Trade Protocol",
  warning: "Test network only. Not audited. Never use real money.",
  networks: {
    84532: {
      name: "Base Sepolia", testnet: true, nativeCurrency: { name: "Test ETH", symbol: "ETH", decimals: 18 },
      rpcUrls: ["https://sepolia.base.org", "https://base-sepolia-rpc.publicnode.com"], explorer: "https://base-sepolia.blockscout.com",
      current: "testnet-v2",
      versions: [version("84532.json", "testnet-v2", "current"), version("84532-testnet-v1.json", "testnet-v1", "superseded")],
    },
  },
};

const old = Object.keys(files).filter((file) => {
  const at = path.join(ROOT, file), text = `${JSON.stringify(files[file], null, 2)}\n`;
  if (fs.existsSync(at) && fs.readFileSync(at, "utf8") === text) return false;
  if (!process.argv.includes("--check")) { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, text); }
  return true;
});
if (!old.length) console.log("abi/ and deployments.json match the code.");
else if (process.argv.includes("--check")) { console.error(`Out of date: ${old.join(", ")}. Run: npm run export`); process.exitCode = 1; }
else console.log(`Written: ${old.join(", ")}`);
