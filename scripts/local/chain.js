// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// A test chain on this computer with the open board on it. A block every 2 seconds, as on Base Sepolia, so waiting feels real.
import { ethers } from "ethers";
import { network } from "hardhat";
import { artifact } from "../../lib/chain.js";

export async function startChain({ port = 0, seconds = 2, chainId = 31337 } = {}) {
  const server = await network.createServer({ network: "default", override: { chainId } }, "127.0.0.1", port);
  const at = await server.listen();
  const url = `http://127.0.0.1:${at.port}`;
  const rpc = new ethers.JsonRpcProvider(url, undefined, { cacheTimeout: -1, staticNetwork: true });
  rpc.pollingInterval = 100;
  const signer = await rpc.getSigner(0);
  const deploy = async (name, ...args) => {
    const { abi, bytecode } = artifact(name);
    const contract = await new ethers.ContractFactory(abi, bytecode, signer).deploy(...args);
    await contract.waitForDeployment();
    return contract.target;
  };
  const core = await deploy("TradeCore");
  const board = await deploy("OpenRps", core);
  const poll = await deploy("Poll");
  const chain = {
    url, rpc, deployment: { chainId, name: "Local test chain", rpcs: [url], core, board, poll, run: String(Date.now()) },
    contract: (name, address, player) => new ethers.Contract(address, artifact(name).abi, player),
    skip: async (s) => { await rpc.send("evm_increaseTime", [s]); await rpc.send("evm_mine", []); },
    mine: () => rpc.send("evm_mine", []),
    /** 0: every transaction at once in its own block. */
    every: async (s) => { await rpc.send("evm_setAutomine", [s === 0]); await rpc.send("evm_setIntervalMining", [s * 1000]); },
    stop: async () => { rpc.destroy(); await server.close(); },
  };
  await chain.every(seconds);
  return chain;
}
