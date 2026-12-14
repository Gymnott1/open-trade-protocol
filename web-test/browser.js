// Drives real browsers, each a separate program with its own empty profile. No packages: Node's own WebSocket is enough.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** One WebSocket with numbered questions and answers. */
async function wire(url) {
  const socket = new WebSocket(url);
  await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = () => no(new Error(`cannot open ${url}`)); });
  let n = 0;
  const waiting = new Map();
  const listeners = [];
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const { ok, no, method } = waiting.get(m.id);
      waiting.delete(m.id);
      m.error ? no(new Error(`${method}: ${m.error.message ?? m.message ?? m.error}`)) : ok(m.result);
    } else for (const f of listeners) f(m.method, m.params);
  };
  return { on: (f) => listeners.push(f), close: () => socket.close(),
    ask: (method, params = {}) => new Promise((ok, no) => { waiting.set(++n, { ok, no, method }); socket.send(JSON.stringify({ id: n, method, params })); }) };
}

async function launch(command, args, found) {
  const profile = await mkdtemp(path.join(process.env.BROWSER_TMP ?? tmpdir(), "otp-browser-"));
  const child = spawn(command, args(profile), { stdio: ["ignore", "ignore", "pipe"] });
  const address = await new Promise((ok, no) => {
    let text = "";
    const timer = setTimeout(() => no(new Error(`${command} did not start: ${text.slice(-500)}`)), 40_000);
    child.stderr.on("data", (d) => { text += d; const m = found.exec(text); if (m) { clearTimeout(timer); ok(m[1]); } });
    child.on("error", no);
  });
  return { address, end: async () => {
    const gone = new Promise((r) => child.once("exit", r));
    child.kill();
    await Promise.race([gone, pause(5000)]);
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } };
}

/** What tests may do with a page, whichever browser shows it. */
function page(p) {
  return { ...p,
    text: () => p.run("document.body.innerText"),
    title: () => p.run("document.querySelector('#stage h1')?.textContent ?? ''"),
    async until(code, ms = 15_000) {
      for (const end = Date.now() + ms; Date.now() < end; await pause(60)) if (await p.run(`!!(${code})`).catch(() => false)) return;
      throw new Error(`waited too long for ${code}. On screen: ${await p.run("document.body.innerText")}`);
    },
    /** A real mouse click in the middle of the thing, which fails if something else lies on top of it. */
    async click(selector) {
      await this.until(`document.querySelector(${JSON.stringify(selector)})`);
      const at = await p.run(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); const r = e.getBoundingClientRect();
        const x = r.x + r.width / 2, y = r.y + r.height / 2; return e.contains(document.elementFromPoint(x, y)) ? [x, y] : null; })()`);
      if (!at) throw new Error(`${selector} is covered or off screen`);
      await p.mouse(...at);
    } };
}

export async function chrome({ size = [1000, 800], offline = false } = {}) {
  const { address, end } = await launch("google-chrome", (profile) => ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    "--no-first-run", "--disable-background-networking", "--disable-component-update", "--disable-sync", `--window-size=${size}`,
    ...(offline ? ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"] : []), "about:blank"], /DevTools listening on (ws:\S+)/);
  const base = `http://${new URL(address).host}`;
  const attach = async (target) => {
    const w = await wire(target.webSocketDebuggerUrl);
    const seen = { urls: [], errors: [], asked: 0 };
    w.on((method, q) => {
      if (method === "Page.javascriptDialogOpening") { seen.asked++; w.ask("Page.handleJavaScriptDialog", { accept: true }); } // "Leave this page?"
      if (method === "Network.requestWillBeSent") seen.urls.push(q.request.url);
      if (method === "Network.webSocketCreated") seen.urls.push(q.url);
      if (method === "Runtime.exceptionThrown") seen.errors.push(q.exceptionDetails.exception?.description ?? q.exceptionDetails.text);
      if (method === "Log.entryAdded" && q.entry.level === "error" && q.entry.source !== "network") seen.errors.push(q.entry.text);
    });
    for (const d of ["Page", "Runtime", "Network", "Log"]) await w.ask(`${d}.enable`);
    return page({ name: "Chrome", seen, cdp: w.ask, end,
      go: async (url) => { await w.ask("Page.navigate", { url }); await pause(100); },
      reload: async () => { await w.ask("Page.reload"); await pause(100); },
      run: async (code) => {
        const { result, exceptionDetails } = await w.ask("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
      },
      mouse: async (x, y) => { for (const type of ["mousePressed", "mouseReleased"]) await w.ask("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); },
      /** Key by key into whatever has the focus. */
      keys: async (text) => { for (const key of text) { await w.ask("Input.dispatchKeyEvent", { type: "keyDown", key, text: key }); await w.ask("Input.dispatchKeyEvent", { type: "keyUp", key }); await pause(20); } },
      picture: async () => Buffer.from((await w.ask("Page.captureScreenshot", { format: "png" })).data, "base64"),
      size: (width, height, scale = 1) => w.ask("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false }),
      tabs: async () => (await (await fetch(`${base}/json`)).json()).filter((t) => t.type === "page"), attach });
  };
  const first = (await (await fetch(`${base}/json`)).json()).find((t) => t.type === "page");
  return attach(first);
}

export async function firefox({ size = [1000, 800] } = {}) {
  const { address, end } = await launch("firefox", (profile) => ["--headless", "--no-remote", "--profile", profile, "--remote-debugging-port=0",
    `--width=${size[0]}`, `--height=${size[1]}`], /WebDriver BiDi listening on (ws:\S+)/);
  const w = await wire(`${address}/session`);
  const seen = { urls: [], errors: [] };
  w.on((method, q) => {
    if (method === "network.beforeRequestSent") seen.urls.push(q.request.url);
    if (method === "log.entryAdded" && q.level === "error") seen.errors.push(q.text);
  });
  await w.ask("session.new", { capabilities: {} });
  const [{ context }] = (await w.ask("browsingContext.getTree", {})).contexts;
  await w.ask("session.subscribe", { events: ["network.beforeRequestSent", "log.entryAdded"] });
  return page({ name: "Firefox", seen, end,
    go: (url) => w.ask("browsingContext.navigate", { context, url, wait: "complete" }),
    reload: () => w.ask("browsingContext.reload", { context, wait: "complete" }),
    run: async (code) => {
      const { type, result, exceptionDetails } = await w.ask("script.evaluate", { expression: `Promise.resolve(${code}).then((x) => JSON.stringify(x))`, target: { context }, awaitPromise: true });
      if (type === "exception") throw new Error(exceptionDetails.text);
      return result.value === undefined ? undefined : JSON.parse(result.value);
    },
    keys: (text) => w.ask("input.performActions", { context, actions: [{ type: "key", id: "keys", actions: [...text].flatMap((value) => [{ type: "keyDown", value }, { type: "keyUp", value }, { type: "pause", duration: 20 }]) }] }),
    mouse: (x, y) => w.ask("input.performActions", { context, actions: [{ type: "pointer", id: "mouse", actions: [
      { type: "pointerMove", x: Math.round(x), y: Math.round(y) }, { type: "pointerDown", button: 0 }, { type: "pointerUp", button: 0 }] }] }) });
}
