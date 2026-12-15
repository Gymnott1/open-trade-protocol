// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Reads the test network through its own connection, so the site does not have to believe the player's wallet.
import { AbiCoder, encodeRlp, keccak256 } from "../vendor/eth.js";
import { ask } from "./diagnostics.js";

const abi = AbiCoder.defaultAbiCoder();
const ENTRY = ["id uint256", "state uint8", "poster address", "taker address", "stake uint256", "window uint32", "takeBy uint64",
  "move uint8", "shown uint8", "due uint64", "postedIn uint64", "fingerprint bytes32"].map((f) => f.split(" "));
const LIST = `tuple(${ENTRY.map(([name, type]) => `${type} ${name}`).join(",")})[]`;

const bytes = (text) => new TextEncoder().encode(text);
export const hashText = (text) => keccak256(bytes(text));
export const hex = (n) => `0x${BigInt(n).toString(16)}`;
const types = (signature) => signature.slice(signature.indexOf("(") + 1, -1).split(",").filter(Boolean);
/** The data of a call, such as call("play(uint256,uint8)", 7, 2). */
export const call = (signature, ...args) => hashText(signature).slice(0, 10) + abi.encode(types(signature), args).slice(2);

export const STATE = { NONE: 0, FUNDING: 1, ACTIVE: 2, CLOSED: 3, POSTED: 4 };
export const HOURS4 = 4 * 3600;
export const DAY = 24 * 3600;
export const MISSED = 4;
export const MIN_STAKE = 10n ** 14n; // 0.0001, the same as in the contract
const NOBODY = `0x${"0".repeat(40)}`;

export class Chain {
  constructor({ chainId, rpcs, core, board, poll, fetch = (...a) => globalThis.fetch(...a), clock = () => Date.now() / 1000 }) {
    Object.assign(this, { chainId, rpcs, fetch, clock, core: core.toLowerCase(), board: board.toLowerCase(), poll: poll.toLowerCase() });
    Object.assign(this, { use: 0, n: 0, block: 0, ahead: 0, blockAt: 0, blocks: 0, older: 0 });
  }

  /** Seconds on the chain's own clock. This device's clock may be wrong, and deadlines follow the chain. */
  now() { return this.clock() + this.ahead; }
  /** No new block for a minute. Deadlines keep running meanwhile. */
  get stopped() { return this.block > 0 && this.clock() - this.blockAt > 60; }

  /** Several questions in one request to one server. */
  async askOne(at, questions) {
    const first = this.n + 1;
    const body = JSON.stringify(questions.map(([method, ...params]) => ({ jsonrpc: "2.0", id: ++this.n, method, params })));
    const response = await this.fetch(this.rpcs[at], { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(10_000) });
    const answers = [await response.json()].flat();
    const found = questions.map((_, k) => answers.find((a) => a.id === first + k));
    if (found.some((a) => !a)) throw new Error(answers[0]?.error?.message ?? "no answer");
    return found.map((a) => (a.error ? new Error(a.error.message) : a.result));
  }

  /** If one server fails, the next is asked. */
  async ask(questions, from = this.use) {
    let problem;
    for (let i = 0; i < this.rpcs.length; i++) {
      const at = (from + i) % this.rpcs.length;
      try {
        const found = await this.askOne(at, questions);
        this.use = at;
        return found;
      } catch (e) { problem = e; }
    }
    throw problem;
  }

  /** The same question to every server, for when one that lies would cost money. Leaves out servers that are down, and those that stand still while another goes on. */
  async askAll(question) {
    const all = (await Promise.all(this.rpcs.map((_, at) => this.askOne(at, [["eth_getBlockByNumber", "latest", false], question]).catch(() => null))))
      .filter((a) => a && a[0]?.timestamp && !(a[1] instanceof Error));
    const going = all.filter(([block]) => this.clock() - Number(block.timestamp) < 180);
    return (going.length ? going : all).map(([block, answer]) => ({ block: block.number, answer }));
  }

  // ---- questions and how to read the answers ----
  view(to, signature, ...args) { return ["eth_call", { to, data: call(signature, ...args) }, "latest"]; }
  page(before, count) { return this.view(this.board, "page(uint256,uint256)", before, count); }
  static games(answer) {
    return abi.decode([LIST], answer)[0].map((e) => Object.fromEntries(ENTRY.map(([name, type]) => [name,
      type === "address" ? (e[name] === NOBODY ? null : e[name].toLowerCase()) : name === "stake" ? e[name] : type.startsWith("uint") ? Number(e[name]) : e[name]])));
  }

  /** Takes over the number and time of the newest block. False: this server is behind, so its answers are old. */
  seen(block) {
    const number = Number(block.number);
    if (number < this.block && ++this.older < 10) return false;
    this.older = 0;
    if (number !== this.block) {
      this.block = number;
      this.blockAt = this.clock();
      const ahead = Number(block.timestamp) - this.clock();
      // The first block we see may be an old one, if the chain stands still. Then a deadline would look later than it is.
      if (ahead < 0 && this.blocks++ === 0) return true;
      if (Math.abs(ahead - this.ahead) > 3) this.ahead = ahead; // small differences would only make countdowns jump
    }
    return true;
  }

  /** The public number in the event of a challenge, needed to work out its secret again. */
  async label(game) {
    const [logs] = await this.ask([["eth_getLogs", { address: this.board, fromBlock: hex(game.postedIn), toBlock: hex(game.postedIn),
      topics: [hashText("Challenge(uint256,address,uint256,uint32,bytes32,bytes32)"), `0x${game.id.toString(16).padStart(64, "0")}`] }]]);
    if (logs instanceof Error) throw logs;
    return logs[0] ? abi.decode(["uint256", "uint32", "bytes32", "bytes32"], logs[0].data)[3] : null;
  }

  /** The same calculation as in the contract. */
  fingerprint(poster, window, move, secret) {
    return keccak256(abi.encode(["address", "uint256", "address", "uint32", "uint8", "bytes32"], [this.board, this.chainId, poster, window, move, secret]));
  }

  // ---- what a wallet is asked to send. Gas is fixed, with room to spare, so no wallet has to guess. ----
  post(stake, window, print, label) {
    const data = abi.encode(["uint32", "bytes32", "bytes32"], [window, print, label]);
    return { to: this.core, value: hex(stake + stake / 10n), data: call("post(address,uint256,bytes)", this.board, stake, data), gas: GAS.post };
  }
  take(game) {
    return { to: this.core, value: hex(game.stake), data: call("take(uint256,address,bytes)", game.id, this.board, abi.encode(["bytes32"], [game.fingerprint])), gas: GAS.claim };
  }
  play(id, move) { return { to: this.board, data: call("play(uint256,uint8)", id, move), gas: GAS.move }; }
  reveal(id, move, secret) { return { to: this.board, data: call("reveal(uint256,uint8,bytes32)", id, move, secret), gas: GAS.reveal }; }
  finish(id) { return { to: this.board, data: call("finish(uint256)", id), gas: GAS.finish }; }
  cancel(id) { return { to: this.core, data: call("cancel(uint256)", id), gas: GAS.cancel }; }
  withdraw() { return { to: this.core, data: call("withdraw()"), gas: GAS.collect }; }
  vote(likes) { return { to: this.poll, data: call("vote(bool)", likes), gas: GAS.vote }; }

  /** The wallet's network provider may be slow or drop a transaction. If it hands over the signed one, send it ourselves. */
  async forward(provider, hash) {
    const t = await ask(provider, "eth_getTransactionByHash", [hash]);
    if (!t || t.blockNumber || !t.r) return false;
    const raw = serialize(t);
    if (!raw || keccak256(raw) !== hash) return false;
    const [answer] = await this.ask([["eth_sendRawTransaction", raw]], this.use);
    return !(answer instanceof Error) || /already known|known transaction/i.test(answer.message);
  }
}

export const GAS = { post: 450_000, claim: 180_000, move: 110_000, reveal: 200_000, finish: 150_000, cancel: 90_000, collect: 100_000, vote: 100_000 };

/** The bytes of a signed transaction, from its description. */
function serialize(t) {
  const n = (v) => { const h = BigInt(v ?? 0).toString(16); return h === "0" ? "0x" : `0x${h.length % 2 ? "0" : ""}${h}`; };
  const to = t.to ?? "0x";
  const access = (t.accessList ?? []).map((a) => [a.address, a.storageKeys]);
  if (Number(t.type) === 2) return `0x02${encodeRlp([n(t.chainId), n(t.nonce), n(t.maxPriorityFeePerGas), n(t.maxFeePerGas), n(t.gas), to, n(t.value), t.input, access, n(t.yParity ?? t.v), n(t.r), n(t.s)]).slice(2)}`;
  if (Number(t.type) === 0) return encodeRlp([n(t.nonce), n(t.gasPrice), n(t.gas), to, n(t.value), t.input, n(t.v), n(t.r), n(t.s)]);
  return null;
}
