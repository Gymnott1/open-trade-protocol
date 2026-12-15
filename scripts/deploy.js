// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Deploys all the contracts and records them in deployments/<chain id>.json.
// Local chain by default; --testnet uses Base Sepolia and the wallet in .env.
import { ethers } from "ethers";
import { UserError, artifact, connect, isLowFunds, readDeployment, writeDeployment } from "../lib/chain.js";

const seconds = (name, fallback) => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value <= 0) throw new UserError(`${name} must be a whole number of seconds.`);
  return value;
};
const ether = (name, fallback) => {
  try {
    return ethers.parseEther(process.env[name] ?? fallback);
  } catch {
    throw new UserError(`${name} must be an amount in ETH, such as 0.001.`);
  }
};

async function main() {
  const testnet = process.argv.includes("--testnet");
  const { provider, wallet, address, chainId, networkName, confirmations, link } =
    await connect(testnet ? { testnet } : { defaultPlayer: "0" });
  try {
    if (testnet && readDeployment(chainId) && !process.argv.includes("--force"))
      throw new UserError(`Already deployed to ${networkName}. Use --force to deploy again and replace the record.`);

    const settings = {
      jurorStake: ether("JUROR_STAKE", "0.001"),
      disputeDeposit: ether("DISPUTE_DEPOSIT", "0.003"), // the minimum; a delivery dispute costs 2% of the price if that is more
      juryWindow: seconds("JURY_WINDOW", 3600),
      answerWindow: seconds("ANSWER_WINDOW", 24 * 3600),
      riderWait: seconds("RIDER_WAIT", 3600),
    };
    console.log(`Deploying to ${networkName} from ${address}`);
    const signer = new ethers.NonceManager(wallet); // counts transactions itself: public nodes can lag behind
    const contracts = {};
    const details = {};
    const deploy = async (name, ...args) => {
      const { abi, bytecode } = artifact(name);
      const contract = await new ethers.ContractFactory(abi, bytecode, signer).deploy(...args);
      const receipt = await contract.deploymentTransaction().wait(confirmations);
      contracts[name] = contract.target;
      details[name] = { args: args.map(String), transaction: receipt.hash, block: receipt.blockNumber };
      console.log(`  ${name.padEnd(18)} ${contract.target}`);
      if (link("tx", receipt.hash)) console.log(`    ${link("tx", receipt.hash)}`);
      return contract.target;
    };
    const TradeCore = await deploy("TradeCore");
    await deploy("RockPaperScissors", TradeCore);
    const Jury = await deploy("Jury", settings.jurorStake, settings.disputeDeposit, settings.juryWindow, settings.answerWindow);
    await deploy("Delivery", TradeCore, Jury, settings.riderWait);
    await deploy("OpenRps", TradeCore);
    await deploy("Poll");

    const file = writeDeployment(chainId, {
      chainId, network: networkName, deployer: address, deployedAt: new Date().toISOString(),
      contracts, details,
      settings: {
        ...settings,
        jurorStake: ethers.formatEther(settings.jurorStake),
        disputeDeposit: ethers.formatEther(settings.disputeDeposit),
      },
    });
    console.log(`Saved to ${file}`);
  } finally {
    provider.destroy();
  }
}

main().catch((e) => {
  console.error(e instanceof UserError ? e.message
    : isLowFunds(e) ? "Your wallet does not have enough test ETH. See PLAY.md for faucets."
    : `Deployment failed: ${e.shortMessage ?? e.message}`);
  process.exitCode = 1;
});
