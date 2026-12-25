#!/usr/bin/env node
// The reduced-motion snap proof (ticket 283 fix round, review MUST 2):
// force state.reducedMotion true, capture the dusk frame, setTime(3), wait
// until pmremRebakes has advanced by one, capture (the night palette), wait
// again, capture. Captures 2 and 3 must be IDENTICAL: the water clock, the
// star twinkle and the blade sway all freeze under reduced motion, so two
// frames one settle apart cannot differ. The driver serves the sandbox over
// an ephemeral local port and drives ONE named agent-browser session, and it
// cleans both up before exiting (root AGENTS.md, "Dev loop conventions").
//
// Usage: reduced-motion-proof.mjs [outDir]
// The band rows come from the live hooks (projectShorelineRows,
// grassBandRows), so the measured bands are the scene's own, not guesses.

import { createServer } from "node:http";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.join(sandbox, "..", "..");
const out = process.argv[2] ?? "/tmp/stillwater-proof";
const SETTLE_MS = 1500;
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2", ".woff": "font/woff",
  ".ttf": "font/ttf",
};

mkdirSync(out, { recursive: true });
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
const base = `http://127.0.0.1:${server.address().port}/${path.relative(root, sandbox).split(path.sep).join("/")}/stillwater/index.html`;
const session = `proof-${process.pid}`;

function browser(...cmd) {
  return new Promise((resolve, reject) => {
    execFile("agent-browser", ["--session", session, ...cmd], { encoding: "utf8", timeout: 60_000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`agent-browser ${cmd.join(" ")}: ${(stderr || stdout || err.message).trim()}`));
      else resolve(stdout.trim());
    });
  });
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

const shot = (name) => browser("screenshot", path.join(out, name));
const evalJson = async (expr) => JSON.parse(await browser("eval", expr));

try {
  await browser("open", "about:blank");
  await browser("set", "viewport", "1280", "800");
  await browser("open", base);
  await browser("wait", String(SETTLE_MS));
  await browser("eval", "window.__stillwaterDebug.setReducedMotion(true)");
  await browser("wait", "400");

  // Capture 1: the dusk frame under the forced flag.
  await shot("capture-1-dusk-reduced.png");
  const rebakes0 = await evalJson("window.__stillwaterDebug.getState().pmremRebakes");
  await browser("eval", "window.__stillwaterDebug.setTime(3)");

  // Wait for the snap: the rebake counter advances once the night palette
  // lands; the palette itself snaps (setTime has no easing).
  let rebakes = rebakes0;
  for (let waited = 0; waited < 6000 && rebakes === rebakes0; waited += 120) {
    await browser("wait", "120");
    rebakes = await evalJson("window.__stillwaterDebug.getState().pmremRebakes");
  }
  if (rebakes === rebakes0) throw new Error(`setTime(3) never rebaked (stuck at ${rebakes0})`);
  await shot("capture-2-night-a.png");

  // Capture 3, one settle later: with the clock frozen this must equal 2.
  await browser("wait", String(SETTLE_MS));
  await shot("capture-3-night-b.png");

  const bands = await evalJson(`(() => {
    const d = window.__stillwaterDebug;
    const w = d.projectShorelineRows();
    const g = d.grassBandRows();
    return { waterFar: Math.round(w.far), waterNear: Math.round(w.near), grassFar: Math.round(g.far), grassNear: Math.round(g.near) };
  })()`);
  console.log(`bands: water ${bands.waterFar}-${bands.waterNear}  grass ${bands.grassFar}-${bands.grassNear}`);

  // The still-diff: two frames one settle apart, identical on both bands.
  let identical = true;
  for (const [name, from, to] of [["water", bands.waterFar, bands.waterNear], ["grass", bands.grassFar, bands.grassNear]]) {
    const r = spawnSync("node", [path.join(sandbox, "scripts", "diff-frames.mjs"),
      path.join(out, "capture-2-night-a.png"), path.join(out, "capture-3-night-b.png"), String(from), String(to)], { encoding: "utf8" });
    const line = (r.stdout || "").trim();
    console.log(`${name} ${line}`);
    if (r.status !== 0 || !/[RGB]=0\.00/g.test(line) || (line.match(/[RGB]=0\.00/g) ?? []).length < 3) identical = false;
  }
  console.log(identical ? "PROOF PASS: captures 2 and 3 are identical" : "PROOF FAIL: the frozen frames differ");
  process.exitCode = identical ? 0 : 1;
} catch (err) {
  console.error(`reduced-motion-proof: ${err.message}`);
  process.exitCode = 1;
} finally {
  cleanup();
}