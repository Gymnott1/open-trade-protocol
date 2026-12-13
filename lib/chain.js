import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
// Where deployments/ and .secrets/ live. Tests point this at a temporary folder.
const STATE = process.env.STATE_DIR ?? ROOT;

// Test networks only. Mainnets are left out on purpose.
const NETWORKS = { 31337: "local chain", 84532: "Base Sepolia" };

/** An error whose message is meant for the player, without a stack trace. */
export class UserError extends Error {}

/** Connect using .env, and pick the wallet: PRIVATE_KEY, or on a local chain account number PLAYER. */
export async function connect(defaultPlayer) {
  const envFile = path.join(ROOT, ".env");
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
  const url = process.env.RPC_URL || "http://127.0.0.1:8545";
  const provider = new ethers.JsonRpcProvider(url, undefined, { cacheTimeout: -1, staticNetwork: true });
  let chainId;
  try {
    chainId = Number(await provider.send("eth_chainId", []));
  } catch {
    provider.destroy();
    throw new UserError(`No chain answers at ${new URL(url).origin}. For a local game, run: npm run chain`);
  }
  if (!NETWORKS[chainId]) {
    provider.destroy();
    throw new UserError(`Chain ${chainId} is not a supported test network. Test money only.`);
  }

  const player = process.env.PLAYER ?? defaultPlayer;
  let wallet;
  if (chainId === 31337 && player !== undefined) {
    if (!/^\d{1,2}$/.test(player) || Number(player) > 19) throw new UserError("PLAYER must be a number from 0 to 19.");
    wallet = await provider.getSigner(Number(player)); // the local chain holds these test keys itself
  } else if (process.env.PRIVATE_KEY) {
    try {
      wallet = new ethers.Wallet(process.env.PRIVATE_KEY, provider);
    } catch {
      throw new UserError("PRIVATE_KEY in .env is not a valid key."); // never print the key
    }
  } else {
    throw new UserError(chainId === 31337
      ? "Say who you are first, for example: export PLAYER=1"
      : "Put the PRIVATE_KEY of a test wallet in .env (see .env.example). Never share it.");
  }
  return { provider, wallet, address: await wallet.getAddress(), chainId, networkName: NETWORKS[chainId] };
}

export function artifact(name) {
  const file = path.join(ROOT, "artifacts", "contracts", `${name}.sol`, `${name}.json`);
  if (!fs.existsSync(file)) throw new UserError("The contracts are not compiled. Run: npm run compile");
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

const deploymentFile = (chainId) => path.join(STATE, "deployments", `${chainId}.json`);

export function readDeployment(chainId) {
  const file = deploymentFile(chainId);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined;
}

export function writeDeployment(chainId, record) {
  const file = deploymentFile(chainId);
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
