#!/usr/bin/env node
// ================================================================
// Unit tests — scripts/check-external-refs.mjs (freedom of means)
//
// CDNs are allowed; careless CDN use is not. The guard must pass a
// pinned + SRI-hashed dependency and fail an unpinned or unhashed one.
// New sandboxes must run it in their checks.json.
//
// Hermetic: temp files only, no network.
// Run: node tests/external-refs.test.mjs
// ================================================================
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import os from "node:os";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const guard = path.join(root, "scripts/check-external-refs.mjs");
const tmp = mkdtempSync(path.join(os.tmpdir(), "refs-"));

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function run(html) {
  const f = path.join(tmp, "page.html");
  writeFileSync(f, html);
  return spawnSync("node", [guard, f], { encoding: "utf8" });
}

const SRI = 'integrity="sha384-AAAA" crossorigin="anonymous"';

check("a pinned, SRI-hashed CDN script passes", () => {
  const r = run(`<!doctype html><script src="https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.min.js" ${SRI}></script>`);
  assert(r.status === 0, r.stderr);
});
check("pinned import-map and module imports pass; plain <a href> links are ignored", () => {
  const r = run(`<!doctype html><script type="importmap">{"imports":{"three":"https://unpkg.com/three@0.170.0/build/three.module.js"}}</script>
<script type="module">import * as THREE from "three"; import("https://esm.sh/lib@1.2.3");</script><a href="https://example.com/">x</a>`);
  assert(r.status === 0, r.stderr);
});
check("an unpinned CDN script fails", () => {
  const r = run(`<!doctype html><script src="https://unpkg.com/three" ${SRI}></script>`);
  assert(r.status === 1 && /pin an exact version/.test(r.stderr), r.stderr || "expected failure");
});
check("a pinned CDN script without SRI fails", () => {
  const r = run(`<!doctype html><script src="https://unpkg.com/three@0.170.0/build/three.min.js"></script>`);
  assert(r.status === 1 && /integrity/.test(r.stderr), r.stderr || "expected failure");
});
check("an @latest module import fails", () => {
  const r = run(`<!doctype html><script type="module">import * as T from 'https://unpkg.com/three@latest/build/three.module.js';</script>`);
  assert(r.status === 1 && /pin an exact version/.test(r.stderr), r.stderr || "expected failure");
});
check("new sandboxes run the guard in their checks.json", () => {
  const sh = readFileSync(path.join(root, "scripts/new-model.sh"), "utf8");
  assert(sh.includes("node ../../scripts/check-external-refs.mjs"), "scripts/new-model.sh must add the guard to checks.json");
});

rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
