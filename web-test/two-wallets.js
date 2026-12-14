// Two stand-in wallets in one browser. They answer as the real ones did when measured on 14 December 2026 (MetaMask 13.61, Binance Wallet 1.31):
// - MetaMask refuses an account it does not approve for the site at that moment, with code 4100.
// - A locked MetaMask answers nothing at all until it is unlocked, not even "which accounts?".
// - MetaMask tells about a new account before it answers the question that led to it, and may repeat itself.
// - MetaMask allows accounts per network. A network added after connecting gets none, yet "which accounts?" still names them, because it mixes all networks.
//   Signing and paying there fail with 4100. Measured with the real one on 14 December 2026, from a player's own report.
// - MetaMask answers "latest" from a block up to 20 seconds old, but a block asked by its number at once. `seen`: the old block it still answers from.
// - Binance Wallet says "disconnected" and "no accounts" by itself, at any time.
import { ethers } from "ethers";

const error = (code, message) => Object.assign(new Error(message), { code });
export const NOT_APPROVED = "The requested account and/or method has not been authorized by the user.";

export class FakeWallet {
  constructor({ rdns, name, rpc, signers, chainId = "0x1", knows = ["0x1"], perNetwork = false }) {
    Object.assign(this, { info: { rdns, name }, rpc, signers, chainId, knows: new Set(knows), perNetwork, allowed: new Map(), locked: false, deaf: false, windows: [], asked: [], listeners: {} });
    this.provider = {
      request: (q) => this.request(q),
      on: (what, f) => { (this.listeners[what] ??= []).push(f); },
      removeListener: (what, f) => { this.listeners[what] = (this.listeners[what] ?? []).filter((x) => x !== f); },
    };
    this.entry = { id: rdns, name, provider: this.provider };
  }
  /** Every account allowed on any network: what "which accounts?" answers. */
  get approved() { return [...new Set([...this.allowed.values()].flat())]; }
  set approved(list) { const on = this.allowed.size ? [...this.allowed.keys()] : [...this.knows]; this.allowed = list.length ? new Map(on.map((c) => [c, list])) : new Map(); }
  /** A new permission covers the networks the wallet knows at that moment. */
  grant(address) { this.allowed = new Map(); this.approve(address); }
  /** The site starts to use a network it had no permission for. */
  enter(chainId) { this.chainId = chainId; if (this.allowed.size && !this.allowed.has(chainId)) this.allowed.set(chainId, this.perNetwork ? [] : this.approved); }
  address(i = 0) { return this.signers[i].address.toLowerCase(); }
  tell(what, value) { for (const f of this.listeners[what] ?? []) f(value); }
  approve(...addresses) { this.approved = addresses; this.tell("accountsChanged", addresses); }
  count(method) { return this.asked.filter((m) => m === method).length; }

  /** The wallet's own window. The test presses yes() or no(). */
  window(method, then) {
    return new Promise((ok, no) => {
      const w = { method, yes: async (...a) => { this.windows = this.windows.filter((x) => x !== w); try { ok(await then(...a)); } catch (e) { no(e); } },
        no: () => { this.windows = this.windows.filter((x) => x !== w); no(error(4001, "User rejected the request.")); } };
      this.windows.push(w);
    });
  }
  permissions() { return this.approved.length ? [{ parentCapability: "eth_accounts", caveats: [{ type: "restrictReturnedAccounts", value: this.approved }] }, { parentCapability: "endowment:permitted-chains", caveats: [{ type: "restrictNetworkSwitching", value: [...this.allowed.keys()] }] }] : []; }
  signer(address) {
    const found = this.signers.find((s) => s.address.toLowerCase() === address?.toLowerCase());
    if (!found || !(this.allowed.get(this.chainId) ?? []).includes(address.toLowerCase())) throw error(4100, NOT_APPROVED);
    return found;
  }

  async request({ method, params = [] }) {
    this.asked.push(method);
    if (this.deaf) return new Promise(() => {});
    if (this.fails?.[method]) throw this.fails[method]; // an answer the test asks for, whatever the reason would be
    if (method === "eth_chainId") return this.chainId;
    if (this.locked && /account|sign|send|Account/i.test(method)) return new Promise(() => {});
    if (method === "eth_accounts") return this.approved;
    if (method === "eth_requestAccounts") return this.approved.length ? this.approved : this.window(method, (i = 0) => { this.grant(this.address(i)); return this.approved; });
    if (method === "wallet_revokePermissions") { this.approve(); return null; }
    if (method === "wallet_requestPermissions") return this.window(method, (i = 0, without = null) => { this.grant(this.address(i)); this.allowed.delete(without); return this.permissions(); });
    if (method === "wallet_getPermissions") return this.permissions();
    if (method === "web3_clientVersion") return `${this.info.name}/v1.2.3`;
    if (method === "wallet_switchEthereumChain") {
      if (!this.knows.has(params[0].chainId)) throw error(4902, "Unrecognized chain ID");
      this.enter(params[0].chainId);
      return null;
    }
    if (method === "wallet_addEthereumChain") return this.window(method, () => { this.knows.add(params[0].chainId); this.enter(params[0].chainId); return null; });
    if (method === "personal_sign") { const s = this.signer(params[1]); return this.window(method, () => s.signMessage(ethers.getBytes(params[0]))); }
    if (method === "eth_sendTransaction") {
      const { gas, chainId, from, ...t } = params[0], s = this.signer(from);
      return this.window(method, async () => (await s.sendTransaction({ ...t, gasLimit: gas })).hash);
    }
    if (method === "eth_call" && params[1] === "latest" && this.seen) return this.rpc.send(method, [params[0], this.seen]);
    return this.rpc.send(method, params);
  }
}

export const metaMask = (o) => new FakeWallet({ rdns: "io.metamask", name: "MetaMask", perNetwork: true, ...o });
export const binance = (o) => new FakeWallet({ rdns: "com.binance.wallet", name: "Binance Wallet", chainId: "0x38", knows: ["0x38"], ...o });
