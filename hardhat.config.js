import { defineConfig } from "hardhat/config";
import toolbox from "@nomicfoundation/hardhat-toolbox-mocha-ethers";

export default defineConfig({
  plugins: [toolbox],
  networks: {
    // Only used to check source code on the explorer. The scripts in scripts/ connect by themselves.
    baseSepolia: { type: "http", chainType: "op", chainId: 84532, url: "https://sepolia.base.org" },
  },
  solidity: {
    version: "0.8.26",
    settings: {
      viaIR: true,
      optimizer: { enabled: true, runs: 200 },
      evmVersion: "paris",
    },
  },
});
