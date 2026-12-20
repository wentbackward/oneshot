#!/usr/bin/env node
// ================================================================
// Motion test — the shipped stillwater.html (ticket #267)
//
// Boots the shipped page (stub DOM, no network, no timers, fixed dt
// 16 ms) and drives the motion system from the user's side: the five
// motion hooks on window.__stillwater (tick(dtMs), setTime(t),
// getAppliedPalette(), getPhases() and reducedMotion) on top of the
// shell's committed setTime/menuOpen/time/photoMode/walkPaused/look.
//
// Proven: the sway and ripple phases advance by exactly
// tokens.windSpeed * (16 / 1000) per tick (against the token import,
// never a literal), both stay still under reduced motion (saved true,
// or the matchMedia preference with no saved setting), the time-of-day
// lerp converges to the target palette exactly at tick 25 and never
// later (reduced motion applies the palette on the same frame), the
// phases come straight from the grass and water modules, the literal
// prefers-reduced-motion rides in the shipped page, and the
// comment-stripped source scan holds over the shipped files.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/motion.test.mjs
// ================================================================
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bootPage } from "./boot.mjs";
import { tokens } from "../assets/tokens.js";
import { paletteForTime } from "../assets/sky.js";
import { getSwayPhase } from "../assets/grass.js";
import { getRipplePhase } from "../assets/water.js";
import { STORAGE_KEY } from "../assets/settings.js";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try { await fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

const DT_MS = 16;

// ---- boot helpers ----------------------------------------------

function storageWith(reducedMotion) {
  return new Map([[STORAGE_KEY, JSON.stringify({ reducedMotion })]]);
}

async function boot(options = {}) {
  const result = await bootPage({ motionAnswer: false, storage: null, ...options });
  if (result.bootError) throw new Error(`boot error: ${result.bootError.message}`);
  if (!result.window.__stillwater) throw new Error("window.__stillwater is missing");
  return result;
}

// The bars the capture records — quoted verbatim from the ticket.
const BARS = [
  "lake in the middle of the frame",
  "hazy hills",
  "low warm gold sun",
  "grass standing near the feet",
  "no swaying grass",
  "no flicker",
];

const REQUIRED_IN_DECISIONS = [
  // the design-direction line the duration-literal pattern is grounded in
  "The token file holds every colour, type size, spacing step, duration, sound level, motion speed, scene extent, camera feel, wave size, fog distances and sun path. No loose value is written anywhere else.",
  // the lerp-duration choice (the token durations.slow, 400 ms)
  "durations.slow",
  "400 ms",
  // the two plan-chosen patterns and the flags that they are plan choices
  "@keyframes",
  "blink",
  "flash",
  "plan choice",
  // the visual capture: the command, the path, the label, the wait, the framing
  "capture-dusk.mjs",
  "stillwater-dusk-still.png",
  "accepted visual judgment",
  "waited 1000 ms",
  "walker's-eye first-person framing",
];

const PALETTE_KEYS = ["sky", "fog", "water", "terrain", "grass", "sun", "light"];

// Strip line and block comments — JS rules inside HTML <script>,
// HTML comment rules outside, JS rules in .js/.css. Pure
// comment lines are dropped; partial comments are removed from the
// code they ride with.
function stripComments(source, rel) {
  const ext = path.extname(rel).toLowerCase();
  const isHtml = ext === ".html" || ext === ".htm";
  const tagRe = /(<script\b[^>]*>|<\/script\s*>)/i;
  let inScript = false;
  let inBlock = false;
  const kept = [];
  for (const line of source.split("\n")) {
    const parts = isHtml ? line.split(tagRe).filter((p) => p.length > 0) : [line];
    for (const part of parts) {
      if (tagRe.test(part)) {
        inScript = /^<script/i.test(part);
        continue;
      }
      const jsRegion = !isHtml || inScript;
      const blockStart = jsRegion ? "/*" : "<!--";
      const blockEnd = jsRegion ? "*/" : "-->";
      let frag = part;
      if (inBlock) {
        const endIdx = frag.indexOf(blockEnd);
        if (endIdx === -1) { frag = ""; } else { inBlock = false; frag = frag.slice(endIdx + blockEnd.length); }
      }
      if (!frag) continue;
      const blockIdx = frag.indexOf(blockStart);
      if (blockIdx !== -1) {
        const endIdx = frag.indexOf(blockEnd, blockIdx + blockStart.length);
        if (endIdx === -1) { inBlock = true; frag = frag.slice(0, blockIdx); }
        else frag = frag.slice(0, blockIdx) + frag.slice(endIdx + blockEnd.length);
      }
      if (jsRegion) {
        const slashIdx = frag.indexOf("//");
        if (slashIdx !== -1) frag = frag.slice(0, slashIdx);
      }
      if (frag.trim()) kept.push(frag);
    }
  }
  return kept.join("\n");
}

function scannedFiles() {
  const out = ["stillwater.html"];
  const assetsDir = path.join(sandbox, "assets");
  if (existsSync(assetsDir)) {
    for (const file of readdirSync(assetsDir).sort()) {
      const rel = path.join("assets", file);
      if (rel === path.join("assets", "tokens.js")) continue;
      const abs = path.join(sandbox, rel);
      if (!statSync(abs).isFile()) continue;
      if (!/\.(js|css)$/.test(file)) continue;
      out.push(rel);
    }
  }
  return out;
}

// 1) the exposure carries the five motion hooks on the shell's shape.
await check("window.__stillwater carries the five motion hooks and the shell's committed ones", async () => {
  const { window } = await boot();
  const stillwater = window.__stillwater;
  for (const key of ["setTime", "tick", "getAppliedPalette", "getPhases"]) {
    assert(typeof stillwater[key] === "function", `window.__stillwater.${key} is missing or not a function`);
  }
  assert(typeof stillwater.reducedMotion === "boolean", "window.__stillwater.reducedMotion is not a boolean");
  // the shell's committed shape is reused — not overridden
  assert(typeof stillwater.menuOpen === "boolean", "window.__stillwater.menuOpen is missing");
  assert(typeof stillwater.time === "number", "window.__stillwater.time is missing");
  assert(typeof stillwater.photoMode === "boolean", "window.__stillwater.photoMode is missing");
  assert(typeof stillwater.walkPaused === "boolean", "window.__stillwater.walkPaused is missing");
  assert(typeof stillwater.look === "function", "window.__stillwater.look is missing");
});

// 2) reducedMotion is the saved setting, else the matchMedia preference.
await check("the saved reduced-motion setting is exposed on the exposure", async () => {
  for (const [saved, expected] of [[true, true], [false, false]]) {
    const { window } = await boot({ storage: storageWith(saved) });
    assert(window.__stillwater.reducedMotion === expected,
      `saved reducedMotion ${saved} reads as ${window.__stillwater.reducedMotion}`);
  }
});

await check("with no saved setting, the matchMedia preference fills the gap", async () => {
  for (const [match, expected] of [[true, true], [false, false]]) {
    const { window } = await boot({ motionAnswer: match, storage: null });
    assert(window.__stillwater.reducedMotion === expected,
      `matchMedia matches=${match} with no stored setting reads as ${window.__stillwater.reducedMotion}`);
  }
});

// 3) the sway and ripple phases advance by exactly the token-derived delta.
await check("a single tick(16) advances the sway and the ripple by the token-derived delta", async () => {
  const { window } = await boot({ motionAnswer: false, storage: storageWith(false) });
  const delta = tokens.windSpeed * (16 / 1000);
  const before = window.__stillwater.getPhases();
  window.__stillwater.tick(16);
  const after = window.__stillwater.getPhases();
  assert(after.sway - before.sway === delta, `sway advanced by ${after.sway - before.sway} (expected ${delta})`);
  assert(after.ripple - before.ripple === delta, `ripple advanced by ${after.ripple - before.ripple} (expected ${delta})`);
});

await check("getPhases() reads straight from the grass and water modules", async () => {
  const { window } = await boot({ motionAnswer: false, storage: storageWith(false) });
  const phases = window.__stillwater.getPhases();
  assert(phases.sway === getSwayPhase(), `sway ${phases.sway} is not the module's accumulator ${getSwayPhase()}`);
  assert(phases.ripple === getRipplePhase(), `ripple ${phases.ripple} is not the module's accumulator ${getRipplePhase()}`);
});

// 4) reduced motion freezes both phases across 12 ticks.
await check("with reduced motion saved true, neither phase advances across 12 ticks", async () => {
  const { window } = await boot({ storage: storageWith(true) });
  assert(window.__stillwater.reducedMotion === true, "boot did not seed reduced motion");
  const before = window.__stillwater.getPhases();
  for (let i = 0; i < 12; i += 1) window.__stillwater.tick(16);
  const after = window.__stillwater.getPhases();
  assert(after.sway - before.sway === 0, `sway advanced ${after.sway - before.sway} under reduced motion`);
  assert(after.ripple - before.ripple === 0, `ripple advanced ${after.ripple - before.ripple} under reduced motion`);
});

await check("with reduced motion saved false, both phases advance", async () => {
  const { window } = await boot({ storage: storageWith(false) });
  const before = window.__stillwater.getPhases();
  window.__stillwater.tick(16);
  const after = window.__stillwater.getPhases();
  assert(after.sway - before.sway > 0 && after.ripple - before.ripple > 0,
    `the phases did not advance under motion (sway ${after.sway - before.sway}, ripple ${after.ripple - before.ripple})`);
});

await check("with matchMedia stubbed to matches:true and no saved setting, neither phase advances", async () => {
  const { window } = await boot({ motionAnswer: true, storage: null });
  assert(window.__stillwater.reducedMotion === true, "boot did not pick up the matchMedia preference");
  const before = window.__stillwater.getPhases();
  for (let i = 0; i < 12; i += 1) window.__stillwater.tick(16);
  const after = window.__stillwater.getPhases();
  assert(after.sway - before.sway === 0 && after.ripple - before.ripple === 0,
    `the phases advance under matchMedia reduced motion (sway ${after.sway - before.sway}, ripple ${after.ripple - before.ripple})`);
});

// 5) the lerp converges to the target palette at tick 25 and never later.
await check("with motion on, getAppliedPalette() converges to the target palette at tick 25", async () => {
  const { window } = await boot({ motionAnswer: false, storage: storageWith(false) });
  const target = paletteForTime(0);   // dawn
  window.__stillwater.setTime(0);
  const from = window.__stillwater.getAppliedPalette();
  assert(from && typeof from === "object", "getAppliedPalette() returned nothing");
  assert(from.sun !== target.sun && from.sky !== target.sky, "the palette is the target before any tick — no lerp in flight");
  for (let i = 0; i < 24; i += 1) window.__stillwater.tick(16);
  const at24 = window.__stillwater.getAppliedPalette();
  assert(at24.sun !== target.sun && at24.sky !== target.sky,
    `the palette snapped to the target before tick 25 (tick 24: ${JSON.stringify(at24)})`);
  window.__stillwater.tick(16);
  const at25 = window.__stillwater.getAppliedPalette();
  for (const key of PALETTE_KEYS) {
    assert(at25[key] === target[key], `tick 25 ${key} is ${at25[key]} (expected ${target[key]})`);
  }
  for (let i = 0; i < 4; i += 1) window.__stillwater.tick(16);
  const atLate = window.__stillwater.getAppliedPalette();
  for (const key of PALETTE_KEYS) {
    assert(atLate[key] === target[key], `a later tick moved ${key} to ${atLate[key]} (expected ${target[key]})`);
  }
});

await check("the lerp is linear: by tick 13 the palette is closer to the target than the start", async () => {
  const { window } = await boot({ motionAnswer: false, storage: storageWith(false) });
  const target = paletteForTime(0);
  const start = paletteForTime(2 / 3);
  window.__stillwater.setTime(0);
  for (let i = 0; i < 13; i += 1) window.__stillwater.tick(16);
  const mid = window.__stillwater.getAppliedPalette();
  const distanceTo = (a, b) => {
    const ai = parseInt(a.slice(1), 16), bi = parseInt(b.slice(1), 16);
    const dr = (ai >> 16) - (bi >> 16), dg = (ai >> 8) - (bi >> 8), db = (ai & 255) - (bi & 255);
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };
  assert(distanceTo(mid.sun, target.sun) < distanceTo(mid.sun, start.sun),
    `at k=0.52 the sun (${mid.sun}) is not closer to the target (${target.sun}) than the start (${start.sun})`);
});

await check("with reduced motion on, setTime applies the palette on the same frame", async () => {
  const { window } = await boot({ storage: storageWith(true) });
  const target = paletteForTime(1);   // night
  window.__stillwater.setTime(1);
  const palette = window.__stillwater.getAppliedPalette();
  for (const key of PALETTE_KEYS) {
    assert(palette[key] === target[key], `reduced-motion ${key} is ${palette[key]} (expected ${target[key]})`);
  }
  const swayBefore = window.__stillwater.getPhases().sway;
  window.__stillwater.tick(16);
  assert(window.__stillwater.getAppliedPalette().sky === palette.sky,
    "the palette moved after reduced-motion setTime");
  assert(window.__stillwater.getPhases().sway - swayBefore === 0, "the sway moved under reduced motion");
});

await check("with reduced motion on, setTime re-renders the scene (the time slider is not a no-op)", async () => {
  const { window, app } = await boot({ storage: storageWith(true) });
  const framesBefore = app.renderer.info.render.frame;
  window.__stillwater.setTime(0.8);
  assert(app.renderer.info.render.frame > framesBefore,
    "the scene did not re-render after reduced-motion setTime — the canvas keeps the boot frame");
});

// 6) the exposure tick renders — and the lerp and the phases advance
// in the same call (lock-step).
await check("the exposure tick renders and the phases advance in lock-step with the lerp", async () => {
  const { window, app } = await boot({ motionAnswer: false, storage: storageWith(false) });
  window.__stillwater.setTime(1); // start a lerp from dusk to midday
  const frames = app.renderer.info.render.frame;
  const swayBefore = window.__stillwater.getPhases().sway;
  const paletteBefore = window.__stillwater.getAppliedPalette().sky;
  window.__stillwater.tick(16);
  assert(app.renderer.info.render.frame > frames, "tick(16) did not render a frame");
  assert(window.__stillwater.getPhases().sway > swayBefore, "tick(16) did not advance the sway");
  assert(window.__stillwater.getPhases().ripple > 0, "tick(16) did not advance the ripple");
  assert(window.__stillwater.getAppliedPalette().sky !== paletteBefore, "tick(16) did not advance the lerp");
});

// 7) the shipped files hold the reduced-motion literal and the source scans hold.
const DESIGN_DOC = readFileSync(path.join(sandbox, "docs", "design", "stillwater.md"), "utf8");
const DESIGN_LINE = DESIGN_DOC.split("\n").find((line) => line.includes("No loose value is written anywhere else"))?.trim();

await check("the shipped page holds the literal string prefers-reduced-motion", () => {
  const html = readFileSync(path.join(sandbox, "stillwater.html"), "utf8");
  assert(html.includes("prefers-reduced-motion"), "stillwater.html holds no prefers-reduced-motion literal");
});

await check("a comment-stripped source scan finds @keyframes, blink/flash and duration literals nowhere", () => {
  const files = scannedFiles();
  const patterns = [
    ["@keyframes", /@keyframes/gi],
    ["blink/flash", /\b(?:blink|flash)\b/gi],
    ["duration literal", /\b\d+(?:\.\d+)?\s*(?:ms|s)\b/gi],
  ];
  console.log(`       scan: ${files.length} file(s): ${files.join(", ")}`);
  for (const [name, re] of patterns) {
    let count = 0;
    for (const rel of files) {
      const abs = path.join(sandbox, rel);
      if (!existsSync(abs)) continue;
      const src = stripComments(readFileSync(abs, "utf8"), rel);
      count += [...src.matchAll(re)].length;
    }
    console.log(`       scan: ${name} — ${count} match(es)`);
    assert(count === 0, `the source scan found ${count} ${name} across the shipped files`);
  }
});

await check("the sway lives in assets/grass.js and the ripple in assets/water.js", () => {
  for (const [rel, pattern, label] of [
    [path.join("assets", "grass.js"), /\bsway\b/, "assets/grass.js"],
    [path.join("assets", "water.js"), /\bripple\b/, "assets/water.js"],
  ]) {
    const abs = path.join(sandbox, rel);
    assert(existsSync(abs), `${label} is missing`);
    const src = stripComments(readFileSync(abs, "utf8"), rel);
    assert(pattern.test(src), `${label} holds no ${pattern} after comment stripping`);
  }
});

// 8) the decision journal records the lerp choice, the patterns and the capture.
await check("docs/DECISIONS.md records the motion choices, the patterns and the capture", () => {
  const journal = readFileSync(path.join(sandbox, "docs", "DECISIONS.md"), "utf8");
  assert(DESIGN_LINE, "docs/design/stillwater.md holds no design-direction line");
  for (const line of REQUIRED_IN_DECISIONS) {
    assert(journal.includes(line), `docs/DECISIONS.md is missing: ${JSON.stringify(line)}`);
  }
  for (const bar of BARS) {
    assert(journal.includes(bar), `docs/DECISIONS.md is missing the bar: ${JSON.stringify(bar)}`);
  }
  assert(journal.includes(DESIGN_LINE), "docs/DECISIONS.md does not quote the design-direction line");
});

await check("the dusk shot exists, is non-empty and starts with the PNG magic", () => {
  const shot = path.join(sandbox, "docs", "design", "stillwater-dusk-still.png");
  assert(existsSync(shot), "the dusk shot is missing");
  const buf = readFileSync(shot);
  assert(buf.length > 100, `the dusk shot is empty (${buf.length} bytes)`);
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert(buf.subarray(0, 8).equals(pngMagic), "the dusk shot does not start with the PNG 8-byte magic");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
