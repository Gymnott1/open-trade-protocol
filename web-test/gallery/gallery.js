// Shows one screen at a time with made-up data: /gallery/?s=name. Everything is drawn by the site's own screen functions.
import { LATER, alertBar, free, help, later, modes, notice, tabs, timeLeft, visit } from "/js/screens.js";
import * as show from "/js/money-screens.js";

const tally = { win: 4, lose: 3, draw: 2 };
const history = [["paper", "rock", "win"], ["rock", "rock", "draw"], ["scissors", "rock", "lose"], ["rock", "scissors", "win"], ["paper", "scissors", "lose"], ["scissors", "paper", "win"]]
  .map(([mine, theirs, result]) => ({ mine, theirs, result }));
const base = { online: 7, looking: 2, round: 1, until: 21, mine: "paper", theirs: "rock", tally, history,
  link: "https://example.org/otp/#join=3f9a…", canShare: true, connected: 4, everConnected: true };
const coins = (text) => BigInt(Math.round(Number(text) * 1e6)) * 10n ** 12n;
/** Made-up numbers that fit together: staked is paid out and held. */
const S = { open: 14, moving: 3, revealing: 2, finished: 214, draws: 61, missed: 9, cancelled: 2, staked: coins("1.4246"), paid: coins("1.386"), held: coins("0.0386"), openStakes: coins("0.0281"), biggest: coins("0.01"), biggestOpen: coins("0.01"),
  rock: 151, paper: 132, scissors: 127, wallets: 94, latest: { won: "scissors", lost: "paper" } };
base.live = show.live({ s: S, online: 7 });
const FREE = {
  "free-home": { phase: "home", tally: { win: 0, lose: 0, draw: 0 }, history: [] }, "free-home-alone": { phase: "home", online: 1, live: undefined }, "free-home-reading": { phase: "home", live: show.live({ s: null, online: 0 }) }, "free-home-no-chain": { phase: "home", live: show.live({ s: null, online: 3, problem: "x" }) }, "free-home-empty": { phase: "home", live: show.live({ online: 1, s: { ...S, open: 0, finished: 0, openStakes: 0n, biggestOpen: 0n, latest: null } }) }, "free-home-missed": { phase: "home", live: show.live({ online: 1200, s: { ...S, open: 1284, openStakes: coins("12.3456"), latest: { missed: true } } }) },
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
const OPEN = [["0.001", 4, 4 * H - 20, 12], ["0.0001", 24, 6 * 24 * H + 23 * H, 0], ["0.0137", 4, 3 * H + 54 * MIN, 1], ["0.00255", 24, 5 * 24 * H, 204], ["0.0001", 4, 41 * MIN + 9, 3], ["0.001", 4, 25 * MIN, 8], ["0.123456", 24, 2 * 24 * H + 13 * H, 1204], ["12.5", 24, 23 * H + 41 * MIN, 0]];
const cards = Array.from({ length: 60 }, (_, i) => { const [stake, h, until, games] = OPEN[i % OPEN.length]; return { id: 90 - i, stake: E(stake), window: h * H, until, games, poster: `0x${(i * 37 % 256).toString(16).padStart(2, "0")}${"c4".repeat(17)}9d1e`, own: i === 2 }; });
const huge = cards.map((c) => ({ ...c, stake: E("123456.123456"), games: 12041, own: true }));
const g = (is, more = {}) => ({ id: 7, is, stake: E("0.001"), window: 86400, pot: E("0.0021"), mineBack: E("0.0021"), credit: 0n, hand: "rock", theirs: null, own: true, until: 23 * H + 41 * MIN, ...more });
const list = [g("move", { until: 28 * MIN + 5, own: false, hand: null }), g("reveal", { until: 8 * MIN + 14 }), g("pot", { hand: "paper" }), g("claimed", { until: 12 * MIN, hand: "scissors" }), g("wait", { own: false, hand: "paper" }),
  g("open", { until: 6 * 24 * H, stake: E("0.0001") }), g("win"), g("missed-lose")];
const ended = ["win", "lose", "draw", "missed-win", "missed-lose", "slept"].map((is) => g(is));
const soon = { is: "move", until: 28 * MIN + 5, more: 1 };
const wide = matchMedia("(min-width: 1000px)");
const fit = (alert) => show.rows(innerWidth, innerHeight, alert, true);
const board = (more = {}) => show.board({ games: cards.slice(0, fit(false).cards), shown: 57, fits: 60, open: 60, known: 1840, covers: "all", page: 1, pages: 4, count: 2, loaded: true, problem: null, ...more });
const filter = (more = {}) => panel(show.filter({ from: "0.001", to: "", left: "", poster: "", wrong: false, shown: 14, open: 57, fits: 16, known: 5000, covers: "newest", ...more }));
const form = (more = {}) => panel(show.form({ move: "rock", stake: "0.001", wei: E("0.001"), fees: E("0.00001"), balance: E("0.0423"), window: 86400, ...more }));
const mine = (more = {}) => show.mine({ games: list.slice(0, fit(false).mine), page: 1, pages: 2, credit: E("0.0042"), me: ME, wallet: "MetaMask", collecting: false, ...more });
const beside = (html) => `${show.head()}<div class="own">${html}</div>`;
/** On a phone the game covers the board. On a wide screen the board stays and the game opens beside it. */
const panel = (html, kind = "", alert = false) => () => {
  const top = alert ? alertBar(soon) : modes("money"), box = html.startsWith("<section") ? html : show.stage(kind, html);
  return wide.matches ? { tab: "play", alert: true, modes: top, money: true, stage: board(), side: `${show.head("mine")}${box}` } : { tab: "play", alert: true, modes: top, stage: box };
};
const main = (stage, side = mine(), bar = "") => ({ tab: "play", modes: bar || modes("money"), money: true, stage, side: wide.matches ? beside(side) : "" });
const own = (more) => () => (wide.matches ? main(board(), mine(more)) : { tab: "play", alert: true, modes: modes("money"), stage: show.stage("board", `${show.head("board", undefined, 1)}${mine(more)}`) });
const dialog = (step, more = {}) => () => ({ ...main(board()), ask: show.wallets[step]({ name: "MetaMask", names: ["Binance Wallet", "MetaMask"], now: -1, more: true, network: "Base Sepolia", ...more }) });
const job = (what, step, more = {}) => ({ what, step, stake: String(E("0.001")), move: "scissors", amount: String(E("0.0042")), likes: true, ...more });
const left = 26 * MIN + 12;
Object.assign(screens, {
  "money-board": () => main(board()),
  "money-board-alert": () => main(board(), mine(), wide.matches ? "" : alertBar(soon)),
  "money-board-claiming": () => main(board(), mine(), wide.matches ? "" : alertBar({ is: "claiming" })),
  "money-empty": () => main(board({ games: [], pages: 1, count: 0 }), mine({ games: [], credit: 0n })),
  "money-empty-filter": () => main(board({ games: [], pages: 1, filters: 2, shown: 0, fits: 0 }), mine(), wide.matches ? "" : alertBar(soon)),
  "money-board-filtered": () => main(board({ filters: 2, sort: "time", turned: true, shown: 14, fits: 14, pages: 12, page: 11 })), "money-board-loading-older": () => main(board({ covers: "so far", sort: "games" })),
  "money-board-newest": () => main(board({ games: huge.slice(0, fit(false).cards), covers: "newest", known: 5000, open: 1234, fits: 1234, shown: 1180, sort: "stake", filters: 3, pages: 123, page: 100 })),
  "money-filter": filter(), "money-filter-empty": filter({ from: "", shown: 57, covers: "all" }), "money-filter-wrong": filter({ from: "abc", wrong: true, covers: "so far", poster: ME }),
  "money-ended": () => own({ games: ended.slice(0, fit(false).mine), credit: 0n })(),
  "money-loading": () => main(board({ games: [], pages: 1, count: 0, loaded: false }), mine({ games: [], credit: 0n, me: null })),
  "money-chain-error": () => main(board({ games: [], pages: 1, count: 0, loaded: false, problem: "x" }), mine({ games: [], credit: 0n })),
  "money-mine": own(), "money-mine-none": own({ games: [], credit: 0n, me: null }), "money-mine-offline": own({ wallet: null, credit: 0n }), "money-mine-collecting": own({ collecting: true }),
  "money-post": form({ move: null }), "money-post-ready": form({ stake: "0.01", wei: E("0.01"), window: 14400, balance: null }),
  "money-post-other": form({ other: true, stake: "0.0025", wei: E("0.0025") }), "money-post-other-empty": form({ other: true, stake: "", wei: undefined, why: "empty" }), "money-post-other-small": form({ other: true, stake: "0.00005", wei: undefined, why: "small" }),
  "money-post-other-poor": form({ other: true, stake: "123.456789", wei: E("123.456789") }),
  "money-post-alert": panel(show.form({ move: "paper", stake: "0.0001", wei: E("0.0001"), fees: E("0.00001"), balance: E("0.0423"), window: 86400, checking: true }), "", true),
  "money-backup": panel(show.backup.ask()), "money-backup-sign": panel(show.backup.signing({ n: 1, wallet: "MetaMask" })), "money-backup-sign-slow": panel(show.backup.signing({ n: 2, slow: true, wallet: "MetaMask" })), "money-backup-again": panel(show.backup.again()), "money-backup-safe": panel(show.backup.safe({ move: "rock", stake: E("0.001") })),
  "money-restore-sign": panel(show.backup.signing({ n: 0, slow: true, wallet: "MetaMask" })), "money-code-shown": panel(show.backup.code({ code: `0x${"4f".repeat(32)}`, safe: true }), "tight"),
  "money-backup-code": panel(show.backup.code({ code: `0x${"4f".repeat(32)}`, why: "wallet", copied: false }), "tight"), "money-backup-copied": panel(show.backup.code({ code: `0x${"4f".repeat(32)}`, copied: true, kept: true }), "tight"),
  "money-invite": panel(show.invite({ hand: "rock", link: "https://gymnott1.github.io/open-trade-protocol/#take=84532-0xbcde6f56bf3d99ef053fbddaecb45403586e5219-1234", canShare: true, copied: false })),
  "money-invite-copied": panel(show.invite({ hand: "paper", link: "https://gymnott1.github.io/open-trade-protocol/#take=84532-0xbcde6f56bf3d99ef053fbddaecb45403586e5219-1234", canShare: false, copied: true })),
  "money-opening": panel(show.opening()), "money-other-link": panel(show.badLink("other-link")), "money-no-game": panel(show.badLink("no-game")), "money-link-trouble": panel(show.badLink("link-trouble")),
  "money-take": panel(show.take({ game: cards[0], games: 12, until: 3 * H }), "form"), "money-take-checking": panel(show.take({ game: cards[6], games: 1204, until: 6 * 24 * H, checking: true }), "form"),
  "money-poor-claim": panel(show.poor({ need: E("0.00101"), have: E("0.001"), what: "claim", address: ME })), "money-poor-post": panel(show.poor({ need: E("0.01101"), have: 0n, what: "post", address: ME })),
  "money-move": panel(show.move({ until: left, stake: E("0.001"), chosen: null }), "form due"), "money-move-near": panel(show.move({ until: 4 * MIN + 9, stake: E("0.001"), chosen: "scissors", near: true }), "form due"),
});
for (const why of ["refused", "slow", "busy", "locked", "unapproved", "account", "other"]) screens[`money-backup-${why}`] = panel(show.backup.trouble({ why, n: 1, account: ME, text: "The requested account and/or method has not been authorized by the user." }));
for (const what of ["post", "claim", "move", "reveal", "collect"]) {
  const until = what === "move" ? left : what === "reveal" ? 3 * H : undefined;
  screens[`money-wallet-${what}`] = panel(show.waiting({ job: job(what, "wallet"), until, slow: what === "move" || what === "claim" }));
  screens[`money-sent-${what}`] = panel(show.waiting({ job: job(what, "sent"), until, link: "#" }));
  screens[`money-late-${what}`] = panel(show.waiting({ job: job(what, "late", { ours: what === "move" }), until, link: "#" }));
}
for (const why of ["refused", "funds", "locked", "slow", "busy", "unapproved", "account", "switched", "reconnected", "network", "other"]) screens[`money-${why}-move`] = panel(show.trouble({ job: job("move", "failed", { why, text: "Internal JSON-RPC error: the server is busy, please try again later" }), until: left, network: "Base Sepolia" }));
for (const why of ["refused", "faster", "withdrawn", "closed", "taken", "early", "storage", "backup", "refused-by-chain", "other"]) screens[`money-${why}`] = panel(show.trouble({ job: job("claim", "failed", { why, hash: "0x1", text: "Internal JSON-RPC error: the server is busy, please try again later" }), network: "Base Sepolia" }));
Object.assign(screens, { "wallet-none": dialog("none"), "wallet-none-phone": dialog("none", { dapp: "https://link.metamask.io/dapp/gymnott1.github.io/open-trade-protocol/" }), "wallet-choose": dialog("choose"), "wallet-change": dialog("choose", { now: 1, names: ["Binance Wallet", "MetaMask", "Rabby Wallet", "Coinbase Wallet", "Trust Wallet", "A wallet with a very long name indeed"] }), "wallet-open": dialog("open"), "wallet-open-slow": dialog("open", { slow: true }),
  "wallet-open-again": dialog("open", { again: true }), "wallet-network": dialog("network"), "wallet-network-slow": dialog("network", { slow: true }) });
for (const why of ["refused", "slow", "busy", "locked", "unapproved", "network", "other"]) screens[`wallet-trouble-${why}`] = dialog("trouble", { why, text: "Internal JSON-RPC error" });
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
const LEAD = [["8c", "0.0140", 31, 19], ["1f", "0.0090", 22, 13], ["e4", "0.0062", 40, 23], ["5d", "0.0051", 12, 9], ["a0", "0.0040", 17, 10], ["77", "0.0031", 9, 6], ["3b", "0.0020", 14, 8], ["c9", "0.0018", 8, 5], ["2d", "0.0012", 6, 4], ["b6", "0.0008", 11, 6]]
  .map(([a, net, games, wins], i) => ({ rank: i + 1, who: `0x${a}${"0".repeat(34)}41d0`, net: E(net), games, wins }));
const table = (more) => show.leaders({ list: LEAD.slice(0, fit(more?.alert).leaders), me: { rank: 38, who: ME, net: -E("0.001"), games: 5, wins: 2 }, page: 1, pages: 10, total: 94, loaded: true, complete: true, ...more });
const numbers = { s: S, online: 7, votes: { wallet: 23, free: 140 }, complete: true, loaded: true };
const stats = (more) => show.stats({ ...numbers, all: fit(false).allStats, ...more });
const votes = { free: { yes: 109, no: 31, reached: 4, asked: 5 }, wallet: { yes: 14, no: 9 }, votedFree: true, votedWallet: false };
const tab = (name, stage, alert) => () => ({ tab: name, alert, modes: alert ? alertBar(soon) : "", stage: stage() });
for (const [name, alert] of [["", false], ["-alert", true]]) Object.assign(screens, {
  [`stats${name}`]: tab("stats", () => stats(), alert), [`leaders${name}`]: tab("leaders", () => table({ alert }), alert),
  [`vote${name}`]: tab("vote", () => show.vote({ kind: "free" }), alert), [`vote-results${name}`]: tab("vote", () => show.results(votes), alert),
  [`free-home${name || "-again"}`]: () => ({ ...screens["free-home"](), alert, ...(alert ? { modes: alertBar(soon) } : {}) }), [`free-pick${name || "-again"}`]: () => ({ ...screens["free-pick"](), alert, ...(alert ? { modes: alertBar(soon) } : {}) }),
});
Object.assign(screens, {
  "stats-loading": tab("stats", () => show.stats({ loaded: false })), "stats-error": tab("stats", () => show.stats({ loaded: false, problem: "x" })), "stats-counting": tab("stats", () => stats({ online: null, votes: { wallet: null, free: 2000, freeMore: true }, complete: false })),
  "stats-money": tab("stats", () => stats({ group: "money" })), "stats-moves": tab("stats", () => stats({ group: "moves" })), "stats-people": tab("stats", () => stats({ group: "people" })),
  "leaders-none": tab("leaders", () => table({ list: [] })), "leaders-last": tab("leaders", () => table({ list: LEAD.slice(0, fit().leaders).map((l, i) => ({ ...l, rank: 1001 - fit().leaders + i, net: -E("12.3456") })), me: { rank: 12841, who: ME, net: -E("0.012345"), games: 1204, wins: 2 }, page: 100, pages: 100, total: 13502 })),
  "leaders-no-wallet": tab("leaders", () => table({ me: undefined, connected: false })), "leaders-not-me": tab("leaders", () => table({ me: undefined, complete: false })),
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
  if (s.ask) { put("ask", s.ask); const box = document.getElementById("ask"); if (!box.open) box.showModal(); }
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
