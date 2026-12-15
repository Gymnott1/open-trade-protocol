// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Talks to several relays at once. Every message goes to all of them, so a game goes on while the players share one.
import { KIND, LOBBY, MAX_AGE, isGenuine, read, sign } from "./protocol.js";

// Checking a signature takes 2 to 20 ms, so a flood of messages could freeze the page. At most this many milliseconds
// per second go to each group. They are separate, so strangers cannot use up what the opponent needs.
const WORK = { lobby: 100, direct: 100, opponent: 250 };

export class Relays {
  constructor({ urls, me, lobby = false, onMessage, onStatus = () => {}, WebSocket = globalThis.WebSocket, now = () => Date.now() / 1000 }) {
    Object.assign(this, { me, onMessage, onStatus, WebSocket, now });
    this.seen = new Map();
    this.lobby = lobby;
    this.clockWrong = false;
    this.opponent = null;
    this.work = { second: 0 };
    this.links = urls.map((url) => ({ url, socket: null, open: false, wait: 1, last: 0 }));
    for (const link of this.links) this.connect(link);
    this.timer = setInterval(() => this.check(), 5000);
  }

  get connected() { return this.links.filter((l) => l.open).length; }

  connect(link) {
    if (this.closed) return;
    let socket;
    try { socket = new this.WebSocket(link.url); } catch { return this.lost(link, null); }
    link.socket = socket;
    link.last = this.now();
    socket.onopen = () => {
      if (link.socket !== socket) return;
      Object.assign(link, { open: true, last: this.now() });
      this.subscribe(link);
      this.onStatus();
    };
    socket.onmessage = ({ data }) => {
      link.last = this.now();
      if (typeof data === "string" && data.length < 10_000) this.heard(data, link);
    };
    socket.onclose = () => this.lost(link, socket);
    socket.onerror = () => socket.close();
  }

  lost(link, socket) {
    if (link.socket !== socket || this.closed) return;
    Object.assign(link, { socket: null, open: false });
    this.onStatus();
    setTimeout(() => this.connect(link), link.wait * 1000 * (0.7 + Math.random() * 0.6));
    link.wait = Math.min(30, link.wait * 2);
  }

  /** Not used again until the page is reloaded. */
  drop(link) {
    const { socket } = link;
    Object.assign(link, { socket: null, open: false, dropped: true });
    socket.close();
    this.onStatus();
  }

  /** A relay that went silent without closing is connected again. */
  check() {
    const now = this.now();
    for (const link of this.links) {
      if (!link.socket) continue;
      if (now - link.last > (link.open ? 70 : 15)) { const { socket } = link; this.lost(link, socket); socket.close(); }
    }
    for (const [id, at] of this.seen) if (now - at > 2 * MAX_AGE + 60) this.seen.delete(id);
  }

  subscribe(link) {
    const since = Math.floor(this.now()) - 50;
    const filters = [{ kinds: [KIND], "#p": [this.me], since }];
    if (this.lobby) filters.push({ kinds: [KIND], "#t": [LOBBY], since });
    link.socket.send(JSON.stringify(["REQ", "otp", ...filters]));
  }

  /** Who we are and whether we read the lobby. */
  listen({ me = this.me, lobby = this.lobby }) {
    if (me === this.me && lobby === this.lobby) return;
    Object.assign(this, { me, lobby });
    for (const link of this.links) if (link.open) this.subscribe(link);
  }

  send(secret, to, body) {
    const event = sign(secret, to, body, Math.floor(this.now()));
    this.seen.set(event.id, this.now());
    const text = JSON.stringify(["EVENT", event]);
    for (const link of this.links) if (link.open) link.socket.send(text);
  }

  heard(data, link) {
    let message;
    try { message = JSON.parse(data); } catch { return; }
    if (!Array.isArray(message)) return;
    if (message[0] === "OK") {
      if (message[2] === true) { link.wait = 1; if (this.clockWrong) { this.clockWrong = false; this.onStatus(); } }
      else if (/created_at|too (old|late|early|far)|expired|future/i.test(String(message[3])) && !this.clockWrong) { this.clockWrong = true; this.onStatus(); }
      return;
    }
    if (message[0] !== "EVENT") return;
    const event = message[2];
    const now = this.now();
    const found = read(event, now);
    if (!found || this.seen.has(found.id)) return;
    if (found.to !== null && found.to !== this.me) return;
    const second = Math.floor(now);
    if (this.work.second !== second) this.work = { second, lobby: 0, direct: 0, opponent: 0 };
    const group = found.to === null ? "lobby" : found.from === this.opponent ? "opponent" : "direct";
    if (this.work[group] >= WORK[group]) return;
    const start = performance.now();
    const genuine = isGenuine(event);
    this.work[group] += performance.now() - start;
    if (!genuine) return this.drop(link); // relays check signatures themselves, so this one is broken or lying
    this.seen.set(found.id, now);
    this.onMessage(found);
  }

  close() {
    this.closed = true;
    clearInterval(this.timer);
    for (const { socket } of this.links) socket?.close();
  }
}
