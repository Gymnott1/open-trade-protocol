// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Free votes: signed notes that public relays keep. One per key, but anyone can make more keys, so the count proves little.
import { bytesToHex, schnorr, sha256 } from "../vendor/noble.js";

export const VOTE_KIND = 30787;      // 30000-39999: relays keep only the newest of each key and name
export const POLL = "otp-poll-1";
export const MOST_VOTES = 500;       // per relay
const PATIENCE = 8000;

const id = (e) => bytesToHex(sha256(new TextEncoder().encode(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))));

export function makeVote(secret, yes, now) {
  const event = { pubkey: bytesToHex(schnorr.getPublicKey(secret)), created_at: Math.floor(now), kind: VOTE_KIND, tags: [["d", POLL]], content: yes ? "yes" : "no" };
  event.id = id(event);
  event.sig = bytesToHex(schnorr.sign(event.id, secret));
  return event;
}

/** Cheap checks first. The signature comes last, because it takes time. */
export function isVote(e, now) {
  try {
    return e.kind === VOTE_KIND && ["yes", "no"].includes(e.content) && e.tags.length === 1 && e.tags[0].length === 2 && e.tags[0][0] === "d" && e.tags[0][1] === POLL
      && Number.isInteger(e.created_at) && e.created_at < now + 600 && /^[0-9a-f]{64}$/.test(e.pubkey) && id(e) === e.id && schnorr.verify(e.sig, e.id, e.pubkey);
  } catch { return false; }
}

/** One conversation with one relay. `event` is sent first, if there is one. Never fails: no answer is an answer. */
function visit(url, event, Socket) {
  return new Promise((done) => {
    const found = [];
    let accepted = false, reached = false;
    const end = () => { clearTimeout(timer); socket?.close(); done({ accepted, reached, found }); };
    const timer = setTimeout(end, PATIENCE);
    let socket;
    try { socket = new Socket(url); } catch { return end(); }
    const ask = () => socket.send(JSON.stringify(["REQ", "votes", { kinds: [VOTE_KIND], "#d": [POLL], limit: MOST_VOTES }]));
    socket.onopen = () => (event ? socket.send(JSON.stringify(["EVENT", event])) : ask());
    socket.onerror = end;
    socket.onclose = end;
    socket.onmessage = ({ data }) => {
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (m[0] === "OK" && m[1] === event?.id) { accepted = m[2] === true; ask(); }
      if (m[0] === "EVENT" && found.length < MOST_VOTES && data.length < 2000) found.push(m[2]);
      if (m[0] === "EOSE" || m[0] === "CLOSED") { reached = m[0] === "EOSE"; end(); }
    };
  });
}

/** Sends a vote, if given, and counts what the relays have. */
export async function ballot({ urls, vote = null, now = Date.now() / 1000, Socket = globalThis.WebSocket }) {
  const answers = await Promise.all(urls.map((u) => visit(u, vote, Socket)));
  const votes = new Map(), checked = new Set();
  let n = 0;
  for (const e of answers.flatMap((a) => a.found).concat(vote ?? [])) {
    if (checked.has(e?.id)) continue;
    if (++n % 20 === 0) await new Promise((r) => setTimeout(r)); // checking hundreds of signatures must not freeze the page
    if (!isVote(e, now)) continue;
    checked.add(e.id);
    const had = votes.get(e.pubkey);
    if (!had || e.created_at > had.created_at) votes.set(e.pubkey, e);
  }
  const all = [...votes.values()];
  return { yes: all.filter((e) => e.content === "yes").length, no: all.filter((e) => e.content === "no").length,
    accepted: answers.filter((a) => a.accepted).length, reached: answers.filter((a) => a.reached).length, asked: urls.length, full: answers.some((a) => a.found.length >= MOST_VOTES) };
}
