// A small client for the open board, without our website. Needs only ethers, abi/ and an address from deployments.json.
// Copy it into your own app. The numbered rules are explained in docs/integrate.md.
import fs from "node:fs";
import { ethers } from "ethers";

const load = (file) => JSON.parse(fs.readFileSync(new URL(`../../${file}`, import.meta.url), "utf8"));
export const ABI = { core: load("abi/TradeCore.json"), board: load("abi/OpenRps.json") };
export const deployments = load("deployments.json");

export const MOVES = { rock: 1, paper: 2, scissors: 3 };
export const STATE = ["none", "funding", "active", "closed", "posted"];
export const [HOURS4, HOURS24] = [4 * 3600, 24 * 3600];
const coder = ethers.AbiCoder.defaultAbiCoder();

/** Where the contracts are, from deployments.json. */
export function current(chainId) {
  const network = deployments.networks[chainId];
  if (!network) throw new Error(`Chain ${chainId} has no deployment`);
  const { contracts } = network.versions.find((v) => v.version === network.current);
  return { chainId: Number(chainId), rpcUrls: network.rpcUrls, core: contracts.TradeCore.address, board: contracts.OpenRps.address };
}

// ---- the hidden move ----
/** The exact text a wallet signs. Another letter gives another signature, and then other apps can't open the move. */
export const backupMessage = ({ board, chainId }) => "Open Trade Protocol, test network\n\nThis opens my hidden moves.\n\n"
  + "Sign it only on the site where you play. Whoever has this signature can see your hidden moves and beat you. It cannot move money out of your wallet.\n\n"
  + `Board ${board.toLowerCase()} on chain ${chainId}`;

/** Asks twice. Wallets that sign differently each time can't bring a move back, so they get a random code that the player must keep. */
export async function backupKey(signer, where) {
  const [one, two] = [await signer.signMessage(backupMessage(where)), await signer.signMessage(backupMessage(where))];
  return one === two ? { kind: "wallet", key: ethers.id(one) } : { kind: "code", key: ethers.hexlify(ethers.randomBytes(32)) };
}
export const secretFor = (key, label) => ethers.id(`${key} ${label}`);
export const fingerprint = ({ board, chainId }, poster, window, move, secret) => ethers.keccak256(
  coder.encode(["address", "uint256", "address", "uint32", "uint8", "bytes32"], [board, chainId, poster, window, move, secret]));

/** Math.random can be guessed. 255 is left out, because 256 doesn't divide by 3. */
export function randomMove() {
  let n;
  do { [n] = ethers.randomBytes(1); } while (n > 254);
  return 1 + (n % 3);
}

export class OpenRps {
  /** `readers`: your own connections to the chain, more than one if you can. `signer`: the player's wallet. `save(record)`: keeps a hidden move for good. */
  constructor({ core, board, chainId, readers, signer = null, save = null }) {
    Object.assign(this, { where: { board, chainId: Number(chainId) }, readers, signer, save });
    this.core = new ethers.Contract(core, ABI.core, signer ?? readers[0]);
    this.board = new ethers.Contract(board, ABI.board, signer ?? readers[0]);
  }

  /** The chain's own clock. A device's clock may be wrong, and deadlines follow the chain. */
  async now(reader = this.readers[0]) { return (await reader.getBlock("latest")).timestamp; }

  async page(before = 0, count = 100, reader = this.readers[0]) {
    return (await this.board.connect(reader).page(before, count)).map((e) => ({
      id: e.id, state: STATE[Number(e.state)], poster: e.poster, taker: e.taker === ethers.ZeroAddress ? null : e.taker, stake: e.stake, window: Number(e.window),
      takeBy: Number(e.takeBy), move: Number(e.move), shown: Number(e.shown), due: Number(e.due), postedIn: Number(e.postedIn), fingerprint: e.fingerprint,
    }));
  }
  async game(id, reader) { return (await this.page(BigInt(id) + 1n, 1, reader))[0]; }

  /** Challenges someone can still take, from the newest `depth` trades. */
  async open(depth = 100) {
    const now = await this.now();
    return (await this.page(0, depth)).filter((g) => g.state === "posted" && g.takeBy > now);
  }

  // ---- sending ----
  /** Tries it for free first, so a player never pays for a transaction that can't work. Waits until it is in a block. */
  async send(contract, name, ...args) {
    try { await contract[name].staticCall(...args); } catch (e) { throw new Error(e.reason ?? e.shortMessage ?? e.message); }
    const sent = await contract[name](...args);
    const receipt = await sent.wait();
    if (receipt.status !== 1) throw new Error(`${name} failed`);
    return receipt;
  }

  /** Rule 1: the move and its secret are kept before anything is paid. Without them the poster loses by deadline. */
  async post({ move, stake, window = HOURS24, key }) {
    if (!this.save) throw new Error("save() is needed: a hidden move that isn't kept is a lost stake");
    const poster = await this.signer.getAddress(), label = ethers.hexlify(ethers.randomBytes(32)), secret = secretFor(key, label);
    const print = fingerprint(this.where, poster, window, move, secret);
    await this.save({ fingerprint: print, move, secret, label, window, poster });
    const data = coder.encode(["uint32", "bytes32", "bytes32"], [window, print, label]);
    const receipt = await this.send(this.core, "post", this.where.board, stake, data, { value: stake + stake / 10n });
    const event = receipt.logs.map((l) => this.board.interface.parseLog(l)).find((l) => l?.name === "Challenge");
    return { id: event.args.id, move, secret, window };
  }

  /** Rule 2: the claim names the fingerprint the player saw, and shows no move. */
  claim(game) {
    return this.send(this.core, "take", game.id, this.where.board, coder.encode(["bytes32"], [game.fingerprint]), { value: game.stake });
  }

  /** Rule 3: only once the claim is in a block, plus one. Before that the poster could still cancel after seeing the move. */
  async play(id, move) {
    const { claimedIn } = await this.board.connect(this.readers[0]).game(id);
    if (claimedIn === 0n) throw new Error("claim first");
    for (let tries = 0; BigInt(await this.readers[0].getBlockNumber()) <= claimedIn; tries++) {
      if (tries > 600) throw new Error("no new block");
      await new Promise((r) => setTimeout(r, 200));
    }
    return this.send(this.board, "play", id, move);
  }

  /** Rule 4: the secret leaves this device only after every working reader shows the taker's move. Whoever has it earlier can take the challenge and win. */
  async reveal(id, move, secret) {
    const seen = (await Promise.all(this.readers.map((r) => this.game(id, r).catch(() => null)))).filter(Boolean);
    if (!seen.length || !seen.every((g) => g.move > 0)) throw new Error("too early: not every server shows the taker's move");
    return this.send(this.board, "reveal", id, move, secret);
  }

  finish(id) { return this.send(this.board, "finish", id); }
  cancel(id) { return this.send(this.core, "cancel", id); }
  withdraw() { return this.send(this.core, "withdraw"); }
  owed(address) { return this.core.connect(this.readers[0]).balances(address); }

  /** Gets a hidden move back on another device: the label is in the event of the post, and there are only three moves to try. */
  async recover(id, key) {
    const game = await this.game(id);
    const [event] = await this.board.connect(this.readers[0]).queryFilter(this.board.filters.Challenge(id), game.postedIn, game.postedIn);
    const secret = secretFor(key, event.args.label);
    const move = [1, 2, 3].find((m) => fingerprint(this.where, game.poster, game.window, m, secret) === game.fingerprint);
    return move ? { move, secret } : null;
  }
}
