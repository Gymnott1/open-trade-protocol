// Plays real games through scripts/deploy.js and scripts/play.js, each command in its own process.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect } from "chai";
import { network } from "hardhat";
import { ethers } from "ethers";
import { ROOT, artifact } from "../lib/chain.js";

const P1 = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const P2 = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";

describe("Command line game", function () {
  this.timeout(120_000);
  let server, url, state, rpc;

  const run = (script, args, env = {}) => new Promise((resolve) => {
    const clean = { PATH: process.env.PATH, HOME: process.env.HOME, RPC_URL: url, STATE_DIR: state, ...env };
    execFile(process.execPath, [path.join(ROOT, "scripts", script), ...args], { env: clean }, (error, stdout, stderr) =>
      resolve({ ok: !error, text: stdout + stderr }));
  });
  const ok = async (player, command) => {
    const { ok: success, text } = await run("play.js", command.split(" "), { PLAYER: String(player) });
    expect(success, `${command}: ${text}`).to.equal(true);
    return text;
  };
  const refused = async (player, command, why) => {
    const { ok: success, text } = await run("play.js", command.split(" "), { PLAYER: String(player) });
    expect(success, command).to.equal(false);
    expect(text).to.include(why);
    expect(text).not.to.match(/\bat .*\.js:\d+/); // no stack traces
  };
  const skip = async (seconds) => { await rpc.send("evm_increaseTime", [seconds]); await rpc.send("evm_mine", []); };
  const newGame = async (options = "") => {
    const id = /Created game (\d+)/.exec(await ok(1, `new ${P2}${options}`))[1];
    for (const p of [1, 2]) await ok(p, `join ${id}`);
    await ok(2, `start ${id}`);
    return id;
  };

  before(async () => {
    state = fs.mkdtempSync(path.join(os.tmpdir(), "otp-"));
    server = await network.createServer();
    const { address, port } = await server.listen();
    url = `http://${address}:${port}`;
    rpc = new ethers.JsonRpcProvider(url);
    const { ok: success, text } = await run("deploy.js", []);
    expect(success, text).to.equal(true);
  });
  after(async () => {
    rpc?.destroy();
    await server?.close();
    fs.rmSync(state, { recursive: true, force: true });
  });

  it("two players: a draw, a replay, a winner and a withdrawal", async () => {
    const id = await newGame();
    await ok(1, `commit ${id} rock`);
    await refused(1, `commit ${id} paper`, "already locked in");
    await refused(1, `reveal ${id}`, "has not locked in a move yet");
    expect(await ok(2, `status ${id}`)).to.include("move locked in").and.not.include("rock:"); // the move stays hidden
    await ok(2, `commit ${id} rock`);
    await ok(1, `reveal ${id}`);
    await refused(2, `resolve ${id}`, "has not revealed yet");
    await ok(2, `reveal ${id}`);
    expect(await ok(1, `resolve ${id}`)).to.include("Round 2 has begun");
    await ok(1, `commit ${id} paper`);
    await ok(2, `commit ${id} rock`);
    for (const p of [1, 2]) await ok(p, `reveal ${id}`);
    expect(await ok(1, `resolve ${id}`)).to.include("You won!");
    expect(await ok(1, "withdraw")).to.include(`0.02 ETH sent to ${P1}`);
    await refused(2, "withdraw", "nothing to withdraw");
  });

  it("a player whose opponent never pays can take the stake back", async () => {
    const id = /Created game (\d+)/.exec(await ok(1, `new ${P2} --stake 0.3`))[1];
    await refused(1, `cancel ${id}`, "cannot cancel");
    await ok(1, `join ${id}`);
    expect(await ok(1, `status ${id}`)).to.include(`cancel ${id}`);
    await refused(2, `cancel ${id}`, "cannot cancel"); // has not paid
    expect(await ok(1, `cancel ${id}`)).to.include("cancelled").and.include("withdraw");
    await refused(2, `join ${id}`, "not taking payments");
    expect(await ok(1, "withdraw")).to.include("0.3 ETH");
    const started = await newGame();
    await refused(1, `cancel ${started}`, "cannot cancel");
  });

  it("a silent player loses after the time runs out", async () => {
    const id = await newGame(" --window 30 --stake 0.5");
    await ok(1, `commit ${id} scissors`);
    await skip(31);
    await ok(1, `reveal ${id}`);
    await skip(31);
    expect(await ok(1, `status ${id}`)).to.include(`Next: resolve ${id}`);
    expect(await ok(1, `resolve ${id}`)).to.include("You won!");
    expect(await ok(1, "withdraw")).to.include("1.0 ETH");
  });

  it("the secret file is private, and losing it is explained", async () => {
    const id = await newGame();
    await ok(1, `commit ${id} rock`);
    await ok(2, `commit ${id} rock`);
    const folder = path.join(state, ".secrets");
    const file = path.join(folder, fs.readdirSync(folder).find((f) => f.includes(P1.toLowerCase())));
    expect(fs.statSync(file).mode & 0o777).to.equal(0o600);
    fs.renameSync(file, `${file}.lost`);
    await refused(1, `reveal ${id}`, "another computer");
    fs.renameSync(`${file}.lost`, file);
    await ok(1, `reveal ${id}`);
  });

  it("works with PRIVATE_KEY, and never prints a bad one", async () => {
    const wallet = ethers.Wallet.createRandom();
    await rpc.send("hardhat_setBalance", [wallet.address, "0xde0b6b3a7640000"]);
    const good = await run("play.js", ["new", P2], { PRIVATE_KEY: wallet.privateKey });
    expect(good.ok, good.text).to.equal(true);
    const tooMuch = await run("play.js", ["new", P2, "--stake", "5"], { PRIVATE_KEY: wallet.privateKey });
    const id = /Created game (\d+)/.exec(tooMuch.text)[1];
    const broke = await run("play.js", ["join", id], { PRIVATE_KEY: wallet.privateKey });
    expect(broke.ok).to.equal(false);
    expect(broke.text).to.include("enough test ETH");
    const bad = await run("play.js", ["status"], { PRIVATE_KEY: "0xnot-a-key" });
    expect(bad.ok).to.equal(false);
    expect(bad.text).to.include("not a valid key").and.not.include("not-a-key");
  });

  it("refuses to run on a mainnet, and says so when no chain answers", async () => {
    const mainnet = await network.createServer({ override: { chainId: 8453 } });
    const { address, port } = await mainnet.listen();
    try {
      for (const script of ["play.js", "deploy.js"]) {
        const { ok: success, text } = await run(script, ["status"], { PLAYER: "1", RPC_URL: `http://${address}:${port}` });
        expect(success).to.equal(false);
        expect(text).to.include("Chain 8453 is not a supported test network");
      }
    } finally {
      await mainnet.close();
    }
    const { text } = await run("play.js", ["status"], { PLAYER: "1", RPC_URL: "http://127.0.0.1:1" });
    expect(text).to.include("No chain answers").and.include("unset PLAYER");
  });

  it("testnet rehearsal: wallet, deploy, a full game with links, on a stand-in with Base Sepolia's chain id", async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "otp-"));
    const standIn = await network.createServer({ override: { chainId: 84532, mining: { auto: true, interval: 1000 } } });
    const { address, port } = await standIn.listen();
    const env = { STATE_DIR: folder, RPC_URL: `http://${address}:${port}` };
    const chain = new ethers.JsonRpcProvider(env.RPC_URL);
    try {
      const made = await run("wallet.js", [], env);
      const key = /PRIVATE_KEY=(0x\w+)/.exec(fs.readFileSync(path.join(folder, ".env"), "utf8"))[1];
      expect(fs.statSync(path.join(folder, ".env")).mode & 0o777).to.equal(0o600);
      const wallet = new ethers.Wallet(key).address;
      expect(made.text).to.include(wallet).and.not.include(key);
      expect((await run("wallet.js", [], env)).text).to.equal(`Your test wallet: ${wallet}\n`); // keeps the same wallet

      expect((await run("deploy.js", ["--testnet"], env)).text).to.include("enough test ETH");
      await chain.send("hardhat_setBalance", [wallet, ethers.toQuantity(ethers.parseEther("0.1"))]);
      const deployed = await run("deploy.js", ["--testnet"], env);
      expect(deployed.ok, deployed.text).to.equal(true);
      const record = JSON.parse(fs.readFileSync(path.join(folder, "deployments", "84532.json"), "utf8"));
      expect(record.details.Delivery.args).to.deep.equal([record.contracts.TradeCore, record.contracts.Jury, "3600"]);
      expect(Object.keys(record.contracts)).to.deep.equal(["TradeCore", "RockPaperScissors", "Jury", "Delivery", "OpenRps", "Poll"]);
      expect([record.details.OpenRps.args, record.details.Poll.args]).to.deep.equal([[record.contracts.TradeCore], []]);
      expect((await run("deploy.js", ["--testnet"], env)).text).to.include("Already deployed");
      expect((await run("play.js", ["status"], { ...env, PLAYER: "1" })).text).to.include("unset PLAYER");

      const game = await run("testnet-game.js", [], env);
      expect(game.ok, game.text).to.equal(true);
      expect(game.text).to.include("You won!").and.include("0.0002 ETH sent to " + wallet).and.not.include(key);
      expect(game.text.match(/https:\/\/base-sepolia\.blockscout\.com\/tx\/0x[0-9a-f]{64}/g)).to.have.length(11);

      // The open board, played by the website's own code: post, claim, move, reveal, and both collect.
      const board = await run("testnet-board.js", [], env);
      expect(board.ok, board.text).to.equal(true);
      expect(board.text).to.include("Taker wins").and.include("Poster got 0.00001").and.include("Taker got 0.0002").and.not.include(key);
      for (const step of ["post", "claim", "move", "reveal", "collect"]) expect(board.text).to.match(new RegExp(`${step} +https://base-sepolia`));
      const core = new ethers.Contract(record.contracts.TradeCore, artifact("TradeCore").abi, chain);
      const [id, second] = [await core.nextId() - 1n, /Player 2: (0x\w{40})/.exec(board.text)[1]];
      expect([await core.balances(wallet), await core.balances(second), await chain.getBalance(core)]).to.deep.equal([0n, 0n, 0n]);
      expect((await new ethers.Contract(record.contracts.OpenRps, artifact("OpenRps").abi, chain).page(id + 1n, 1))[0].shown).to.equal(1n);

      // Stopped halfway, for example by a lost connection: the next run goes on with the same challenge.
      const half = await run("testnet-board.js", ["--stop-after", "claim"], env);
      expect(half.text).to.include(`Challenge ${id + 1n}`).and.include("Stopped after claim");
      const rest = await run("testnet-board.js", [], env);
      expect(rest.ok, rest.text).to.equal(true);
      expect(rest.text).to.include(`Going on with challenge ${id + 1n}`).and.include("Taker wins");
      expect(await core.nextId()).to.equal(id + 2n);
    } finally {
      chain.destroy();
      await standIn.close();
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });
});
