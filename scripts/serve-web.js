// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
// Shows the website on this computer only: npm run web. It does what a plain file host does, nothing more.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const WEB = path.join(import.meta.dirname, "..", "web");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".xml": "application/xml", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };

/** `relays`, `rpc`: addresses on this computer the page may also connect to. `extra`: more folders to serve.
 *  `files`: text to answer with instead of a file. `scripts`: more scripts for the page, only used on this computer. `alone`: the page may connect to these addresses only. */
export async function serve({ port = 0, relays = [], rpc, extra = {}, files = {}, scripts = [], alone = false } = {}) {
  const allowed = [...relays, rpc].filter(Boolean);
  const server = createServer(async (request, response) => {
    let name = decodeURIComponent(new URL(request.url, "http://x").pathname);
    if (Object.hasOwn(files, name)) return response.writeHead(200, { "content-type": TYPES[path.extname(name)], "cache-control": "no-store" }).end(files[name]);
    let root = WEB;
    for (const [prefix, folder] of Object.entries(extra)) if (name.startsWith(prefix)) { root = folder; name = name.slice(prefix.length - 1); }
    const file = path.join(root, name.endsWith("/") ? `${name}index.html` : name);
    try {
      if (!file.startsWith(root + path.sep)) throw new Error("outside");
      let body = await readFile(file);
      if (allowed.length && file.endsWith(".html")) body = String(body).replace(/connect-src ([^;]*)/, (_, usual) => `connect-src ${allowed.join(" ")}${alone ? "" : ` ${usual}`}`)
        .replace("</head>", `${scripts.map((s) => `<script type="module" src="${s}"></script>\n`).join("")}</head>`);
      response.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
    } catch { response.writeHead(404).end("Not found"); }
  });
  await new Promise((done, fail) => server.once("error", fail).listen(port, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}/`, stop: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }) };
}

if (process.argv[1] === import.meta.filename) console.log(`Open ${(await serve({ port: 8080 })).url} in two browsers. Ctrl+C stops it.`);
