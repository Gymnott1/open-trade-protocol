// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Fixed list. The site never connects to a relay named by another player, because that would show them your IP address.
// index.html repeats this list in its content security policy; a test compares the two.
export const RELAYS = [
  "wss://nos.lol",
  "wss://relay.primal.net",
  "wss://nostr.mom",
  "wss://offchain.pub",
  "wss://relay.nostr.net",
];

/** Tests on this computer may use relays on this computer, and nothing else. `own`: the relay of `npm run local`. */
export function relaysFor({ hostname, search }, own) {
  if (own) return own;
  if (hostname !== "127.0.0.1" && hostname !== "localhost") return RELAYS;
  const asked = new URLSearchParams(search).get("relays");
  if (!asked) return RELAYS;
  const local = asked.split(",").filter((u) => /^ws:\/\/127\.0\.0\.1:\d{2,5}$/.test(u));
  return local.length ? local : RELAYS;
}
