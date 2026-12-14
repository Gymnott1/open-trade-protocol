// Finds browser wallets (EIP-6963, and the older window.ethereum) and talks to the one the player picks.
export class Wallets {
  constructor(page = globalThis) {
    this.page = page;
    this.found = [];
    page.addEventListener("eip6963:announceProvider", ({ detail }) => {
      if (detail?.provider?.request && !this.found.some((w) => w.id === detail.info.rdns)) this.found.push({ id: String(detail.info.rdns), name: String(detail.info.name).slice(0, 30), provider: detail.provider });
    });
    this.look();
  }

  look() { this.page.dispatchEvent(new Event("eip6963:requestProvider")); }

  list() {
    this.look();
    return this.found.length ? this.found : this.page.ethereum?.request ? [{ id: "old", name: "Browser wallet", provider: this.page.ethereum }] : [];
  }
}

export const onNetwork = async (provider, chainId) => Number(await provider.request({ method: "eth_chainId" })) === chainId;

/** Asks the wallet to change to the test network, and to add it if it does not know it. */
export async function switchNetwork(provider, { chainId, name, rpcs, explorer }) {
  const id = `0x${chainId.toString(16)}`;
  try { await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: id }] }); } catch (e) {
    if (e?.code === 4001) throw e;
    await provider.request({ method: "wallet_addEthereumChain", params: [{ chainId: id, chainName: name, rpcUrls: rpcs, nativeCurrency: { name: "Test ETH", symbol: "ETH", decimals: 18 },
      ...(explorer ? { blockExplorerUrls: [explorer] } : {}) }] });
  }
  return onNetwork(provider, chainId);
}
