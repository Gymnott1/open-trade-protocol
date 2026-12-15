// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// What players send each other: signed Nostr events that relays pass on and do not keep.
import { bytesToHex, schnorr, sha256 } from "../vendor/noble.js";

export const KIND = 20787;            // 20000-29999: "ephemeral", relays are not expected to store it
export const LOBBY = "otp-rps-1";     // topic of the messages everyone reads
export const MAX_AGE = 60;            // seconds. Older messages are ignored, so old ones cannot be replayed
const MAX_AHEAD = 30;                 // seconds another device's clock may be ahead
const MAX_CONTENT = 1500;

export const MOVES = ["rock", "paper", "scissors"];
/** 0 draw, 1 the first move wins, -1 it loses. */
export const compare = (a, b) => [0, 1, -1][(MOVES.indexOf(a) - MOVES.indexOf(b) + 3) % 3];

const HEX32 = /^[0-9a-f]{64}$/;
const hash = (...parts) => bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(parts))));

export const randomHex = () => bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
export const newKey = () => bytesToHex(schnorr.utils.randomPrivateKey());
export const publicKey = (secret) => bytesToHex(schnorr.getPublicKey(secret));

/** Both players work out the same id. It contains a fresh number from each, so no game has the id of an earlier one. */
export const gameId = (keyA, numberA, keyB, numberB) =>
  hash(LOBBY, "game", ...(keyA < keyB ? [keyA, numberA, keyB, numberB] : [keyB, numberB, keyA, numberA]));

/** Bound to game, round and player: a copied or old commit is useless. */
export const commitment = (game, round, player, move, salt) => hash(LOBBY, "move", game, round, player, move, salt);

/** Shows the inviter that this player has the link, without showing the link's secret to anyone else. */
export const inviteProof = (secret, joiner, number) => hash(LOBBY, "join", secret, joiner, number);

const eventId = (e) => bytesToHex(sha256(new TextEncoder().encode(
  JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))));

/** `to` is the receiver's key, or null for the lobby. */
export function sign(secret, to, body, now) {
  const event = {
    pubkey: publicKey(secret), created_at: now, kind: KIND,
    tags: [to ? ["p", to] : ["t", LOBBY]], content: JSON.stringify(body),
  };
  event.id = eventId(event);
  event.sig = bytesToHex(schnorr.sign(event.id, secret));
  return event;
}

const isHex = (x) => typeof x === "string" && HEX32.test(x);
const isInt = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
const isRound = (x) => Array.isArray(x) && (x.length === 2 || x.length === 4) && isInt(x[0], 1, 9999) && isHex(x[1])
  && (x.length === 2 || (MOVES.includes(x[2]) && isHex(x[3])));

/** Every message has one exact shape. Anything else is dropped. */
const SHAPES = {
  here: (b) => isInt(b.every, 20, 600) && (b.seek === null || isHex(b.seek)),
  ask: (b) => isHex(b.mine) && isHex(b.yours),
  yes: (b) => isHex(b.mine) && isHex(b.yours),
  join: (b) => isHex(b.number) && isHex(b.proof),
  full: (b) => isHex(b.number),
  play: (b) => isHex(b.game) && isInt(b.next, 0, 9999) && Array.isArray(b.rounds) && b.rounds.length <= 2 && b.rounds.every(isRound),
  bye: (b) => isHex(b.game),
};

/** Cheap checks, before the expensive signature check. Returns null or { from, to, body, id }. */
export function read(event, now) {
  if (!event || typeof event !== "object" || event.kind !== KIND) return null;
  const { id, pubkey, sig, created_at: at, tags, content } = event;
  if (!isHex(id) || !isHex(pubkey) || typeof sig !== "string" || !/^[0-9a-f]{128}$/.test(sig)) return null;
  if (!Number.isInteger(at) || at < now - MAX_AGE || at > now + MAX_AHEAD) return null;
  if (typeof content !== "string" || content.length > MAX_CONTENT) return null;
  if (!Array.isArray(tags) || tags.length !== 1 || !Array.isArray(tags[0]) || tags[0].length !== 2) return null;
  const [name, value] = tags[0];
  if (!(name === "t" && value === LOBBY) && !(name === "p" && isHex(value))) return null;
  let body;
  try { body = JSON.parse(content); } catch { return null; }
  if (!body || typeof body !== "object" || !Object.hasOwn(SHAPES, body.type) || !SHAPES[body.type](body)) return null;
  const to = name === "p" ? value : null;
  if ((to === null) !== (body.type === "here")) return null;
  return { from: pubkey, to, body, id, at };
}

/** True only if the sender's key really signed exactly this event. */
export function isGenuine(event) {
  try { return eventId(event) === event.id && schnorr.verify(event.sig, event.id, event.pubkey); } catch { return false; }
}

