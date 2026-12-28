#!/usr/bin/env node
// capture-screens.mjs — pictures of the real product (STANDARDS.md §4.4 item 4).
//
// Serves the repo over a local HTTP server, opens each product of a sandbox
// in a real browser (the `agent-browser` CLI), follows the product's capture
// plan and saves one PNG per screen and size. It always closes its browser
// session and its server (root AGENTS.md, "Dev loop conventions").
//
// Products: the top-level *.html files of the sandbox (except index.html)
// and each folder listed under "ship" in model.json.
//
// Capture plan (optional): models/<slug>/docs/design/<product>.capture.json
//   { "screens": [
//       { "name": "start", "steps": [] },
//       { "name": "play",  "steps": [ { "click": "#start" }, { "wait": 500 } ] },
//       { "name": "pause", "steps": [ { "click": "#start" }, { "press": "Escape" } ] }
//   ] }
// Step kinds: {"click": "<selector>"}, {"press": "<key>"}, {"wait": <ms>},
// {"eval": "<js>"}. Each screen starts from a fresh page load. With no plan,
// one screen "start" is captured.
// A screen may carry an optional "sizes" list naming the sizes to capture
// for it ("desktop", "phone"); a screen with no "sizes" is captured at every
// size. Plans use it to trim the picture count under a stage-prepare budget
// (ticket #283): dusk and night keep both viewports, dawn and noon desktop only.
//
// Output: <out>/<product>/<screen>-<size>.png and <out>/<product>/errors.txt
// (page errors; an empty file means none).
//
// Exit: 0 ok; 1 a step failed or the page raised errors; 2 usage.
//
// Usage: node scripts/capture-screens.mjs --out <dir> [--sandbox models/<slug>]
//          [--product <name>] [--root <dir>] [--dry-run]
// --root is the folder to serve (default: this repo); tests use it.
// --sandbox defaults to the sandbox named in ACTIVE_MODEL.
// --dry-run prints what would be captured and starts nothing.
import { createServer } from "node:http";
import { execFile, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, appendFileSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import os from "node:os";
import path from "node:path";

let root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SIZES = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "phone", width: 390, height: 844 },
];
const SETTLE_MS = 400; // time for the first frame and fonts before a picture
const STEP_KINDS = ["click", "press", "wait", "eval"];
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2", ".woff": "font/woff",
  ".ttf": "font/ttf", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav",
  ".wasm": "application/wasm", ".glb": "model/gltf-binary",
};

function usage(msg) {
  console.error(`capture-screens: ${msg}`);
  console.error("usage: node scripts/capture-screens.mjs --out <dir> [--sandbox models/<slug>] [--product <name>] [--dry-run]");
  process.exit(2);
}

// ---- dead-man's switch (watchdog mode) --------------------------------------
// This same file, re-invoked by the watchdog below. When the launcher dies by ANY
// means — including the stage timeout's SIGKILL, which no handler can catch, and
// which leaves the agent-browser daemon (outside the launcher's process group, so
// a group-kill misses it) holding chrome open — this closes every session the
// launcher recorded and exits. It touches only its own sessions.
if (process.argv[2] === "--watchdog") {
  const stateFile = process.argv[3];
  const parentPid = Number(process.argv[4]);
  if (!stateFile || !Number.isInteger(parentPid) || parentPid <= 0) process.exit(2);
  const waitBuffer = new Int32Array(new SharedArrayBuffer(4));
  const parentGone = () => {
    try {
      process.kill(parentPid, 0);
    } catch (err) {
      if (err.code === "EPERM") return false; // exists, owned by someone else
      return true;
    }
    try {
      const stat = readFileSync(`/proc/${parentPid}/stat`, "utf8");
      return stat.slice(stat.lastIndexOf(")") + 2).startsWith("Z"); // zombie = gone
    } catch {
      return true;
    }
  };
  while (!parentGone()) Atomics.wait(waitBuffer, 0, 0, 1000);
  let sessions = [];
  try {
    sessions = readFileSync(stateFile, "utf8").split("\n").map((s) => s.trim()).filter(Boolean);
  } catch {
    /* launcher died before recording anything */
  }
  for (const s of sessions) {
    try {
      spawnSync("agent-browser", ["--session", s, "close"], { stdio: "ignore", timeout: 15_000 });
    } catch {
      /* best effort, per session */
    }
  }
  try { unlinkSync(stateFile); } catch { /* already gone */ }
  process.exit(0);
}

const args = process.argv.slice(2);
const opt = { dryRun: false };
for (let i = 0; i < args.length; i += 1) {
  const a = args[i];
  if (a === "--dry-run") opt.dryRun = true;
  else if (["--out", "--sandbox", "--product", "--root"].includes(a) && args[i + 1]) opt[a.slice(2)] = args[(i += 1)];
  else usage(`unknown or incomplete argument "${a}"`);
}
if (!opt.out) usage("--out is required");
if (opt.root) root = path.resolve(opt.root);
if (!opt.sandbox) {
  let slug = "";
  try { slug = readFileSync(path.join(root, "ACTIVE_MODEL"), "utf8").trim(); } catch { /* no file */ }
  if (!slug) usage("no --sandbox and no ACTIVE_MODEL file");
  opt.sandbox = path.join("models", slug);
}
const sandbox = path.resolve(root, opt.sandbox);
if (!existsSync(sandbox) || path.relative(root, sandbox).startsWith("..")) usage(`no sandbox at ${opt.sandbox}`);
const out = path.resolve(opt.out);

// ---- products and plans ----------------------------------------------------
let ship = [];
try {
  ship = JSON.parse(readFileSync(path.join(sandbox, "model.json"), "utf8")).ship ?? [];
} catch {
  // top-level files only
}
const products = [];
for (const f of readdirSync(sandbox).sort()) {
  if (f.endsWith(".html") && f !== "index.html") products.push({ name: f.slice(0, -5), entry: f });
}
for (const dir of ship) {
  const d = dir.replace(/\/+$/, "");
  if (existsSync(path.join(sandbox, d, "index.html"))) products.push({ name: d, entry: `${d}/index.html` });
}
const wanted = opt.product ? products.filter((p) => p.name === opt.product) : products;
if (wanted.length === 0) {
  // A branch with no products (e.g. a product-less foundation/reference branch) is
  // an acceptable state, not a failure: record it and exit 0. A named --product
  // that matches nothing is still a usage error.
  if (opt.product) usage(`no product "${opt.product}" in ${opt.sandbox}`);
  console.log(`capture-screens: no products in ${opt.sandbox} — nothing to capture`);
  process.exit(0);
}

function loadPlan(name) {
  const file = path.join(sandbox, "docs", "design", `${name}.capture.json`);
  if (!existsSync(file)) return [{ name: "start", steps: [] }];
  let plan;
  try {
    plan = JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    usage(`${path.relative(root, file)}: not valid JSON (${err.message})`);
  }
  if (!Array.isArray(plan.screens) || plan.screens.length === 0) usage(`${path.relative(root, file)}: "screens" must be a list with one entry or more`);
  const seen = new Set();
  for (const s of plan.screens) {
    if (typeof s.name !== "string" || !/^[a-z0-9-]+$/.test(s.name)) usage(`${name}: a screen name must match [a-z0-9-]+`);
    if (seen.has(s.name)) usage(`${name}: screen "${s.name}" is listed twice`);
    seen.add(s.name);
    s.steps ??= [];
    if (!Array.isArray(s.steps)) usage(`${name}/${s.name}: "steps" must be a list`);
    for (const step of s.steps) {
      const kinds = Object.keys(step ?? {});
      if (kinds.length !== 1 || !STEP_KINDS.includes(kinds[0])) usage(`${name}/${s.name}: a step has one key of ${STEP_KINDS.join(", ")}`);
    }
    if (s.sizes !== undefined) {
      if (!Array.isArray(s.sizes) || s.sizes.length === 0) usage(`${name}/${s.name}: "sizes" must be a non-empty list of size names`);
      for (const z of s.sizes) {
        if (typeof z !== "string" || !SIZES.some((sz) => sz.name === z)) usage(`${name}/${s.name}: a "sizes" entry must be one of ${SIZES.map((sz) => sz.name).join(", ")}; got "${z}"`);
      }
    }
  }
  return plan.screens;
}
for (const p of wanted) p.screens = loadPlan(p.name);

if (opt.dryRun) {
  for (const p of wanted) {
    for (const s of p.screens) for (const z of SIZES) {
      if (s.sizes && !s.sizes.includes(z.name)) continue;
      console.log(`${p.name}/${s.name}-${z.name}.png  (${p.entry}, ${s.steps.length} step(s))`);
    }
  }
  process.exit(0);
}

// ---- dead-man's switch (launcher side) ---------------------------------------
// A detached watchdog (own process group) closes our browser sessions if this
// process dies uncatchably: the stage prepare kills its group with SIGTERM then
// SIGKILL, and the agent-browser daemon leaves the group, so without this the
// daemon's chrome survives the kill and spins (observed: GPU process >800% CPU,
// host load 40+). The watchdog polls our pid; on our death it closes each
// recorded session by name — never any other process's browser.
const watchdogState = path.join(os.tmpdir(), `capture-screens-${process.pid}.sessions`);
writeFileSync(watchdogState, "");
{
  const watchdog = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), "--watchdog", watchdogState, String(process.pid)],
    { detached: true, stdio: "ignore" },
  );
  watchdog.unref();
}
function recordSession(name) {
  appendFileSync(watchdogState, `${name}\n`);
}

// ---- server and browser ----------------------------------------------------
const server = createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let file = path.join(root, rel);
  if (path.relative(root, file).startsWith("..")) { res.writeHead(403).end(); return; }
  if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!existsSync(file)) { res.writeHead(404).end("not found"); return; }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
  res.end(readFileSync(file));
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/${path.relative(root, sandbox).split(path.sep).join("/")}`;
let session = `capture-${process.pid}`; // one browser session per product

// Async on purpose: a blocking call would also stop the server above.
function browser(...cmd) {
  return new Promise((resolve, reject) => {
    execFile("agent-browser", ["--session", session, ...cmd], { encoding: "utf8", timeout: 60_000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`agent-browser ${cmd.join(" ")}: ${(stderr || stdout || err.message).trim()}`));
      else resolve(stdout);
    });
  });
}
function closeBrowser() {
  return browser("close").catch(() => {});
}
let closed = false;
function cleanup() {
  if (closed) return;
  closed = true;
  // Tightened from 30 s: the stage mechanism gives SIGTERM a 5 s grace before
  // SIGKILL. If this close does not finish in time, the watchdog still holds
  // the session list, so we deliberately KEEP the state file on failure.
  const closeResult = spawnSync("agent-browser", ["--session", session, "close"], { encoding: "utf8", timeout: 4_000 });
  if (!closeResult.error && closeResult.status === 0) {
    try { unlinkSync(watchdogState); } catch { /* watchdog already acted */ }
  }
  server.close();
  server.closeAllConnections?.();
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { cleanup(); process.exit(130); });

const problems = [];
let pictures = 0;
try {
  for (const p of wanted) {
    const dir = path.join(out, p.name);
    mkdirSync(dir, { recursive: true });
    const errors = new Set();
    session = `capture-${process.pid}-${p.name.replace(/[^A-Za-z0-9]/g, "-")}`;
    recordSession(session); // the watchdog closes this session if we die uncatchably
    for (const size of SIZES) {
      for (const screen of p.screens) {
        if (screen.sizes && !screen.sizes.includes(size.name)) continue;
        const label = `${p.name}/${screen.name}-${size.name}`;
        try {
          await browser("open", "about:blank");
          await browser("set", "viewport", String(size.width), String(size.height));
          await browser("open", `${base}/${p.entry}`);
          await browser("wait", String(SETTLE_MS));
          for (const step of screen.steps) {
            const [kind, value] = Object.entries(step)[0];
            await browser(kind, String(value));
          }
          await browser("wait", String(SETTLE_MS));
          await browser("screenshot", path.join(dir, `${screen.name}-${size.name}.png`));
          pictures += 1;
          // The error list grows for the life of the session: keep each text once.
          for (const e of JSON.parse(await browser("errors", "--json")).data?.errors ?? []) errors.add(e.text);
        } catch (err) {
          problems.push(`${label}: ${err.message}`);
        }
      }
    }
    await closeBrowser();
    writeFileSync(path.join(dir, "errors.txt"), errors.size ? `${[...errors].join("\n\n")}\n` : "");
    if (errors.size) problems.push(`${p.name}: page errors (see ${path.join(dir, "errors.txt")})`);
  }
} finally {
  cleanup();
}

if (problems.length > 0) {
  console.error(`capture-screens: ${problems.length} problem(s), ${pictures} picture(s) in ${out}`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`capture-screens: ok, ${pictures} picture(s) in ${out}`);
