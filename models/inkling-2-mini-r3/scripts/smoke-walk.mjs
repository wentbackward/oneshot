#!/usr/bin/env node
// smoke-walk.mjs — the real-browser smoke check for the first-person walk (#241).
//
// Serves the repo root on 127.0.0.1, opens stillwater/index.html in a
// real browser (agent-browser, with AGENT_BROWSER_ARGS=--no-sandbox —
// required in this container) and asserts:
//   - the walk is active as soon as the entry page loads — window.__walker
//     exists, is a single live object, and window.__frames > 0;
//   (a) a click on the canvas captures the mouse via the Pointer Lock API —
//       document.pointerLockElement is set;
//   (c) on the pointer-lock path, synthetic mousemove deltas change the
//       camera's yaw/pitch with the deltas — every delta applies, and yaw is
//       never clamped at the viewport edge;
//   (b) with requestPointerLock stubbed or denied in the page, synthetic
//       mousemove deltas rotate the camera via the fallback path — the yaw
//       changes with the movementX delta and yaw is never clamped at the
//       viewport edge (the fallback path applies every delta);
//   - the WASD wiring actually moves the walker (forward key → the walker
//     advances along the facing direction).
//
// It closes the agent-browser session and stops the ephemeral server before
// exiting — on pass and on fail.
//
// Usage (from the sandbox folder):  node scripts/smoke-walk.mjs [port]
// Exit: 0 ok; 1 a check failed; 2 usage.
import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const sandbox = process.cwd();
const root = path.resolve(sandbox, "../..");
const port = Number(process.argv[2] ?? 8633);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error("usage: node scripts/smoke-walk.mjs [port]");
  process.exit(2);
}

const { tokens } = await import(path.join(sandbox, "stillwater/src/tokens.js"));

const entryRel = path.relative(root, path.join(sandbox, "stillwater/index.html")).split(path.sep).join("/");
const url = `http://127.0.0.1:${port}/${entryRel}`;
const SETTLE_MS = 600; // settle for the first frame
const SENSITIVITY = tokens.walker.sensitivity;

const env = { ...process.env, AGENT_BROWSER_ARGS: "--no-sandbox" };
const session = `smoke-walk-${process.pid}`;

function run(args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile("agent-browser", ["--session", session, ...args], { encoding: "utf8", timeout: 60_000, env, ...opts }, (err, stdout, stderr) => {
      if (err) reject(new Error(`agent-browser ${args.join(" ")}: ${(stderr || stdout || err.message).trim()}`));
      else resolve(stdout);
    });
  });
}

const server = spawn("python3", ["-m", "http.server", String(port), "--bind", "127.0.0.1"], {
  cwd: root,
  stdio: "ignore",
});

async function waitForServer(attempts = 50) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`static server did not come up on port ${port}`);
}

function closeEverything() {
  return new Promise((resolve) => {
    execFile("agent-browser", ["--session", session, "close"], { encoding: "utf8", timeout: 30_000, env }, () => {
      if (!server.killed) server.kill("SIGTERM");
      resolve();
    });
  });
}

const problems = [];

async function readEval(script) {
  const out = await run(["eval", script]);
  return JSON.parse(out);
}

function dispatchDelta(script) {
  return run(["eval", script]);
}

function checkNear(label, actual, expected, tolerance, problems_) {
  if (!(actual - expected <= tolerance && expected - actual <= tolerance)) {
    problems_.push(`${label}: expected ${expected.toFixed(4)}, got ${actual}`);
  }
}

try {
  await waitForServer();
  await run(["open", url]);
  await run(["wait", String(SETTLE_MS)]);

  // The walk is active as soon as the entry page loads.
  const mirror = await readEval("String(window.__walker ? JSON.stringify(window.__walker) : null)");
  if (!mirror) {
    problems.push("window.__walker is missing — the walk is not active on load");
  } else {
    const m = JSON.parse(mirror);
    if (m.x === undefined || m.z === undefined || m.yaw === undefined || m.pitch === undefined)
      problems.push("window.__walker must carry { x, z, yaw, pitch }");
  }
  const frames = Number(await readEval("String(window.__frames ?? null)"));
  if (!(frames > 0)) problems.push(`window.__frames is ${frames} — expected > 0 after the first frame`);

  // The walk is active and the walker moves — synthetic WASD advances the walker.
  const before = await readEval("String(window.__walker.z)");
  await dispatchDelta(
    'window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" }))'
  );
  await run(["wait", "500"]);
  const after = await readEval("String(window.__walker.z)");
  await dispatchDelta(
    'window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW" }))'
  );
  const zBefore = Number(before);
  const zAfter = Number(after);
  if (!(zAfter < zBefore)) {
    problems.push(`holding W must move the walker forward (z ${zBefore} → ${zAfter}) — the walk is not active`);
  }

  // (a) a click on the canvas captures the mouse via the Pointer Lock API.
  await run(["click", "canvas"]);
  await run(["wait", "200"]);
  const locked = await readEval("String(document.pointerLockElement ? \"locked\" : \"unlocked\")");
  if (locked !== "locked") {
    problems.push(`clicking the canvas must capture the mouse via Pointer Lock (document.pointerLockElement is ${locked})`);
  }

  // (c) on the pointer-lock path, synthetic mousemove deltas rotate the camera.
  const yawBefore = Number(await readEval("String(window.__walker.yaw)"));
  const pitchBefore = Number(await readEval("String(window.__walker.pitch)"));
  await dispatchDelta(
    'document.dispatchEvent(new MouseEvent("mousemove", { movementX: 12, movementY: 2 }));' +
    'document.dispatchEvent(new MouseEvent("mousemove", { movementX: 8, movementY: 3 }));'
  );
  await run(["wait", "250"]);
  const yawAfter = Number(await readEval("String(window.__walker.yaw)"));
  const pitchAfter = Number(await readEval("String(window.__walker.pitch)"));
  checkNear("pointer-lock path yaw", yawAfter - yawBefore, (12 + 8) * SENSITIVITY, 0.01, problems);
  checkNear("pointer-lock path pitch", pitchAfter - pitchBefore, (2 + 3) * SENSITIVITY, 0.01, problems);

  // (b) with requestPointerLock stubbed/denied in the page, the fallback
  // path rotates the camera with every delta.
  await run(["eval", "document.exitPointerLock()"]);
  await run(["wait", "200"]);
  await run(["eval", "Element.prototype.requestPointerLock = () => { throw new Error('denied'); };"]);
  await run(["click", "canvas"]);
  await run(["wait", "200"]);
  const fallbackYawBefore = Number(await readEval("String(window.__walker.yaw)"));
  const fallbackPitchBefore = Number(await readEval("String(window.__walker.pitch)"));
  await dispatchDelta(
    'document.dispatchEvent(new MouseEvent("mousemove", { movementX: 15, movementY: 4 }));' +
    'document.dispatchEvent(new MouseEvent("mousemove", { movementX: 7, movementY: -2 }));'
  );
  await run(["wait", "250"]);
  const fallbackYawAfter = Number(await readEval("String(window.__walker.yaw)"));
  const fallbackPitchAfter = Number(await readEval("String(window.__walker.pitch)"));
  checkNear("fallback path yaw", fallbackYawAfter - fallbackYawBefore, (15 + 7) * SENSITIVITY, 0.01, problems);
  checkNear("fallback path pitch", fallbackPitchAfter - fallbackPitchBefore, (4 - 2) * SENSITIVITY, 0.01, problems);

  // No console errors on the way here.
  const errors = JSON.parse(await run(["errors", "--json"])).data?.errors ?? [];
  if (errors.length) problems.push(`console errors: ${errors.map((e) => e.text).join(" | ")}`);
} catch (err) {
  problems.push(err.message);
} finally {
  await closeEverything();
}

// ---- assertions already collected as problems ------------------------------
if (problems.length) {
  console.error(`smoke-walk: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("smoke-walk: ok");
process.exit(0);
