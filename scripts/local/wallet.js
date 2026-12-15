// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// A test wallet that exists only with `npm run local`. The chain on your computer holds the keys of its test players; none of them is real.
// The website does not know it is special: it finds it the way it finds any wallet.
import { players, rpc } from "/local/setup.js";
const KEY = "local-test-wallet";
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
const save = (more) => localStorage.setItem(KEY, JSON.stringify({ ...saved(), ...more }));
let n = 0;
async function chain(method, params = []) {
  const r = await (await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method, params }) })).json();
  if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code, data: r.error.data });
  return r.result;
}

const listeners = {};
const tell = (what, value) => (listeners[what] ?? []).forEach((f) => f(value));
const address = () => (saved().player ? players[saved().player - 1] : null);
const eth = (wei) => (Number(BigInt(wei ?? 0)) / 1e18).toLocaleString("en", { maximumFractionDigits: 6 });

// ---- its window ----
const host = document.createElement("div");
host.id = "test-wallet";
const root = host.attachShadow({ mode: "open" });
root.innerHTML = '<link rel="stylesheet" href="/local/wallet.css"><dialog></dialog>';
document.body.append(host);
const box = root.querySelector("dialog");
let waiting = Promise.resolve();
/** Shows one window at a time and answers with the name of the pressed button. */
function ask(html, buttons) {
  const turn = waiting.then(() => new Promise((answer) => {
    box.innerHTML = `<p class="name">Test wallet <span>not a real one</span></p>${html}<div>${buttons.map(([id, text]) => `<button data-id="${id}">${text}</button>`).join("")}</div>`;
    box.oncancel = (e) => { e.preventDefault(); };
    box.onclick = (e) => { const id = e.target.dataset?.id; if (id) { box.close(); answer(id); } };
    box.showModal();
  }));
  waiting = turn.catch(() => {});
  return turn;
}
const no = () => Object.assign(new Error("User rejected the request."), { code: 4001 });
const choose = async () => {
  const id = await ask("<h2>Which test player are you?</h2><p>Use another one in your other browser. Each has 10,000 test ETH.</p>", [...players.map((_, i) => [String(i + 1), `Player ${i + 1}`]), ["no", "Cancel"]]);
  if (id === "no") throw no();
  const before = address();
  save({ player: Number(id), connected: true });
  pill();
  if (before !== address()) tell("accountsChanged", [address()]);
};

const provider = {
  async request({ method, params = [] }) {
    if (method === "eth_requestAccounts") { if (!address() || !saved().connected) await choose(); return [address()]; }
    if (method === "eth_accounts") return saved().connected && address() ? [address()] : [];
    if (method === "wallet_switchEthereumChain") return null;
    if (method === "personal_sign") {
      const text = new TextDecoder().decode(Uint8Array.from(params[0].slice(2).match(/../g), (b) => parseInt(b, 16)));
      const shown = document.createElement("pre");
      shown.textContent = text;
      if ((await ask(`<h2>Sign this text?</h2>${shown.outerHTML}`, [["yes", "Sign"], ["no", "Say no"]])) === "no") throw no();
      return chain(method, params);
    }
    if (method === "eth_sendTransaction") {
      const [{ chainId, ...t }] = params;
      const answer = await ask(`<h2>Send this?</h2><p>Player ${saved().player} pays <b>${eth(t.value)} test ETH</b> plus a small fee.</p>`,
        [["yes", "Approve"], ["no", "Say no"], ["lose", "Approve, but lose it on the way"]]);
      if (answer === "no") throw no();
      if (answer === "lose") return `0x${[...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
      return chain(method, [t]);
    }
    return chain(method, params);
  },
  on: (what, f) => { (listeners[what] ??= []).push(f); },
};

const detail = Object.freeze({ info: { uuid: "local-test-wallet", name: "Test wallet", icon: "", rdns: "local.test.wallet" }, provider });
const announce = () => dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
addEventListener("eip6963:requestProvider", announce);
announce();

// ---- the player's name in the header, with a way to let time pass ----
const name = document.createElement("button");
name.type = "button";
name.className = "network local";
function pill() { name.textContent = saved().player ? `P${saved().player}` : "Tools"; name.setAttribute("aria-label", saved().player ? `Test tools. You are player ${saved().player}` : "Test tools"); }
pill();
name.onclick = async () => {
  const id = await ask("<h2>Test tools</h2><p>Only on your computer. Let time pass on the chain to see what happens at a deadline.</p>",
    [["1500", "25 minutes later"], ["14400", "4 hours later"], ["86400", "24 hours later"], ["who", "Be another player"], ["no", "Close"]]);
  if (id === "who") await choose().catch(() => {});
  else if (id !== "no") { await chain("evm_increaseTime", [Number(id)]); await chain("evm_mine"); }
};
document.querySelector("header .network").after(name);
