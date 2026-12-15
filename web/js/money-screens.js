// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// The test-money screens, and the tabs for stats, ranking and vote. Plain data in, HTML out, so tests can show any state.
import { HANDS, ICONS, medal } from "./icons.js";
import { NAMES, actions, button, clock, disc, duel, esc, words } from "./screens.js";

/** Wei as a short number, never rounded up: 0.0021 */
export function eth(wei, digits = 6) {
  const minus = wei < 0n;
  const [whole, part] = [(minus ? -wei : wei) / 10n ** 18n, String((minus ? -wei : wei) % 10n ** 18n).padStart(18, "0").slice(0, digits).replace(/0+$/, "")];
  return `${minus ? "−" : ""}${whole}${part ? `.${part}` : ""}`;
}
export const signed = (wei) => (wei > 0n ? "+" : "") + eth(wei);
export const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;
export const STAKES = ["0.0001", "0.001", "0.01"];
const hours = (window) => `${window / 3600} h`;

/** How many rows fit without scrolling. */
export function rows(width, height, alert = false, ready = false) {
  const wide = width >= 700;
  /** Everything above and below the list, measured. On middle widths the order has a line of its own. */
  const rest = !wide ? (height < 700 ? 396 : 404) : width < 816 || (width >= 1000 && width < 1240) ? 397 : 345;
  return {
    cards: (wide ? 2 : 1) * Math.max(2, Math.floor((height - rest + 5) / 49)), // a row is 44 high, and 5 between rows
    mine: (height >= 760 ? 5 : width < 1000 ? 3 : 4) - (ready ? 1 : 0),
    leaders: (wide ? (height < 720 ? 5 : height < 860 ? 7 : 10) : height < 760 ? 6 : 8) - (alert && height < 760 ? 1 : 0),
    allStats: width >= 1000 || (width >= 700 && height >= 900),
  };
}

export const chips = (label, options, on, act) => `<div class="chips" role="group" aria-label="${label}">${options.map(([value, name]) =>
  `<button type="button" data-act="${act}" data-value="${value}" aria-pressed="${String(value) === String(on)}">${name}</button>`).join("")}</div>`;
/** `ends`: also buttons for the first and the last page. */
const pager = (what, page, pages, ends = false) => {
  if (pages < 2) return "";
  const to = (value, name, icon, off) => `<button type="button" class="round" data-act="page" data-what="${what}" data-value="${value}" aria-label="${name}"${off ? " disabled" : ""}>${ICONS[icon]}</button>`;
  return `<div class="pager">${ends ? to(1, "First page", "first", page === 1) : ""}${to(page - 1, "Previous page", "back", page === 1)}<span aria-label="Page ${page} of ${pages}">${page}/${pages}</span>${
    to(page + 1, "Next page", "next", page === pages)}${ends ? to(pages, "Last page", "last", page === pages) : ""}</div>`;
};
export const stage = (kind, html) => `<section class="stage ${kind}">${html}</section>`;
const mark = (icon, kind = "") => `<div class="mark ${kind}">${ICONS[icon]}</div>`;
/** `calm`: hours left, so the text is longer and the number smaller. */
const alarm = (until, near = false, calm = false) => `<div class="alarm ${near ? "near" : ""} ${calm ? "calm" : ""}"><p>Time left</p><strong>${clock(until, true)}</strong></div>`;
const pick = (on) => `<div class="picks small-picks">${Object.keys(HANDS).map((m) =>
  `<button type="button" class="pick" data-act="choose" data-move="${m}" aria-pressed="${m === on}"><span>${HANDS[m]}</span>${NAMES[m]}</button>`).join("")}</div>`;
const explorer = (link) => (link ? `<a class="button quiet" href="${esc(link)}" target="_blank" rel="noopener noreferrer">See it on the chain</a>` : "");

// ---- the board ----
const finished = (n) => `${n.toLocaleString("en")} ${n === 1 ? "game" : "games"}`;
/** Large amounts with fewer digits, so that a row stays one line. The next screen has the whole number. */
const brief = (wei) => eth(wei, Math.max(0, 7 - String(wei / 10n ** 18n).length));
/** One line, pressed as a whole. */
const card = (g) => `<li class="card"><button type="button" data-act="${g.own ? "open" : "take"}" data-id="${g.id}"><b>${brief(g.stake)}</b><span class="by">${short(g.poster)}<small>${finished(g.games)}</small></span><span class="left">${clock(g.until, true)}<small>left</small></span><i>${g.own ? "Yours" : "Take"}</i></button></li>`;
const SORTS = { new: ["Newest", "oldest first"], time: ["Time left", "most time first"], stake: ["Stake", "smallest first"], games: ["Games", "fewest first"] };
const order = (sort, turned) => `<div class="chips order" role="group" aria-label="Order">${Object.entries(SORTS).map(([id, [name, other]]) => {
  const on = id === sort, up = id === "time" ? !turned : turned;
  return `<button type="button" data-act="sort" data-value="${id}" aria-pressed="${on}">${name}${on ? `${ICONS[up ? "up" : "down"]}${turned ? `<span class="hidden">, ${other}</span>` : ""}` : ""}</button>`; }).join("")}`;
const filterChip = (n) => `<button type="button" class="filter" data-act="filter" aria-pressed="${n > 0}">${ICONS.filter}<span class="hidden">Filter${n ? `, ${n} ${n === 1 ? "filter" : "filters"} on` : ""}</span>${n ? `<b class="count" aria-hidden="true">${n}</b>` : ""}</button></div>`;
/** What the list covers, in one line. Sorting and filtering happen in this browser, so they can only cover what it has loaded. */
const scope = ({ shown, open, fits, known: n, covers }) => {
  const some = shown < open ? `${shown.toLocaleString("en")} of ${open.toLocaleString("en")} open` : `${open.toLocaleString("en")} open`;
  return [covers === "so far" ? `${some} so far` : some, { all: shown < fits ? "" : "all loaded", "so far": "still loading older ones", newest: `only the newest ${n.toLocaleString("en")} searched` }[covers], covers === "all" && shown < fits ? "3 per wallet at most" : ""].filter(Boolean).join(" · ");
};
export function board({ games, filters = 0, sort = "new", turned = false, page, pages, count, loaded, problem, ...counts }) {
  const above = `<div class="above"><h1 tabindex="-1">Open challenges</h1>${order(sort, turned)}${filterChip(filters)}${button("post", `${ICONS.plus}Post a move`, "strong")}</div>`;
  const below = `<div class="below">${loaded ? `<p class="small scope">${scope(counts)}</p>` : ""}${button("mine", `My challenges${count ? ` <b class="count">${count}</b>` : ""}`)}${pager("board", page, pages)}</div>`;
  if (games.length) return stage("board", `${above}<ul class="cards">${games.map(card).join("")}</ul>${below}`);
  const empty = !loaded && problem ? `${mark("close", "bad")}${words("Can't read the chain", "Nothing is lost. Trying again by itself.")}${actions(button("retry", "Try now"))}`
    : !loaded ? `${mark("clock", "pulse")}${words("Reading the chain")}`
    : `${disc(null, "quiet")}${filters ? `${words("Nothing fits your filter", "Change it, or post a move yourself.")}${actions(button("clear-filter", "Clear the filter"))}` : words("Nothing open", "Post a move and someone can take it later, even while you're away.")}`;
  return stage("board none", `${above}<div class="hollow">${empty}</div>${below}`);
}

const typed = (id, value, name, hint) => `<input class="typed" id="${id}" data-field="${id}" value="${esc(value)}" inputmode="decimal" autocomplete="off" placeholder="${hint}" aria-label="${name}">`;
export const filter = ({ from, to, left, poster, wrong, ...counts }) => stage("form", `<h1 tabindex="-1">Filter</h1>
  <div class="field"><span>Stake, test ETH</span><div class="range">${typed("from", from, "Smallest stake", "From")}${typed("to", to, "Largest stake", "To")}</div></div>
  <div class="field"><span>Time left</span>${chips("Time left", [["", "Any"], ["under 1 h", "&lt; 1 h"], ["under 1 day", "&lt; 1 d"], ["over 1 day", "&gt; 1 d"]], left, "left")}</div>
  <div class="field"><span>Posted by</span>${typed("poster", poster, "Address of the poster", "0x…").replace('inputmode="decimal"', 'spellcheck="false"')}</div>
  <p class="small" role="status">${wrong ? "Type a stake as a number, such as 0.0025." : `${scope(counts)}. One wallet gets 3 places at most. Type its address to see all of its challenges.`}</p>
  ${actions(button("board", `Show ${counts.shown.toLocaleString("en")}`, "strong"), button("clear-filter", "Clear"))}`);

// ---- my challenges ----
const ROWS = {
  move: ["Send your move", (g) => `${clock(g.until, true)} left`, "urgent", "Choose"], reveal: ["Reveal now", (g) => `${clock(g.until, true)} left`, "urgent", "Reveal"],
  pot: ["They missed it", () => "The pot is yours", "", "Settle"], unwanted: ["Nobody took it", () => "Get your money back", "", "Open"],
  claimed: ["Claimed", (g) => `They choose, ${clock(g.until, true)}`], wait: ["Your move is in", (g) => `They reveal, ${clock(g.until, true)}`],
  open: ["Open", (g) => `For ${clock(g.until, true)}`], toolate: ["You missed it", () => "No move in time"], slept: ["You missed it", () => "No reveal in time"],
  win: ["You won", () => ""], lose: ["You lost", () => ""], draw: ["Draw", () => ""], "missed-win": ["You won", () => "They missed a deadline"], "missed-lose": ["You lost", () => "Missed deadline"],
  cancelled: ["Taken back", () => ""], agreed: ["Ended by agreement", () => ""],
};
/** Green, red or grey, and always with a picture and a word. */
const RESULT = { win: "win", "missed-win": "win", lose: "lose", "missed-lose": "lose", toolate: "lose", slept: "lose", draw: "draw" };
const SIGN = { win: ICONS.check, lose: ICONS.close, draw: ICONS.equal };
const row = (g) => {
  const [title, text, kind = "", act] = ROWS[g.is], result = RESULT[g.is];
  return `<li class="mine ${result ?? kind}"><span class="hold">${g.hand ? HANDS[g.hand] : '<span class="unknown">?</span>'}</span><p><b>${result ? SIGN[result] : ""}${title}</b><span>${[text(g), eth(g.stake)].filter(Boolean).join(" · ")}</span></p>
  ${button("open", act ?? "Open", kind ? "dark" : "").replace("<button", `<button data-id="${g.id}" aria-label="${title}, ${eth(g.stake)}"`)}</li>`;
};
export const collectBar = (credit, busy) => (credit > 0n ? `<div class="ready"><p><b>${eth(credit)}</b> <span>test ETH ready</span></p>${busy ? button("none", "On its way…", "off") : button("collect", "Collect", "strong")}</div>` : "");
/** The heading of the right column, and of the phone's own page: with a way back when there is something to go back to. */
export const head = (back = null, title = "My challenges", level = 2) => `<div class="head">${back ? `<button type="button" class="round ring1" data-act="${back}" aria-label="Back">${ICONS.back}</button>` : ""}<h${level}${level === 1 ? ' tabindex="-1"' : ""}>${title}</h${level}></div>`;
const account = (wallet, me) => `<p class="account"><span>${wallet ? `<b>${esc(wallet)}</b> ` : "Not connected "}${short(me)}</span><button type="button" class="link-button" data-act="${wallet ? "change-wallet" : "connect"}">${wallet ? "Change" : "Connect"}</button></p>`;
export function mine({ games, page, pages, credit, me, wallet, collecting }) {
  const list = games.length ? `<ul class="list">${games.map(row).join("")}</ul>${pager("mine", page, pages)}`
    : me ? '<p class="small">None yet. They show up here with a countdown.</p>'
    : `<p class="small">Connect your wallet to see your challenges and their deadlines.</p>${button("connect", "Connect wallet")}`;
  return `${me ? account(wallet, me) : ""}${collectBar(credit, collecting)}${list}`;
}

// ---- posting ----
const WRONG = { empty: "Type a number, such as 0.0025.", number: "Type a number, such as 0.0025.", small: "The least is 0.0001.", decimals: "At most 6 digits after the point." };
/** `wei`: the stake, or undefined with the reason in `why`. `balance`: null when no wallet is known. */
export const form = ({ move, stake, other, window, checking, wei, why, fees = 0n, balance = null }) => {
  const need = wei === undefined ? 0n : wei + wei / 10n, lacks = balance !== null && need + fees > balance;
  const says = why ? `<p class="warn" role="status">${WRONG[why]}</p>` : `<p class="small">You pay ${eth(need)} test ETH: the stake and a ${eth(need - wei)} deposit, back when you reveal. Don't reveal in time, and you lose both. ${
    lacks ? `<b class="warn" role="status">Not enough: with fees ${eth(need + fees)}, you have ${eth(balance)}.</b>` : `Keep ${eth(fees)} more for fees.${balance === null ? "" : ` You have ${eth(balance)}.`}`}</p>`;
  return stage("form", `<h1 tabindex="-1">Post a move</h1>${pick(move)}
  <div class="field"><span>Stake</span>${other ? `<div class="range">${typed("stake", stake, "Your stake in test ETH", "0.0025")}<button type="button" class="round ring1" data-act="stake" data-value="0.001" aria-label="Back to the usual stakes">${ICONS.close}</button></div>`
    : chips("Stake", STAKES.map((x) => [x, x]), stake, "stake").replace("</div>", '<button type="button" data-act="other-stake" aria-pressed="false">Other</button></div>')}</div>
  <div class="field"><span>Time to reveal</span>${chips("Time to reveal", [[14400, "4 hours"], [86400, "24 hours"]], window, "window")}</div>
  ${says}
  ${actions(checking ? button("none", "Checking your balance…", "strong off") : move && !why ? button("send-post", `Post ${NAMES[move].toLowerCase()}`, "strong") : move ? button("none", "Choose a stake", "strong off") : button("random", "Choose for me", "strong"), move ? button("random", "Choose for me") : "", button("board", "Back"))}`); };

const NUDGE = "Nothing opened? Your wallet may be locked. Click its icon at the top of your browser.";
const SILENT = "It may be locked, or its window is hidden. Click its icon at the top of your browser, then try again.";
const diagnostics = (done) => button("diagnostics", done || "Copy diagnostics");
const hint = (slow) => `<p class="small hint" role="status">${slow ? NUDGE : ""}</p>`;
/** Why a wallet did nothing, in words that say what to do now. [title, text] */
const WALLET_SAYS = ({ why, text, wallet = "Your wallet" }) => ({
  refused: ["You said no", "That's fine. Nothing was sent and nothing was paid."],
  slow: [`${esc(wallet)} didn't answer`, SILENT],
  busy: ["A question is already open", `${esc(wallet)} still waits for an answer. Click its icon at the top of your browser.`],
  locked: ["Your wallet is locked", "Click its icon at the top of your browser, unlock it, then try again."],
  unapproved: ["Your wallet refused this account", "It may not allow it on this network yet. Connect again and choose the account you want to use."],
  network: ["Wrong network", "The wallet is still on another network. Try again and say yes to the test network."],
})[why] ?? ["That didn't work", `${esc(wallet)} says: ${esc(String(text || "no reason given").slice(0, 140))}`];

export const backup = { // a hidden move that is forgotten is lost money, so this comes before the first payment
  ask: () => `${mark("key")}${words("First, a backup", "Your hidden move is kept in this browser. If it gets lost, you can't reveal and you lose. Nothing is paid before this is done.")}
    ${actions(button("backup-wallet", "Back up with my wallet", "strong"), button("backup-code", "Use a code instead"), button("board", "Back"))}<p class="small">Your wallet signs a text twice, for free. A code needs no signature.</p>`,
  /** n: 1 or 2 for the two signatures, 0 to get a move back. */
  signing: ({ n, slow, wallet }) => `${mark("wallet", "pulse")}${words(n ? `Signature ${n} of 2` : "Sign to open your move", `${esc(wallet ?? "Your wallet")} shows a text. Sign it there. It's free.`)}${hint(slow)}${actions(
    slow ? button(n === 2 ? "sign-again" : n ? "backup-wallet" : "restore-wallet", "Ask again", "strong") : "", n ? button("backup-code", "Use a code instead") : "", button("board", "Cancel"))}`,
  again: () => `${mark("check")}${words("Sign once more", "The first signature is in. A second, equal one shows that your wallet can bring your moves back.")}
    ${actions(button("sign-again", "Sign again", "strong"), button("backup-code", "Use a code instead"), button("board", "Cancel"))}`,
  trouble: ({ why, text, account: now, n, restoring, wallet, reported }) => (why === "account"
    ? `${mark("wallet")}${words("Your account changed", `Your wallet now uses ${short(now)} here. A backup belongs to one account, so start again with this one. Nothing was paid.`)}${actions(button(restoring ? "board" : "send-post", "Go on", "strong"), button("board", "Back"))}`
    : `${mark("close", "bad")}${words(...WALLET_SAYS({ why, text, wallet }))}${actions(why === "unapproved" ? button("reconnect", "Connect again", "strong") : button(restoring ? "restore-wallet" : n === 2 ? "sign-again" : "backup-wallet", "Try again", "strong"),
      restoring ? button("enter-code", "Use my code") : button("backup-code", "Use a code instead"), button("board", "Back"), diagnostics(reported))}`),
  code: ({ code, why, copied, safe, kept }) => `${mark("key")}${words("Keep this code", `${why === "wallet" ? "Your wallet can't make the backup. " : ""}It opens the hidden moves you post from here. Show it to nobody.`)}
    <input class="link" readonly value="${esc(code)}" aria-label="Backup code"><p class="small">This is not your wallet's key. We never ask for that.</p>
    ${actions(button("saved-code", safe ? "Done" : kept ? "I saved it" : "Copy or save it first", kept || safe ? "strong" : "strong off"), button("copy-code", copied ? "Copied" : "Copy code"), button("save-code", "Save as file"))}`,
  safe: ({ move, stake }) => `${mark("check")}${words("Backed up", "Your hidden moves can be brought back. Nothing has been paid yet.")}
    ${actions(button("send-post", `Post ${move ? NAMES[move].toLowerCase() : ""} for ${eth(stake)}`, "strong"), button("post", "Change it"), button("board", "Back"))}`,
};

// ---- a link to one challenge ----
export const invite = ({ hand, link, canShare, copied }) => `${duel(disc(hand ?? null, "me set", "You"), disc(null, "waiting", "Your friend"))}
  ${words("Invite a friend", "This link opens your challenge. Anyone can take this first.")}
  <input class="link" readonly value="${esc(link)}" aria-label="Link for your friend">
  ${actions(button("copy-invite", copied ? "Copied" : "Copy link", "strong"), canShare ? button("share-invite", "Share") : "", button("back-to-game", "Back"))}`;
export const opening = () => `${disc(null, "waiting")}${words("Opening the challenge", "Reading it from the network.")}${actions(button("board", "Back to the board"))}`;
const BAD_LINK = {
  "other-link": ["This link is for another site", "It was made for another network or another version of the game. Ask for a new link."],
  "no-game": ["Nothing to take here", "No challenge with this number. Check the link, or ask for a new one."],
  "link-trouble": ["The challenge didn't load", "The network didn't answer. Try again in a moment."],
};
export const badLink = (why) => `${disc(null, "quiet")}${words(...BAD_LINK[why])}${actions(button("board", "Back to the board", "strong"))}`;

// ---- claiming ----
export const take = ({ game, games = 0, until, checking }) => `${words(`Claim it for ${eth(game.stake)}`, `Their move is already locked in. The winner gets ${eth(2n * game.stake)}.`)}
  <p class="small">${clock(until, true)} left to take it. From ${short(game.poster)}, ${finished(games)}. ${hours(game.window)} to reveal.</p>
  <ol class="steps"><li><b>Claim the seat.</b> You pay ${eth(game.stake)}. Your wallet asks once.</li><li><b>Choose your move.</b> You have 30 minutes. Your wallet asks again.</li></ol>
  <p class="warn">Stay here for step 2, or lose the ${eth(game.stake)}. Another device may not show the game.</p>
  ${actions(checking ? button("none", "Checking your balance…", "strong off") : button("claim", `Claim for ${eth(game.stake)}`, "strong"), button("only-poster", "All from this wallet"), button("board", "Back"))}`;

export const move = ({ until, stake, chosen, near }) => `${alarm(until, near)}
  ${words("Send your move", `You claimed it. If no move arrives in time, you lose ${eth(stake)}.`)}${pick(chosen)}
  ${actions(...(chosen ? [button("send-move", `Send ${NAMES[chosen].toLowerCase()}`, "strong"), button("random", "Choose for me")] : [button("random", "Choose for me", "strong")]))}`;

export const poor = ({ need, have, what, address, copied }) => `${mark("wallet", "bad")}${words("Not enough test ETH", `You need ${eth(need)}: ${
  what === "claim" ? "the stake, and the fees for both steps" : "stake, deposit, and the fees for posting and revealing"}. You have ${eth(have)}. Nothing was sent.`)}
  <input class="link" readonly value="${esc(address)}" aria-label="Your address">
  ${actions(button("recheck", "Check again", "strong"), button("copy", copied ? "Copied" : "Copy my address"), button("board", "Back"))}`;

// ---- something is on its way, or did not work ----
const ASKING = {
  post: (j) => `Pay ${eth(BigInt(j.stake) * 11n / 10n)}: stake and deposit.`, claim: (j) => `Pay ${eth(BigInt(j.stake))} to claim the seat. You choose your move after that.`,
  move: (j) => `Approve ${j.move}. It costs only the network fee.`, reveal: () => "Approve the reveal. It costs only the network fee.", finish: () => "It costs only the network fee.",
  cancel: () => "Approve the refund. It costs only the network fee.", collect: (j) => `Collect ${eth(BigInt(j.amount))}.`, vote: (j) => `Your vote: ${j.likes ? "yes" : "no"}. It costs only the network fee.`,
};
const home = (what) => (what === "vote" ? "vote-home" : "board");
export function waiting({ job: j, until, near, slow, link }) {
  const time = j.what === "move" || j.what === "reveal" ? (until ? alarm(until, near || j.step === "late", j.what === "reveal") : "") : "";
  if (j.step === "wallet") return `${time || mark("wallet", "pulse")}${words("Check your wallet", `${ASKING[j.what](j)} Nothing moves until you approve it there.`)}${hint(slow)}
    ${actions(slow ? button("again", "Ask again", "strong") : "", j.what === "move" ? button("drop-job", "Other move") : button("drop-job", "Stop waiting"))}`;
  if (j.step === "sent") return `${time || mark("clock", "pulse")}${words("On its way", j.what === "claim" ? "Stay here. As soon as your claim is in, you choose your move."
    : j.what === "move" ? `You sent ${j.move}. Stay until it arrives.` : "Waiting for the test network.")}${actions(j.what === "claim" || j.what === "move" ? "" : button(home(j.what), "Back"), explorer(link))}`;
  return `${time || mark("clock", "bad")}${words(j.what === "move" ? "Your move hasn't arrived" : "Not there yet", `${j.ours ? "We sent it a second way too." : "Your wallet's connection may be slow or down."} Send it again: if both arrive, only one counts.${j.what === "claim" ? " Don't leave: once your claim is in, your 30 minutes start." : ""}`)}
    ${actions(button("again", "Send again", "strong"), j.what === "move" ? "" : button(home(j.what), "Back"), explorer(link))}${j.what === "move" ? '<p class="small">Still nothing? Choose another network server in your wallet\'s settings, then send again.</p>' : ""}`;
}

export function trouble({ job: j, until, near, network, account: now, wallet, reported }) {
  const time = j.what === "move" && until ? alarm(until, near) : "";
  const retry = button("again", "Try again", "strong"), back = j.what === "move" ? button("drop-job", "Other move") : button(home(j.what), "Back");
  const paid = j.hash ? "You paid only the network fee." : "Nothing was paid.";
  const runs = j.what === "move" ? " Your time is running." : "";
  const says = (why) => { const [title, text] = WALLET_SAYS({ why, text: j.text, wallet }); return [title, text + runs]; };
  const [title, text, ...b] = {
    refused: ["You said no", j.what === "move" ? "Your move wasn't sent, and the time is running." : "Nothing was sent and nothing was paid.", retry, back],
    funds: ["Not enough for the fee", `Your wallet needs a little more test ETH.${j.what === "move" ? " Add some before the time is up." : ""}`, retry, back],
    slow: [says("slow")[0], `${SILENT}${runs} If you still say yes there, it counts.`, retry, back],
    busy: [...says("busy"), retry, back],
    locked: [...says("locked"), retry, back],
    unapproved: [...says("unapproved"), button("reconnect", "Connect again", "strong"), back],
    reconnected: ["Connected again", `Nothing was sent yet.${runs}`, retry, back],
    account: ["Your account changed", `Your wallet now uses ${now ? short(now) : "another account"} here. Nothing was sent.`, button("drop-job", "Go on", "strong"), back],
    backup: ["First, a backup", "Nothing was paid. Back up your hidden move, then post it.", button("drop-job", "Go on", "strong")],
    network: ["Wrong network", `Your wallet is on another network. Only ${esc(network)} works here.${runs}`, button("switch", "Switch network", "strong"), back],
    switched: ["The network is right now", `Nothing was sent yet.${runs}`, retry, back],
    faster: ["Someone was faster", `They claimed it first. ${paid}`, button("board", "See other challenges", "strong")],
    withdrawn: ["They took it back", `The challenge was cancelled before your claim. ${paid}`, button("board", "See other challenges", "strong")],
    closed: ["It just closed", "Nobody can claim it any more. If your wallet still sends it, the stake comes back.", button("board", "See other challenges", "strong")],
    taken: ["Too late to take it back", "Someone just claimed it. Now they choose a move.", button("drop-job", "See the game", "strong")],
    early: ["Not yet", "Not every network server shows their move yet. Your move stays hidden. Try again in a moment.", button("reveal", "Try again", "strong"), button("board", "Back")],
    storage: ["This browser keeps nothing", "Your hidden move would be lost, so nothing was sent. Use a normal window.", button("board", "Back", "strong")],
    "refused-by-chain": ["The contract said no", "The game changed before this arrived. You paid only the network fee.", button("drop-job", "See what happened", "strong")],
    other: ["That didn't work", `Your wallet says: ${esc(j.text || "no reason given")}`, retry, back],
  }[j.why];
  const walletSays = ["refused", "funds", "slow", "busy", "locked", "unapproved", "account", "network", "other"].includes(j.why);
  return `${time || mark("close", "bad")}${words(title, text)}${actions(...b, walletSays ? diagnostics(reported) : "")}`;
}

// ---- the wallet: a window in the middle of the page ----
const asked = (title, text, ...buttons) => `<h2 tabindex="-1">${title}</h2><p>${text}</p>${buttons.length ? actions(...buttons) : ""}`;
const cancel = button("close-ask", "Cancel");
const another = (more) => (more ? button("change-wallet", "Another wallet") : "");
export const wallets = {
  none: ({ reported, dapp }) => asked("No wallet found", dapp ? "Test money needs a wallet. Other wallets: open this page in your wallet app's browser." : "Test money needs a browser with a wallet. Free games don't.",
    dapp ? `<a class="button strong" href="${esc(dapp)}" rel="noreferrer">Open in MetaMask</a>` : "", button("ask-again", "Look again", dapp ? "" : "strong"), button("play-free", "Play free"), button("close-ask", "Close"), diagnostics(reported)),
  choose: ({ names, now }) => `${asked("Which wallet?", "This page asks only the one you choose.")}<div class="choices">${names.slice(0, 6).map((n, i) => `<button type="button" class="button" data-act="wallet" data-value="${i}">${ICONS.wallet}<span>${esc(n)}</span>${i === now ? "<small>in use</small>" : ""}</button>`).join("")}</div>${actions(cancel)}`,
  open: ({ name, slow, more, again }) => `${asked(`Open ${esc(name)}`, again ? "The network is new there, so it asks once more. Choose the account you want to play with." : "It asks if this page may see your address. Choose the account you want to play with.")}${hint(slow)}${actions(slow ? button("ask-again", "Ask again", "strong") : "", another(more), cancel)}`,
  network: ({ name, slow, network }) => `${asked("Allow the test network", `${esc(name)} asks to add or use ${esc(network)}. Say yes. Other networks don't work here.`)}${hint(slow)}${actions(slow ? button("ask-again", "Ask again", "strong") : "", cancel)}`,
  trouble: ({ why, text, name, more, reported }) => asked(...WALLET_SAYS({ why, text, wallet: name }), button("ask-again", why === "unapproved" ? "Connect again" : "Try again", "strong"), another(more), cancel, diagnostics(reported)),
};

/** A deadline of another account than the one the wallet shows now. */
export const otherAccount = ({ is, until, near, account }) => `${alarm(until, near, is === "reveal")}${words("Change your account", `${is === "move" ? "A move" : "A reveal"} is due from ${short(account)}. Choose that account in your wallet, and this page goes on.`)}
  ${actions(button("board", "Back"))}`;

// ---- one game ----
const ended = (g, kind, title, text) => `${duel(disc(g.hand, `me open ${kind === "win" ? "won" : kind === "lose" ? "lost" : ""}`, "You"), disc(g.theirs, `open ${kind === "lose" ? "won" : kind === "win" ? "lost" : ""}`, "Them"))}
  ${words(title, text)}${actions(g.credit > 0n ? button("collect", `Collect ${eth(g.credit)}`, "strong") : button("post", "Post a move", "strong"), button("board", "Back to the board"), explorer(g.link))}`;
const GAME = {
  open: (g) => `${duel(disc(g.hand, "me set", "You"), disc(null, "waiting", "Open"))}${words("Posted", g.code ? "Reveal here, and keep your backup code. Other devices may not show it." : `Reveal here, within ${hours(g.window)} of their move. Other devices may not show it.`)}
    ${actions(button("invite-friend", "Invite a friend", "strong"), button("board", "Back to the board"), button("cancel", "Cancel and refund"), button("remind", g.reminded ? "Saved, now open it" : "Add reminders"), g.code ? button("show-code", "Backup code") : "")}`,
  unwanted: (g) => `${disc(g.hand, "quiet")}${words("Nobody took it", `Get your ${eth(g.stake * 11n / 10n)} back.`)}${actions(button("cancel", "Get it back", "strong"), button("board", "Back"))}`,
  claimed: (g) => `${duel(disc(g.hand, "me set", "You"), disc(null, "waiting", "Them"))}${words("Someone claimed it", `They have ${clock(g.until, true)} to choose. If they don't, you get ${eth(g.pot)}.`)}${actions(button("board", "Back to the board"), explorer(g.link))}`,
  reveal: (g) => `${alarm(g.until, g.near, true)}${words("Reveal now", `They played ${g.theirs}. Reveal in time, or they get your stake and your deposit.`)}
    ${actions(button("reveal", `Reveal ${g.hand}`, "strong"), button("board", "Later"))}`,
  lost: (g) => `${alarm(g.until, g.near, true)}${words("Your move isn't in this browser", "Open this page where you posted it, or get it back here.")}
    ${actions(button("restore-wallet", "Get it with my wallet", "strong"), button("enter-code", "Use my code"), button("board", "Back"))}`,
  pot: (g) => `${duel(disc(g.hand, "me won", "You"), disc(null, "quiet", "Too late"))}${words("The pot is yours", `They didn't ${g.why === "move" ? "choose" : "reveal"} in time. Settle it to get ${eth(g.pot)}.`)}${actions(button("finish", "Settle", "strong"), button("board", "Back"))}`,
  wait: (g) => `${duel(disc(g.hand, "me set", "You"), disc(null, "waiting", "Them"))}${words("Your move is in", `They have ${clock(g.until, true)} to reveal. If they don't, you get ${eth(g.pot)}.`)}${actions(button("board", "Back to the board", "strong"), explorer(g.link))}`,
  toolate: (g) => `${duel(disc(null, "lost", "You"), disc(null, "won", "Them"))}${words("Time ran out", `No move arrived within 30 minutes. They get the ${eth(g.pot)}.`)}${actions(button("board", "Back to the board"))}`,
  slept: (g) => `${duel(disc(g.hand, "me lost", "You"), disc(g.theirs, "won", "Them"))}${words("Time ran out", `You didn't reveal in time. They get the ${eth(g.pot)}.`)}${actions(button("board", "Back to the board"))}`,
  win: (g) => ended(g, "win", "You win", `${eth(g.mineBack)} is yours${g.own ? ", with your deposit" : ""}.`),
  lose: (g) => ended(g, "lose", "You lose", g.own ? `They get the stakes. Your ${eth(g.mineBack)} deposit comes back.` : "They get the stakes."),
  draw: (g) => ended(g, "draw", "Draw", `Your ${eth(g.mineBack)} comes back.`),
  "missed-win": (g) => ended(g, "win", "The pot is yours", `They missed the deadline. ${eth(g.mineBack)} is yours.`),
  "missed-lose": (g) => ended(g, "lose", "You missed it", `The deadline passed. They got the ${eth(g.pot)}.`),
  cancelled: (g) => `${disc(g.hand, "quiet")}${words("Taken back", "Nobody played it.")}${actions(g.credit > 0n ? button("collect", `Collect ${eth(g.credit)}`, "strong") : "", button("board", "Back to the board"))}`,
  agreed: () => `${disc(null, "quiet")}${words("Ended by agreement", "Both players agreed on a split outside this page.")}${actions(button("board", "Back to the board"))}`,
};
export const GAME_STATES = Object.keys(GAME);
export const game = (g) => GAME[g.is](g);
export const kindOf = (g) => ({ win: "is-win", "missed-win": "is-win", lose: "is-lose", "missed-lose": "is-lose", toolate: "is-lose", slept: "is-lose", draw: "is-draw" })[g.is] ?? "";
export const enterCode = ({ wrong, until, near }) => `${alarm(until, near, true)}${words("Your backup code", wrong ? "That code doesn't open this move. Check it and try again." : "It starts with 0x. Never enter a wallet key or secret phrase here.")}
  <input class="link" id="code" autocomplete="off" spellcheck="false" placeholder="0x…" aria-label="Backup code">${actions(button("restore-code", "Open my move", "strong"), button("board", "Back"))}`;

// ---- live numbers, stats, ranking, vote ----
const result = (r) => (!r ? "None yet" : r.missed ? "Missed deadline" : r.draw ? `Draw, both ${r.draw}` : `${NAMES[r.won]} beat ${r.lost}`);
/** A few numbers for the home screen. `s`: null while the chain is being read. */
export const live = ({ s, online, problem }) => {
  const cell = (value, name, kind = "") => `<div class="${kind}"><dt>${name}</dt><dd>${value}</dd></div>`;
  const of = (f) => (s ? f(s) : problem ? "–" : "…");
  return `<dl class="live" aria-label="Live numbers">${cell(online ? `≈ ${online}` : "…", "people online")}${cell(of((x) => x.open), "open challenges")}${cell(of((x) => eth(x.openStakes, 4)), "test ETH in them")}
  ${cell(of((x) => eth(x.biggestOpen, 4)), "biggest open stake")}${cell(of((x) => x.finished), "games finished")}${cell(of((x) => result(x.latest)), "latest result", "text")}</dl>`;
};

const GROUPS = { games: "Games", money: "Test ETH", moves: "Moves", people: "Players" };
/** Four lists. Small screens show one at a time. `votes`: { wallet, free, freeMore }, null where not counted yet. */
export const stats = ({ s, online, votes, complete, loaded, problem, all, group = "games" }) => {
  if (!loaded) return stage("later", problem ? `${mark("close", "bad")}${words("Can't read the chain", "Trying again by itself.")}` : `${mark("clock", "pulse")}${words("Reading the chain")}`);
  const line = (name, value) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
  const about = (n, more) => (n === null || n === undefined ? "…" : `≈ ${n}${more ? "+" : ""}`);
  const lists = {
    games: [["Open", s.open], ["Waiting for a move", s.moving], ["Waiting for reveal", s.revealing], ["Finished", s.finished], ["Draws", s.draws], ["Missed deadlines", s.missed]],
    money: [["Total staked", eth(s.staked, 5)], ["Paid out", eth(s.paid, 5)], ["Held now", eth(s.held, 5)], ["Biggest stake", eth(s.biggest, 5)]],
    moves: [["Rock", s.rock], ["Paper", s.paper], ["Scissors", s.scissors]],
    people: [["Wallets that played or posted", s.wallets], ["Votes with a wallet", votes.wallet ?? "…"], ["Free votes", about(votes.free, votes.freeMore)], ["On the Play page now", about(online)]],
  };
  const notes = { games: "From the chain.", money: "From the chain. Stakes and deposits: staked is paid out plus held.", moves: "From the chain. Revealed games only.", people: "Wallets and wallet votes: from the chain. ≈ is approximate, from public relays, and easy to fake. One person can be many wallets." };
  const card = (id) => `<section class="group"><h2>${GROUPS[id]}</h2><dl>${lists[id].map((l) => line(...l)).join("")}</dl><p class="small">${notes[id]}</p></section>`;
  return stage(`board stats ${all ? "all" : ""}`, `<div class="above"><h1 tabindex="-1">Live stats</h1>${all ? "" : chips("Numbers about", Object.entries(GROUPS), group, "stats-group")}</div>
  <div class="groups">${(all ? Object.keys(GROUPS) : [group]).map(card).join("")}</div>${complete ? "" : '<p class="small">Still counting…</p>'}`);
};

export const RANKS = 1000;
/** One page of the first 1,000, and my own line from the whole list. */
export function ranking(all, me, page, size) {
  const top = all.slice(0, RANKS), pages = Math.max(1, Math.ceil(top.length / size)), at = Math.min(Math.max(1, page), pages);
  return { list: top.slice((at - 1) * size, at * size), me: all.find((p) => p.who === me), page: at, pages, total: all.length };
}
const line = (p, kind = "") => `<tr class="${kind}"><td>${p.rank <= 3 ? medal(p.rank) : p.rank.toLocaleString("en")}</td><th scope="row">${kind === "you" ? "You" : short(p.who)}</th><td>${signed(p.net)}</td><td>${p.games}</td><td>${p.wins}</td></tr>`;
/** `list`: one page of the first 1,000. `me`: my own line, whatever my rank is. */
export const leaders = ({ list, me, connected = true, page, pages, total, loaded, complete }) => (!list.length ? stage("later", !loaded ? `${mark("clock", "pulse")}${words("Reading the chain")}` : `${disc(null, "quiet")}${words("No ranking yet", "It lists finished test-money games. Free games never count.")}`)
  : stage("board leaders", `<div class="above"><h1 tabindex="-1">Leaderboard</h1></div><table><thead><tr><th><span class="hidden">Rank</span>#</th><th>Player</th><th>Net</th><th>Games</th><th>Wins</th></tr></thead>
  <tbody>${list.map((p) => line(p)).join("")}</tbody><tfoot>${me ? line(me, "you") : `<tr class="you"><td>–</td><td colspan="4">${connected ? "You: no finished game yet" : "Connect a wallet under Test money to see your rank"}</td></tr>`}</tfoot></table>
  <div class="below"><p class="small">${total > RANKS ? `Top ${RANKS.toLocaleString("en")} of ${total.toLocaleString("en")} wallets. ` : `${total.toLocaleString("en")} wallets. `}${complete ? "" : "Still counting. "}Playing against yourself can inflate this.</p>${pager("leaders", page, pages, true)}</div>`));

export const ASK = "Trade directly with strangers: code holds the money, and randomly picked users who stake money settle disputes. No company or government controls the code. Laws still apply to users, and mistakes may be impossible to reverse.";
export const vote = ({ kind, sending }) => stage("poll", `<h1 tabindex="-1">Would you use it?</h1><p class="question">${ASK} <b>Do you like this idea?</b></p>
  <div class="field">${chips("How to vote", [["free", "Free"], ["wallet", "With wallet"]], kind, "vote-kind")}</div>
  <p class="small">${kind === "wallet" ? "One vote per wallet, on the test network. It costs a small fee in test ETH and can't be changed."
    : "Free votes are public and unverified: anyone can send many, and relays may drop them."} Results show after voting.</p>
  ${actions(...(sending ? [button("none", "Sending…", "off")] : [button("yes", "Yes"), button("no", "No")]))}`);
const bar = (name, r, text) => { const all = r ? r.yes + r.no : 0; const yes = all ? Math.round((100 * r.yes) / all) : 0;
  return `<div class="bar"><p><b>${name}</b><span>${!r ? "…" : all ? `${yes}% yes` : "no votes"}</span></p><meter min="0" max="100" value="${yes}" aria-label="${name}: ${yes}% yes"></meter><p class="small">${text}</p></div>`; };
const count = (n) => `${n} ${n === 1 ? "vote" : "votes"}`;
export const results = ({ free, wallet, votedFree, votedWallet }) => stage("poll", `${words("Thanks for voting")}
  ${bar("Wallet votes", wallet, wallet ? `${count(wallet.yes + wallet.no)}, one per wallet. One person can own many wallets.` : "Reading the chain…")}
  ${bar("Free votes", free, free ? `${count(free.yes + free.no)}${free.full ? " or more" : ""} found, unverified. ${free.reached} of ${free.asked} relays answered, and they may drop votes.` : "Asking the relays…")}
  ${actions(votedFree ? "" : button("vote-free", "Vote free too"), votedWallet ? "" : button("vote-wallet", "Vote with wallet too"))}`);
