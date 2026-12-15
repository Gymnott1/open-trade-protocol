// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// npm run local: the website with its own test chain and its own relay, all on this computer. Nothing is sent anywhere else.
import { createServer } from "node:net";
import path from "node:path";
import { startChain } from "./local/chain.js";
import { startRelay } from "./local/relay.js";
import { serve } from "./serve-web.js";

const PLAYERS = 4;

export async function startLocal({ port = 0, rpcPort = 0, relayPort = 0, seconds = 2 } = {}) {
  const chain = await startChain({ port: rpcPort, seconds });
  const relay = await startRelay({ port: relayPort });
  const players = (await chain.rpc.send("eth_accounts", [])).slice(1, PLAYERS + 1);
  const site = await serve({
    port, alone: true, relays: [relay.url], rpc: chain.url, extra: { "/local/": path.join(import.meta.dirname, "local") }, scripts: ["/local/wallet.js"],
    files: {
      "/js/deployment.js": `export default ${JSON.stringify({ ...chain.deployment, relays: [relay.url] })};\n`,
      "/local/setup.js": `export const rpc = ${JSON.stringify(chain.url)}, players = ${JSON.stringify(players)};\n`,
    },
  });
  return { chain, relay, site, players, stop: async () => { await site.stop(); await relay.stop(); await chain.stop(); } };
}

/** Which of these ports another program already uses. */
async function taken(ports) {
  const busy = [];
  for (const port of ports) await new Promise((done) => {
    const probe = createServer().once("error", () => { busy.push(port); done(); }).listen(port, "127.0.0.1", () => probe.close(done));
  });
  return busy;
}

if (process.argv[1] === import.meta.filename) {
  const busy = await taken([8088, 8545, 8546]);
  if (busy.length) {
    console.error(`Port ${busy.join(" and ")} is already in use. Is \`npm run local\` or \`npm run chain\` still running in another window? Stop it there with Ctrl+C first.`);
    process.exit(1);
  }
  const local = await startLocal({ port: 8088, rpcPort: 8545, relayPort: 8546 });
  console.log(`\nOpen ${local.site.url} in two browsers, for example Chrome and Firefox.\nBe player 1 in one and player 2 in the other. Steps: PLAY.md, part "On your own computer, in the browser".\nOnly this computer is used. Ctrl+C stops everything and forgets the games.`);
  process.once("SIGINT", async () => { await local.stop(); process.exit(0); });
}
