// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// What passed between this page and the wallets, for finding a fault. Kept in memory only, and it leaves this page only when the player presses "Copy diagnostics".
// Never in it: signatures, signed texts, transaction data, moves, backup codes.
const KEPT = 30;
const log = [];
const add = (entry) => { log.push(entry); if (log.length > KEPT) log.shift(); return entry; };

/** Anything longer than an address could be a signature, a code or transaction data. */
const clean = (text) => String(text ?? "").replace(/(0x)?[0-9a-f]{41,}/gi, "(long value left out)").replace(/\s+/g, " ").slice(0, 200);
const accounts = (list) => (Array.isArray(list) ? list.map(clean).join(", ") || "none" : "unreadable");

/** Only the account and the network of a question are kept, never its contents. */
function about(method, params) {
  const [first, second] = Array.isArray(params) ? params : [];
  if (method === "eth_sendTransaction") return `from ${clean(first?.from)} chain ${clean(first?.chainId)}`;
  if (method === "personal_sign") return `with ${clean(second)}`;
  return first?.chainId ? `chain ${clean(first.chainId)}` : "";
}
function result(method, r) {
  if (/^eth_(requestA|a)ccounts$/.test(method)) return accounts(r);
  return method === "eth_chainId" ? clean(r) : "done";
}
/** Wallets pack the real reason inside: every code and message, from the outside in. */
export function failure(e) {
  const parts = [];
  for (let x = e, n = 0; x && typeof x === "object" && n < 5; x = x.data?.originalError ?? x.data?.cause ?? x.cause ?? (x.data?.code || x.data?.message ? x.data : null), n++) parts.push(`${x.code ?? "no code"} "${clean(x.message)}"`);
  return `error ${parts.join(", inside it: ") || clean(e)}`;
}

/** Every question to a wallet goes through here. */
export async function ask(provider, method, params) {
  const entry = add({ provider, at: Date.now(), what: `${method} ${about(method, params)}`.trim(), came: "no answer yet" });
  const took = () => `after ${((Date.now() - entry.at) / 1000).toFixed(1)} s`;
  try {
    const r = await provider.request(params ? { method, params } : { method });
    entry.came = `${result(method, r)} ${took()}`;
    return r;
  } catch (e) { entry.came = `${failure(e)} ${took()}`; throw e; }
}
/** Notes what a wallet reports by itself, from the moment the player chooses it. */
const listening = new WeakSet();
export function listen(provider) {
  if (listening.has(provider)) return;
  listening.add(provider);
  const on = (event, what, show) => provider.on?.(event, (value) => add({ provider, at: Date.now(), what: `wallet says: ${what}`, came: show(value) }));
  on("accountsChanged", "accounts changed", accounts);
  on("chainChanged", "chain changed", clean);
  on("disconnect", "disconnected", (e) => (e ? failure(e) : "no reason"));
}

/** The text for "Copy diagnostics". It asks only the wallet in use, and only what opens no window. */
export async function report({ wallet, wallets, page, steps, holds, chainId, seconds = 1.5 }) {
  const calls = [...log];
  const quiet = async (method) => {
    if (!wallet) return "no wallet chosen";
    const late = new Promise((r) => { setTimeout(r, seconds * 1000, { late: true }); });
    try {
      const r = await Promise.race([wallet.provider.request({ method }).then((value) => ({ value })), late]);
      return r.late ? "no answer" : typeof r.value === "string" ? clean(r.value) : method === "eth_accounts" ? accounts(r.value)
        : (r.value ?? []).map((p) => `${clean(p.parentCapability)} ${(p.caveats ?? []).map((c) => `${clean(c.type)} ${JSON.stringify(c.value).replace(/[0-9a-fx]{43,}/gi, "(long value left out)").slice(0, 600)}`).join(", ")}`).join(" | ") || "none";
    } catch (e) { return failure(e); }
  };
  const [list, chain, permissions, version] = await Promise.all(["eth_accounts", "eth_chainId", "wallet_getPermissions", "web3_clientVersion"].map(quiet));
  const name = (w) => `${clean(w.name)} (${clean(w.id)})`;
  const of = (provider) => wallets.find((w) => w.provider === provider)?.name ?? "wallet";
  const old = globalThis.ethereum;
  return ["Open Trade Protocol, wallet diagnostics", `Time: ${new Date().toISOString()}`, `Site: ${page}`, ...steps,
    `Wallet chosen: ${wallet ? name(wallet) : "none"}`, `Wallet version: ${version}`,
    `Wallets detected: ${wallets.map((w) => `${name(w)}${w.provider.isMetaMask ? " says it is MetaMask" : ""}`).join(", ") || "none"}`,
    `window.ethereum: ${old ? `${wallets.find((w) => w.provider === old)?.name ?? "not one of the detected objects"}${old.isMetaMask ? ", says it is MetaMask" : ""}` : "none"}`,
    `Chain needed: 0x${chainId.toString(16)}. Wallet says: ${chain}`, `Account the page holds: ${holds ?? "none"}`, `Accounts the wallet returns now: ${list}`, `Permissions the wallet reports: ${permissions}`,
    "", "Last wallet calls, oldest first:", ...calls.map((c) => `${new Date(c.at).toISOString().slice(11, 23)} ${of(c.provider)}: ${c.what} -> ${c.came}`)].join("\n");
}
