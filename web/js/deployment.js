// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Where the contracts are: testnet-v2 on Base Sepolia, a test network. The same addresses as in deployments/84532.json; a test compares them.
// The page asks the first server in `rpcs`, and the next one if it fails. index.html repeats these in its content security policy.
// null would mean: not deployed, so test money, stats, ranking and vote stay closed. `npm run local` answers with the chain on your own computer instead.
export default {
  chainId: 84532,
  name: "Base Sepolia",
  rpcs: ["https://sepolia.base.org", "https://base-sepolia-rpc.publicnode.com"],
  explorer: "https://base-sepolia.blockscout.com",
  core: "0x0eebAeeCB1D4C850aF3270fcAbF4329bD9a066B4",
  board: "0xbCDE6f56bf3d99ef053FbDDaeCb45403586E5219",
  poll: "0xeDdb0ad308d32A1d66faaA94599184be7e0C82A9",
};
