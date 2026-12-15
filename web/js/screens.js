// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// What the player sees. Every function turns plain data into HTML and does nothing else, so tests can show any state.
import { HANDS } from "./icons.js";

export const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const NAMES = { rock: "Rock", paper: "Paper", scissors: "Scissors" };
const BEATS = { rock: "Rock breaks scissors", paper: "Paper wraps rock", scissors: "Scissors cut paper" };

export const button = (act, text, kind = "") => `<button type="button" class="button ${kind}" data-act="${act}">${text}</button>`;
/** Time left until `until`, kept up to date by the page without drawing the screen again. */
export const clock = (until, long = false) => `<span class="clock" data-until="${Number(until)}"${long ? " data-long" : ""}></span>`;
/** 23 h 41 min, or 28:05 in the last hour. */
export function timeLeft(seconds, long) {
  const s = Math.max(0, Math.ceil(seconds));
  if (!long) return String(s);
  const [h, m] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60)];
  return h >= 24 ? `${Math.floor(h / 24)} d ${h % 24} h` : h ? `${h} h ${m} min` : `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
export const actions = (...buttons) => `<div class="actions">${buttons.join("")}</div>`;
export const words = (title, text = "") => `<div class="words"><h1 tabindex="-1">${title}</h1>${text ? `<p>${text}</p>` : ""}</div>`;
export const disc = (move, kind = "", name = "") => `<figure class="disc ${kind}">
  <div>${move ? HANDS[move] : '<span class="unknown">?</span>'}</div>${name ? `<figcaption>${name}</figcaption>` : ""}</figure>`;
export const duel = (a, b) => `<div class="duel">${a}<b aria-hidden="true">VS</b>${b}</div>`;

const TABS = { play: "Play", stats: "Stats", leaders: "Leaderboard", vote: "Vote" };
export const tabs = (now, alert = false) => Object.entries(TABS).map(([id, name]) =>
  `<button type="button" data-act="tab" data-tab="${id}"${id === now ? ' aria-current="page"' : ""}>${name}${
    id === "play" && alert ? '<b class="dot"><span class="hidden">your move</span></b>' : ""}</button>`).join("");

export const modes = (now) => `<div class="modes" role="group" aria-label="Kind of game">${
  [["free", "Free"], ["money", "Test money"]].map(([id, name]) =>
    `<button type="button" data-act="mode" data-mode="${id}" aria-pressed="${id === now}">${name}</button>`).join("")}</div>`;

/** Takes the place of the switch above, on every tab, while something must not be missed. */
export const ALERTS = { move: "Send your move", reveal: "Reveal now", claiming: "Claim on its way" };
export const alertBar = ({ is, until, more = 0 }) => `<button type="button" class="alert" data-act="alert"><b>${ALERTS[is]}</b>${until ? ` ${clock(until, true)}` : ""}${
  more ? `<span class="count">+${more}</span>` : ""}<span class="go">Open</span></button>`;

/** One line about the connection, or nothing when all is well. */
export function notice({ connected, everConnected, clockWrong }) {
  if (clockWrong) return "This device's clock is wrong. Set it to automatic.";
  if (!connected) return everConnected ? "Connection lost. Trying again…" : "Connecting…";
  return "";
}

const picks = () => `<div class="picks">${Object.keys(HANDS).map((m) =>
  `<button type="button" class="pick" data-act="pick" data-move="${m}"><span>${HANDS[m]}</span>${NAMES[m]}</button>`).join("")}</div>`;
const radar = (inside) => `<div class="radar" aria-hidden="true"><i></i><i></i><i></i><div>${inside}</div></div>`;
const trio = `<div class="trio" aria-hidden="true">${HANDS.rock}${HANDS.scissors}${HANDS.paper}</div>`;

const FREE = {
  home: ({ online, live }) => `${trio}${words("Beat a stranger", "Free. No wallet, no sign-up.")}
    ${live ? "" : `<p class="small">${online > 1 ? `${online} here now, approximate` : "You may be the only one here right now"}</p>`}
    ${actions(button("find", "Find an opponent", "strong"), button("invite", "Invite a friend"))}${live ?? ""}`,

  seek: ({ looking, long }) => `${radar(HANDS.scissors)}
    ${words("Looking for someone", long ? "Nobody free yet. Invite a friend?" : looking > 1 ? `${looking} looking now, approximate` : "Waiting for another player")}
    ${actions(button("invite", "Invite a friend"), button("stop", "Stop"))}`,

  invite: ({ link, canShare, copied }) => `${radar(HANDS.paper)}
    ${words("Waiting for your friend", "Send this link and keep this page open. It works once.")}
    <input class="link" readonly value="${esc(link)}" aria-label="Link for your friend">
    ${actions(button("copy", copied ? "Copied" : "Copy link", "strong"), canShare ? button("share", "Share") : "", button("stop", "Stop"))}`,

  join: () => `${trio}${words("A friend wants to play", "Rock, paper, scissors. Free, no wallet.")}
    ${actions(button("join", "Join", "strong"), button("stop", "Not now"))}`,

  joining: () => `${radar(HANDS.rock)}${words("Joining your friend")}${actions(button("stop", "Stop"))}`,

  absent: () => `${disc(null, "quiet")}${words("Your friend isn't there", "Ask them to keep their page open, or to send a new link.")}
    ${actions(button("retry", "Try again", "strong"), button("stop", "Close"))}`,

  full: () => `${disc(null, "quiet")}${words("This link is used up", "A link works once. Ask your friend for a new one.")}
    ${actions(button("find", "Find a stranger", "strong"), button("stop", "Close"))}`,

  pick: ({ until, round, friend }) => `${words(round > 1 ? `Round ${round}. Choose` : "Choose", `Against ${friend ? "your friend" : "a stranger"}. One tap locks it in.`)}
    <div class="ring">${clock(until)}</div>${picks()}${button("leave", "Leave", "quiet")}`,

  locked: ({ mine, until }) => `${duel(disc(mine, "me set", "You"), disc(null, "waiting", "Them"))}
    ${words("Locked in", "They can't see your move until theirs is locked in too.")}
    <div class="ring">${clock(until)}</div>${actions(button("leave", "Leave", "quiet"))}`,

  show: ({ mine }) => `${duel(disc(mine, "me shake", "You"), disc(null, "shake", "Them"))}${words("Both locked in", "Showing the moves…")}`,

  win: (s) => result(s, "You win", `${BEATS[s.mine]}.`),
  lose: (s) => result(s, "You lose", `${BEATS[s.theirs]}.`),
  draw: ({ mine, theirs, until }) => `${duel(disc(mine, "me open", "You"), disc(theirs, "open", "Them"))}
    ${words("Draw", `Next round in ${clock(until)}`)}`,

  left: ({ mine }) => `${duel(disc(mine, "me", "You"), disc(null, "quiet", "Gone"))}
    ${words("They left", "No result. This round doesn't count.")}${afterwards}`,

  late: () => `${disc(null, "quiet")}${words("Time ran out", "You didn't choose within 30 seconds.")}${afterwards}`,

  cheat: ({ why }) => `${disc(null, "quiet")}
    ${words("Cheating caught", `${why === "two" ? "They locked in two different moves." : "The move they showed isn't the one they locked in."} This round doesn't count.`)}${afterwards}`,
};

const afterwards = actions(button("find", "New stranger", "strong"), button("stop", "Close"));
const result = ({ phase, mine, theirs, gone, theyWant, iWant }, title, text) => `
  ${duel(disc(mine, `me open ${phase === "win" ? "won" : "lost"}`, "You"), disc(theirs, `open ${phase === "lose" ? "won" : "lost"}`, "Them"))}
  ${words(title, gone ? `${text} They left.` : theyWant && !iWant ? `${text} They want a rematch.` : text)}
  ${gone ? afterwards : actions(iWant ? button("none", "Waiting for them…", "strong off") : button("again", "Rematch", "strong"), button("find", "New stranger"))}`;

export const free = (s) => `<section class="stage is-${s.phase}">${FREE[s.phase](s)}</section>`;
export const FREE_PHASES = Object.keys(FREE);

/** Beside the game on wide screens, below it on tall ones. */
export const visit = ({ tally, history }) => `<div class="head"><h2>This visit</h2></div>
  <dl class="tally"><div><dt>Won</dt><dd>${tally.win}</dd></div><div><dt>Lost</dt><dd>${tally.lose}</dd></div><div><dt>Drawn</dt><dd>${tally.draw}</dd></div></dl>
  ${history.length ? `<ol class="rounds">${history.slice(0, 6).map((h) => `<li class="${h.result}">
      ${HANDS[h.mine]}<span>${{ win: "beat", lose: "lost to", draw: "drew with" }[h.result]}</span>${HANDS[h.theirs]}</li>`).join("")}</ol>`
    : '<p class="small">Your rounds show up here. Nothing is stored after you close the page.</p>'}`;

export const later = (title, text) => `<section class="stage later">${disc(null, "quiet")}${words(title, text)}</section>`;
export const LATER = {
  money: ["Not open yet", "Here you'll post a hidden move with a test-money stake, or take someone else's. The contracts aren't on the test network yet."],
  stats: ["No stats yet", "Games, stakes and payouts will be read straight from the test network."],
  leaders: ["No ranking yet", "It will list staked games only. Free games never count."],
  vote: ["No vote yet", "A yes or no question about the idea opens here later."],
};

export const help = `<h2 id="help-title" tabindex="-1">Good to know</h2><ul>
  <li><b>Moves are hidden, then checked.</b> Nobody can change a move after seeing yours.</li>
  <li><b>Free games have no referee.</b> Someone about to lose can leave. That round just doesn't count.</li>
  <li><b>Test money follows deadlines.</b> Whoever misses one loses what they put in. Nobody can make an exception.</li>
  <li><b>Player numbers are rough.</b> Anyone can fake them.</li>
  <li><b>Public relays and a network server</b> see your IP address, as any website does. The other player doesn't.</li>
  <li><b>Test network only.</b> No real money anywhere.</li></ul>
  <form method="dialog"><button class="button strong">Got it</button></form>`;
