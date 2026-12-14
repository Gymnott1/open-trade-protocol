// Joins the game, the relays and the screen.
import { RELAYS, relaysFor } from "./config.js";
import { FreePlay, PICK } from "./game.js";
import { Relays } from "./relays.js";
import { LATER, free, help, later, modes, notice, tabs, visit } from "./screens.js";

const $ = (id) => document.getElementById(id);
const now = () => Date.now() / 1000;
const SAVED = "otp-free";
const view = { tab: "play", mode: "free", copied: false, everConnected: false };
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

async function start() {
  const fresh = game.secret;
  if (saved && game.restore(saved)) {
    // A reload may come before the old page has let go of its lock.
    let mine = await alone(game.me);
    if (!mine) { await new Promise((r) => setTimeout(r, 400)); mine = await alone(game.me); }
    if (!mine) { game.useKey(fresh); game.home(); }
  }
  if (!saved) await alone(game.me);
  net = new Relays({ urls: relaysFor(location), me: game.me, lobby: true, onMessage: (m) => game.receive(m), onStatus: status });
  openLink();
  game.setOpen(true);
  refresh();
  setInterval(tick, 500);
}

let connected = 0;
function status() {
  if (!connected && net.connected && game.open) game.sayHere(); // what was sent without a connection is lost
  connected = net.connected;
  refresh();
}

function openLink() {
  if (location.hash.startsWith("#join=") && game.openLink(location.hash)) Object.assign(view, { tab: "play", mode: "free" });
}

const here = () => view.tab === "play";
const inviteLink = () => `${location.origin}${location.pathname}${relaysFor(location) === RELAYS ? "" : location.search}#${game.link}`;

function freeState() {
  const g = game.game;
  const round = g?.rounds[g.round];
  const { online, looking } = game.counts();
  return {
    phase: game.phase, until: game.until, why: game.why, round: g?.round, friend: g?.friend, gone: g?.gone,
    mine: round?.mine?.move, theirs: round?.theirs?.move, iWant: g && g.next > g.round, theyWant: g && g.theirNext > g.round,
    online, looking, long: game.phase === "seek" && now() - game.seekAt > 15,
    link: game.phase === "invite" ? inviteLink() : "", canShare: !!navigator.share, copied: view.copied,
  };
}

// ---- drawing ----
const shown = {};
/** Replaces a part of the page only if it really changed, and keeps the keyboard focus where it was. */
function put(id, html, state = "") {
  if (shown[id]?.html === html) return false;
  const box = $(id);
  const had = box.contains(document.activeElement) ? document.activeElement : null;
  const { act, tab, mode, move } = had?.dataset ?? {};
  const fresh = shown[id]?.state !== state;
  shown[id] = { html, state };
  box.innerHTML = html;
  box.classList.toggle("fresh", fresh);
  if (had) {
    const same = [...box.querySelectorAll("[data-act]")].find((b) => b.dataset.act === act && b.dataset.tab === tab && b.dataset.mode === mode && b.dataset.move === move);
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

function refresh() {
  if (!net || now() - pressed < 3) return;
  if (net.connected) view.everConnected = true;
  const playing = here() && view.mode === "free";
  const state = freeState();
  put("tabs", tabs(view.tab, !playing && ["pick", "win", "lose", "draw"].includes(game.phase)));
  put("modes", here() ? modes(view.mode) : "");
  $("notice").textContent = playing ? notice({ connected: net.connected, everConnected: view.everConnected, clockWrong: net.clockWrong }) : "";
  document.querySelector("main").classList.toggle("with-side", playing);
  put("side", playing ? visit(game) : "");
  const which = playing ? `free ${game.phase} ${state.round}` : here() ? "money" : view.tab;
  const fresh = put("stage", playing ? free(state) : later(...LATER[here() ? "money" : view.tab]), which);
  if (fresh) $("say").textContent = [...$("stage").querySelectorAll(".words > *")].map((e) => e.textContent).join(". ");
  document.title = TITLES[game.phase] ? `${TITLES[game.phase]} · Open Trade Protocol` : "Open Trade Protocol";
  clocks();
}

function clocks() {
  for (const el of document.querySelectorAll("[data-until]")) {
    const left = Math.max(0, el.dataset.until - now());
    el.textContent = Math.ceil(left);
    const ring = el.closest(".ring");
    ring?.style.setProperty("--left", Math.min(1, left / PICK));
    ring?.classList.toggle("near", left <= 10);
  }
}

function tick() {
  game.tick();
  // The opponent's messages are always checked, however many strangers write to us.
  net.opponent = game.game?.peer ?? game.asking?.to ?? game.pending?.from ?? game.joining?.to ?? null;
  net.listen({ me: game.me, lobby: here() });
  refresh();
}

// ---- what the player does ----
async function copy() {
  const input = document.querySelector(".link");
  try { await navigator.clipboard.writeText(input.value); } catch { input.select(); if (!document.execCommand("copy")) return; }
  view.copied = true;
  $("say").textContent = "Link copied";
  refresh();
}

const ACTS = {
  tab: ({ tab }) => { view.tab = tab; game.setOpen(here()); },
  mode: ({ mode }) => { view.mode = mode; },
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
const dropLink = () => { if (location.hash) history.replaceState(null, "", location.pathname + location.search); };

document.addEventListener("click", (e) => {
  if (e.target === $("help")) return $("help").close();
  const target = e.target.closest("[data-act]");
  if (!target || !net) return;
  pressed = 0;
  ACTS[target.dataset.act]?.(target.dataset);
  refresh();
});
addEventListener("hashchange", () => { if (net) { openLink(); refresh(); } });
document.addEventListener("visibilitychange", () => { if (net && !document.hidden) tick(); });

start();
