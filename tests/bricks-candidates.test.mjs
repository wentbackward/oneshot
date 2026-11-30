#!/usr/bin/env node
// ================================================================
// Unit tests — bricks.html candidate art versions (ticket #151).
//
// The REAL <script> from bricks.html runs in a sandboxed vm context
// (stubbed window/document/localStorage/requestAnimationFrame + a
// minimal DOM), exactly like the sibling bricks-*.test.mjs suites.
// The embedded payload is REPLACED with a tiny synthetic one so the
// test is independent of the shipped art: a canonical "bg" for two
// sets, plus one "minimax" candidate for the classic set's "bg".
//
// Unlike the siblings, this suite exercises the DECODE path: a stubbed
// window.createImageBitmap turns each candidate/canonical blob into a
// tagged sentinel object so the test can assert WHICH bitmap the
// active set's ASSETS table points at after a ?cand override, a chip
// click, or a set switch. No network, no external services.
//
// Run: node tests/bricks-candidates.test.mjs
// ================================================================
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(path.join(root, "bricks.html"), "utf8");
const match = html.match(/<script>([\s\S]*?)<\/script>/);
if (!match) throw new Error("no <script> block found in bricks.html");
const gameSource = match[1];

const BEGIN = "//__BRICKS_ASSETS_BEGIN__";
const END = "//__BRICKS_ASSETS_END__";
const b64 = (s) => Buffer.from(s, "latin1").toString("base64");

// Synthetic payload: canonical bg for classic + neon, one minimax
// candidate on the classic bg. The latin1 tags let the createImageBitmap
// stub recover "which source" from the decoded bytes.
function synthPayload() {
  return [
    { set: "classic", name: "bg", w: 4, h: 4, frames: 1, ph: 0, d: b64("CANON_classic_bg") },
    { set: "classic", name: "bg", w: 4, h: 4, frames: 1, ph: 0, d: b64("MINIMAX_classic_bg"), cand: "minimax" },
    { set: "neon", name: "bg", w: 4, h: 4, frames: 1, ph: 0, d: b64("CANON_neon_bg") },
  ];
}
function withPayload(source, rows) {
  const b = source.indexOf(BEGIN);
  const e = source.indexOf(END);
  if (b === -1 || e === -1) throw new Error("payload markers missing from bricks.html");
  const block = BEGIN + "\nwindow.__BRICKS_ASSETS__ = " + JSON.stringify(rows) + ";\n" + END;
  return source.slice(0, b) + block + source.slice(e + END.length);
}

// ---------- tiny test harness ----------
let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`ok   - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
// Flush pending decode microtasks (Blob.arrayBuffer() + .then chains).
async function flush(times = 5) {
  for (let i = 0; i < times; i += 1) await new Promise((r) => setImmediate(r));
}

function makeEl(id) {
  const el = {
    id,
    style: {},
    textContent: "",
    className: "",
    children: [],
    listeners: {},
    addEventListener(type, cb) {
      (this.listeners[type] ??= []).push(cb);
    },
    click() {
      for (const cb of this.listeners["click"] ?? []) cb({ type: "click" });
    },
    appendChild(child) {
      el.children.push(child);
      return child;
    },
    removeChild(child) {
      const i = el.children.indexOf(child);
      if (i >= 0) el.children.splice(i, 1);
      return child;
    },
  };
  Object.defineProperty(el, "firstChild", {
    enumerable: true,
    get: () => (el.children.length > 0 ? el.children[0] : null),
  });
  return el;
}

function makeCtx() {
  const noop = () => {};
  return new Proxy({}, {
    get(_t, prop) {
      if (prop === Symbol.toPrimitive) return undefined;
      return noop;
    },
    set() { return true; },
  });
}

function boot(search) {
  const canvas = {
    width: 0, height: 0, style: {},
    rect: { left: 0, top: 0, width: 960, height: 600 },
    getBoundingClientRect: () => canvas.rect,
    listeners: {},
    getContext: () => makeCtx(),
    addEventListener(type, cb) { (this.listeners[type] ??= []).push(cb); },
  };
  const els = {
    "game": canvas,
    "screen-start": makeEl("screen-start"),
    "btn-start": makeEl("btn-start"),
    "theme-classic": makeEl("theme-classic"),
    "theme-neon": makeEl("theme-neon"),
    "theme-minimal": makeEl("theme-minimal"),
    "screen-gameover": makeEl("screen-gameover"),
    "btn-restart": makeEl("btn-restart"),
    "btn-menu": makeEl("btn-menu"),
    "screen-pause": makeEl("screen-pause"),
    "btn-resume": makeEl("btn-resume"),
    "hud-score": makeEl("hud-score"),
    "hiscore": makeEl("hiscore"),
    "lives": makeEl("lives"),
  };
  const winListeners = {};
  // Recover "which source" from the decoded bytes.
  const tagOf = (src) => {
    try {
      if (src && typeof src.arrayBuffer === "function") return src.arrayBuffer().then((ab) => Buffer.from(new Uint8Array(ab)).toString("latin1"));
      return Promise.resolve(Buffer.from(new Uint8Array(src)).toString("latin1"));
    } catch { return Promise.resolve("ERR"); }
  };
  const sandbox = {
    atob: (b64) => Buffer.from(b64, "base64").toString("binary"), // base64ToBytes needs this; not a vm global
    localStorage: {
      store: Object.create(null),
      getItem(k) { return Object.prototype.hasOwnProperty.call(this.store, k) ? this.store[k] : null; },
      setItem(k, v) { this.store[k] = String(v); },
    },
    window: {
      innerWidth: 960,
      innerHeight: 600,
      addEventListener: (type, cb) => { (winListeners[type] ??= []).push(cb); },
      location: { search },
      createImageBitmap: async (src) => ({ tag: await tagOf(src) }),
    },
    document: {
      documentElement: { style: { setProperty() {} } },
      getElementById: (id) => els[id] ?? (els[id] = makeEl(id)), // auto-vivify: never return null
      createElement: (tag) => makeEl(tag),
      addEventListener: () => {},
      body: makeEl("body"),
    },
    requestAnimationFrame: (cb) => { sandbox._raf = cb; return 1; },
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(withPayload(gameSource, synthPayload()), context);
  const q = (expr) => vm.runInContext(expr, context);
  return { els, q, body: sandbox.document.body, tag: (name) => q(`(ASSETS['${name}'] && ASSETS['${name}'].tag)`) };
}

// Find the chip whose text is `id` in the current candidate bar.
function chip(g, id) {
  const bar = g.q("CAND_BAR");
  if (!bar) return null;
  return bar.children.find((c) => c.textContent === id) ?? null;
}

// ================================================================
// 1. No ?cand: canonical plays, debug off, no chip bar
// ================================================================
await check("no ?cand -> CAND_DEBUG false, no chip bar, canonical bg active", async () => {
  const g = boot("");
  assert(g.q("CAND_DEBUG") === false, "CAND_DEBUG must be false without ?cand");
  assert(g.q("CAND_ACTIVE") === null || Object.keys(g.q("CAND_ACTIVE")).length === 0, "no overrides without ?cand");
  assert(g.q("CAND_BAR") === null, "no chip bar should be built without ?cand");
  assert(g.body.children.length === 0, "body should not contain the candidate bar without ?cand");
  await flush();
  assert(g.tag("bg") === "CANON_classic_bg", `classic bg must be canonical, got ${g.tag("bg")}`);
});

// ================================================================
// 1b. Bare ?cand (no value) -> debug on, chip bar built, NO override
// ================================================================
await check("bare ?cand (no value) -> debug on, chip bar, no override; clicking a chip selects the candidate", async () => {
  const g = boot("?cand");
  assert(g.q("CAND_DEBUG") === true, "CAND_DEBUG must be true for bare ?cand");
  assert(Object.keys(g.q("CAND_ACTIVE")).length === 0, "bare ?cand must select no override");
  assert(g.q("CAND_BAR") !== null, "the chip bar must be built for bare ?cand");
  assert(g.body.children.length === 1 && g.body.children[0].id === "cand-bar", "bar must be the sole body child, id cand-bar");
  assert(chip(g, "minimax") !== null, "the chip bar must expose the candidate chips even with no pre-selection");
  await flush();
  assert(g.tag("bg") === "CANON_classic_bg", `with no override the canonical bg must be active, got ${g.tag("bg")}`);
  // Clicking a chip from the bare-boot state selects the candidate.
  const c = chip(g, "minimax");
  c.click();
  assert(g.q("CAND_ACTIVE.bg") === "minimax", "clicking a chip from the bare state must set the override");
  await flush();
  assert(g.tag("bg") === "MINIMAX_classic_bg", `the candidate must become active after the click, got ${g.tag("bg")}`);
});

// ================================================================
// 1c. A non-`cand` param must NOT enable debug (no false positive)
// ================================================================
await check("a `candy` param does not enable candidate debug (regex must not false-match)", async () => {
  const g = boot("?candy=1");
  assert(g.q("CAND_DEBUG") === false, "CAND_DEBUG must be false for a non-`cand` param");
  assert(g.q("CAND_BAR") === null, "no chip bar may be built for a non-`cand` param");
});

// ================================================================
// 2. ?cand=bg:minimax -> debug on, override map, chip bar, candidate active
// ================================================================
await check("?cand=bg:minimax -> override parsed, chip bar built, candidate active", async () => {
  const g = boot("?cand=bg:minimax");
  assert(g.q("CAND_DEBUG") === true, "CAND_DEBUG must be true with ?cand");
  assert(g.q("CAND_ACTIVE.bg") === "minimax", `override map must hold bg->minimax, got ${JSON.stringify(g.q("CAND_ACTIVE"))}`);
  assert(g.q("CAND_BAR") !== null, "chip bar should be built with ?cand");
  assert(g.body.children.length === 1 && g.body.children[0].id === "cand-bar", "bar must be the sole body child, id cand-bar");
  assert(chip(g, "minimax") !== null, "the chip bar must expose a 'minimax' chip for bg");
  await flush();
  assert(g.q("CAND_BITMAPS.classic.bg.minimax") !== null, "the candidate bitmap must have decoded");
  assert(g.tag("bg") === "MINIMAX_classic_bg", `active bg must be the minimax candidate, got ${g.tag("bg")}`);
});

// ================================================================
// 3. Chip click toggles the override OFF -> canonical restored
// ================================================================
await check("clicking the active chip toggles the override off -> canonical bg restored", async () => {
  const g = boot("?cand=bg:minimax");
  await flush();
  assert(g.tag("bg") === "MINIMAX_classic_bg", "precondition: candidate active");
  const c = chip(g, "minimax");
  assert(c, "chip must exist to click");
  c.click();
  assert(g.q("CAND_ACTIVE.bg") === undefined, "clicking the active chip must clear the override");
  await flush();
  assert(g.tag("bg") === "CANON_classic_bg", `after toggle-off the canonical bg must be active, got ${g.tag("bg")}`);
});

// ================================================================
// 4. Chip click on an inactive (or previously cleared) chip turns it ON
// ================================================================
await check("clicking a non-active chip turns the candidate ON", async () => {
  const g = boot("?cand=bg:minimax");
  await flush();
  const c = chip(g, "minimax");
  c.click(); // toggle off
  await flush();
  assert(g.tag("bg") === "CANON_classic_bg", "toggled off");
  const c2 = chip(g, "minimax"); // re-rendered chip (now inactive)
  c2.click(); // toggle on
  assert(g.q("CAND_ACTIVE.bg") === "minimax", "clicking a non-active chip must set the override");
  await flush();
  assert(g.tag("bg") === "MINIMAX_classic_bg", "candidate must be active after toggle-on");
});

// ================================================================
// 5. Overrides are resolved per active set (isolation)
// ================================================================
await check("override for a slot with no candidate in another set falls back to canonical", async () => {
  const g = boot("?cand=bg:minimax");
  await flush();
  assert(g.tag("bg") === "MINIMAX_classic_bg", "precondition: classic bg on candidate");
  g.q("selectTheme('neon')"); // switch active set (neon has no minimax candidate for bg)
  await flush();
  assert(g.tag("bg") === "CANON_neon_bg", `neon bg must be canonical (no candidate there), got ${g.tag("bg")}`);
  // Switching back re-applies the (global) override to classic.
  g.q("selectTheme('classic')");
  await flush();
  assert(g.tag("bg") === "MINIMAX_classic_bg", `classic bg must be the candidate again after switching back, got ${g.tag("bg")}`);
});

// ================================================================
// 6. Multiple comma-separated overrides all parse
// ================================================================
await check("comma-separated ?cand entries all parse into the override map", async () => {
  const g = boot("?cand=bg:minimax,paddle:zimage");
  assert(g.q("CAND_ACTIVE.bg") === "minimax", "bg override parsed");
  assert(g.q("CAND_ACTIVE.paddle") === "zimage", "paddle override parsed");
});

// ================================================================
// 7. Faithfulness: the shipped payload carries exactly the candidate
//    rows the manifest declares (0 today; grows in lockstep when a
//    real candidate is added). Guards against a stale/re-embedded
//    payload diverging from the declared candidate set.
// ================================================================
await check("shipped payload's candidate rows match the manifest's declared candidates", () => {
  const rowsMatch = html.match(/window\.__BRICKS_ASSETS__\s*=\s*(\[[\s\S]*?\]);\s*\/\//);
  assert(rowsMatch, "could not locate the embedded payload");
  const rows = JSON.parse(rowsMatch[1]);
  const candRows = rows.filter((r) => r.cand !== undefined).length;
  const manifest = JSON.parse(readFileSync(path.join(root, "assets", "bricks", "manifest.json"), "utf8"));
  const declared = manifest.entries.reduce((n, e) => n + ((e.candidates || []).length), 0);
  assert(candRows === declared,
    `shipped payload must carry exactly the manifest's declared candidate rows: payload ${candRows} vs manifest ${declared}`);
});

// ---------- summary ----------
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
