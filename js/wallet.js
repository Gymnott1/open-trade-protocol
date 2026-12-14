// Finds browser wallets (EIP-6963, and the older window.ethereum) and talks to the one the player picks.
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

  look() { this.page.dispatchEvent(new Event("eip6963:requestProvider")); }

  list() {
    this.look();
    return this.found.length ? this.found : this.page.ethereum?.request ? [{ id: "old", name: "Browser wallet", provider: this.page.ethereum }] : [];
  }
}

export const because = (why) => Object.assign(new Error(why), { why });

/** Asks a wallet, but not for ever: a locked wallet may never answer. After `seconds` it fails with why "slow". */
export async function answer(provider, method, params, seconds) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(because("slow")), seconds * 1000); });
  try { return await Promise.race([provider.request(params ? { method, params } : { method }), late]); } finally { clearTimeout(timer); }
}

/** Asks the wallet to change to the test network, and to add it if it does not know it. */
export async function useNetwork(provider, { chainId, name, rpcs, explorer }, { quick, window }) {
  const id = `0x${chainId.toString(16)}`;
  const on = async () => Number(await answer(provider, "eth_chainId", null, quick)) === chainId;
  if (await on()) return;
  try { await answer(provider, "wallet_switchEthereumChain", [{ chainId: id }], window); } catch (e) {
    if (e?.code === 4001 || e?.why) throw e;
    await answer(provider, "wallet_addEthereumChain", [{ chainId: id, chainName: name, rpcUrls: rpcs, nativeCurrency: { name: "Test ETH", symbol: "ETH", decimals: 18 },
      ...(explorer ? { blockExplorerUrls: [explorer] } : {}) }], window);
  }
  if (!(await on())) throw because("network");
}
