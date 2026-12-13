#!/usr/bin/env node
// smoke-entry.mjs — the real-browser smoke check for the entry page (#240).
//
// Serves the repo root on 127.0.0.1, opens stillwater/index.html in a
// real browser (agent-browser, with AGENT_BROWSER_ARGS=--no-sandbox —
// required in this container) and asserts:
//   - zero console errors (the console buffer, plus uncaught page exceptions)
//   - the canvas exists and is sized
//   - window.__frames > 0 after the first frame
//   - window.__time === 0.75 (the controller initialises at dusk — no
//     dawn→dusk sweep on load)
//   - window.__terrain — the live terrain mesh mirrored by the entry page —
//     exists and spans the token-file world bounds
//
// It closes the agent-browser session and stops the ephemeral server
// before exiting — on pass and on fail.
//
// Usage (from the sandbox folder):  node scripts/smoke-entry.mjs [port]
// Exit: 0 ok; 1 a check failed; 2 usage.
import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const sandbox = process.cwd();
const root = path.resolve(sandbox, "../..");
const port = Number(process.argv[2] ?? 8631);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error("usage: node scripts/smoke-entry.mjs [port]");
  process.exit(2);
}

const { tokens } = await import(path.join(sandbox, "stillwater/src/tokens.js"));

const { minX, maxX, minZ, maxZ } = tokens.world;
const entryRel = path.relative(root, path.join(sandbox, "stillwater/index.html")).split(path.sep).join("/");
const url = `http://127.0.0.1:${port}/${entryRel}`;
const SETTLE_MS = 600; // settle for the first frame
const EXPECTED_TIME = 0.75;

const env = { ...process.env, AGENT_BROWSER_ARGS: "--no-sandbox" };
const session = `smoke-${process.pid}`;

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
let canvas = null;
let frames = null;
let time = null;
let terrain = null;
let errors = [];
let consoleErrors = [];

try {
  await waitForServer();
  await run(["open", url]);
  await run(["wait", String(SETTLE_MS)]);

  function readEval(script) {
    return run(["eval", script]).then((out) => JSON.parse(out));
  }

  canvas = JSON.parse(await readEval(
    '(() => { const c = document.querySelector("canvas"); return JSON.stringify(c ? { width: c.width, height: c.height, clientWidth: c.clientWidth, clientHeight: c.clientHeight } : null); })()'
  ));

  frames = Number(await readEval("String(window.__frames ?? null)"));

  time = Number(await readEval("String(window.__time ?? null)"));

  terrain = JSON.parse(await readEval(
    `(() => { const m = window.__terrain; if (!m || !m.geometry) return null; const pos = m.geometry.attributes.position;
      let xMin = Infinity, xMax = -Infinity, zMin = Infinity, zMax = -Infinity;
      for (let i = 0; i < pos.count; i += 1) {
        const x = pos.getX(i), z = pos.getZ(i);
        if (x < xMin) xMin = x; if (x > xMax) xMax = x;
        if (z < zMin) zMin = z; if (z > zMax) zMax = z;
      }
      return JSON.stringify({ xMin, xMax, zMin, zMax, count: pos.count }); })()`
  ));

  errors = JSON.parse(await run(["errors", "--json"])).data?.errors ?? [];
  const consoleMessages = JSON.parse(await run(["console", "--json"])).data?.messages ?? [];
  consoleErrors = consoleMessages.filter((m) => m && m.type === "error");
} catch (err) {
  problems.push(err.message);
} finally {
  await closeEverything();
}

// ---- assertions --------------------------------------------------------------
if (consoleErrors.length) problems.push(`console errors: ${consoleErrors.map((e) => e.text).join(" | ")}`);
if (errors.length) problems.push(`page errors: ${errors.map((e) => e.text).join(" | ")}`);
if (!canvas) problems.push("no canvas in the page");
else if (!(canvas.width > 0 && canvas.height > 0 && canvas.clientWidth > 0 && canvas.clientHeight > 0))
  problems.push(`canvas is not sized (width ${canvas.width} x ${canvas.height}, css ${canvas.clientWidth} x ${canvas.clientHeight})`);
if (!(frames > 0)) problems.push(`window.__frames is ${frames} — expected > 0 after the first frame`);
if (time !== EXPECTED_TIME) problems.push(`window.__time is ${time} — expected ${EXPECTED_TIME} (dusk, no dawn→dusk sweep)`);
if (!terrain) problems.push("window.__terrain is missing or has no geometry");
else {
  const tol = 1e-3;
  if (Math.abs(terrain.xMin - minX) > tol || Math.abs(terrain.xMax - maxX) > tol)
    problems.push(`terrain x extent ${terrain.xMin}..${terrain.xMax} does not span tokens world x ${minX}..${maxX}`);
  if (Math.abs(terrain.zMin - minZ) > tol || Math.abs(terrain.zMax - maxZ) > tol)
    problems.push(`terrain z extent ${terrain.zMin}..${terrain.zMax} does not span tokens world z ${minZ}..${maxZ}`);
}

if (problems.length) {
  console.error(`smoke-entry: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("smoke-entry: ok");
console.log(`  canvas ${canvas.width}x${canvas.height} (css ${canvas.clientWidth}x${canvas.clientHeight})`);
console.log(`  frames ${frames}, time ${time}, terrain ${terrain.xMin}..${terrain.xMax} x ${terrain.zMin}..${terrain.zMax}`);
console.log("  0 console errors");
process.exit(0);
