#!/usr/bin/env node
// capture-dusk.mjs — the dusk still for Stillwater (ticket #267).
//
// Serves the repo over a local HTTP server, opens the shipped
// stillwater.html in a real headless browser (the agent-browser CLI —
// a local HTTP server plus a headless-browser capture, no dependency
// on any other script), seeds the persisted reduced-motion preference
// through an init script injected before the page's first frame,
// drives the time to dusk through the exposure
// (window.__stillwater.setTime(2/3)), waits 1000 ms and
// captures the current frame — the start screen's valley view behind
// the title, at the walker's-eye first-person framing (eye height
// across the valley toward the lake), with no walk started and no
// menu open. With reduced motion on, setTime applies the dusk palette
// instantly, so the shot never lands mid-lerp.
//
// The browser session and the server are always closed — no headless
// browser or server is left running — and the script exits 0.
//
// Usage (from the sandbox folder):  node scripts/capture-dusk.mjs [--out <path>]
//   --out   where the PNG lands (default docs/design/stillwater-dusk-still.png)
// Exit: 0 ok; 2 the page or the browser could not be driven.
import { createServer } from "node:http";
import net from "node:net";
import os from "node:os";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WAIT_MS = 1000;                // the idle wait after setTime
const POLL_MS = 100;
const BOOT_POLLS = 150;
const PORT_MIN = 8621;               // the range the brief grants
const PORT_MAX = 8630;
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff",
  ".ttf": "font/ttf", ".wasm": "application/wasm",
};

const SCRIPTS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SANDBOX = path.resolve(SCRIPTS_DIR, "..");
const ROOT = path.resolve(SANDBOX, "..", "..");
const SANDBOX_RELPATH = path.relative(ROOT, SANDBOX).split(path.sep).join("/");

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function freePort() {
  for (let p = PORT_MIN; p <= PORT_MAX; p += 1) {
    const ok = await new Promise((resolve) => {
      const probe = net.createServer();
      let done = false;
      probe.once("error", () => { if (!done) { done = true; resolve(false); } });
      probe.once("listening", () => {
        if (!done) { done = true; probe.close(() => resolve(true)); }
      });
      probe.listen(p, "127.0.0.1");
    });
    if (ok) return p;
  }
  throw new Error(`no free port in ${PORT_MIN}..${PORT_MAX}`);
}

function makeServer() {
  return createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
    let file = path.join(ROOT, rel);
    if (path.relative(ROOT, file).startsWith("..")) { res.writeHead(403); res.end(); return; }
    if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!existsSync(file)) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
    res.end(readFileSync(file));
  });
}

const SESSION = `capture-dusk-${process.pid}`;
function browser(...cmd) {
  return new Promise((resolve, reject) => {
    execFile("agent-browser", ["--session", SESSION, ...cmd], { encoding: "utf8", timeout: 120_000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`agent-browser ${cmd.join(" ")}: ${(stderr || stdout || err.message).trim()}`));
      else resolve(stdout);
    });
  });
}

// The init script, injected before the page's first frame: seed the
// persisted reduced-motion preference so the shot is a still.
const INIT_SRC = [
  "window.localStorage.setItem(\"stillwater-settings\", JSON.stringify({ reducedMotion: true }));",
  "",
].join("\n");

const BOOT_SRC = "window.__boot ? Promise.resolve(window.__boot).then(function(){ return 'booted'; }, function(){ return 'boot-error'; }) : 'pending'";
const SET_DUSK_SRC = "window.__stillwater ? window.__stillwater.setTime(2/3) : 'missing'";

const cleanupState = { server: null, initPath: null, cleaned: false };

function cleanup() {
  if (cleanupState.cleaned) return;
  cleanupState.cleaned = true;
  try { spawnSync("agent-browser", ["--session", SESSION, "close"], { encoding: "utf8", timeout: 30_000 }); } catch { /* the session may already be gone */ }
  if (cleanupState.server) {
    try { cleanupState.server.closeAllConnections?.(); } catch { /* ignore */ }
    try { cleanupState.server.close(); } catch { /* ignore */ }
  }
  if (cleanupState.initPath) {
    try { rmSync(cleanupState.initPath, { force: true }); } catch { /* ignore */ }
  }
}

process.on("SIGINT", () => { cleanup(); process.exit(130); });
process.on("SIGTERM", () => { cleanup(); process.exit(130); });

function parseArgs(argv) {
  let out = "docs/design/stillwater-dusk-still.png";
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--out" && argv[i + 1]) { out = argv[i + 1]; i += 1; }
    else if (argv[i].startsWith("--")) throw new Error(`unknown argument ${argv[i]}`);
  }
  return out;
}

async function main() {
  const outArg = parseArgs(process.argv.slice(2));
  const out = path.resolve(process.cwd(), outArg);
  mkdirSync(path.dirname(out), { recursive: true });

  const server = makeServer();
  cleanupState.server = server;
  let port;
  try {
    port = await freePort();
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", resolve);
    });
  } catch (err) {
    cleanup();
    throw err;
  }
  const base = `http://127.0.0.1:${server.address().port}/${SANDBOX_RELPATH}`;

  // The init script lives in the system temp dir — never in the sandbox
  // root, so an interrupted capture leaves no untracked file behind.
  const initPath = path.join(os.tmpdir(), `.capture-dusk-init-${process.pid}.js`);
  cleanupState.initPath = initPath;
  writeFileSync(initPath, INIT_SRC);

  try {
    await browser("open", "--init-script", initPath, `${base}/stillwater.html`);

    let boot = "pending";
    for (let i = 0; i < BOOT_POLLS; i += 1) {
      const raw = (await browser("eval", BOOT_SRC).catch(() => "")).trim().replace(/^"|"$/g, "");
      if (raw === "booted" || raw === "boot-error") { boot = raw; break; }
      await sleep(POLL_MS);
    }
    if (boot !== "booted") {
      throw new Error(`the shipped page did not boot via its boot path (state: ${boot})`);
    }

    const set = (await browser("eval", SET_DUSK_SRC).catch(() => "")).trim();
    if (set === "missing") throw new Error("window.__stillwater.setTime is missing on the exposure");

    await sleep(WAIT_MS);
    await browser("screenshot", out);
  } finally {
    cleanup();
  }

  const buf = readFileSync(out);
  if (buf.length < 100) throw new Error(`the shot is empty (${buf.length} bytes)`);
  const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.subarray(0, 8).equals(magic)) throw new Error("the shot does not start with the PNG 8-byte magic");

  console.log(`capture-dusk: ${SANDBOX_RELPATH}/stillwater.html`);
  console.log(`  dusk still: ${out}`);
  console.log(`  reduced motion on, 1000 ms wait, walker's-eye first-person framing, start screen`);
  return 0;
}

main()
  .then((code) => { process.exit(code); })
  .catch((err) => {
    console.error(`capture-dusk: ${err.message}`);
    cleanup();
    process.exit(2);
  });
