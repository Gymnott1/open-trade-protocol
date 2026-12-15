// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
// Where .env, deployments/ and .secrets/ live. Tests and the demo's second player use another folder.
export const STATE = process.env.STATE_DIR ?? ROOT;
export const ENV_FILE = path.join(STATE, ".env");

const LOCAL = 31337;
export const TESTNET = 84532;
export const TESTNET_RPC = "https://sepolia.base.org";
const LOCAL_RPC = "http://127.0.0.1:8545";

// Test networks only. Mainnets are left out on purpose.
const NETWORKS = {
  [LOCAL]: { name: "local chain", confirmations: 1, polling: 200 },
  // Public nodes are not always in step with each other, so wait for a second block.
  [TESTNET]: { name: "Base Sepolia", confirmations: 2, polling: 2000, explorer: "https://base-sepolia.blockscout.com" },
};

/** An error whose message is meant for the player, without a stack trace. */
export class UserError extends Error {}

/**
 * Pick the chain and the wallet. PLAYER=<number> always means the local chain, which holds those test
 * keys itself. Without it, the wallet is PRIVATE_KEY from .env and the chain is Base Sepolia.
 */
export async function connect({ testnet = false, defaultPlayer } = {}) {
  const givenUrl = process.env.RPC_URL;
  const player = testnet ? undefined : (process.env.PLAYER ?? defaultPlayer);
  if (player === undefined && fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  if (player === undefined && !process.env.PRIVATE_KEY)
    throw new UserError("Say who you are first. Local game: export PLAYER=1. Testnet: npm run wallet");
  if (player !== undefined && (!/^\d{1,2}$/.test(player) || Number(player) > 19))
    throw new UserError("PLAYER must be a number from 0 to 19.");

  const url = player !== undefined ? givenUrl || LOCAL_RPC : process.env.RPC_URL || TESTNET_RPC;
  const provider = new ethers.JsonRpcProvider(url, undefined, { cacheTimeout: -1, staticNetwork: true });
  const fail = (message) => {
    provider.destroy();
    throw new UserError(message);
  };
  let chainId;
  try {
    chainId = Number(await provider.send("eth_chainId", []));
  } catch {
    fail(`No chain answers at ${new URL(url).origin}. ` + (player !== undefined
      ? "For a local game, run: npm run chain. PLAYER is set, so for the testnet first run: unset PLAYER"
      : "Check your connection, or RPC_URL in .env."));
  }
  const chain = NETWORKS[chainId];
  if (!chain) fail(`Chain ${chainId} is not a supported test network. Test money only.`);
  if (testnet && chainId !== TESTNET) fail(`This needs Base Sepolia, but RPC_URL leads to the ${chain.name}.`);
  if (player !== undefined && chainId !== LOCAL) fail(`PLAYER is only for the local chain. For ${chain.name}, run: unset PLAYER`);
  provider.pollingInterval = chain.polling;

  let wallet;
  if (player !== undefined) wallet = await provider.getSigner(Number(player));
  else {
    try {
      wallet = new ethers.Wallet(process.env.PRIVATE_KEY, provider);
    } catch {
      fail("PRIVATE_KEY in .env is not a valid key."); // never print the key
    }
  }
  return {
    provider, wallet, address: await wallet.getAddress(), chainId, networkName: chain.name,
    confirmations: chain.confirmations,
    link: (kind, id) => (chain.explorer ? `${chain.explorer}/${kind}/${id}` : undefined),
  };
}

/** Nodes word this differently, so look at the text as well as the code. */
export const isLowFunds = (e) =>
  e.code === "INSUFFICIENT_FUNDS" || /(insufficient|enough) funds/i.test(`${e.message} ${e.error?.message}`);

export function artifact(name) {
  const file = path.join(ROOT, "artifacts", "contracts", `${name}.sol`, `${name}.json`);
  if (!fs.existsSync(file)) throw new UserError("The contracts are not compiled. Run: npm run compile");
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

const deploymentFile = (chainId, folder = STATE) => path.join(folder, "deployments", `${chainId}.json`);

export function readDeployment(chainId) {
  const file = deploymentFile(chainId);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined;
}

export function writeDeployment(chainId, record, folder) {
  const file = deploymentFile(chainId, folder);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
  return file;
}

/** Move secrets, kept in a git-ignored file only this user can read. One file per game contract and player. */
export class SecretStore {
  constructor(chainId, contract, player) {
    this.file = path.join(STATE, ".secrets", `${chainId}-${contract}-${player}.json`.toLowerCase());
    this.data = fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, "utf8")) : {};
  }

  /** Every attempt is kept, so a retried commit can never overwrite the secret that reached the chain. */
  add(game, round, entry) {
    (this.data[`${game}/${round}`] ??= []).push(entry);
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const temporary = `${this.file}.${process.pid}`;
    fs.writeFileSync(temporary, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(temporary, this.file);
  }

  find(game, round, hash) {
    return this.data[`${game}/${round}`]?.find((entry) => entry.hash === hash);
  }
}
