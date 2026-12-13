// Deploys all four contracts and records their addresses in deployments/<chain id>.json.
import { ethers } from "ethers";
import { UserError, artifact, connect, readDeployment, writeDeployment } from "../lib/chain.js";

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
  const { provider, wallet, address, chainId, networkName } = await connect("0");
  try {
    if (chainId !== 31337 && readDeployment(chainId) && !process.argv.includes("--force"))
      throw new UserError(`Already deployed to ${networkName}. Use --force to deploy again and replace the record.`);

    const settings = {
      jurorStake: ether("JUROR_STAKE", "0.001"),
      disputeDeposit: ether("DISPUTE_DEPOSIT", "0.003"),
      juryWindow: seconds("JURY_WINDOW", 3600),
      answerWindow: seconds("ANSWER_WINDOW", 24 * 3600),
      riderWait: seconds("RIDER_WAIT", 3600),
    };
    console.log(`Deploying to ${networkName} from ${address}`);
    const deploy = async (name, ...args) => {
      const { abi, bytecode } = artifact(name);
      const contract = await new ethers.ContractFactory(abi, bytecode, wallet).deploy(...args);
      await contract.waitForDeployment();
      console.log(`  ${name.padEnd(18)} ${contract.target}`);
      return contract.target;
    };
    const TradeCore = await deploy("TradeCore");
    const RockPaperScissors = await deploy("RockPaperScissors", TradeCore);
    const Jury = await deploy("Jury", settings.jurorStake, settings.disputeDeposit, settings.juryWindow, settings.answerWindow);
    const Delivery = await deploy("Delivery", TradeCore, Jury, settings.riderWait);

    const file = writeDeployment(chainId, {
      chainId, network: networkName, deployer: address, deployedAt: new Date().toISOString(),
      contracts: { TradeCore, RockPaperScissors, Jury, Delivery },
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
  console.error(e instanceof UserError ? e.message : `Deployment failed: ${e.shortMessage ?? e.message}`);
  process.exitCode = 1;
});
