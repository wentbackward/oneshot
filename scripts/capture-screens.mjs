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
import { execFile, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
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
  try {
    opt.sandbox = path.join("models", readFileSync(path.join(root, "ACTIVE_MODEL"), "utf8").trim());
  } catch {
    usage("no --sandbox and no ACTIVE_MODEL file");
  }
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
  spawnSync("agent-browser", ["--session", session, "close"], { encoding: "utf8", timeout: 30_000 });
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
