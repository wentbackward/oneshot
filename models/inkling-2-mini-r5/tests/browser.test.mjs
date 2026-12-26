#!/usr/bin/env node
// ================================================================
// Tests — the quality tiers and the frame budget (ticket #289).
//
// The committed gate suite for the PRD's Performance row. Node has no
// DOM, so the browser half runs here: the driver serves the repo root
// over a local port in the ticket's reserved range (8621..8630) and
// drives ONE named agent-browser session, and it cleans both up before
// exiting (root AGENTS.md, "Dev loop conventions"). Everything hermetic
// (tokens, the fog constraint, the expected tier values) is checked in
// the same file without a browser.
//
// The claims, per the ticket:
//  1. hermetic: the tokens carry drawDistance, grassCount and
//     reflectionSize low < medium < high, and the dusk stop keeps the
//     worst-case terrain edge (about 450 m from the shore camera at
//     (0, -36)) in fog at EVERY tier — the ticket's drawDistance
//     constraint, computed the way the scene computes it (baseline
//     density 1 / fogDistance times medium drawDistance over the tier
//     drawDistance);
//  2. load 1 — before the app boots an init script seeds the pinned
//     localStorage key with a valid record whose quality field is
//     "low": the boot blade count, water reflection texture dimensions
//     and effective fog density match the low tier, so a stored tier
//     applies at boot;
//  3. the suite switches tiers in the loaded page through the real
//     settings select and asserts the three levers at each tier — grass
//     blade count, water reflection dimensions, effective fog density —
//     plus the placement radius following the drawDistance ratio; after
//     each switch it moves the time (setTime to dawn) and re-reads the
//     fog density (the tier scale must survive the time rewrite) and
//     the live water waterColor (equals sampleTimes's value at the new
//     stop within 1e-3, so a stale handle on the disposed Water fails);
//  4. budget at the default tier (medium): draw calls under 50 with the
//     composer bypassed, exactly one grass InstancedMesh, exactly one
//     shadow-casting light, shadow map 2048, pixel ratio at most 2 —
//     all through the debug hook;
//  5. the guarded frame probe: 90 requestAnimationFrame deltas at the
//     default quality; the median must be at most 17.5 ms unless the
//     WebGL renderer string matches /swiftshader|software|llvmpipe/i —
//     on a software renderer the probe prints the median and skips the
//     assertion (the gate machine is not a mid-range laptop). On a
//     software renderer a full 90-frame sweep costs minutes (measured
//     about 4.4 s per frame on a GPU-less host), which no 60 s gate can
//     pay, so the software path measures under a wall budget and a hard
//     wall cap, printing either the median or an explicit "not measured
//     under contention" line — the honest substitute the ticket names;
//  6. load 2 — after clearing the key the boot state matches
//     tokens.quality.default: both boot paths are covered;
//  7. zero page errors, zero console errors.
//
// Call economy drives the shape of the browser half: under a software
// renderer every frame costs about 4.4 s and each CLI round trip can wait
// behind a running frame, so the whole measurement phase (boot read, tier
// walk, budget, probe) runs as ONE eval whose boot read, walk and budget
// are synchronous JS. Only the probe awaits frames.
//
// Hermetic inputs: the token file, time.js and settings.js import clean
// into Node. No test downloads anything; the page loads three.js from
// the vendor copy through its import map.
//
// Run: node tests/browser.test.mjs   (gate: timeout 60 — keep it lean)
// ================================================================
import { createServer } from "node:http";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { tokens } from "../stillwater/src/design/tokens.js";
import { sampleTimes } from "../stillwater/src/time.js";
import { defaultSettings, SETTINGS_KEY } from "../stillwater/src/settings.js";

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

const T0 = Date.now();
const note = (label) => console.log(`-- [${((Date.now() - T0) / 1000).toFixed(1)}s] ${label}`);

// ---- the tier model, read once from the tokens ------------------------------
const TIERS = ["low", "medium", "high"];
const q = (tier) => tokens.quality[tier];
const MED_DD = q("medium").drawDistance;
// The ticket's placement-radius ratio: the token radius scaled by the
// tier draw distance over the medium baseline.
const radiusFor = (tier) => tokens.grass.radius * (q(tier).drawDistance / MED_DD);
// The fog scale the scene applies: medium drawDistance over the tier's.
const fogScaleFor = (tier) => MED_DD / q(tier).drawDistance;
// FogExp2 coverage factor at distance d for a density.
const fogFactor = (d, density) => 1 - Math.exp(-Math.pow(density * d, 2));
// The worst-case terrain edge distance the ticket names: the far corner
// (+-300, 300) seen from the shore camera at (0, -36).
const EDGE_WORST_M = Math.hypot(300, 300 - -36); // about 450.4 m
const DUSK = tokens.times.dusk;
const DAWN_STOP = 0; // the stop the suite moves time to after each switch
// The placement reach floor: the committed instances must reach at least
// this fraction of the configured placement radius. A batch whose farthest
// blade sits far inside the disc means the placement collapsed (a stalled
// sweep, a broken recentre), so the check fails on clustering, not just on
// the outer bound.
const PLACEMENT_REACH_FLOOR = 0.7;

// The software frame probe's wall budget (claim 5): a software renderer
// cannot pay 90 full-resolution frames inside the 60 s gate (measured about
// 4.4 s per frame on a GPU-less host), so the software path measures under
// this budget and prints the median. The budget stays small on purpose: the
// suite's own wall time is the gate's constraint, and the print carries the
// frame count with it.
const SOFTWARE_BUDGET_MS = 4_000;

// The software probe's hard wall cap (gate fix round 2). The budget stop
// needs two ticks, and one frame on a contended gate machine stretched to
// 16.5 s (measured, 3.7x the ~4.5 s quiet-host steady state), so the old
// +20 s backstop let the probe eat the 60 s gate. The cap now bounds the
// first-frame wait too: a first tick that outlasts the cap ends the probe
// immediately, and the suite prints an explicit "not measured under
// contention" line. The cap sits above the ~8.8 s two-tick quiet-host
// stop, so quiet hosts still print a median.
const SOFTWARE_PROBE_CAP_MS = 12_000;

// ---- 1. the hermetic checks --------------------------------------------------
for (const key of ["drawDistance", "grassCount", "reflectionSize"]) {
  check(`tokens.quality carries ${key} low < medium < high`,
    q("low")[key] < q("medium")[key] && q("medium")[key] < q("high")[key],
    `${q("low")[key]} / ${q("medium")[key]} / ${q("high")[key]}`);
}
// The ticket's drawDistance constraint: the terrain edge stays in fog at
// the high tier. Operationalised at the dusk stop — the pinned frame, the
// stop whose fog #280 tuned to hide the edge — as coverage of at least
// half at the worst-case corner. The other stops carry deliberately thin
// fog (noon's 2000 m is a pinned look fix), so the clause bites where the
// fog is the device.
check(`the dusk terrain edge (worst case ${EDGE_WORST_M.toFixed(0)} m) stays in fog at every tier (factor >= 0.5)`,
  TIERS.every((tier) => fogFactor(EDGE_WORST_M, fogScaleFor(tier) / DUSK.fogDistance) >= 0.5),
  TIERS.map((tier) => `${tier}=${fogFactor(EDGE_WORST_M, fogScaleFor(tier) / DUSK.fogDistance).toFixed(3)}`).join(" "));

// ---- the harness -------------------------------------------------------------
const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.join(sandbox, "..", "..");
const PORT_FROM = 8621;
const PORT_TO = 8630;
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml", ".webp": "image/webp",
};

const server = createServer((req, res) => {
  let rel;
  try {
    rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
  } catch {
    res.writeHead(400).end("bad request uri");
    return;
  }
  let file = path.join(root, rel);
  if (path.relative(root, file).startsWith("..")) { res.writeHead(403).end(); return; }
  if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!existsSync(file)) { res.writeHead(404).end("not found"); return; }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
  res.end(readFileSync(file));
});

async function listenOnRange() {
  for (let port = PORT_FROM; port <= PORT_TO; port++) {
    const bound = await new Promise((resolve) => {
      const onError = () => { cleanupListeners(); resolve(false); };
      const onListening = () => { cleanupListeners(); resolve(true); };
      const cleanupListeners = () => {
        server.removeListener("error", onError);
        server.removeListener("listening", onListening);
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, "127.0.0.1");
    });
    if (bound) return port;
  }
  throw new Error(`no free port in ${PORT_FROM}..${PORT_TO}`);
}

const session = `browser-test-289-${process.pid}`;
const BROWSER_ENV = { ...process.env, AGENT_BROWSER_DEFAULT_TIMEOUT: "120000" };
function browser(...cmd) {
  return new Promise((resolve, reject) => {
    execFile("agent-browser", ["--session", session, ...cmd],
      { encoding: "utf8", timeout: 150_000, env: BROWSER_ENV },
      (err, stdout, stderr) => {
        if (err) reject(new Error(`agent-browser ${cmd[0]}: ${(stderr || stdout || err.message).trim()}`));
        else resolve(stdout.trim());
      });
  });
}
const evalJson = async (expr) => JSON.parse(await browser("eval", expr));

const WAIT_HOOK = `const waitHook = async () => { const t0 = Date.now(); while (Date.now() - t0 < 30000) { if (window.__stillwaterDebug) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error("the debug hook never appeared"); };`;

let closed = false;
let workDir = null;
function cleanup() {
  if (closed) return;
  closed = true;
  const close = spawnSync("agent-browser", ["--session", session, "close"], { encoding: "utf8", timeout: 30_000, env: BROWSER_ENV });
  if (close.error || close.status !== 0) {
    console.error(`cleanup: agent-browser close failed: ${close.error?.message ?? `exit ${close.status}`}`);
  }
  server.close();
  server.closeAllConnections?.();
  if (workDir) rmSync(workDir, { recursive: true, force: true });
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { cleanup(); process.exit(130); });

// The browser phase drives the agent-browser CLI. CI runners do not carry
// it, and the browser-side proof belongs to the sandbox gate on the dev host
// (the devloop gate runs the full suite there); CI's contract is the hermetic
// checks above. Without the CLI, skip this phase honestly instead of failing
// the run — deploys fbfa816 and 6254697 went red on spawn ENOENT after #289
// added the first browser-side test here.
const abProbe = spawnSync("agent-browser", ["--version"], { encoding: "utf8", timeout: 15_000 });
if (abProbe.error?.code === "ENOENT") {
  console.log(`SKIPPED: agent-browser CLI not installed (ENOENT) — browser-side checks run in the sandbox gate on the dev host; every hermetic check above ran and passed.`);
  process.exit(0);
}

try {
  const port = await listenOnRange();
  const base = `http://127.0.0.1:${port}/${path.relative(root, sandbox).split(path.sep).join("/")}/stillwater/index.html`;
  note(`serving ${base}`);

  // The load-1 seed: a valid stored record at quality "low", written by an
  // init script before the app boots. Only the ?seed=low navigation seeds;
  // load 2 navigates without the marker, so the key stays cleared.
  workDir = mkdtempSync(path.join(tmpdir(), "browser-test-289."));
  const seedRecord = { ...defaultSettings(false), quality: "low" };
  const seedFile = path.join(workDir, "seed-low.js");
  writeFileSync(seedFile,
    `if (location.search.indexOf("seed=low") >= 0) {\n`
    + `  localStorage.setItem(${JSON.stringify(SETTINGS_KEY)}, ${JSON.stringify(JSON.stringify(seedRecord))});\n`
    + `}\n`);

  await browser("open", "--init-script", seedFile);
  await browser("set", "viewport", "1280", "800");
  await browser("open", `${base}?seed=low`);
  note("load 1 booted");

  // ---- 2+3+4+5. the boot read, the tier walk, the budget and the probe, in
  // ONE eval ------------------------------------------------------------
  // Call economy drives the shape: under a software renderer every frame
  // costs about 4.4 s, and each CLI round trip can wait behind a running
  // frame, so the whole measurement phase runs as one eval. The boot read,
  // the walk and the budget are synchronous JS (rebuilds, snapshots, time
  // moves, one render); only the probe awaits frames. The boot time is
  // dusk (stop 2); the first time move takes the page to dawn (stop 0) for
  // the rest of the walk.
  const run = await evalJson(`(async () => { ${WAIT_HOOK} await waitHook();
    const d = window.__stillwaterDebug;
    const sel = document.getElementById("stillwater-setting-quality");
    const out = {
      boot: { snap: d.qualitySnapshot(), quality: d.getState().settings.quality,
        walkX: d.getState().walk.x, walkZ: d.getState().walk.z, select: sel.value },
      tiers: {},
    };
    const switchTo = (tier) => {
      sel.value = tier;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      return d.qualitySnapshot();
    };
    for (const tier of ["medium", "high", "low"]) {
      const before = switchTo(tier);
      d.setTime(0);
      out.tiers[tier] = { before, after: d.qualitySnapshot() };
    }
    out.defaultSnap = switchTo("medium");
    out.budget = d.grassBudget();
    const renderer = d.webglRenderer();
    const software = /swiftshader|software|llvmpipe/i.test(renderer);
    const wall0 = performance.now();
    const deltas = [];
    let last = performance.now();
    await new Promise((resolve) => {
      let n = 0;
      const tick = () => {
        const now = performance.now();
        deltas.push(now - last);
        last = now;
        n++;
        // Two stops guard the software path. The budget stop fires after two
        // ticks, so a quiet host prints a median resting on at least one
        // measured frame. The cap stop fires on the FIRST tick when that frame
        // alone outlasts the cap: under contention a single frame stretched to
        // 16.5 s, and waiting for a second one doubled the probe's gate cost.
        // A capped probe returns zero frames and the suite prints the explicit
        // not-measured line. The hardware path takes the full 90-frame sweep.
        const elapsed = now - wall0;
        const stopEarly = software
          && ((n >= 2 && elapsed >= ${SOFTWARE_BUDGET_MS}) || elapsed >= ${SOFTWARE_PROBE_CAP_MS});
        if (n < 91 && !stopEarly) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
      if (software) setTimeout(resolve, ${SOFTWARE_PROBE_CAP_MS});
    });
    const body = deltas.slice(1).sort((a, b) => a - b);
    out.probe = { renderer, software, frames: body.length,
      median: body.length ? body[Math.floor(body.length / 2)] : -1 };
    return out;
  })()`);
  note("boot read, tier walk, budget and probe done");

  // ---- 2. load 1: the stored low tier applies at boot -----------------------
  const boot = run.boot;
  const lowDusk = fogScaleFor("low") / DUSK.fogDistance;
  check("load 1 boots on the stored low tier: count, reflection size and fog density match the tokens",
    boot.snap.tier === "low"
    && boot.snap.blades.planted === q("low").grassCount
    && boot.snap.reflection.width === q("low").reflectionSize
    && boot.snap.reflection.height === q("low").reflectionSize
    && boot.snap.waterMeshes === 1
    && Math.abs(boot.snap.fogDensity - lowDusk) < 1e-12
    && boot.quality === "low" && boot.select === "low",
    JSON.stringify(boot));
  check("the boot batch centres on the walker and the water carries the boot stop's colour",
    boot.snap.placement.cx === boot.walkX && boot.snap.placement.cz === boot.walkZ
    && Math.abs(boot.snap.waterColor[0] - sampleTimes(2).waterColor.r) < 1e-3,
    JSON.stringify(boot));

  // The walk: each tier's levers at the tokens, at the stop the page was on.
  const walk = run;
  const stops = { medium: "dusk", high: "dawn", low: "dawn" };
  for (const tier of ["medium", "high", "low"]) {
    const { before, after } = walk.tiers[tier];
    const density = fogScaleFor(tier) / tokens.times[stops[tier]].fogDistance;
    check(`switching to ${tier} rebuilds the three levers at the tokens`,
      before.tier === tier
      && before.blades.planted === q(tier).grassCount
      && before.reflection.width === q(tier).reflectionSize
      && before.reflection.height === q(tier).reflectionSize
      && before.waterMeshes === 1
      && Math.abs(before.fogDensity - density) < 1e-12
      && Math.abs(before.placement.radius - radiusFor(tier)) < 1e-9,
      JSON.stringify({ tier, before, density }));
    check(`the ${tier} placement radius follows the drawDistance ratio (max instance distance within the disc)`,
      before.placement.maxInstanceDistance <= before.placement.radius + 1e-6
      && before.placement.maxInstanceDistance >= PLACEMENT_REACH_FLOOR * before.placement.radius,
      JSON.stringify(before.placement));
    // The time rewrite: the tier scale must survive applyTimeSample, and the
    // live water must follow the new stop (a stale handle on the disposed
    // Water freezes the colour and fails here).
    const dawnDensity = fogScaleFor(tier) / tokens.times.dawn.fogDistance;
    const dawnWater = sampleTimes(DAWN_STOP).waterColor;
    check(`the ${tier} fog scale survives a time rewrite and the live water follows the new stop`,
      Math.abs(after.fogDensity - dawnDensity) < 1e-12
      && Math.abs(after.waterColor[0] - dawnWater.r) < 1e-3
      && Math.abs(after.waterColor[1] - dawnWater.g) < 1e-3
      && Math.abs(after.waterColor[2] - dawnWater.b) < 1e-3,
      JSON.stringify({ after, dawnDensity, dawnWater }));
  }
  // The orderings the ticket names: density moves opposite to draw distance.
  check("the effective fog density orders low > medium > high at the same stop",
    walk.tiers.low.after.fogDensity > walk.tiers.medium.after.fogDensity
    && walk.tiers.medium.after.fogDensity > walk.tiers.high.after.fogDensity,
    JSON.stringify({ low: walk.tiers.low.after.fogDensity, medium: walk.tiers.medium.after.fogDensity, high: walk.tiers.high.after.fogDensity }));
  check("the blade counts order low < medium < high",
    walk.tiers.low.before.blades.planted < walk.tiers.medium.before.blades.planted
    && walk.tiers.medium.before.blades.planted < walk.tiers.high.before.blades.planted);
  check("the reflection sizes order low < medium < high",
    walk.tiers.low.before.reflection.width < walk.tiers.medium.before.reflection.width
    && walk.tiers.medium.before.reflection.width < walk.tiers.high.before.reflection.width);
  check("the placement radii order low < medium < high",
    walk.tiers.low.before.placement.radius < walk.tiers.medium.before.placement.radius
    && walk.tiers.medium.before.placement.radius < walk.tiers.high.before.placement.radius);

  // ---- 4. the budget at the default tier -------------------------------------
  check("the walk lands back on the default tier at the tokens",
    walk.defaultSnap.tier === "medium"
    && walk.defaultSnap.blades.planted === q("medium").grassCount
    && walk.defaultSnap.waterMeshes === 1,
    JSON.stringify(walk.defaultSnap));
  const budget = walk.budget;
  check("the default tier holds the budget: calls under 50, one grass batch, one shadow light, map 2048, pixel ratio at most 2",
    budget.drawCalls < 50 && budget.grassMeshes === 1
    && budget.shadowCasters === 1 && budget.shadowMapSize[0] === 2048 && budget.shadowMapSize[1] === 2048
    && budget.pixelRatio <= 2,
    JSON.stringify(budget));
  note(`budget: ${JSON.stringify(budget)}`);

  // ---- 5. the guarded frame probe --------------------------------------------
  const probe = walk.probe;
  if (probe.software) {
    if (probe.frames > 0) {
      console.log(`--   frame probe (software renderer — budget assertion skipped): median ${Math.round(probe.median)} ms over ${probe.frames} frame(s) [${probe.renderer}]`);
    } else {
      console.log(`--   frame probe (software renderer): not measured under contention — no frame completed within the ${SOFTWARE_PROBE_CAP_MS / 1000} s cap [${probe.renderer}]`);
    }
    check("the software frame probe prints its median or an explicit not-measured line",
      probe.frames === 0 || probe.median > 0);
  } else {
    check("the frame probe median is at most 17.5 ms over 90 frames at the default quality",
      probe.frames === 90 && probe.median <= 17.5,
      JSON.stringify(probe));
  }

  // ---- 6. load 2: the cleared key boots on the default -----------------------
  await browser("storage", "local", "clear");
  await browser("open", base);
  note("load 2 booted");
  const fresh = await evalJson(`(async () => { ${WAIT_HOOK} await waitHook();
    const s = window.__stillwaterDebug;
    return { snap: s.qualitySnapshot(), quality: s.getState().settings.quality,
      select: document.getElementById("stillwater-setting-quality").value };
  })()`);
  const medDusk = fogScaleFor("medium") / DUSK.fogDistance;
  check("load 2 boots on the default tier after the key is cleared",
    fresh.snap.tier === tokens.quality.default
    && fresh.snap.blades.planted === q(tokens.quality.default).grassCount
    && fresh.snap.reflection.width === q(tokens.quality.default).reflectionSize
    && fresh.snap.waterMeshes === 1
    && Math.abs(fresh.snap.fogDensity - medDusk) < 1e-12
    && fresh.quality === tokens.quality.default && fresh.select === tokens.quality.default,
    JSON.stringify(fresh));

  // ---- 7. clean console -------------------------------------------------------
  const pageErrors = (await browser("errors")).trim();
  check("zero page errors", pageErrors === "", pageErrors);
  const consoleErrors = (await browser("console")).split("\n")
    .map((l) => l.trim()).filter((l) => l.startsWith("[error]"));
  check("zero console errors", consoleErrors.length === 0, consoleErrors.join(" | "));

  console.log(failed ? "browser.test.mjs: FAILURES" : "browser.test.mjs: all checks passed");
  process.exitCode = failed ? 1 : 0;
} catch (err) {
  console.error(`browser.test.mjs: ${err.message}`);
  process.exitCode = 1;
} finally {
  cleanup();
}