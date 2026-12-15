// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Finds browser wallets (EIP-6963, and the older window.ethereum) and talks to the one the player picks.
import { ask } from "./diagnostics.js";
import { readTakeLink } from "./take-link.js";

export class Wallets {
  constructor(page = globalThis) {
    this.page = page;
    this.found = [];
    page.addEventListener("eip6963:announceProvider", ({ detail }) => {
      if (!detail?.provider?.request || this.found.some((w) => w.provider === detail.provider)) return; // wallets announce themselves again and again
      const id = String(detail.info?.rdns ?? "wallet"), same = this.found.filter((w) => w.id.split("#")[0] === id).length;
      this.found.push({ id: same ? `${id}#${same + 1}` : id, name: String(detail.info?.name ?? "Wallet").slice(0, 30), provider: detail.provider });
    });
    this.look();
  }

  /** Asked each time, as a link may have been opened since. */
  get dapp() { return metamaskLink(this.page); }

  look() { this.page.dispatchEvent(new Event("eip6963:requestProvider")); }

  list() {
    this.look();
    return this.found.length ? this.found : this.page.ethereum?.request ? [{ id: "old", name: "Browser wallet", provider: this.page.ethereum }] : [];
  }
}

/** On a phone an ordinary browser has no wallet. This link opens the page inside MetaMask's own browser instead. null: not a phone or tablet.
 *  It leaves out what follows "?" and "#", because a free invite link keeps its secret there. A link to a staked challenge holds no secret, so it is kept. */
export function metamaskLink({ navigator, location, matchMedia } = globalThis) {
  const phone = /Android|iPhone|iPad|iPod/i.test(navigator?.userAgent ?? "") || matchMedia?.("(hover: none) and (pointer: coarse)").matches;
  const take = readTakeLink(location?.hash) ? location.hash : "";
  return phone && location ? `https://link.metamask.io/dapp/${location.host}${location.pathname}${take}` : null;
}

export const because = (why) => Object.assign(new Error(why), { why });

/** Asks a wallet, but not for ever: a locked wallet may never answer. After `seconds` it fails with why "slow". */
export async function answer(provider, method, params, seconds) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(because("slow")), seconds * 1000); });
  try { return await Promise.race([ask(provider, method, params), late]); } finally { clearTimeout(timer); }
}

const unknown = (e) => e?.code === -32601 || e?.code === 4200;
/** Takes back the old permission and asks the player to choose the account again. Older wallets that can't do this are asked the usual way. */
export async function chooseAfresh(provider, { quick, window }) {
  await answer(provider, "wallet_revokePermissions", [{ eth_accounts: {} }], quick).catch(() => {}); // whatever comes back, the question that follows is the one that counts
  try { await answer(provider, "wallet_requestPermissions", [{ eth_accounts: {} }], window); } catch (e) { if (!unknown(e)) throw e; }
  return answer(provider, "eth_requestAccounts", null, window);
}

/** Does the permission of this site cover the network? null: the wallet doesn't say. */
async function covers(provider, chainId, quick) {
  const list = await answer(provider, "wallet_getPermissions", null, quick).catch(() => null);
  const networks = Array.isArray(list) ? list.flatMap((p) => p?.caveats ?? []).find((c) => c?.type === "restrictNetworkSwitching")?.value : null;
  return Array.isArray(networks) ? networks.some((n) => Number(n) === chainId) : null;
}

/** Asks the wallet to change to the test network, and to add it if it does not know it.
 *  Returns true if the permission did not cover this network before. MetaMask allows accounts per network and gives a network that comes later none,
 *  while eth_accounts still names them. Every signature and payment would then fail with 4100, so the account has to be chosen again. */
export async function useNetwork(provider, { chainId, name, rpcs, explorer }, { quick, window }) {
  const id = `0x${chainId.toString(16)}`;
  const on = async () => Number(await answer(provider, "eth_chainId", null, quick)) === chainId;
  const isNew = (await covers(provider, chainId, quick)) === false;
  if (await on()) return isNew;
  try { await answer(provider, "wallet_switchEthereumChain", [{ chainId: id }], window); } catch (e) {
    if (e?.code === 4001 || e?.why) throw e;
    await answer(provider, "wallet_addEthereumChain", [{ chainId: id, chainName: name, rpcUrls: rpcs, nativeCurrency: { name: "Test ETH", symbol: "ETH", decimals: 18 },
      ...(explorer ? { blockExplorerUrls: [explorer] } : {}) }], window);
  }
  if (!(await on())) throw because("network");
  return isNew;
}
