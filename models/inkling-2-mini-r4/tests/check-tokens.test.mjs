#!/usr/bin/env node
// ================================================================
// Unit tests — scripts/check-tokens.mjs (the no-literal-colour rule)
//
// The check scans product source files for hex colours and rgb()/hsl()
// calls outside the token file. The token file is the one place allowed
// to hold colours. Absent files are skipped; a clean tree exits 0 and an
// injected hex exits 1.
//
// Hermetic: a temp layout only, no network, no sandbox writes.
// Run: node tests/check-tokens.test.mjs
// ================================================================
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import os from "node:os";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const checkScript = path.join(root, "scripts", "check-tokens.mjs");

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

function runFixture(files) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "check-tokens-"));
  const sandbox = path.join(tmp, "sandbox");
  mkdirSync(sandbox, { recursive: true });
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(sandbox, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, body);
  }
  const r = spawnSync(process.execPath, [checkScript], { cwd: sandbox, encoding: "utf8" });
  rmSync(tmp, { recursive: true, force: true });
  return r;
}

check("a clean tree exits 0", () => {
  const r = runFixture({
    "assets/tokens.js": "export const tokens = Object.freeze({ palettes: [] });\n",
    "assets/scene.js": "export const scene = {};\n",
    "assets/scene.css": ".scene { display: block; }\n",
    "docs/design/reference.html": "<!doctype html><html><body></body></html>\n",
  });
  assert(r.status === 0, `status ${r.status}: ${r.stderr}`);
});

check("an injected hex in a product source file fails", () => {
  for (const files of [
    { "stillwater.html": "<div style=\"background:#ff0000\">x</div>\n" },
    { "assets/scene.js": "export const c = '#ff0000';\n" },
    { "assets/scene.css": ".scene { background: #ff0000; }\n" },
    { "docs/design/reference.html": "<html><body><div style=\"color:#ff0000\">x</div></body></html>\n" },
  ]) {
    const r = runFixture(files);
    assert(r.status === 1, `status ${r.status}: ${r.stderr}`);
    assert(/literal colour value/.test(r.stderr), `stderr was: ${r.stderr}`);
  }
});

check("rgb() and hsl() calls fail too", () => {
  for (const body of [
    ".x { background: rgb(255, 255, 255); }\n",
    ".x { background: hsl(30 60% 50%); }\n",
    ".x { color: rgba(0, 0, 0, 0.5); }\n",
    ".x { color: hsla(30, 60%, 50%, 0.5); }\n",
  ]) {
    const r = runFixture({ "assets/scene.css": body });
    assert(r.status === 1, `status ${r.status}: ${r.stderr}`);
  }
});

check("the token file itself is skipped", () => {
  const r = runFixture({
    "assets/tokens.js": "export const tokens = Object.freeze({ sky: '#ff0000' });\n",
  });
  assert(r.status === 0, `status ${r.status}: ${r.stderr}`);
});

check("absent files are skipped, not failures", () => {
  const r = runFixture({
    "assets/scene.js": "export const ok = true;\n",
  });
  assert(r.status === 0, `status ${r.status}: ${r.stderr}`);
});

check("a literal px value in a product source file fails", () => {
  for (const files of [
    { "assets/scene.css": ".x { width: 40px; }\n" },
    { "assets/scene.js": "export const w = '40px';\n" },
    { "stillwater.html": "<div style=\"width: 40px\">x</div>\n" },
    { "docs/design/reference.html": "<html><body><div style=\"width: 40px\">x</div></body></html>\n" },
  ]) {
    const r = runFixture(files);
    assert(r.status === 1, `status ${r.status}: ${r.stderr}`);
    assert(/literal px value/.test(r.stderr), `stderr was: ${r.stderr}`);
  }
});

check("a pure comment line is skipped", () => {
  const r = runFixture({
    "assets/scene.js": "// 40px solid #ff0000 rgb(1, 2, 3)\n",
    "assets/scene.css": "/* 40 px */\n",
    "docs/design/reference.html": "<!-- 40px #ff0000 -->\n",
  });
  assert(r.status === 0, `status ${r.status}: ${r.stderr}`);
});

check("a CSS universal selector line is not a comment", () => {
  for (const files of [
    { "assets/scene.css": "* { width: 40px; }\n" },
    { "assets/scene.css": "* { color: #ff0000; }\n" },
  ]) {
    const r = runFixture(files);
    assert(r.status === 1, `status ${r.status}: ${r.stderr}`);
  }
});

check("a spaced px literal fails", () => {
  const r = runFixture({ "assets/scene.css": ".x { width: 40 px; }\n" });
  assert(r.status === 1, `status ${r.status}: ${r.stderr}`);
  assert(/literal px value/.test(r.stderr), `stderr was: ${r.stderr}`);
});

check("// and * lines in .css are not comments", () => {
  for (const body of ["// 40px\n", "* { width: 40px; }\n"]) {
    const r = runFixture({ "assets/scene.css": body });
    assert(r.status === 1, `status ${r.status}: ${r.stderr}`);
  }
});

check("// and * lines in .html are not comments", () => {
  for (const body of ["// 40px\n", "* { width: 40px; }\n"]) {
    const r = runFixture({ "docs/design/reference.html": body });
    assert(r.status === 1, `status ${r.status}: ${r.stderr}`);
  }
});

check("a line with both a colour and a px value reports both", () => {
  const r = runFixture({ "assets/scene.css": ".x { color: #ff0000; width: 40px; }\n" });
  assert(r.status === 1, `status ${r.status}: ${r.stderr}`);
  assert(/literal colour value/.test(r.stderr), `stderr was: ${r.stderr}`);
  assert(/literal px value/.test(r.stderr), `stderr was: ${r.stderr}`);
});

check("a block comment spanning lines is skipped", () => {
  const r = runFixture({
    "assets/scene.css": "/*\n * 40px\n */\n",
    "assets/scene.js": "/*\n * 40px solid #ff0000\n */\n",
  });
  assert(r.status === 0, `status ${r.status}: ${r.stderr}`);
});

check("the real sandbox tree is clean", () => {
  const r = spawnSync(process.execPath, [checkScript], { cwd: root, encoding: "utf8" });
  assert(r.status === 0, `status ${r.status}: ${r.stderr}`);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
