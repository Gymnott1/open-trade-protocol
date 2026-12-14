// Lists open challenges on Base Sepolia. Reads only: no wallet, no key, no cost. Run: npm run example:list
import { ethers } from "ethers";
import { OpenRps, current } from "./open-rps.js";

const where = current(84532);
let problem;
for (const url of where.rpcUrls) { // if one public server doesn't answer, ask the next
  const reader = new ethers.JsonRpcProvider(new ethers.FetchRequest(url), where.chainId, { staticNetwork: true });
  reader._getConnection().timeout = 15_000;
  try {
    const client = new OpenRps({ ...where, readers: [reader] }), now = await client.now(), open = await client.open(100);
    console.log(`${open.length} open on Base Sepolia, board ${where.board}`);
    for (const g of open) console.log(`  #${g.id}  ${ethers.formatEther(g.stake)} test ETH  from ${g.poster}  ${Math.floor((g.takeBy - now) / 60)} minutes left`);
    problem = null;
    break;
  } catch (e) { problem = e; } finally { reader.destroy(); }
}
if (problem) { console.error(`No answer from the network: ${problem.shortMessage ?? problem.message}`); process.exitCode = 1; }
