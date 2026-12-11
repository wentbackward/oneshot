#!/usr/bin/env node
// ================================================================
// Unit tests — the design-token gate (scripts/check-tokens.mjs)
//
// Guards the two exclusions the gate makes at the scan boundary plus the
// failures the guard must keep firing:
//   - stillwater/vendor/**  (the vendored three.js) — literal colours/sizes
//     inside it are not findings;
//   - stillwater/src/tokens.js  (the token file itself) — it carries the
//     spec-derived shadow/color strings by design, so it must never turn
//     the gate red;
//   - a non-vendored product file with a literal colour still fails the
//     gate — the exclusions are scoped and the guard still fires;
//   - semi-transparent (rgba/hsla) and extended (4/8-digit hex) colour
//     literals also fail the gate — a future product file must not
//     green-light on them.
//
// Hermetic: no network, no wall clock. Every probe builds a scratch tree
// under os.tmpdir() and removes it afterwards — the vendor probe writes one
// probe file at stillwater/vendor/probe.js, the token probe one at
// stillwater/src/tokens.js, the non-vendored probe and
// the extended-literal probes each one at
// stillwater/src/app.js — so the committed token file, an existing
// stillwater/vendor/ and the rest of the tree are never touched and no
// scratch output lands in the tree.
// Run: node tests/check-tokens.test.mjs
// ================================================================
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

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
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "check-tokens-"));
  try {
    for (const [rel, text] of Object.entries(files)) {
      const p = path.join(scratch, rel);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, text);
    }
    return spawnSync(process.execPath, [path.join(root, "scripts", "check-tokens.mjs")], {
      cwd: scratch,
      encoding: "utf8",
    });
  } finally {
    fs.rmSync(scratch, { force: true, recursive: true });
  }
}

// The vendored three.js lands later (by design); the gate must never scan it.
check("the gate excludes vendored three.js literals from the scan", () => {
  const result = runGate({
    "stillwater/vendor/probe.js": "const colour = '#ff0000';\nconst size = '10px';\n",
  });
  assert.equal(
    result.status,
    0,
    `gate must exit 0 on a vendored file carrying literals — got status ${result.status}:\n${result.stderr}`
  );
});

// The token file carries its own literals by design; the gate must never
// scan it. One probe at the exact excluded path — the scratch tree's only
// product file — so an exclusion regression turns the gate red.
check("the gate excludes stillwater/src/tokens.js from the scan", () => {
  const result = runGate({
    "stillwater/src/tokens.js": "export const probe = '#ab12cd';\n",
  });
  assert.equal(
    result.status,
    0,
    `gate must exit 0 with a literal in the token file — got status ${result.status}:\n${result.stderr}`
  );
});

check("a literal colour in a non-vendored product file fails the gate", () => {
  const result = runGate({
    "stillwater/src/tokens.js": "export const tokens = {};\n",
    "stillwater/src/app.js": 'const colour = "#ffffff";\n',
  });
  assert.equal(
    result.status,
    1,
    `gate should fail on a literal colour — ${result.stdout}${result.stderr}`
  );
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
