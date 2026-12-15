// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Rock paper scissors from the command line. Run without arguments for help.
import { parseArgs } from "node:util";
import { ethers } from "ethers";
import { SecretStore, TESTNET, UserError, artifact, connect, isLowFunds, readDeployment } from "../lib/chain.js";
import { newSecret } from "../lib/secrets.js";

const MOVES = ["", "rock", "paper", "scissors"];
const [FUNDING, ACTIVE] = [1n, 2n];
const HELP = `Rock paper scissors. Test money only.

  new <opponent address> [--stake 0.01] [--window 600] [--rounds 3]   create a game
  join <game>                     pay your stake
  cancel <game>                   take your stake back if not everyone has paid
  start <game>                    begin once everyone has paid
  commit <game> <rock|paper|scissors>   lock in a hidden move
  reveal <game>                   show your move
  resolve <game>                  decide the round
  status [game]                   show a game, or your wallet
  withdraw                        take your winnings

Usage: node scripts/play.js <command>     Local game, first: export PLAYER=1     Testnet: unset PLAYER, see PLAY.md`;

/** Plain words for the contract's reasons. */
const REASONS = {
  "not funding": "This game is not taking payments: it already started, closed, or the 24 hours to pay are over.",
  "already funded": "You already paid for this game.",
  "cannot cancel": "You cannot cancel this game. Either everyone has paid, or you have not paid, or the game is closed. On the testnet-v1 contracts you must also wait until the 24 hours to pay are over.",
  "cannot start": "The game cannot start: someone has not paid yet, or it already started.",
  "not commit phase": "It is not time to commit: the game has not started, is over, or the commit time ran out.",
  "already committed": "You already locked in a move this round.",
  "not in game": "You are not playing in this game, or you were knocked out.",
  "others still committing": "Someone has not locked in a move yet. Wait for them, or for the commit time to run out.",
  "not reveal phase": "It is not time to reveal: the game is over or the reveal time ran out.",
  "still revealing": "Someone has not revealed yet. Wait for them, or for the reveal time to run out.",
  "not running": "This game is not running.",
  "nothing": "There is nothing to withdraw.",
  "duplicate": "Each player needs a different address.",
  "window": "The window must be from 30 to 86400 seconds.",
  "rounds": "The number of rounds must be from 1 to 10.",
  "zero amount": "The stake must be more than 0.",
  "2-10 parties": "A game needs 2 to 10 players.",
};

const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const eth = (amount) => `${ethers.formatEther(amount)} ETH`;

class Player {
  constructor(session, deployment) {
    Object.assign(this, session);
    const { TradeCore, RockPaperScissors } = deployment.contracts;
    this.core = new ethers.Contract(TradeCore, artifact("TradeCore").abi, this.wallet);
    this.rps = new ethers.Contract(RockPaperScissors, artifact("RockPaperScissors").abi, this.wallet);
    this.secrets = new SecretStore(this.chainId, RockPaperScissors, this.address);
  }

  async send(method, ...args) {
    await method.staticCall(...args); // surfaces the contract's reason before paying gas
    const sent = await method(...args);
    if (this.link("tx", sent.hash)) console.log(`Transaction: ${this.link("tx", sent.hash)}`);
    const receipt = await sent.wait(this.confirmations); // throws if the transaction failed
    return receipt;
  }

  async load(text) {
    if (!/^[1-9]\d*$/.test(text ?? "")) throw new UserError("Which game? Add its number, for example: status 1");
    const id = BigInt(text);
    const [trade, game] = await Promise.all([this.core.info(id), this.rps.game(id)]);
    if (game.players.length === 0) throw new UserError(`There is no game ${id} here.`);
    return { id, trade, game, players: [...game.players] };
  }

  async now() {
    return Math.max((await this.provider.getBlock("latest")).timestamp, Math.floor(Date.now() / 1000));
  }

  async new(opponents, { stake = "0.01", window = "600", rounds = "3" }) {
    if (opponents.length === 0) throw new UserError("Who is your opponent? Example: new 0xTheirAddress");
    for (const a of opponents) if (!ethers.isAddress(a)) throw new UserError(`${a} is not a valid address.`);
    for (const n of [window, rounds]) if (!/^\d{1,5}$/.test(n)) throw new UserError("--window and --rounds must be whole numbers.");
    let amount;
    try { amount = ethers.parseEther(stake); } catch { throw new UserError("--stake must be an amount in ETH, such as 0.01"); }
    const players = [this.address, ...opponents.map((a) => ethers.getAddress(a))];
    if (players.length > 2) console.log("Note: with 3 or more players, friends can gang up on one player. Test money only.");
    const receipt = await this.send(this.rps.create, players, amount, Number(window), Number(rounds));
    const event = receipt.logs.map((l) => this.rps.interface.parseLog(l)).find((e) => e?.name === "Created");
    console.log(`Created game ${event.args.id}: ${eth(amount)} each, ${window} seconds per phase, up to ${rounds} rounds.`);
    console.log(`Every player now runs: join ${event.args.id}`);
  }

  async join([game]) {
    const { id, trade, players } = await this.load(game);
    const seat = players.indexOf(this.address);
    if (seat < 0) throw new UserError("You are not a player in this game.");
    await this.send(this.core.fund, id, { value: trade.amounts[seat] });
    console.log(`You paid ${eth(trade.amounts[seat])} into game ${id}.`);
    const ready = await this.core.isActive(id);
    console.log(ready ? `Everyone has paid. Anyone can now run: start ${id}` : "Waiting for the other player to join.");
  }

  async cancel([game]) {
    const { id } = await this.load(game);
    await this.send(this.core.cancel, id);
    console.log(`Game ${id} is cancelled. Everyone who paid can take the stake back with: withdraw`);
  }

  async start([game]) {
    const { id } = await this.load(game);
    await this.send(this.rps.start, id);
    console.log(`Game ${id} started. Each player now runs: commit ${id} <rock|paper|scissors>`);
  }

  async commit([game, word]) {
    const { id, game: g } = await this.load(game);
    const move = MOVES.indexOf((word ?? "").toLowerCase());
    if (move < 1) throw new UserError(`Choose a move: commit ${id} rock, paper or scissors`);
    const salt = newSecret();
    const hash = await this.rps.hashMove(id, g.round, this.address, move, salt);
    await this.rps.commit.staticCall(id, hash);
    this.secrets.add(id, g.round, { move, salt, hash }); // saved before sending: losing it means losing the stake
    await this.send(this.rps.commit, id, hash);
    console.log(`Move locked in for round ${g.round}. Its secret is in ${this.secrets.file}`);
    console.log(`When everyone has committed, run: reveal ${id}`);
  }

  async reveal([game]) {
    const { id, game: g } = await this.load(game);
    const hash = await this.rps.commits(id, g.round, this.address);
    if (hash === ethers.ZeroHash) throw new UserError(`You have not locked in a move for round ${g.round}.`);
    const secret = this.secrets.find(id, g.round, hash);
    if (!secret) throw new UserError(`The secret for this move is not in ${this.secrets.file}. Was it committed from another computer?`);
    await this.send(this.rps.reveal, id, secret.move, secret.salt);
    console.log(`You revealed ${MOVES[secret.move]}. When everyone has revealed, anyone can run: resolve ${id}`);
  }

  async resolve([game]) {
    const { id } = await this.load(game);
    const receipt = await this.send(this.rps.resolve, id);
    const events = receipt.logs.map((l) => this.rps.interface.parseLog(l)).filter(Boolean);
    const finished = events.find((e) => e.name === "Finished");
    if (!finished) {
      console.log(`No winner yet. Round ${events.find((e) => e.name === "RoundStarted").args.round} has begun: commit ${id} <move>`);
      return;
    }
    const winners = [...finished.args.winners];
    const you = winners.includes(this.address);
    console.log(winners.length > 1 ? `Game over. The pot is split between ${winners.map(short).join(" and ")}.`
      : you ? "Game over. You won!" : `Game over. ${short(winners[0])} won.`);
    if (you) console.log("Take your money with: withdraw");
  }

  async status([game]) {
    if (game === undefined) {
      const [balance, owed, next] = await Promise.all(
        [this.provider.getBalance(this.address), this.core.balances(this.address), this.core.nextId()]);
      console.log(`You are ${this.address} on ${this.networkName}.`);
      console.log(`Wallet ${eth(balance)}, ready to withdraw ${eth(owed)}.`);
      const recent = Array.from({ length: Math.min(50, Number(next) - 1) }, (_, i) => next - 1n - BigInt(i));
      const games = await Promise.all(recent.map(async (id) => ((await this.rps.game(id)).players.includes(this.address) ? id : null)));
      console.log(`Your recent games: ${games.filter((id) => id !== null).join(", ") || "none"}`);
      return;
    }
    const { id, trade, game: g, players } = await this.load(game);
    const now = await this.now();
    const rows = await Promise.all(players.map(async (p) => ({
      p,
      paid: await this.core.funded(id, p),
      alive: await this.rps.alive(id, p),
      committed: (await this.rps.commits(id, g.round, p)) !== ethers.ZeroHash,
      move: Number(await this.rps.moves(id, g.round, p)),
    })));
    const me = rows.find((r) => r.p === this.address);
    const living = rows.filter((r) => r.alive);
    const left = (until) => `${Math.max(0, Number(until) - now)} seconds left`;

    let phase, next;
    if (trade.state === FUNDING) {
      phase = now > trade.fundBy ? "not everyone paid in time" : `waiting for payments, ${left(trade.fundBy)}`;
      if (me && !me.paid && now <= trade.fundBy) next = `join ${id}`;
    } else if (g.done) {
      phase = "finished";
    } else if (trade.state !== ACTIVE) {
      phase = "closed by agreement or expiry";
    } else if (g.round === 0n) {
      [phase, next] = ["everyone has paid", `start ${id}`];
    } else {
      const allIn = living.every((r) => r.committed);
      if (living.every((r) => r.move)) [phase, next] = ["everyone has revealed", `resolve ${id}`];
      else if (now > g.revealBy) [phase, next] = ["time is up", `resolve ${id}`];
      else if (!allIn && now <= g.commitBy) {
        phase = `choosing moves, ${left(g.commitBy)}`;
        if (me?.alive && !me.committed) next = `commit ${id} <rock|paper|scissors>`;
      } else {
        phase = `revealing, ${left(g.revealBy)}`;
        if (me?.alive && me.committed && !me.move) next = `reveal ${id}`;
      }
    }
    // Asks the contract, because testnet-v1 only allows this after the 24 hours to pay
    const refundable = trade.state === FUNDING && trade.pot > 0n && await this.core.cancel.staticCall(id).then(() => true, () => false);
    console.log(`Game ${id}: ${eth(trade.amounts[0])} each, pot ${eth(trade.pot)}`);
    console.log(`Round ${g.round} of at most ${g.maxRounds}: ${phase}`);
    for (const r of rows) {
      const note = trade.state === FUNDING ? (r.paid ? "paid" : "not paid yet")
        : g.done ? (r.alive ? "winner" : "out")
        : !r.alive ? "out"
        : r.move ? `revealed ${MOVES[r.move]}`
        : r.committed ? "move locked in"
        : g.round === 0n ? "paid" : "no move yet";
      console.log(`  ${r.p}${r === me ? " (you)" : ""}: ${note}`);
    }
    const owed = await this.core.balances(this.address);
    if (!next && owed > 0n) next = "withdraw";
    if (refundable) console.log(`To stop and give the stakes back: cancel ${id}`);
    console.log(next ? `Next: ${next}` : g.done || trade.state !== ACTIVE ? "Nothing for you to do." : "Waiting for the other player.");
  }

  async withdraw() {
    const amount = await this.core.balances(this.address);
    await this.send(this.core.withdraw);
    console.log(`${eth(amount)} sent to ${this.address}.`);
  }
}

const COMMANDS = ["new", "join", "cancel", "start", "commit", "reveal", "resolve", "status", "withdraw"];

async function main() {
  let parsed;
  try {
    const option = { type: "string" };
    parsed = parseArgs({ allowPositionals: true, options: { stake: option, window: option, rounds: option, help: { type: "boolean" } } });
  } catch (e) {
    throw new UserError(`${e.message}\n\n${HELP}`);
  }
  const [command, ...args] = parsed.positionals;
  if (!command || parsed.values.help) return console.log(HELP);
  if (!COMMANDS.includes(command)) throw new UserError(`Unknown command: ${command}\n\n${HELP}`);

  const session = await connect();
  try {
    const deployment = readDeployment(session.chainId);
    const missing = `The contracts are not on this ${session.networkName}. ${session.chainId === TESTNET ? "Get deployments/84532.json from whoever deployed them." : "Run: npm run deploy"}`;
    if (!deployment) throw new UserError(missing);
    if ((await session.provider.getCode(deployment.contracts.RockPaperScissors)) === "0x") throw new UserError(missing);
    await new Player(session, deployment)[command](args, parsed.values);
  } finally {
    session.provider.destroy();
  }
}

main().catch((e) => {
  const message = e instanceof UserError ? e.message
    : REASONS[e.reason] ?? (isLowFunds(e) ? "Your wallet does not have enough test ETH."
      : `Something went wrong: ${e.reason ?? e.shortMessage ?? e.message}`);
  console.error(message);
  process.exitCode = 1;
});
