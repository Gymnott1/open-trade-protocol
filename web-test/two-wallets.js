// Two stand-in wallets in one browser. They answer as the real ones did when measured on 14 December 2026 (MetaMask 13.61, Binance Wallet 1.31):
// - MetaMask refuses an account it does not approve for the site at that moment, with code 4100.
// - A locked MetaMask answers nothing at all until it is unlocked, not even "which accounts?".
// - MetaMask tells about a new account before it answers the question that led to it, and may repeat itself.
// - Binance Wallet says "disconnected" and "no accounts" by itself, at any time.
import { ethers } from "ethers";

const error = (code, message) => Object.assign(new Error(message), { code });
export const NOT_APPROVED = "The requested account and/or method has not been authorized by the user.";

export class FakeWallet {
  constructor({ rdns, name, rpc, signers, chainId = "0x1", knows = ["0x1"] }) {
    Object.assign(this, { info: { rdns, name }, rpc, signers, chainId, knows: new Set(knows), approved: [], locked: false, deaf: false, windows: [], asked: [], listeners: {} });
    this.provider = {
      request: (q) => this.request(q),
      on: (what, f) => { (this.listeners[what] ??= []).push(f); },
      removeListener: (what, f) => { this.listeners[what] = (this.listeners[what] ?? []).filter((x) => x !== f); },
    };
    this.entry = { id: rdns, name, provider: this.provider };
  }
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
  signer(address) {
    const found = this.signers.find((s) => s.address.toLowerCase() === address?.toLowerCase());
    if (!found || !this.approved.includes(address.toLowerCase())) throw error(4100, NOT_APPROVED);
    return found;
  }

  async request({ method, params = [] }) {
    this.asked.push(method);
    if (this.deaf) return new Promise(() => {});
    if (method === "eth_chainId") return this.chainId;
    if (this.locked && /account|sign|send|Account/i.test(method)) return new Promise(() => {});
    if (method === "eth_accounts") return this.approved;
    if (method === "eth_requestAccounts") return this.approved.length ? this.approved : this.window(method, (i = 0) => { this.approve(this.address(i)); return this.approved; });
    if (method === "wallet_switchEthereumChain") {
      if (!this.knows.has(params[0].chainId)) throw error(4902, "Unrecognized chain ID");
      this.chainId = params[0].chainId;
      return null;
    }
    if (method === "wallet_addEthereumChain") return this.window(method, () => { this.knows.add(params[0].chainId); this.chainId = params[0].chainId; return null; });
    if (method === "personal_sign") { const s = this.signer(params[1]); return this.window(method, () => s.signMessage(ethers.getBytes(params[0]))); }
    if (method === "eth_sendTransaction") {
      const { gas, chainId, from, ...t } = params[0], s = this.signer(from);
      return this.window(method, async () => (await s.sendTransaction({ ...t, gasLimit: gas })).hash);
    }
    return this.rpc.send(method, params);
  }
}

export const metaMask = (o) => new FakeWallet({ rdns: "io.metamask", name: "MetaMask", ...o });
export const binance = (o) => new FakeWallet({ rdns: "com.binance.wallet", name: "Binance Wallet", chainId: "0x38", knows: ["0x38"], ...o });
