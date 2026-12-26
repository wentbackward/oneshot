#!/usr/bin/env node
// ================================================================
// scripts/tier-proof.mjs — the VISIBLE tier proof (ticket #289,
// acceptance criterion 4; review fix round MUST 1).
//
// The gate suite (tests/browser.test.mjs) proves the tier levers
// NUMERICALLY. This driver proves the ticket's visible clause: with
// state.reducedMotion forced true (grass and water still, so the frames
// differ only by the tier), capture LOW, MEDIUM and HIGH at the SAME
// pose and the SAME time (the pinned boot pose at the dusk stop), and
// diff the LOW and MEDIUM captures over the scene's own foreground
// grass band — the rows window.__stillwaterDebug.grassBandRows()
// returns — with scripts/diff-frames.mjs. The diff must be non-zero:
// the low tier visibly lowers the picture. The HIGH capture gets the
// eye check the ticket names — no hard world-edge line at the terrain
// boundary — and the driver prints the HIGH-vs-MEDIUM band diff as the
// numeric companion the DECISIONS comparison line quotes.
//
// The driver also reads the per-tier budget (grassBudget(): draw calls,
// grass batches, shadow casters, pixel ratio) at every tier and asserts
// the budget holds at all three — the numbers the ticket's record clause
// asks for, printed here because the 60 s gate cannot afford an extra
// measurement render per tier.
//
// Method notes:
//  - The pose is the pinned boot pose (the page boots there; nothing
//    moves it: the walker steps only in the walking phase). The start
//    panel is dismissed with the capture.json eval pattern (hidden
//    attribute, bounded retry) — Walk is NOT clicked (beginWalk arms
//    pointer lock and the ~90 s arming path the capture plan avoids).
//  - The dusk rebake is the settle signal: setTime(2) marks the pending
//    rebake, the frame loop bakes the environment and advances
//    pmremRebakes; the driver polls that counter once per frame until it
//    moves, then takes two more frames, so every capture rests on a
//    settled, fully rendered frame. Each tier switch waits three frames
//    the same way (plus the budget's own measurement render).
//  - Under SwiftShader every frame costs about 4.5 s (the frame-budget
//    DECISIONS entry), so the whole run takes roughly 2–3 min. Run it
//    detached or under a timeout above 300 s — this is a ticket proof
//    run, not a stage prepare.
//
// Usage: tier-proof.mjs [outDir]   (default: <sandbox>/docs/design —
// the captures are committed proof artifacts)
//
// The driver serves the repo root on the ticket's reserved port range
// (8621..8630) and drives ONE named agent-browser session; it closes
// both before exiting (root AGENTS.md, "Dev loop conventions").
// Exit 0: PROOF PASS. Exit 1: a check failed or the run errored.
// ================================================================
import { createServer } from "node:http";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { tokens } from "../stillwater/src/design/tokens.js";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.join(sandbox, "..", "..");
const out = process.argv[2] ?? path.join(sandbox, "docs", "design");
mkdirSync(out, { recursive: true });

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

// The pinned facts: the dusk stop index (the boot time), the capture
// viewport (the desktop captures' size), the tiers in capture order,
// the diff's non-zero floor (the printed means carry two decimals; a
// mean that rounds to 0.00 cannot claim a visible change), and the
// per-tier budget bounds the default-tier check pins.
const DUSK_STOP = 2;
const VIEWPORT = ["1280", "800"];
const TIERS = ["low", "medium", "high"];
const VISIBLE_DIFF_FLOOR = 0.01;
const DRAW_CALLS_MAX = 50;

// ---- the harness (the suite's shape) -----------------------------------------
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
  for (let port = 8621; port <= 8630; port++) {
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
  throw new Error("no free port in 8621..8630");
}

const session = `tier-proof-${process.pid}`;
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

let closed = false;
function cleanup() {
  if (closed) return;
  closed = true;
  const close = spawnSync("agent-browser", ["--session", session, "close"], { encoding: "utf8", timeout: 30_000, env: BROWSER_ENV });
  if (close.error || close.status !== 0) {
    console.error(`cleanup: agent-browser close failed: ${close.error?.message ?? `exit ${close.status}`}`);
  }
  server.close();
  server.closeAllConnections?.();
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { cleanup(); process.exit(130); });

// The bounded-retry preamble the capture plan uses: poll every 100 ms up
// to the deadline, throw on timeout — a wrong frame fails loudly instead
// of capturing silently.
const retryEval = (body, deadlineMs) => `(async () => {
  const t0 = Date.now();
  while (Date.now() - t0 < ${deadlineMs}) { ${body} }
  throw new Error("the retry eval timed out");
})()`;

try {
  const port = await listenOnRange();
  const base = `http://127.0.0.1:${port}/${path.relative(root, sandbox).split(path.sep).join("/")}/stillwater/index.html`;
  console.log(`-- serving ${base}`);

  await browser("open", "about:blank");
  await browser("set", "viewport", ...VIEWPORT);
  await browser("open", base);
  await evalJson(retryEval(
    `if (window.__stillwaterDebug) return "hook"; await new Promise((r) => setTimeout(r, 100));`, 30_000));

  // Dismiss the start panel the way the capture plan does: the hidden
  // attribute reveals the scene and the touch pause button; Walk is not
  // clicked (the arming path costs ~90 s on this host).
  await evalJson(retryEval(
    `const start = document.getElementById("stillwater-start");
     const btn = document.getElementById("stillwater-pause-button");
     if (start && btn) { start.hidden = true; btn.hidden = false; return "dismissed"; }
     await new Promise((r) => setTimeout(r, 100));`, 15_000));

  // Freeze the motion and pin the time to the dusk stop; wait for the
  // dusk rebake to land (the pmremRebakes counter advances once the
  // environment bake runs), then two settled frames.
  const freeze = await evalJson(`(async () => {
    const d = window.__stillwaterDebug;
    d.setReducedMotion(true);
    d.setTime(${DUSK_STOP});
    const need = d.getState().pmremRebakes + 1;
    await new Promise((resolve, reject) => {
      const t0 = Date.now();
      const poll = () => {
        if (d.getState().pmremRebakes >= need) return resolve();
        if (Date.now() - t0 > 120_000) return reject(new Error("the dusk rebake never landed"));
        requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    });
    for (let i = 0; i < 2; i++) await new Promise((r) => requestAnimationFrame(r));
    const s = d.getState();
    return { reducedMotion: s.reducedMotion, time: s.time, rebakes: s.pmremRebakes };
  })()`);
  check("the freeze and the dusk pin took hold before the first capture",
    freeze.reducedMotion === true && freeze.time === DUSK_STOP,
    JSON.stringify(freeze));

  // ---- the three captures, one eval + one screenshot per tier -----------
  const reads = {};
  for (const tier of TIERS) {
    reads[tier] = await evalJson(`(async () => {
      const d = window.__stillwaterDebug;
      const s0 = d.getState();
      const pose = {
        camera: [s0.camera.x, s0.camera.y, s0.camera.z],
        yaw: s0.walk.yaw, pitch: s0.walk.pitch, time: s0.time,
      };
      const band = d.grassBandRows();
      const sel = document.getElementById("stillwater-setting-quality");
      sel.value = ${JSON.stringify(tier)};
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      const snap = d.qualitySnapshot();
      const budget = d.grassBudget();
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
      return {
        pose,
        band: { near: band.near, far: band.far },
        tier: snap.tier, blades: snap.blades.planted,
        drawCalls: budget.drawCalls, grassMeshes: budget.grassMeshes,
        shadowCasters: budget.shadowCasters, shadowMapSize: budget.shadowMapSize,
        pixelRatio: budget.pixelRatio,
      };
    })()`);
    const shot = path.join(out, `stillwater-tier-${tier}.png`);
    await browser("screenshot", shot);
    console.log(`-- captured ${tier}: ${shot} (drawCalls ${reads[tier].drawCalls})`);
  }

  // ---- the same-pose, same-time, same-band guard --------------------------
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const samePose = (a, b) => near(a.pose.camera[0], b.pose.camera[0])
    && near(a.pose.camera[1], b.pose.camera[1])
    && near(a.pose.camera[2], b.pose.camera[2])
    && near(a.pose.yaw, b.pose.yaw) && near(a.pose.pitch, b.pose.pitch)
    && a.pose.time === b.pose.time;
  for (const tier of TIERS.slice(1)) {
    check(`the ${tier} capture holds the same pose, time and grass band as the low capture`,
      samePose(reads.low, reads[tier])
      && near(reads.low.band.near, reads[tier].band.near)
      && near(reads.low.band.far, reads[tier].band.far),
      JSON.stringify({ low: reads.low, [tier]: reads[tier] }));
  }

  // ---- the tier levers took effect before each screenshot ---------------
  for (const tier of TIERS) {
    check(`the ${tier} capture rests on the ${tier} tier at the tokens`,
      reads[tier].tier === tier && reads[tier].blades === tokens.quality[tier].grassCount,
      JSON.stringify(reads[tier]));
  }

  // ---- the budget holds at every tier ------------------------------------
  for (const tier of TIERS) {
    const r = reads[tier];
    check(`the ${tier} tier holds the budget: calls under ${DRAW_CALLS_MAX}, one grass batch, one shadow caster, pixel ratio at most 2`,
      r.drawCalls < DRAW_CALLS_MAX && r.grassMeshes === 1
      && r.shadowCasters === 1 && r.shadowMapSize[0] === 2048 && r.shadowMapSize[1] === 2048
      && r.pixelRatio <= 2,
      JSON.stringify(r));
  }

  // ---- the band diffs ------------------------------------------------------
  const band = reads.low.band;
  const rowStart = Math.round(Math.min(band.far, band.near));
  const rowEnd = Math.round(Math.max(band.far, band.near));
  console.log(`-- grass band rows ${rowStart}-${rowEnd} (near ${band.near.toFixed(1)}, far ${band.far.toFixed(1)})`);
  const diff = (a, b) => {
    const r = spawnSync("node", [path.join(sandbox, "scripts", "diff-frames.mjs"),
      path.join(out, `stillwater-tier-${a}.png`), path.join(out, `stillwater-tier-${b}.png`),
      String(rowStart), String(rowEnd)], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`diff-frames ${a} vs ${b}: ${(r.stderr || "").trim()}`);
    return (r.stdout || "").trim();
  };
  const lm = diff("low", "medium");
  const hm = diff("high", "medium");
  console.log(`-- low vs medium: ${lm}`);
  console.log(`-- high vs medium: ${hm}`);
  const channelsOf = (line) => Object.fromEntries(
    [...line.matchAll(/([RGBL])=([\d.]+)/g)].map(([, ch, v]) => [ch, Number(v)]));
  const visible = Object.values(channelsOf(lm)).some((v) => v >= VISIBLE_DIFF_FLOOR);
  check(`the low tier visibly lowers the picture: the band diff against medium is non-zero (>= ${VISIBLE_DIFF_FLOOR})`,
    visible, lm);

  console.log(failed ? "tier-proof: FAILURES" : "tier-proof: PROOF PASS");
  process.exitCode = failed ? 1 : 0;
} catch (err) {
  console.error(`tier-proof: ${err.message}`);
  process.exitCode = 1;
} finally {
  cleanup();
}