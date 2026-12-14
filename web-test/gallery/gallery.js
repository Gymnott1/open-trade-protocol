// Shows one screen at a time with made-up data: /gallery/?s=name. Everything is drawn by the site's own screen functions.
import { LATER, alertBar, button, free, help, later, modes, notice, tabs, timeLeft, visit } from "/js/screens.js";
import { ICONS } from "/js/icons.js";
import * as show from "/js/money-screens.js";

const tally = { win: 4, lose: 3, draw: 2 };
const history = [["paper", "rock", "win"], ["rock", "rock", "draw"], ["scissors", "rock", "lose"], ["rock", "scissors", "win"], ["paper", "scissors", "lose"], ["scissors", "paper", "win"]]
  .map(([mine, theirs, result]) => ({ mine, theirs, result }));
const base = { online: 7, looking: 2, round: 1, until: 21, mine: "paper", theirs: "rock", tally, history,
  link: "https://example.org/otp/#join=3f9a…", canShare: true, connected: 4, everConnected: true };
const FREE = {
  "free-home": { phase: "home", tally: { win: 0, lose: 0, draw: 0 }, history: [] }, "free-home-alone": { phase: "home", online: 1 },
  "free-offline": { phase: "home", connected: 0 }, "free-clock": { phase: "home", clockWrong: true },
  "free-seek": { phase: "seek" }, "free-seek-long": { phase: "seek", long: true }, "free-invite": { phase: "invite" },
  "free-join": { phase: "join" }, "free-joining": { phase: "joining" }, "free-absent": { phase: "absent" }, "free-full": { phase: "full" },
  "free-pick": { phase: "pick" }, "free-pick-round": { phase: "pick", round: 3, until: 8 }, "free-locked": { phase: "locked" }, "free-show": { phase: "show" },
  "free-win": { phase: "win" }, "free-win-asked": { phase: "win", theyWant: true }, "free-win-waiting": { phase: "win", iWant: true }, "free-win-gone": { phase: "win", gone: true },
  "free-lose": { phase: "lose", mine: "scissors" }, "free-draw": { phase: "draw", mine: "rock", until: 3 },
  "free-left": { phase: "left" }, "free-late": { phase: "late" }, "free-cheat-two": { phase: "cheat", why: "two" }, "free-cheat": { phase: "cheat", why: "changed" },
};

const screens = {};
for (const [name, s] of Object.entries(FREE)) {
  const state = { ...base, ...s };
  screens[name] = () => ({ tab: "play", modes: modes("free"), notice: notice(state), stage: free(state), side: visit(state) });
}
for (const [id, text] of Object.entries(LATER)) screens[`closed-${id}`] = () => ({ tab: id === "money" ? "play" : id, modes: id === "money" ? modes("money") : "", stage: later(...text) });
screens["free-help"] = () => ({ ...screens["free-home"](), help: true });

// ---- test money ----
const E = (text) => BigInt(Math.round(Number(text) * 1e6)) * 10n ** 12n;
const ME = `0x41c2${"a7".repeat(16)}9ae0`;
const MIN = 60, H = 3600;
const OPEN = [["0.001", 4, 0], ["0.0001", 24, 2 * MIN], ["0.01", 4, 6 * MIN], ["0.001", 24, 11 * MIN], ["0.0001", 4, 18 * MIN], ["0.001", 4, 25 * MIN], ["0.0001", 24, 40 * MIN], ["0.01", 24, 23 * H], ["0.001", 24, 5 * 24 * H]];
const cards = OPEN.map(([stake, h, age], i) => ({ id: 40 - i, stake: E(stake), window: h * H, age, own: i === 2 }));
const g = (is, more = {}) => ({ id: 7, is, stake: E("0.001"), window: 86400, pot: E("0.0021"), mineBack: E("0.0021"), credit: 0n, hand: "rock", theirs: null, own: true, until: 23 * H + 41 * MIN, ...more });
const list = [g("move", { until: 28 * MIN + 5, own: false, hand: null }), g("reveal", { until: 8 * MIN + 14 }), g("pot", { hand: "paper" }), g("claimed", { until: 12 * MIN, hand: "scissors" }), g("wait", { own: false, hand: "paper" }),
  g("open", { until: 6 * 24 * H, stake: E("0.0001") }), g("win"), g("missed-lose")];
const soon = { is: "move", until: 28 * MIN + 5, more: 1 };
const wide = matchMedia("(min-width: 1000px)");
const fit = (alert) => show.rows(innerWidth, innerHeight, alert, true);
const board = (more = {}) => show.board({ games: cards.slice(0, fit(!!more.alert && !wide.matches).cards), stake: "", page: 1, pages: 4, count: 2, loaded: true, problem: null, ...more, ...(wide.matches ? { alert: "" } : {}) });
const mine = (title, more = {}) => show.mine({ games: list.slice(0, fit(false).mine), page: 1, pages: 2, credit: E("0.0042"), me: ME, collecting: false, title, ...more });
/** On a phone the game covers the board. On a wide screen the board stays and the game opens beside it. */
const panel = (html, kind = "", alert = false) => () => {
  const top = alert ? alertBar(soon) : modes("money"), box = html.startsWith("<section") ? html : show.stage(kind, html);
  return wide.matches ? { tab: "play", alert: true, modes: top, money: true, stage: board(), side: `${button("mine", `${ICONS.back}My challenges`, "quiet")}${box}` } : { tab: "play", alert: true, modes: top, stage: box };
};
const main = (stage, side = mine(false)) => ({ tab: "play", modes: modes("money"), money: true, stage, side: wide.matches ? side : "" });
const job = (what, step, more = {}) => ({ what, step, stake: String(E("0.001")), move: "scissors", amount: String(E("0.0042")), likes: true, ...more });
const left = 26 * MIN + 12;
Object.assign(screens, {
  "money-board": () => main(board()),
  "money-board-alert": () => main(board({ alert: alertBar(soon) })),
  "money-board-claiming": () => main(board({ alert: alertBar({ is: "claiming" }) })),
  "money-empty": () => main(board({ games: [], pages: 1, count: 0 }), mine(false, { games: [], credit: 0n })),
  "money-empty-filter": () => main(board({ games: [], pages: 1, stake: "0.01", alert: alertBar(soon) })),
  "money-loading": () => main(board({ games: [], pages: 1, count: 0, loaded: false }), mine(false, { games: [], credit: 0n, me: null })),
  "money-chain-error": () => main(board({ games: [], pages: 1, count: 0, loaded: false, problem: "x" }), mine(false, { games: [], credit: 0n })),
  "money-mine": () => (wide.matches ? main(board()) : { tab: "play", alert: true, modes: modes("money"), stage: show.stage("board", mine(true)) }),
  "money-mine-none": () => (wide.matches ? main(board(), mine(false, { games: [], credit: 0n, me: null })) : { tab: "play", modes: modes("money"), stage: show.stage("board", mine(true, { games: [], credit: 0n, me: null })) }),
  "money-post": panel(show.form({ move: null, stake: "0.001", window: 86400 })), "money-post-ready": panel(show.form({ move: "rock", stake: "0.01", window: 14400 })),
  "money-post-alert": panel(show.form({ move: "paper", stake: "0.0001", window: 86400, checking: true }), "", true),
  "money-backup": panel(show.backup.ask()), "money-backup-sign": panel(show.backup.signing()),
  "money-backup-code": panel(show.backup.code({ code: `0x${"4f".repeat(32)}`, why: "wallet", copied: false }), "tight"), "money-backup-copied": panel(show.backup.code({ code: `0x${"4f".repeat(32)}`, copied: true }), "tight"),
  "money-take": panel(show.take({ game: cards[0] }), "form"), "money-take-checking": panel(show.take({ game: cards[0], checking: true }), "form"),
  "money-poor-claim": panel(show.poor({ need: E("0.00101"), have: E("0.001"), what: "claim", address: ME })), "money-poor-post": panel(show.poor({ need: E("0.01101"), have: 0n, what: "post", address: ME })),
  "money-move": panel(show.move({ until: left, stake: E("0.001"), chosen: null }), "form due"), "money-move-near": panel(show.move({ until: 4 * MIN + 9, stake: E("0.001"), chosen: "scissors", near: true }), "form due"),
});
for (const what of ["post", "claim", "move", "reveal", "collect"]) {
  const until = what === "move" ? left : what === "reveal" ? 3 * H : undefined;
  screens[`money-wallet-${what}`] = panel(show.waiting({ job: job(what, "wallet"), until, slow: what === "move" || what === "claim" }));
  screens[`money-sent-${what}`] = panel(show.waiting({ job: job(what, "sent"), until, link: "#" }));
  screens[`money-late-${what}`] = panel(show.waiting({ job: job(what, "late", { ours: what === "move" }), until, link: "#" }));
}
for (const why of ["refused", "funds", "locked", "network", "other"]) screens[`money-${why}-move`] = panel(show.trouble({ job: job("move", "failed", { why, text: "Internal JSON-RPC error: the server is busy, please try again later" }), until: left, network: "Base Sepolia" }));
for (const why of ["refused", "faster", "withdrawn", "closed", "taken", "early", "storage", "refused-by-chain", "other"]) screens[`money-${why}`] = panel(show.trouble({ job: job("claim", "failed", { why, hash: "0x1", text: "Internal JSON-RPC error: the server is busy, please try again later" }), network: "Base Sepolia" }));
for (const step of Object.keys(show.wallets)) screens[`money-wallet-${step}`] = panel(show.wallets[step]({ names: ["MetaMask", "Rabby Wallet", "Coinbase Wallet"], network: "Base Sepolia" }));
for (const is of show.GAME_STATES) {
  const more = { reveal: { theirs: "scissors" }, slept: { theirs: "paper" }, win: { theirs: "scissors", credit: E("0.0021") }, lose: { theirs: "paper", mineBack: E("0.0001"), credit: E("0.0001") }, draw: { theirs: "rock", mineBack: E("0.0011"), credit: E("0.0011") },
    pot: { why: "move" }, claimed: { until: 26 * MIN }, "missed-win": { credit: E("0.0021") }, open: { code: true }, toolate: { hand: null, own: false } }[is];
  screens[`money-game-${is}`] = panel(show.game(g(is, { link: "#", ...more })), show.kindOf({ is }));
}
screens["money-game-reveal-near"] = panel(show.game(g("reveal", { theirs: "scissors", until: 8 * MIN + 14, near: true })));
screens["money-other-account"] = panel(show.otherAccount({ is: "move", until: left, account: ME }));
screens["money-enter-code"] = panel(show.enterCode({ until: 3 * H, wrong: false }));
screens["money-enter-code-wrong"] = panel(show.enterCode({ until: 41 * MIN, near: true, wrong: true }));

// ---- stats, ranking, vote ----
const LEAD = [["8c", "0.0140", 31, 19], ["1f", "0.0090", 22, 13], ["e4", "0.0062", 40, 23], ["5d", "0.0051", 12, 9], ["a0", "0.0040", 17, 10], ["77", "0.0031", 9, 6], ["3b", "0.0020", 14, 8], ["c9", "0.0018", 8, 5]]
  .map(([a, net, games, wins], i) => ({ rank: i + 1, who: `0x${a}${"0".repeat(34)}41d0`, net: E(net), games, wins }));
const table = (more) => show.leaders({ list: LEAD.slice(0, fit(more?.alert).leaders), me: { rank: 38, who: ME, net: -E("0.001"), games: 5, wins: 2 }, page: 1, pages: 12, total: 94, loaded: true, complete: true, ...more });
const numbers = { s: { open: 14, finished: 214, missed: 9, locked: E("0.0386"), staked: E("1.386"), playing: 3, cancelled: 2 }, online: 7, complete: true, loaded: true };
const votes = { free: { yes: 109, no: 31, reached: 4, asked: 5 }, wallet: { yes: 14, no: 9 }, votedFree: true, votedWallet: false };
const tab = (name, stage, alert) => () => ({ tab: name, alert, modes: alert ? alertBar(soon) : "", stage: stage() });
for (const [name, alert] of [["", false], ["-alert", true]]) Object.assign(screens, {
  [`stats${name}`]: tab("stats", () => show.stats(numbers), alert), [`leaders${name}`]: tab("leaders", () => table({ alert }), alert),
  [`vote${name}`]: tab("vote", () => show.vote({ kind: "free" }), alert), [`vote-results${name}`]: tab("vote", () => show.results(votes), alert),
  [`free-home${name || "-again"}`]: () => ({ ...screens["free-home"](), alert, ...(alert ? { modes: alertBar(soon) } : {}) }), [`free-pick${name || "-again"}`]: () => ({ ...screens["free-pick"](), alert, ...(alert ? { modes: alertBar(soon) } : {}) }),
});
Object.assign(screens, {
  "stats-loading": tab("stats", () => show.stats({ loaded: false })), "stats-error": tab("stats", () => show.stats({ loaded: false, problem: "x" })), "stats-counting": tab("stats", () => show.stats({ ...numbers, online: null, complete: false })),
  "leaders-none": tab("leaders", () => table({ list: [] })), "leaders-not-me": tab("leaders", () => table({ me: undefined, complete: false })),
  "vote-wallet": tab("vote", () => show.vote({ kind: "wallet" })), "vote-sending": tab("vote", () => show.vote({ kind: "free", sending: true })), "vote-first": tab("vote", () => show.results({ ...votes, wallet: { yes: 0, no: 0 }, free: null, votedFree: false, votedWallet: true })),
});
window.SCREENS = Object.keys(screens);

const name = new URLSearchParams(location.search).get("s") ?? "free-home";
const site = new DOMParser().parseFromString(await (await fetch("/index.html")).text(), "text/html");
document.body.append(...site.body.children);
const put = (id, html = "") => { document.getElementById(id).innerHTML = html; };

function draw() {
  const s = screens[name]();
  put("tabs", tabs(s.tab, s.alert));
  put("modes", s.modes);
  put("notice", s.notice);
  put("stage", s.stage);
  put("side", s.side);
  const box = document.querySelector("main");
  box.classList.toggle("with-side", !!s.side);
  box.classList.toggle("money", !!s.money && !!s.side);
  for (const el of document.querySelectorAll("[data-until]")) {
    el.textContent = timeLeft(Number(el.dataset.until), "long" in el.dataset);
    el.closest(".ring")?.style.setProperty("--left", el.dataset.until / 30);
    el.closest(".ring")?.classList.toggle("near", el.dataset.until <= 10);
  }
}
draw();
addEventListener("resize", draw);
if (screens[name]().help) { put("help", help); document.getElementById("help").showModal(); }
await document.fonts.ready;
window.READY = true;
