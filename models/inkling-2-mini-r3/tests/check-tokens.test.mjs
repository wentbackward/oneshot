#!/usr/bin/env node
// ================================================================
// Unit tests — the design-token gate (scripts/check-tokens.mjs)
//
// Proves the gate's documented contract:
//  1. a vendored file under stillwater/vendor/ is excluded from the
//     scan — a literal colour or size in it must NOT fail the gate
//     (the vendored three.js ships with the product and must not
//     fail a product gate);
//  2. a non-vendored product file with a literal colour still fails
//     the gate — the exclusion is scoped and the guard still fires;
//  3. semi-transparent (rgba/hsla) and extended (4/8-digit hex)
//     colour literals also fail the gate — a future product file
//     must not green-light on them.
//
// Hermetic: no network, no wall clock, temp trees under os.tmpdir().
// Run: node tests/check-tokens.test.mjs
// ================================================================
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "scripts", "check-tokens.mjs");

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok   - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}

function runGate(files) {
  const dir = mkdtempSync(path.join(tmpdir(), "check-tokens-"));
  try {
    for (const [rel, text] of Object.entries(files)) {
      const p = path.join(dir, rel);
      mkdirSync(path.dirname(p), { recursive: true });
      writeFileSync(p, text);
    }
    return spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

check("a vendored file under stillwater/vendor/ is excluded from the scan", () => {
  const res = runGate({
    "stillwater/src/tokens.js": "export const tokens = {};\n",
    "stillwater/vendor/three.js": 'const colour = "#ffffff";\nconst size = "1px";\n',
  });
  assert.equal(res.status, 0, `gate should pass with vendored file ignored — ${res.stderr}`);
});

check("a literal colour in a non-vendored product file fails the gate", () => {
  const res = runGate({
    "stillwater/src/tokens.js": "export const tokens = {};\n",
    "stillwater/src/app.js": 'const colour = "#ffffff";\n',
  });
  assert.equal(res.status, 1, `gate should fail on a literal colour — ${res.stdout}${res.stderr}`);
});

check("rgba/hsla and 4/8-digit hex literals fail the gate", () => {
  for (const literal of ["rgba(1, 2, 3, 0.5)", "hsla(120, 50%, 50%, 0.5)", "#abcd", "#aabbccdd"]) {
    const res = runGate({
      "stillwater/src/tokens.js": "export const tokens = {};\n",
      "stillwater/src/app.js": `const colour = "${literal}";\n`,
    });
    assert.equal(res.status, 1, `gate should fail on colour literal '${literal}' — ${res.stdout}${res.stderr}`);
  }
});

console.log(`check-tokens: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
