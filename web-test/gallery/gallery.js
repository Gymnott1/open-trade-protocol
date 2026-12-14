// Shows one screen at a time with made-up data: /gallery/?s=name. Free play uses the site's real screen functions.
import { LATER, free, help, later, modes, notice, tabs, visit } from "/js/screens.js";
import { MONEY, OTHER } from "./later.js";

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
  screens[name] = { tab: "play", mode: "free", notice: notice(state), stage: free(state), side: visit(state) };
}
for (const [id, text] of Object.entries(LATER)) screens[`today-${id}`] = { tab: id === "money" ? "play" : id, mode: id === "money" ? "money" : null, stage: later(...text) };
screens["free-help"] = { ...screens["free-home"], help: true };
Object.assign(screens, MONEY, OTHER);
window.SCREENS = Object.keys(screens);

const name = new URLSearchParams(location.search).get("s") ?? "free-home";
const site = new DOMParser().parseFromString(await (await fetch("/index.html")).text(), "text/html");
document.body.append(...site.body.children);
const put = (id, html = "") => { document.getElementById(id).innerHTML = html; };
const wide = matchMedia("(min-width: 1000px)");

function draw() {
  const s = { ...screens[name], ...(wide.matches ? screens[name].wide : {}) };
  put("tabs", tabs(s.tab, s.alert));
  put("modes", s.mode ? modes(s.mode) : "");
  put("notice", s.notice ?? "");
  put("stage", s.stage);
  put("side", s.side);
  const main = document.querySelector("main");
  main.classList.toggle("with-side", !!s.side);
  main.classList.toggle("money", s.mode === "money" && !!s.side);
  for (const el of document.querySelectorAll("[data-until]")) {
    el.textContent = el.dataset.until;
    el.closest(".ring")?.style.setProperty("--left", el.dataset.until / 30);
    el.closest(".ring")?.classList.toggle("near", el.dataset.until <= 10);
  }
}
draw();
wide.addEventListener("change", draw);
if (screens[name].help) { put("help", help); document.getElementById("help").showModal(); }
await document.fonts.ready;
window.READY = true;
