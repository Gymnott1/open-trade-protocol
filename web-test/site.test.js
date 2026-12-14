// Rules the whole website must keep. Run: npm run test:web
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { serve } from "../scripts/serve-web.js";
import { RELAYS } from "../web/js/config.js";
import deployment from "../web/js/deployment.js";
import { leaders, ranking } from "../web/js/money-screens.js";
import { isGenuine } from "../web/js/protocol.js";
import { bytesToHex, schnorr } from "../web/vendor/noble.js";
import { chrome } from "./browser.js";
import { shots } from "./shots.js";

const WEB = path.join(import.meta.dirname, "..", "web");
const SITE = "https://gymnott1.github.io/open-trade-protocol/", REPO = "https://github.com/Gymnott1/open-trade-protocol";
const file = (name) => readFile(path.join(WEB, name), "utf8");

describe("The website", () => {
  it("may contact only the relays and the chain servers in the lists, and runs no code from elsewhere", async () => {
    const html = await file("index.html");
    const rules = Object.fromEntries(/Content-Security-Policy" content="([^"]+)"/.exec(html)[1].split("; ").map((r) => [r.split(" ")[0], r.split(" ").slice(1)]));
    assert.deepEqual(rules["connect-src"], [...RELAYS, ...deployment.rpcs]);
    assert.deepEqual([rules["default-src"], rules["script-src"], rules["style-src"]], [["'none'"], ["'self'"], ["'self'"]]);
    assert.doesNotMatch(html.replace(/<link rel="canonical"[^>]+>/, ""), /(src|href)="(https?:)?\/\//);
  });

  it("our own files have no addresses of other sites, inline styles, or emoji", async () => {
    for (const name of ["index.html", "style.css", ...(await readdir(path.join(WEB, "js"))).map((f) => `js/${f}`)]) {
      const text = await file(name);
      if (name === "js/deployment.js") assert.deepEqual(text.match(/https?:\/\/[^"]+/g), [...deployment.rpcs, deployment.explorer]);
      else if (name === "js/wallet.js") assert.deepEqual(text.match(/https?:\/\/[^$`"]+/g), ["https://link.metamask.io/dapp/"]); // a link to tap, never fetched
      else assert.doesNotMatch(name === "index.html" ? text.replace(/<meta http-equiv[^>]+>/, "").replaceAll(SITE, "").replace(REPO, "").replace("https://schema.org", "") : text, /https?:\/\//, name);
      assert.doesNotMatch(text, / style="|\son\w+="/, name);
      assert.doesNotMatch(text, /\p{Extended_Pictographic}/u, name);
      if (name !== "js/config.js" && name !== "index.html") assert.doesNotMatch(text, /wss:\/\//, name);
    }
  });

  it("plays on the contracts in the deployment record, on the test network only, and the local wallet is not part of it", async () => {
    const { chainId, contracts } = JSON.parse(await readFile(path.join(WEB, "..", "deployments", "84532.json"), "utf8"));
    assert.equal(chainId, 84532);
    const { core, board, poll, name } = deployment;
    assert.deepEqual([deployment.chainId, name, core, board, poll], [84532, "Base Sepolia", contracts.TradeCore, contracts.OpenRps, contracts.Poll]);
    assert.ok(deployment.rpcs.length >= 2 && deployment.rpcs.every((u) => /^https:\/\/[\w.-]*sepolia[\w.-]*$/.test(u)), "two test network servers, without a path or a key");
    const files = await readdir(WEB, { recursive: true });
    for (const f of files.filter((x) => /\.(js|html)$/.test(x) && !x.startsWith("vendor"))) assert.doesNotMatch(await file(f), /Test tools|test-wallet|evm_|hardhat/i, f);
  });

  it("never asks for a wallet key, and says so where a code is entered", async () => {
    const text = await file("js/money-screens.js");
    assert.match(text, /Never enter a wallet key or secret phrase here/);
    for (const f of await readdir(path.join(WEB, "js"))) assert.doesNotMatch(await file(`js/${f}`), /eth_sign\b|eth_signTypedData|signTransaction/, f);
  });

  it("tells search engines, AI crawlers and link previews what it is, and that no real money is involved", async () => {
    const html = await file("index.html"), about = await file("about.html"), llms = await file("llms.txt"), map = await file("sitemap.xml");
    const meta = (page, name) => new RegExp(`<meta (?:name|property)="${name}" content="([^"]+)"`).exec(page)?.[1] ?? "";
    for (const [page, address] of [[html, SITE], [about, `${SITE}about.html`]]) {
      const title = /<title>([^<]+)</.exec(page)[1], said = meta(page, "description");
      assert.ok(title.length >= 20 && title.length <= 65 && said.length >= 80 && said.length <= 160, `${title.length} ${said.length}`);
      assert.match(said, /test network/i);
      assert.match(said, /no real money/i);
      assert.ok(page.includes(`<link rel="canonical" href="${address}">`) && map.includes(`<loc>${address}</loc>`), address);
      assert.deepEqual([meta(page, "og:url"), meta(page, "og:image"), meta(page, "twitter:card")], [address, `${SITE}social.png`, "summary_large_image"]);
    }
    const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/.exec(html)[1]);
    assert.deepEqual([data["@context"], data["@type"], data.url, data.isAccessibleForFree, data.offers.price], ["https://schema.org", "WebApplication", SITE, true, "0"]);
    assert.match(data.description, /no real money/i);
    assert.match(/<noscript>([\s\S]+?)<\/noscript>/.exec(html)[1], /No real money[\s\S]+href="about\.html"/);
    assert.match(llms, /^# Open Trade Protocol\n\n> .*test network.*no real money/i);
    const picture = await readFile(path.join(WEB, "social.png"));
    assert.deepEqual([picture.readUInt32BE(16), picture.readUInt32BE(20)], [1200, 630]);
    assert.ok(picture.length < 300_000, `${picture.length} bytes`);
  });

  it("the explanation needs no JavaScript, contacts nobody, and gives the rules of the contract", async () => {
    const about = await file("about.html"), rules = await readFile(path.join(WEB, "..", "contracts", "OpenRps.sol"), "utf8");
    assert.doesNotMatch(about, /<script|<iframe|<img|<form| style="/);
    assert.match(about, /Content-Security-Policy" content="default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'"/);
    assert.ok(rules.includes("MOVE_TIME = 30 minutes") && about.includes("30 minutes"));
    assert.ok(rules.includes("stake + stake / 10") && about.includes("10% deposit"));
    assert.ok(rules.includes("window == 4 hours || window == 24 hours") && about.includes("4 or 24 hours"));
    assert.ok(about.includes(deployment.board));
  });

  it("text is readable: contrast of 4.5 or more everywhere", async () => {
    const css = await file("style.css");
    const color = (n) => new RegExp(`--${n}: (#[0-9a-f]{6})`).exec(css)[1];
    const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const pairs = [...["text", "muted", "accent", "lose", "win"].flatMap((t) => ["ground", "surface", "glow", "line"].map((b) => [t, b])), ["on-accent", "accent"], ["ground", "text"], ...["gold", "silver", "bronze"].map((m) => ["on-accent", m])];
    for (const [a, b] of pairs) {
      const [x, y] = [light(color(a)), light(color(b))].sort((p, q) => q - p);
      const contrast = (x + 0.05) / (y + 0.05);
      assert.ok(contrast >= 4.5, `${a} on ${b}: ${contrast.toFixed(2)}`);
    }
  });

  it("the signature code agrees with the official example (BIP-340, number 1)", () => {
    const key = "b7e151628aed2a6abf7158809cf4f3c762e7160f38b4da56a784d9045190cfef";
    const message = "243f6a8885a308d313198a2e03707344a4093822299f31d0082efa98ec4e6c89";
    const signature = "6896bd60eeae296db48a229ff71dfe071bde413e6d43f917dc8dcf8c78de33418906d11ac976abccb20b091292bff4ea897efcb639ea871cfa95f6de339e4b0a";
    const open = "dff1d77f2a671c5f36183726db2341be58feae1da2deced843240f7b502ba659";
    assert.equal(bytesToHex(schnorr.getPublicKey(key)), open);
    assert.equal(schnorr.verify(signature, message, open), true);
    assert.equal(schnorr.verify(signature.replace("68", "69"), message, open), false);
    assert.equal(isGenuine({ id: message, pubkey: open, sig: signature }), false); // a true signature, but not of this event
  });

  it("the leaderboard pages through ranks 1 to 1,000 only, and shows my own rank wherever it is", () => {
    const all = Array.from({ length: 1203 }, (_, i) => ({ who: `0x${String(i + 1).padStart(40, "0")}`, net: BigInt(1203 - i), games: 1, wins: 1, rank: i + 1 }));
    const first = ranking(all, all[1100].who, 1, 7), last = ranking(all, all[1100].who, 999, 7);
    assert.deepEqual([first.list.map((p) => p.rank), first.page, first.pages, first.total], [[1, 2, 3, 4, 5, 6, 7], 1, 143, 1203]);
    assert.deepEqual([last.list.at(-1).rank, last.page], [1000, 143]);
    for (const page of [first, last]) assert.equal(page.me.rank, 1101);
    const html = leaders({ ...last, loaded: true, complete: true });
    assert.match(html, /<tfoot><tr class="you"><td>1,101<\/td><th scope="row">You/);
    assert.match(html, /Top 1,000 of 1,203 wallets/);
    assert.equal((leaders({ ...first, loaded: true }).match(/class="medal m[123]"/g) ?? []).length, 3);
    const nobody = { ...first, me: undefined, loaded: true, complete: true };
    assert.match(leaders({ ...nobody, connected: false }), /Connect a wallet under Test money to see your rank/);
    assert.match(leaders(nobody), />You: no finished game yet</);
    assert.doesNotMatch(leaders(nobody), /\$\{/);
    assert.deepEqual([ranking([], null, 1, 7).pages, ranking(all.slice(0, 5), all[2].who, 1, 7).me.rank], [1, 3]);
  });

  it("no screen scrolls or is cut off, at any of 17 sizes from 360x640", async () => {
    const { screens, checked, problems } = await shots({ log: () => {} });
    assert.deepEqual(problems, []);
    assert.ok(screens >= 172 && checked >= 2924, `${screens} ${checked}`);
  });

  it("a phone with its browser bars showing still sees every live number, and the window about wallets", async () => {
    const sizes = [[360, 640], [360, 560], [360, 512], [360, 480], [375, 553], [390, 664], [412, 730], [430, 740]];
    for (const only of ["free-home", "wallet-none"]) {
      const { screens, problems } = await shots({ only, sizes: sizes.filter(([, h]) => only === "free-home" || h > 500), log: () => {} });
      assert.deepEqual(problems, []);
      assert.ok(screens >= (only === "free-home" ? 6 : 2), `${only} ${screens}`);
    }
  });

  it("text of twice the size, or a smaller window, scrolls down but never sideways", async () => {
    const site = await serve({ extra: { "/gallery/": path.join(import.meta.dirname, "gallery") } });
    const p = await chrome();
    try {
      for (const name of ["free-home", "free-pick", "free-win", "free-invite", "free-cheat", "money-board-alert", "money-post", "money-move", "money-late-move", "money-mine", "money-filter", "money-post-other-poor", "money-ended", "money-take", "vote-alert", "stats", "leaders", "wallet-change"]) {
        for (const [w, h, text] of [[360, 640, 200], [320, 480, 100], [640, 360, 100]]) {
          await p.size(w, h);
          await p.go(`${site.url}gallery/?s=${name}`);
          await p.until("window.READY");
          await p.run(`document.documentElement.style.fontSize = "${text}%"; scrollTo(0, 1e6); 1`);
          const [wide, last, tabs] = await p.run(`[document.documentElement.scrollWidth,
            Math.max(...[...document.querySelectorAll("#stage button, #stage p")].map((e) => e.getBoundingClientRect().bottom)), document.querySelector("nav").getBoundingClientRect().top]`);
          assert.ok(wide <= w, `${name} ${w}x${h} at ${text}%: ${wide} wide`);
          assert.ok(last <= tabs + 1, `${name} ${w}x${h} at ${text}%: the end stays under the tabs`);
        }
      }
    } finally { await p.end(); await site.stop(); }
  });
});
