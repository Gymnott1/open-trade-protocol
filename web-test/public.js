// One friend game and one stranger game between Chrome and Firefox over the real public relays. It sends a few
// signed messages from throwaway keys to those relays, so it is not part of `npm run test:web`. Run: node web-test/public.js
import { serve } from "../scripts/serve-web.js";
import { chrome, firefox } from "./browser.js";

const site = await serve();
const [a, b] = [await chrome(), await firefox()];
const title = (p, text) => p.until(`document.querySelector("#stage h1")?.textContent.includes(${JSON.stringify(text)})`, 30_000);
const timed = async (what, f) => { const t = Date.now(); await f(); console.log(`${what}: ${((Date.now() - t) / 1000).toFixed(1)} s`); };
const play = async (x, y) => {
  await timed("  both moves and the reveal", async () => {
    await a.click(`[data-move=${x}]`);
    await b.click(`[data-move=${y}]`);
    await Promise.all([a, b].map((p) => p.until("document.querySelector('.is-win, .is-lose, .is-draw')", 30_000)));
  });
  console.log(`  Chrome ${x}: "${await a.title()}", Firefox ${y}: "${await b.title()}"`);
};
try {
  await Promise.all([a, b].map((p) => p.go(site.url)));
  await Promise.all([a, b].map((p) => p.until("document.querySelector('#notice').textContent === '' && document.querySelector('[data-act=find]')", 30_000)));
  await a.click("[data-act=invite]");
  const link = await a.run("document.querySelector('.link').value");
  await b.go("about:blank");
  await b.go(link);
  await title(b, "A friend wants to play");
  await timed("friend link to first move", async () => { await b.click("[data-act=join]"); await Promise.all([a, b].map((p) => title(p, "Choose"))); });
  await play("rock", "scissors");
  await Promise.all([a, b].map((p) => p.click("[data-act=find]")));
  await timed("two strangers to first move", () => Promise.all([a, b].map((p) => title(p, "Choose"))));
  await play("rock", "paper");
  console.log("addresses Chrome contacted:", [...new Set(a.seen.urls.map((u) => new URL(u).host))].join(", "));
  console.log("errors on the page:", [...a.seen.errors, ...b.seen.errors]);
} finally { await a.end(); await b.end(); await site.stop(); }
