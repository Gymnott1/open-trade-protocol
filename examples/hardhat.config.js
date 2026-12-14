// Settings for the examples only. The project's own contracts are read, never changed, and the build used for deployments doesn't see the examples.
// Run from the project folder: npm run test:examples
import main from "../hardhat.config.js";

export default {
  ...main,
  paths: {
    sources: { solidity: ["./contracts", "./examples/job-escrow"] },
    artifacts: "./examples/.build/artifacts",
    cache: "./examples/.build/cache",
  },
};
