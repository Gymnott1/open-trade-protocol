import { defineConfig } from "hardhat/config";
import toolbox from "@nomicfoundation/hardhat-toolbox-mocha-ethers";

const solidity = {
  version: "0.8.26",
  settings: {
    viaIR: true,
    optimizer: { enabled: true, runs: 200 },
    evmVersion: "paris",
  },
};

export default defineConfig({
  plugins: [toolbox],
  networks: {
    // Only used to check source code on the explorer. The scripts in scripts/ connect by themselves.
    baseSepolia: { type: "http", chainType: "op", chainId: 84532, url: "https://sepolia.base.org" },
  },
  // Public deployments and verification use "production". If it is left out, Hardhat fills it in
  // without the settings above, and the deployed code is not the code that was tested.
  solidity: { profiles: { default: solidity, production: { ...solidity, isolated: true } } },
});
