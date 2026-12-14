// Presses the buttons of the local test wallet with real mouse clicks.
const inWallet = (id) => `document.querySelector("#test-wallet")?.shadowRoot.querySelector('dialog[open] [data-id="${id}"]')`;
export async function press(p, id = "yes") {
  await p.until(inWallet(id));
  const at = await p.run(`(() => { const r = ${inWallet(id)}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  await p.mouse(...at);
  await p.until(`!(${inWallet(id)})`);
}
/** Connects as test player n through the page's own button. */
export async function connect(p, n) {
  await press(p, String(n));
}
