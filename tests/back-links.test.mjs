#!/usr/bin/env node
// ================================================================
// Unit tests — scripts/check-back-links.mjs (STANDARDS.md §4.1 item 5)
//
// Every product must link back to its sandbox hub or to the site picker,
// and new sandboxes must run the check in their checks.json.
//
// Hermetic: a temp repo layout only, no network.
// Run: node tests/back-links.test.mjs
// ================================================================
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import os from "node:os";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const guard = path.join(root, "scripts/check-back-links.mjs");

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

// Build tmp/models/m/ with the given files; run the guard there.
function run(files, model = { name: "M", slug: "m" }) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "backlinks-"));
  const sb = path.join(tmp, "models", "m");
  mkdirSync(sb, { recursive: true });
  writeFileSync(path.join(tmp, "index.html"), "<!doctype html>");
  writeFileSync(path.join(sb, "model.json"), JSON.stringify(model));
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(sb, rel)), { recursive: true });
    writeFileSync(path.join(sb, rel), `<!doctype html>${body}`);
  }
  const r = spawnSync(process.execPath, [guard], { cwd: sb, encoding: "utf8" });
  rmSync(tmp, { recursive: true, force: true });
  return r;
}

check("passes: no hub, product links to the site picker", () => {
  const r = run({ "game.html": '<a href="../../index.html">Exit</a>' });
  assert(r.status === 0, r.stderr);
});
check("passes: hub links to the site, product links to the hub", () => {
  const r = run({ "index.html": '<a href="../../index.html">All</a>', "game.html": '<a href="index.html#top">Back</a>' });
  assert(r.status === 0, r.stderr);
});
check("passes: shipped folder entry links up to the site", () => {
  const r = run({ "app/index.html": '<a href="../../../index.html">Exit</a>' }, { name: "M", slug: "m", ship: ["app/"] });
  assert(r.status === 0, r.stderr);
});
check("fails: product with no back link", () => {
  const r = run({ "game.html": '<a href="https://example.com/">x</a>' });
  assert(r.status === 1 && /game\.html/.test(r.stderr), `status ${r.status}: ${r.stderr}`);
});
check("fails: product links to a hub that does not exist", () => {
  const r = run({ "game.html": '<a href="index.html">Back</a>' });
  assert(r.status === 1, `status ${r.status}`);
});
check("fails: hub without a link to the site", () => {
  const r = run({ "index.html": '<a href="game.html">Game</a>', "game.html": '<a href="index.html">Back</a>' });
  assert(r.status === 1 && /sandbox hub/.test(r.stderr), `status ${r.status}: ${r.stderr}`);
});
check("fails: shipped folder entry with no back link", () => {
  const r = run({ "app/index.html": "<p>no links</p>" }, { name: "M", slug: "m", ship: ["app/"] });
  assert(r.status === 1 && /app\/index\.html/.test(r.stderr), `status ${r.status}: ${r.stderr}`);
});
check("new-model.sh puts the check into each new sandbox gate", () => {
  const src = readFileSync(path.join(root, "scripts/new-model.sh"), "utf8");
  assert(src.includes("node ../../scripts/check-back-links.mjs"), "new-model.sh checks.json lacks check-back-links.mjs");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
