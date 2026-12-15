// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Joins the games, the relays, the chain and the screen.
import { Chain } from "./chain.js";
import { RELAYS, relaysFor } from "./config.js";
import deployment from "./deployment.js";
import { FreePlay, PICK } from "./game.js";
import { ICONS } from "./icons.js";
import { Money } from "./money.js";
import * as show from "./money-screens.js";
import { MoneyView, readTakeLink, voteKey } from "./money-view.js";
import { Relays } from "./relays.js";
import { ALERTS, LATER, alertBar, button, free, help, later, modes, notice, tabs, timeLeft, visit } from "./screens.js";
import { ballot, makeVote } from "./votes.js";
import { Wallets } from "./wallet.js";

const $ = (id) => document.getElementById(id);
const now = () => Date.now() / 1000;
const SAVED = "otp-free";
const TITLE = document.title; // search engines that run the page must find the title it came with
const view = { tab: "play", mode: "free", copied: false, everConnected: false, leadPage: 1, voteKind: "free", cameAt: now(), acted: false };
let net = null;
let saved = null; // read before the game is made, because a new game replaces it
try { saved = sessionStorage.getItem(SAVED); } catch { /* private window: a reload ends the game */ }

const game = new FreePlay({ now, send: (to, body) => net?.send(game.secret, to, body), save, changed: () => queueMicrotask(refresh) });

/** Only in this tab and only until it closes. It holds the hidden move, so a reload does not lose the game. */
function save(text) {
  try { text === null ? sessionStorage.removeItem(SAVED) : sessionStorage.setItem(SAVED, text); } catch { /* as above */ }
}

/** A copied tab gets a copy of the saved game too. Two tabs playing as one player would look like cheating, so only one may. */
function alone(key) {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise((answer) => {
    navigator.locks.request(`otp-${key}`, { ifAvailable: true }, (lock) => { answer(!!lock); return lock && new Promise(() => {}); });
  });
}

// ---- test money: only where the contracts are known ----
const urls = relaysFor(location, deployment?.relays);
/** Stays in this browser. The name contains the contract, so another deployment starts with nothing. */
const store = deployment && (() => {
  const name = (n) => `otp-${deployment.chainId}-${deployment.board}-${deployment.run ?? ""}-${n}`;
  return { get: (n) => { try { return localStorage.getItem(name(n)); } catch { return null; } }, set: (n, text) => { try { localStorage.setItem(name(n), text); } catch { /* post() notices this and refuses */ } } };
})();
const later1 = () => queueMicrotask(refresh);
const money = deployment && new Money({ chain: new Chain(deployment), store, changed: later1 });
const pages = money && new MoneyView({ money, wallets: new Wallets(), deployment, changed: later1, say: (text) => { $("say").textContent = text; }, copy: toClipboard, save: saveFile,
  share: navigator.share ? (url) => navigator.share({ title: "Rock, paper, scissors for test ETH", url }).catch(() => {}) : null,
  goto: () => Object.assign(view, { tab: "play", mode: "money" }) });
const ballots = { key: money && voteKey(store), free: null, at: 0, busy: false };

async function countFree(vote = null) {
  if (ballots.busy) return;
  Object.assign(ballots, { busy: true, at: now() });
  refresh();
  try { ballots.free = await ballot({ urls, vote }); } finally { ballots.busy = false; }
  refresh();
}

async function startMoney() {
  await money.tick();
  setTimeout(() => pages.reconnect().catch(() => {}), 300); // wallets announce themselves a moment after the page has loaded
  setInterval(() => money.tick(!document.hidden), 1000);
}

async function start() {
  const fresh = game.secret;
  if (saved && game.restore(saved)) {
    // A reload may come before the old page has let go of its lock.
    let mine = await alone(game.me);
    if (!mine) { await new Promise((r) => setTimeout(r, 400)); mine = await alone(game.me); }
    if (!mine) { game.useKey(fresh); game.home(); }
  }
  if (!saved) await alone(game.me);
  net = new Relays({ urls, me: game.me, lobby: true, onMessage: (m) => game.receive(m), onStatus: status });
  openLink();
  game.setOpen(true);
  refresh();
  setInterval(tick, 500);
  if (money) startMoney();
}

let connected = 0;
function status() {
  if (!connected && net.connected && game.open) game.sayHere(); // what was sent without a connection is lost
  connected = net.connected;
  refresh();
}

function openLink() {
  if (location.hash.startsWith("#join=") && game.openLink(location.hash)) Object.assign(view, { tab: "play", mode: "free" });
  const take = pages && readTakeLink(location.hash); // kept in the address, so that "Open in MetaMask" carries it over
  if (take) { Object.assign(view, { tab: "play", mode: "money" }); pages.openLink(take).catch(() => {}); }
}

const here = () => view.tab === "play";
const inviteLink = () => `${location.origin}${location.pathname}${urls === RELAYS || deployment?.relays ? "" : location.search}#${game.link}`;

function freeState() {
  const g = game.game;
  const round = g?.rounds[g.round];
  const { online, looking } = game.counts();
  return {
    phase: game.phase, until: game.until, why: game.why, round: g?.round, friend: g?.friend, gone: g?.gone,
    mine: round?.mine?.move, theirs: round?.theirs?.move, iWant: g && g.next > g.round, theyWant: g && g.theirNext > g.round,
    online, looking, long: game.phase === "seek" && now() - game.seekAt > 15,
    live: money && game.phase === "home" ? show.live({ s: money.loaded ? money.stats() : null, online, problem: money.problem }) : undefined,
    link: game.phase === "invite" ? inviteLink() : "", canShare: !!navigator.share, copied: view.copied,
  };
}

// ---- drawing ----
const shown = {};
/** Changes `old` into `wanted` piece by piece and leaves the field alone that the player is typing in: replacing it would close a phone's keyboard. */
function morph(old, wanted) {
  if (old.nodeName !== wanted.nodeName) return old.replaceWith(wanted);
  if (old.nodeType !== 1) { if (old.data !== wanted.data) old.data = wanted.data; return undefined; }
  if (old === document.activeElement) return undefined;
  for (const { name } of [...old.attributes]) if (!wanted.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of wanted.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
  const [have, want] = [[...old.childNodes], [...wanted.childNodes]];
  want.forEach((node, i) => (have[i] ? morph(have[i], node) : old.append(node)));
  for (const node of have.slice(want.length)) node.remove();
  return undefined;
}
/** Replaces a part of the page only if it really changed, and keeps the keyboard focus where it was. */
function put(id, html, state = "") {
  if (shown[id]?.html === html) return false;
  const box = $(id);
  const had = box.contains(document.activeElement) ? document.activeElement : null;
  const name = (b) => ["act", "tab", "mode", "move", "what", "value", "id"].map((k) => b.dataset[k]).join();
  const fresh = shown[id]?.state !== state;
  shown[id] = { html, state };
  if (!fresh && had?.matches(".typed")) {
    const wanted = box.cloneNode(false);
    wanted.innerHTML = html;
    morph(box, wanted);
    return false;
  }
  box.innerHTML = html;
  box.classList.toggle("fresh", fresh);
  if (had) {
    const same = [...box.querySelectorAll("[data-act]")].find((b) => name(b) === name(had));
    (same && !fresh ? same : same ?? box.querySelector("h1"))?.focus({ preventScroll: true });
  }
  return fresh;
}

const TITLES = { pick: "Your move", win: "You win", lose: "You lose", draw: "Draw", left: "They left", show: "Both locked in", locked: "Locked in" };

/** A button replaced between press and release would lose the tap, so nothing is drawn while something is pressed. */
let pressed = 0;
const press = () => { pressed = now(); };
const release = () => setTimeout(() => { pressed = 0; refresh(); });
for (const type of ["pointerdown", "keydown"]) addEventListener(type, press, true);
for (const type of ["pointerup", "pointercancel", "keyup"]) addEventListener(type, release, true);

const wide = matchMedia("(min-width: 1000px)");
/** What each part of the page shows now: { stage, side, which, sideWhich, modes }. */
function layout(state) {
  const playing = here() && view.mode === "free";
  const bar = pages?.alert();
  const alert = bar ? alertBar(bar) : "";
  if (playing) return { modes: alert || modes(view.mode), stage: free(state), which: `free ${game.phase} ${state.round}`, side: visit(game) };
  const top = here() ? modes(view.mode) : "";
  if (!money) return { modes: top, stage: later(...LATER[here() ? "money" : view.tab]), which: here() ? "money" : view.tab };
  const fit = show.rows(innerWidth, innerHeight, !!bar, money.credit > 0n);
  if (here()) {
    const panel = pages.panel(), mine = pages.at === "mine", stage = { modes: top, name: "money" };
    if (!wide.matches) {
      const own = panel && bar && pages.at === "game" && pages.id === bar.id; // the thing itself is on the screen
      if (panel) return { ...stage, modes: own || !bar ? top : alert, stage: panel.html, which: panel.key };
      if (mine) return { ...stage, stage: show.stage("board", `${show.head("board", undefined, 1)}${pages.mine(fit)}`), which: "mine" };
      return { ...stage, modes: alert || top, stage: pages.board(fit), which: "board" };
    }
    return { ...stage, modes: panel && bar && pages.id !== bar.id ? alert : top, stage: pages.board(fit), which: "board",
      side: `${show.head(panel ? "mine" : null)}${panel ? panel.html : `<div class="own">${pages.mine(fit)}</div>`}`, sideWhich: panel?.key ?? "mine" };
  }
  if (view.tab === "stats") {
    if (now() - ballots.at > 60) queueMicrotask(countFree);
    readPoll();
    return { modes: alert, which: `stats ${view.statsGroup}`, stage: show.stats({ s: money.stats(), online: game.counts().online || null, complete: money.complete, loaded: money.loaded, problem: money.problem, all: fit.allStats, group: view.statsGroup,
      votes: { wallet: money.poll && money.poll.yes + money.poll.no, free: ballots.free?.reached ? ballots.free.yes + ballots.free.no : null, freeMore: ballots.free?.full } }) };
  }
  if (view.tab === "leaders") {
    const now1 = show.ranking(money.leaders(), money.me, view.leadPage, fit.leaders);
    view.leadPage = now1.page;
    return { modes: alert, stage: show.leaders({ ...now1, connected: !!money.me, loaded: money.loaded, complete: money.complete }), which: "leaders" };
  }
  return { modes: alert, ...voting() };
}

/** Wallet votes are read when a screen shows them, at most once in 30 seconds. */
function readPoll() {
  if (view.reading || (money.poll && now() - (view.readAt ?? 0) < 30)) return;
  view.reading = true;
  money.readPoll().then(() => { view.readAt = now(); }, () => {}).finally(() => setTimeout(() => { view.reading = false; }, 3000));
}

function voting() {
  const job = money.jobs.get("vote");
  if (job) { const s = pages.at, k = pages.key; Object.assign(pages, { at: "job", key: "vote" }); const panel = pages.panel(); Object.assign(pages, { at: s, key: k }); return { stage: panel.html, which: panel.key }; }
  const votedFree = ballots.key.likes !== null, votedWallet = money.voted === true;
  if ((votedFree || votedWallet) && !view.voteMore) {
    if (now() - ballots.at > 60) queueMicrotask(countFree);
    readPoll();
    return { stage: show.results({ free: ballots.free, wallet: money.poll, votedFree, votedWallet }), which: "results" };
  }
  return { stage: show.vote({ kind: view.voteKind, sending: ballots.busy && view.sending }), which: `vote ${view.voteKind}` };
}

/** Both kinds of game are told in the same voice: the new heading and its text. */
const tell = (box) => { $("say").textContent = [...box.querySelectorAll(".words > *")].map((e) => e.textContent).join(". "); };

function refresh() {
  if (!net || now() - pressed < 3) return;
  if (net.connected) view.everConnected = true;
  const busy = here() && view.mode === "free" && ["pick", "locked", "show"].includes(game.phase);
  pages?.announce({ justCame: !view.acted && now() - view.cameAt < 20, busy });
  const playing = here() && view.mode === "free";
  const state = freeState();
  const now1 = layout(state);
  const urgent = pages?.alert();
  put("tabs", tabs(view.tab, !!urgent || (!playing && ["pick", "win", "lose", "draw"].includes(game.phase))));
  put("modes", now1.modes);
  $("notice").textContent = playing ? notice({ connected: net.connected, everConnected: view.everConnected, clockWrong: net.clockWrong })
    : money?.loaded && money.problem ? "The test network doesn't answer. Trying again…" : money?.chain.stopped ? "The test network has stopped. Deadlines keep running." : "";
  const main = document.querySelector("main");
  main.classList.toggle("with-side", !!now1.side);
  main.classList.toggle("money", now1.name === "money" && !!now1.side);
  const freshSide = put("side", now1.side ?? "", now1.sideWhich);
  const fresh = put("stage", now1.stage, now1.which);
  if (fresh) tell($("stage"));
  if (freshSide && now1.sideWhich && now1.sideWhich !== "mine") {
    tell($("side"));
    if (view.clicked) $("side").querySelector("h1")?.focus({ preventScroll: true });
  }
  ask(pages?.dialog());
  view.clicked = false;
  view.title = urgent && urgent.is !== "claiming" ? urgent : null;
  document.title = TITLES[game.phase] ? `${TITLES[game.phase]} · Open Trade Protocol` : TITLE;
  clocks();
}

/** The window about the wallet, in the middle of the page. */
function ask(window) {
  const box = $("ask");
  if (!window) { if (box.open) { box.close(); delete shown.ask; } return; }
  const fresh = put("ask", window.html, window.key);
  if (!box.open) box.showModal();
  if (fresh) { box.querySelector("h2")?.focus({ preventScroll: true }); $("say").textContent = [...box.querySelectorAll("h2, h2 + p")].map((e) => e.textContent).join(". "); }
}

function clocks() {
  for (const el of document.querySelectorAll("[data-until]")) {
    const left = Math.max(0, el.dataset.until - now());
    el.textContent = timeLeft(left, "long" in el.dataset);
    const ring = el.closest(".ring");
    ring?.style.setProperty("--left", Math.min(1, left / PICK));
    ring?.classList.toggle("near", left <= 10);
  }
  if (view.title) document.title = `${timeLeft(view.title.until - now(), true)} · ${ALERTS[view.title.is]}`;
}

/** Leaving now could cost the whole stake, so the browser asks first. */
addEventListener("beforeunload", (e) => {
  if (pages && (pages.claiming() || money.urgent().some((g) => g.is === "move"))) e.preventDefault();
});

function tick() {
  game.tick();
  // The opponent's messages are always checked, however many strangers write to us.
  net.opponent = game.game?.peer ?? game.asking?.to ?? game.pending?.from ?? game.joining?.to ?? null;
  net.listen({ me: game.me, lobby: here() || view.tab === "stats" });
  refresh();
}

// ---- what the player does ----
async function toClipboard(text) {
  const input = document.querySelector("#side .link") ?? document.querySelector(".link");
  const value = text ?? input.value;
  try { await navigator.clipboard.writeText(value); return true; } catch { if (input?.value !== value) return false; input.select(); return document.execCommand("copy"); }
}
function saveFile(name, text, type = "text/plain") {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return true;
}
async function copy() {
  if (!(await toClipboard())) return;
  view.copied = true;
  if (pages) pages.copied = true;
  $("say").textContent = "Copied";
  refresh();
}

const ACTS = {
  tab: ({ tab }) => { view.tab = tab; view.voteMore = false; game.setOpen(here()); },
  mode: ({ mode }) => { view.mode = mode; },
  free: () => { view.mode = "free"; },
  "play-free": () => { moneyActs["close-ask"](); Object.assign(view, { tab: "play", mode: "free" }); game.setOpen(true); },
  find: () => game.find(),
  invite: () => { view.copied = false; game.inviteFriend(); },
  stop: () => { dropLink(); game.leave(); },
  leave: () => game.leave(),
  join: () => { dropLink(); game.join(); },
  retry: () => { game.go("join"); game.join(); },
  pick: ({ move }) => game.pick(move),
  again: () => game.again(),
  copy,
  share: () => navigator.share({ title: "Rock, paper, scissors", url: inviteLink() }).catch(() => {}),
  help: () => { $("help").innerHTML = help; $("help").showModal(); },
};
const VOTE_ACTS = {
  "vote-kind": ({ value }) => { view.voteKind = value; },
  "vote-free": () => Object.assign(view, { voteKind: "free", voteMore: true }),
  "vote-wallet": () => Object.assign(view, { voteKind: "wallet", voteMore: true }),
  "vote-home": () => { money.forget("vote"); view.voteMore = false; },
  yes: () => castVote(true),
  no: () => castVote(false),
};
async function castVote(likes) {
  if (ballots.busy) return;
  if (view.voteKind === "wallet") return pages.withWallet(() => { view.voteMore = false; return money.vote(likes); });
  Object.assign(view, { sending: true });
  const vote = makeVote(ballots.key.secret, likes, now());
  await countFree(vote);
  view.sending = false;
  if (!ballots.free?.accepted) { $("say").textContent = "No relay took the vote. Try again."; $("notice").textContent = "No relay took the vote. Try again."; return; }
  ballots.key.likes = likes;
  store.set("vote", JSON.stringify(ballots.key));
  view.voteMore = false;
}
const dropLink = () => { if (location.hash) history.replaceState(null, "", location.pathname + location.search); };

document.addEventListener("click", (e) => {
  if (e.target === $("help")) return $("help").close();
  const target = e.target.closest("[data-act]");
  if (!target || !net) return;
  pressed = 0;
  Object.assign(view, { acted: true, clicked: true });
  const { act } = target.dataset;
  const inMoney = money && here() && view.mode === "money";
  if (act === "stats-group") view.statsGroup = target.dataset.value;
  else if (money && WALLET_ACTS.includes(act)) moneyActs[act](target.dataset);
  else if (act === "page" && target.dataset.what === "leaders") view.leadPage = Number(target.dataset.value);
  else if (inMoney && moneyActs[act]) moneyActs[act](target.dataset);
  else if (money && act === "alert") moneyActs.alert();
  else if (money && view.tab === "vote" && VOTE_ACTS[act]) VOTE_ACTS[act](target.dataset);
  else if (money && view.tab === "vote" && ["again", "drop-job", "switch", "connect"].includes(act)) voteJob[act]();
  else ACTS[act]?.(target.dataset);
  refresh();
});
document.addEventListener("input", (e) => {
  if (!e.target.matches("[data-field]") || !moneyActs) return;
  moneyActs.type({ field: e.target.dataset.field, value: e.target.value });
  refresh();
});
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches?.("[data-field]")) e.target.blur(); });
const moneyActs = pages?.acts();
const WALLET_ACTS = ["wallet", "close-ask", "ask-again", "change-wallet", "reconnect", "diagnostics"]; // the same on every tab
$("ask").addEventListener("cancel", (e) => { e.preventDefault(); moneyActs["close-ask"](); refresh(); });
const voteJob = { again: () => pages.withWallet(() => money.again("vote")), "drop-job": () => money.forget("vote"), switch: () => { pages.key = "vote"; pages.at = "job"; return moneyActs.switch(); }, connect: () => pages.withWallet(() => money.again("vote")) };
wide.addEventListener("change", () => refresh());
addEventListener("resize", () => refresh());
addEventListener("hashchange", () => { if (net) { openLink(); refresh(); } });
let left = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { left = now(); return; }
  if (now() - left > 30) Object.assign(view, { cameAt: now(), acted: false }); // coming back counts as a new visit
  if (net) tick();
  money?.tick();
});

start();
// otp-qv8lintm9choum
