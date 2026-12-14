// Opens every screen at many sizes and reports anything that scrolls, is cut off, overlaps or is too small to tap.
// node web-test/shots.js [folder for pictures] [only screens whose name contains this]
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { serve } from "../scripts/serve-web.js";
import { chrome } from "./browser.js";

export const PICTURES = [[360, 640], [768, 1024], [1440, 900]];
const SIZES = [...PICTURES, [390, 844], [412, 915], [600, 960], [699, 700], [700, 640], [844, 640], [999, 900], [1000, 640], [1024, 768], [1160, 700], [1240, 700], [1280, 720], [1920, 1080], [2560, 1440]];

/* Runs inside the page. */
const CHECK = `(() => {
  const bad = [], W = innerWidth, H = innerHeight, page = document.documentElement;
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2; };
  const name = (e) => (e.className || e.tagName) + " '" + e.textContent.trim().slice(0, 20) + "'";
  if (page.scrollHeight > H) bad.push("scrolls: " + page.scrollHeight + " high");
  if (page.scrollWidth > W) bad.push("scrolls sideways: " + page.scrollWidth);
  const inside = document.querySelector("dialog[open]") ?? document.body;
  for (const e of inside.querySelectorAll("button, a, input, h1, h2, p, li, figure, td, dd")) {
    if (!shown(e) || e.closest(".hidden")) continue;
    const r = e.getBoundingClientRect();
    if (r.left < -1 || r.right > W + 1 || r.top < -1 || r.bottom > H + 1) bad.push("outside: " + name(e));
    if (e.tagName !== "INPUT" && e.scrollWidth > e.clientWidth + 1 && e.clientWidth) bad.push("cut off: " + name(e));
    if (/BUTTON|^A$|INPUT/.test(e.tagName) && (r.height < 43.9 || r.width < 43.9)) bad.push("small target: " + name(e));
  }
  // A row of the list is one line, and its parts do not run into each other.
  for (const e of document.querySelectorAll("#stage .card button")) {
    const parts = [...e.children].map((c) => ({ c, r: c.getBoundingClientRect() }));
    if (parts.some(({ c }) => c.scrollWidth > c.clientWidth + 1)) bad.push("runs over in a row: " + name(e));
    if (e.getBoundingClientRect().height > 45) bad.push("a row of two lines: " + name(e));
  }
  const tabs = document.querySelector("nav").getBoundingClientRect();
  if (inside === document.body) for (const e of document.querySelectorAll("#stage button, #stage p, #stage dd, #stage dt, #side li, #side p")) {
    const r = e.getBoundingClientRect();
    if (shown(e) && r.bottom > tabs.top + 1 && r.top < tabs.bottom - 1 && r.right > tabs.left && r.left < tabs.right) bad.push("under the tabs: " + name(e));
  }
  const main = document.querySelector("main"), m = main.getBoundingClientRect(), pad = parseFloat(getComputedStyle(main).paddingLeft);
  for (const e of main.querySelectorAll("#stage *, #side *")) {
    const r = e.getBoundingClientRect();
    if (shown(e) && !e.closest("svg, .radar") && (r.left < m.left + pad - 1 || r.right > m.right - pad + 1)) bad.push("in the margin: " + name(e));
  }
  const rows = [...document.querySelectorAll("#stage .stage > *")].filter(shown).map((e) => e.getBoundingClientRect());
  rows.forEach((r, i) => { if (i && r.top < rows[i - 1].bottom - 1) bad.push("overlap in row " + i); });
  // One grid: the switch, the heading, the stakes and the list begin at the same left edge, and every button is equally high.
  const edge = (q) => { const e = document.querySelector(q); return e && shown(e) ? Math.round(e.getBoundingClientRect().left) : null; };
  const lefts = ["#modes > *", "#stage .board .above > h1", "#stage .cards", "#stage .head", "#stage .own"].map(edge).filter((x) => x !== null);
  if (document.querySelector("#modes > .modes") && document.querySelector("#stage .board") && new Set(lefts).size > 1) bad.push("not on one line: " + lefts);
  const top = (q) => { const e = document.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); };
  if (W >= 1000 && top("#side .head") !== null && Math.abs(top("#side .head") - top("#modes > *")) > 2) bad.push("the side heading is not beside the switch");
  for (const e of inside.querySelectorAll(".button")) if (shown(e) && Math.abs(e.getBoundingClientRect().height - 48) > .6) bad.push("another height: " + Math.round(e.getBoundingClientRect().height) + " " + name(e));
  if (!/Test network/i.test(document.querySelector(".network").innerText) || !shown(document.querySelector(".network"))) bad.push("no test network label");
  return [...new Set(bad)];
})()`;

export async function shots({ folder, only = "", sizes = SIZES, log = console.log } = {}) {
  const site = await serve({ extra: { "/gallery/": path.join(import.meta.dirname, "gallery") } });
  const p = await chrome();
  const problems = [];
  let checked = 0;
  try {
    await p.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    const open = async (name) => { await p.go(`${site.url}gallery/?s=${name}`); await p.until(`location.search === "?s=${name}" && window.READY`); };
    await open("free-home");
    const names = (await p.run("window.SCREENS")).filter((n) => n.includes(only));
    if (folder) await mkdir(folder, { recursive: true });
    for (const name of names) {
      await open(name);
      for (const [w, h] of sizes) {
        await p.size(w, h, w < 700 ? 2 : 1);
        await p.run("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))"); // the page draws again after a new size
        const bad = await p.run(CHECK);
        checked++;
        if (bad.length) { problems.push(`${name} ${w}x${h}: ${bad.join("; ")}`); log(problems.at(-1)); }
        if (folder && PICTURES.some(([a, b]) => a === w && b === h)) await writeFile(path.join(folder, `${name}-${w}x${h}.png`), await p.picture());
      }
    }
    for (const e of p.seen.errors) problems.push(e);
    return { screens: names.length, checked, problems };
  } finally { await p.end(); await site.stop(); }
}

if (process.argv[1] === import.meta.filename) {
  const { screens, checked, problems } = await shots({ folder: process.argv[2], only: process.argv[3] });
  console.log(`${screens} screens, ${checked} views checked, ${problems.length} with problems`);
}
