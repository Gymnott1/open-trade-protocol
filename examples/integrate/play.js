// Plays one full game on a test chain inside this program: list, post, claim, move, recover, reveal, collect. Run: npm run example:play
import { ethers } from "ethers";
import { startChain } from "../../scripts/local/chain.js";
import { MOVES, OpenRps, backupKey } from "./open-rps.js";

const name = (n) => Object.keys(MOVES).find((m) => MOVES[m] === n);
const eth = ethers.formatEther;

const chain = await startChain({ seconds: 1 });
try {
  const { core, board, chainId } = chain.deployment;
  const [poster, taker] = [await chain.rpc.getSigner(1), await chain.rpc.getSigner(2)];
  const kept = new Map(); // a real app writes this to a disk, and tells the player if that fails
  const as = (signer) => new OpenRps({ core, board, chainId, readers: [chain.rpc], signer, save: async (r) => { kept.set(r.fingerprint, r); } });
  const [a, b] = [as(poster), as(taker)];

  const backup = await backupKey(poster, a.where);
  console.log(`1. The poster's hidden moves are backed up with: ${backup.kind}`);
  const { id } = await a.post({ move: MOVES.paper, stake: ethers.parseEther("0.001"), key: backup.key });
  console.log(`2. Posted challenge ${id}. On the chain is only a fingerprint`);

  const [game] = await b.open();
  console.log(`3. The taker lists open challenges: #${game.id} for ${eth(game.stake)}`);
  await b.claim(game);
  console.log("4. Claimed. The taker has paid and has 30 minutes to move");
  await b.play(game.id, MOVES.rock);
  console.log("5. The taker's move is public: rock");

  kept.clear(); // the poster's device is lost
  const found = await a.recover(id, (await backupKey(poster, a.where)).key);
  console.log(`6. The poster lost the device. The same signature brings the move back: ${name(found.move)}`);
  await a.reveal(id, found.move, found.secret);
  const [toPoster, toTaker] = [await a.owed(poster.address), await b.owed(taker.address)];
  console.log(`7. Revealed. Poster gets ${eth(toPoster)}, taker gets ${eth(toTaker)}`);
  await a.withdraw();
  console.log("8. Collected. Done");
} finally { await chain.stop(); }
