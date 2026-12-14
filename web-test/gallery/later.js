// Screens for step 4, drawn now with made-up data. Not part of the website until they are connected to the chain.
import { HANDS, ICONS } from "/js/icons.js";
import { NAMES, actions, button, disc, duel, words } from "/js/screens.js";

const chips = (label, names, on, act) => `<div class="chips" role="group" aria-label="${label}">${names.map((n, i) =>
  `<button type="button" data-act="${act}" aria-pressed="${i === on}">${n}</button>`).join("")}</div>`;
const pager = (page, pages) => `<div class="pager"><button type="button" class="round" data-act="back" aria-label="Previous page"${page === 1 ? " disabled" : ""}>${ICONS.back}</button>
  <span aria-label="Page ${page} of ${pages}">${page}/${pages}</span><button type="button" class="round" data-act="next" aria-label="Next page"${page === pages ? " disabled" : ""}>${ICONS.next}</button></div>`;
const stage = (kind, html) => `<section class="stage ${kind}">${html}</section>`;
const mark = (icon, kind = "") => `<div class="mark ${kind}">${ICONS[icon]}</div>`;
const explorer = `<a class="button quiet" href="#">See it on the chain</a>`;

// ---- board ----
const OPEN = [["0.001", "1 h", "just now"], ["0.0001", "24 h", "2 min ago"], ["0.01", "1 h", "6 min ago"], ["0.001", "24 h", "11 min ago"], ["0.0001", "1 h", "18 min ago"],
  ["0.001", "1 h", "25 min ago"], ["0.0001", "24 h", "40 min ago"], ["0.01", "24 h", "1 h ago"], ["0.001", "24 h", "1 h ago"], ["0.0001", "1 h", "2 h ago"], ["0.001", "1 h", "2 h ago"], ["0.01", "24 h", "3 h ago"]];
const card = ([stake, reveal, age]) => `<li class="card"><p><b>${stake}</b> <span>test ETH</span></p><p class="small">Reveal within ${reveal}<br>${age}</p>
  <button type="button" class="button take" data-act="take" aria-label="Take the ${stake} challenge, ${age}">Take</button></li>`;
const filters = chips("Stake", ["Any", "0.0001", "0.001", "0.01"], 0, "stake");
const below = (pages) => `<div class="below"><span>${button("post", "Post a move", "strong")}${button("mine", 'Mine <b class="count">2</b>')}</span>${pages}</div>`;
const board = stage("board", `<div class="above"><h1 tabindex="-1">Open challenges</h1>${filters}</div><ul class="cards">${OPEN.map(card).join("")}</ul>${below(pager(1, 4))}`);
const boardEmpty = stage("board none", `<div class="above"><h1 tabindex="-1">Open challenges</h1>${filters}</div>
  <div class="hollow">${disc(null, "quiet")}${words("Nothing open", "Post a move and someone can take it later, even while you're away.")}</div>${below("")}`);
const boardError = stage("board none", `<div class="above"><h1 tabindex="-1">Open challenges</h1>${filters}</div>
  <div class="hollow">${mark("close")}${words("Can't read the chain", "Nothing is lost. Trying again in 10 seconds.")}${actions(button("retry", "Try now"))}</div>${below("")}`);

// ---- one challenge ----
const picker = (on) => `<div class="picks small-picks">${Object.keys(HANDS).map((m) =>
  `<button type="button" class="pick" data-act="pick" data-move="${m}" aria-pressed="${m === on}"><span>${HANDS[m]}</span>${NAMES[m]}</button>`).join("")}</div>`;
const form = (on) => `<h1 tabindex="-1">Post a move</h1>${picker(on)}
  <div class="field"><span>Stake, test ETH</span>${chips("Stake", ["0.0001", "0.001", "0.01"], 1, "stake")}</div>
  <div class="field"><span>Time to reveal after someone takes it</span>${chips("Time to reveal", ["1 hour", "24 hours"], 1, "window")}</div>
  ${button("send", on ? `Post ${NAMES[on].toLowerCase()} for 0.001` : "Choose a move", on ? "strong" : "off")}
  <p class="small">You must come back to reveal, or the taker gets the pot.</p>`;
const take = `${words("Take it for 0.001", "Their move is already locked in. Winner gets 0.002.")}${picker("rock")}
  ${actions(button("send", "Take with rock", "strong"), button("back", "Back", "quiet"))}<p class="small">If someone else is faster, you get your stake back and only pay the network fee.</p>`;
const wallet = `${mark("wallet", "pulse")}${words("Check your wallet", "Stake 0.001 test ETH, plus a small network fee. Nothing moves until you approve it there.")}${actions(button("stop", "Cancel", "quiet"))}`;
const sending = `${mark("clock", "pulse")}${words("On its way", "Waiting for the test network. You can leave this page.")}${actions(explorer)}`;
const posted = `${duel(disc("rock", "me set", "You"), disc(null, "waiting", "Open"))}${words("Posted", "Anyone can take it now. You can cancel until someone does.")}
  ${actions(button("board", "Back to the board", "strong"), button("cancel", "Cancel and refund"))}`;
const taken = `${duel(disc("paper", "me set", "You"), disc(null, "waiting", "Them"))}${words("Taken", "They have 23 h 41 min to reveal. If they don't, you get the pot.")}${actions(button("board", "Back to the board"), explorer)}`;
const reveal = `${disc("rock", "me")}${words("Someone took it", "Reveal your move to settle the game. 18 h left.")}
  <button type="button" class="big" data-act="reveal">Reveal</button><p class="small">If you don't, they get all 0.002.</p>`;
const near = `<div class="alarm"><p>Time left</p><strong>08:14</strong></div>${words("Reveal now", "When the time is up, the taker gets all 0.002 test ETH.")}
  <button type="button" class="big" data-act="reveal">Reveal rock</button>`;

// ---- how it ended ----
const end = (mine, theirs, phase, title, text, act) => `${duel(disc(mine, `me ${phase === "win" ? "won" : phase === "lose" ? "lost" : ""}`, "You"), disc(theirs, phase === "lose" ? "won" : phase === "win" ? "lost" : "", "Them"))}
  ${words(title, text)}${actions(act, explorer)}`;
const ended = {
  win: end("rock", "scissors", "win", "You win 0.002", "The pot is ready. Collect it to your wallet.", button("collect", "Collect", "strong")),
  lose: end("rock", "paper", "lose", "You lose 0.001", "The other player takes the pot.", button("board", "Back to the board", "strong")),
  draw: end("rock", "rock", "draw", "Draw", "Both stakes go back. Collect your 0.001.", button("collect", "Collect", "strong")),
  missed: end("paper", null, "win", "The pot is yours", "They didn't reveal in time. Collect 0.002.", button("collect", "Collect", "strong")),
};
const trouble = (title, text, ...b) => `${mark("close")}${words(title, text)}${actions(...b)}`;

// ---- my challenges ----
const row = (move, status, when, act, kind = "") => `<li class="mine ${kind}"><span class="hold">${HANDS[move]}</span><p><b>${status}</b><span>${when}</span></p>${act}</li>`;
const mine = `<div class="above"><h1 tabindex="-1">My challenges</h1></div><ul class="list">
  ${row("rock", "Reveal now", "08:14 left · 0.001", button("reveal", "Reveal", "dark"), "urgent")}
  ${row("paper", "Taken by you", "They have 23 h · 0.001", "")}
  ${row("scissors", "Open", "For 2 h · 0.0001", button("cancel", "Cancel"))}
  ${row("rock", "You won", "0.002 ready", button("collect", "Collect", "strong"))}</ul>${pager(1, 2)}`;
const side = `<h2>My challenges</h2>${mine.replace(/<div class="above">.*?<\/div>/s, "")}`;

const screen = (html, more) => ({ tab: "play", mode: "money", stage: html, side: side.replaceAll("<h1", "<h2"), alert: true, ...more });
/** On a phone the game covers the board. On a wide screen the board stays and the game opens beside it. */
const one = (html, kind = "") => screen(stage(kind, html), { wide: { stage: board, side: `${button("mine", `${ICONS.back}My challenges`, "quiet")}${stage(kind, html)}` } });
export const MONEY = {
  "money-board": screen(board), "money-empty": screen(boardEmpty, { alert: false, side: '<h2>My challenges</h2><p class="small">None yet. They show up here with a countdown.</p>' }), "money-chain-error": screen(boardError),
  "money-post": one(form(null), "form"), "money-post-ready": one(form("rock"), "form"), "money-take": one(take, "form"),
  "money-wallet": one(wallet), "money-sending": one(sending), "money-posted": one(posted), "money-taken": one(taken),
  "money-mine": screen(stage("board", mine), { wide: { stage: board } }), "money-reveal": one(reveal, "is-tall"), "money-reveal-near": one(near, "is-tall"),
  "money-win": one(ended.win), "money-lose": one(ended.lose), "money-draw": one(ended.draw), "money-missed": one(ended.missed),
  "money-no-wallet": one(trouble("No wallet found", "Test money needs a browser wallet. Free games don't.", button("free", "Play free", "strong"))),
  "money-wrong-network": one(trouble("Wrong network", "Your wallet is on another network. Only the test network works here.", button("switch", "Switch to Base Sepolia", "strong"))),
  "money-refused": one(trouble("You said no in your wallet", "Nothing was sent and nothing was paid.", button("retry", "Try again", "strong"), button("board", "Back to the board"))),
  "money-too-late": one(trouble("Someone was faster", "Your stake came back. You paid only the network fee.", button("board", "See other challenges", "strong"))),
  "money-secret-lost": one(trouble("Your move isn't on this device", "Open this page in the browser you posted from. You have 41 minutes.", button("restore", "Restore it with my wallet", "strong"))),
};

// ---- stats, leaders, vote ----
const tile = (n, name, kind = "") => `<div class="${kind}"><dt>${name}</dt><dd>${n}</dd></div>`;
const stats = `<h1 tabindex="-1">Right now</h1><dl class="tiles">${tile("14", "open challenges", "lead")}${tile("≈ 7", "on the Play page, approximate")}${tile("214", "games finished")}
  ${tile("0.386", "test ETH staked")}${tile("0.371", "test ETH paid out")}${tile("9", "missed reveals")}</dl><p class="small">Read from the test network. One person can be many wallets.</p>`;
const LEAD = [["0x8c…41d0", "+0.0140", 31, 19], ["0x1f…9ab2", "+0.0090", 22, 13], ["0xe4…07c3", "+0.0062", 40, 23], ["0x5d…b81e", "+0.0051", 12, 9], ["0xa0…3f76", "+0.0040", 17, 10], ["0x77…d2c9", "+0.0031", 9, 6], ["0x3b…64fa", "+0.0020", 14, 8], ["0xc9…18e5", "+0.0018", 8, 5]];
const line = (rank, [who, net, games, wins], kind = "") => `<tr class="${kind}"><td>${rank}</td><th scope="row">${who}</th><td>${net}</td><td>${games}</td><td>${wins}</td></tr>`;
const leaders = `<div class="above"><h1 tabindex="-1">Leaders</h1></div><table><thead><tr><th>#</th><th>Player</th><th>Net</th><th>Games</th><th>Wins</th></tr></thead>
  <tbody>${LEAD.map((p, i) => line(i + 1, p)).join("")}</tbody><tfoot>${line(38, ["You", "−0.0010", 5, 2], "you")}</tfoot></table>
  ${pager(1, 12)}<p class="small">Staked games only. Playing against yourself can inflate this.</p>`;
const ASK = "Trade directly with strangers: code holds the money, and randomly picked users who stake money settle disputes. No company or government controls the code. Laws still apply to users, and mistakes may be impossible to reverse. Do you like this idea?";
const vote = `<p class="question">${ASK}</p><div class="answers"><button type="button" class="big plain" data-act="yes">Yes</button><button type="button" class="big plain" data-act="no">No</button></div>
  <div class="field">${chips("How to vote", ["Free", "With wallet"], 0, "kind")}</div>
  <p class="small">Free votes are unverified, anyone can send many, and relays may drop them. You see results after voting.</p>`;
const bar = (name, yes, text) => `<div class="bar"><p><b>${name}</b><span>${yes}% yes</span></p><meter min="0" max="100" value="${yes}" aria-label="${name}: ${yes}% yes"></meter><p class="small">${text}</p></div>`;
const voted = `${words("Thanks, you voted yes")}${bar("Wallet votes", 61, "23 votes, one per wallet. One person can own many wallets.")}${bar("Free votes", 78, "140 votes found, unverified. Relays may have dropped some.")}`;
export const OTHER = {
  stats: { tab: "stats", stage: stage("numbers", stats) },
  leaders: { tab: "leaders", stage: stage("board leaders", leaders) },
  vote: { tab: "vote", stage: stage("poll", vote) },
  "vote-done": { tab: "vote", stage: stage("poll", voted) },
};
