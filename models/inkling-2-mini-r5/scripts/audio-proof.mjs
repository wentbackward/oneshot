#!/usr/bin/env node
// The sound-bed proof (ticket #285): the browser half of the acceptance
// criteria. Node has no Web Audio, so the live-context and offline-render
// claims are proven here, from a real page: the driver serves the sandbox
// over a local port in the ticket's reserved range (8621..8630) and drives
// ONE named agent-browser session, and it cleans both up before exiting
// (root AGENTS.md, "Dev loop conventions").
//
// The claims, per the ticket:
//  1. getState().audio is "silent" before any gesture;
//  2. after one synthetic pointerdown it is "running" with wind gain > 0
//     at the default volume;
//  3. at sampled time noon (t = 1) the bird scheduler counter stays 0 over
//     a 10 s window fast-forwarded through the debug hook;
//  4. at dawn (t = 0) the counter rises;
//  5. the shell's pause seam suspends the bed, and the resume path — the
//     Resume button, during a walk, where the pause episode lives — puts
//     it back at "running" (re-pinned under #288: the resume seam now lifts
//     the bed only while the phase is walking, so Restart cannot resume it
//     over the start screen; the real resume path carries the phase back to
//     walking before it dispatches the event);
//  6. the page renders one chirp plus the wind in an OfflineAudioContext:
//     the first and last 50 samples sit under |v| < 0.001 and no sample
//     clips above |v| > 1;
//  7. zero page errors and zero console errors.
//
// Usage: audio-proof.mjs
import { createServer } from "node:http";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.join(sandbox, "..", "..");
// The dispatch brief reserves this range for the ticket's servers; the
// first free port wins.
const PORT_FROM = 8621;
const PORT_TO = 8630;
const BOOT_TIMEOUT_MS = 30_000;
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2", ".woff": "font/woff",
  ".ttf": "font/ttf",
};

let failures = 0;
const expect = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failures++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

const server = createServer((req, res) => {
  let rel;
  try {
    rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
  } catch {
    // A malformed percent-escape throws URIError; uncaught in the request
    // handler it takes the proof server down mid-run. Answer 400 instead.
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

const session = `proof-${process.pid}`;
function browser(...cmd) {
  return new Promise((resolve, reject) => {
    execFile("agent-browser", ["--session", session, ...cmd], { encoding: "utf8", timeout: 60_000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`agent-browser ${cmd.join(" ")}: ${(stderr || stdout || err.message).trim()}`));
      else resolve(stdout.trim());
    });
  });
}
const evalJson = async (expr) => JSON.parse(await browser("eval", expr));
let closed = false;
function cleanup() {
  if (closed) return;
  closed = true;
  // Log the close result: a missed close can leave headless Chrome alive
  // (review #285 nit), and the log is where the next reader looks.
  const close = spawnSync("agent-browser", ["--session", session, "close"], { encoding: "utf8", timeout: 30_000 });
  const detail = (close.stderr || close.stdout || "").trim();
  if (close.error || close.status !== 0) {
    console.error(`cleanup: agent-browser close failed: ${close.error?.message ?? `exit ${close.status}`} ${detail}`.trim());
  } else {
    console.log("cleanup: agent-browser session closed");
  }
  server.close();
  server.closeAllConnections?.();
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { cleanup(); process.exit(130); });

try {
  const port = await listenOnRange();
  const base = `http://127.0.0.1:${port}/${path.relative(root, sandbox).split(path.sep).join("/")}/stillwater/index.html`;
  console.log(`serving ${base}`);

  await browser("open", "about:blank");
  await browser("open", base);

  // Wait for the debug hook: the scene module finishes booting with it.
  let booted = false;
  for (let waited = 0; waited < BOOT_TIMEOUT_MS && !booted; waited += 250) {
    booted = (await browser("eval", "Boolean(window.__stillwaterDebug)")) === "true";
    if (!booted) await browser("wait", "250");
  }
  if (!booted) throw new Error("the page never published __stillwaterDebug");

  // 1. Silence before the first gesture.
  const preState = await evalJson("window.__stillwaterDebug.getState().audio");
  expect("getState().audio is 'silent' before any gesture", preState === "silent", `got ${preState}`);

  // 2. One synthetic pointerdown starts the bed at the default volume.
  await browser("eval", "window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))");
  await browser("wait", "300");
  const started = await evalJson("({ audio: window.__stillwaterDebug.getState().audio, wind: window.__stillwaterDebug.getState().audioWind })");
  expect("one synthetic click runs the bed with wind gain > 0",
    started.audio === "running" && started.wind > 0,
    `audio=${started.audio} wind=${started.wind}`);

  // 3. Noon: the bird counter stays 0 over a fast-forwarded 10 s window.
  await browser("eval", "window.__stillwaterDebug.setTime(1)");
  await browser("eval", "window.__stillwaterDebug.audioAdvance(10)");
  const noonChirps = await evalJson("window.__stillwaterDebug.getState().birdChirps");
  expect("at noon the bird scheduler counter stays 0 over 10 s", noonChirps === 0, `chirps=${noonChirps}`);

  // 4. Dawn: the counter rises (every interval is at most 7 s < 10 s).
  await browser("eval", "window.__stillwaterDebug.setTime(0)");
  await browser("eval", "window.__stillwaterDebug.audioAdvance(10)");
  const dawnChirps = await evalJson("window.__stillwaterDebug.getState().birdChirps");
  expect("at dawn the bird scheduler counter rises", dawnChirps > noonChirps, `dawn=${dawnChirps} noon=${noonChirps}`);

  // 5. The shell's pause seam suspends; the resume path restarts — during a
  // walk, where the pause episode lives. The #288 fix gated the resume seam
  // on the walking phase (Restart must not lift the bed over the start
  // screen), so the proof rides the real path: Walk, the pause event (the
  // menu suspends the bed), then the Resume button — closeMenu carries the
  // phase back to "walking" before it dispatches the resume event.
  await browser("eval", "document.getElementById('stillwater-walk').click()");
  await browser("wait", "300");
  await browser("eval", "window.dispatchEvent(new Event('stillwater:pause'))");
  const pausedState = await evalJson("window.__stillwaterDebug.getState().audio");
  expect("the pause seam puts the audio state at 'suspended'", pausedState === "suspended", `got ${pausedState}`);
  await browser("click", "#stillwater-resume");
  await browser("wait", "200");
  const resumedState = await evalJson("window.__stillwaterDebug.getState().audio");
  expect("the resume path puts the audio state back at 'running'", resumedState === "running", `got ${resumedState}`);

  // 6. The offline render: one chirp plus the wind, edge-free and unclipped.
  const render = await evalJson("window.__stillwaterDebug.audioProof()");
  expect("the offline render's first and last 50 samples sit under |v| < 0.001",
    render.firstMax < 0.001 && render.lastMax < 0.001,
    `firstMax=${render.firstMax} lastMax=${render.lastMax}`);
  expect("the offline render clips nothing (no sample above |v| > 1)",
    render.globalMax <= 1, `globalMax=${render.globalMax}`);
  console.log(`     render: ${render.length} samples at ${render.sampleRate} Hz, peaks first=${render.firstMax.toExponential(2)} last=${render.lastMax.toExponential(2)} global=${render.globalMax.toFixed(4)}`);

  // 7. Zero page errors, zero console errors.
  const pageErrors = (await browser("errors")).trim();
  expect("zero page errors", pageErrors === "", pageErrors);
  const consoleLines = (await browser("console")).split("\n").map((l) => l.trim()).filter(Boolean);
  const consoleErrors = consoleLines.filter((l) => l.startsWith("[error]"));
  expect("zero console errors", consoleErrors.length === 0, consoleErrors.join(" | "));

  console.log(failures ? "PROOF FAIL" : "PROOF PASS: the sound bed meets the ticket in a real browser");
  process.exitCode = failures ? 1 : 0;
} catch (err) {
  console.error(`audio-proof: ${err.message}`);
  process.exitCode = 1;
} finally {
  cleanup();
}
