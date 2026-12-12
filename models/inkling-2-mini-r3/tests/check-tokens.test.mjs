#!/usr/bin/env node
// ================================================================
// Unit tests — the design-token gate (scripts/check-tokens.mjs)
//
// Guards the two exclusions the gate makes at the scan boundary:
//   - stillwater/vendor/**  (the vendored three.js) — literal colours/sizes
//     inside it are not findings;
//   - stillwater/src/tokens.js  (the token file itself) — it carries the
//     spec-derived shadow/color strings by design, so it must never turn
//     the gate red.
//
// Hermetic: no network, no wall clock. Both probes run the real gate
// against a scratch tree under the temp directory — the vendor probe
// writes one probe file at stillwater/vendor/probe.js, the token probe
// one at stillwater/src/tokens.js — so the committed token file, an
// existing stillwater/vendor/ and the rest of the tree are never
// touched and no scratch output lands in the tree.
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

function runGate(cwd) {
  return spawnSync(process.execPath, [path.join(root, "scripts", "check-tokens.mjs")], {
    cwd,
    encoding: "utf8",
  });
}

// The vendored three.js lands later (by design); the gate must never scan it.
check("the gate excludes vendored three.js literals from the scan", () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "check-tokens-vendor-probe-"));
  try {
    fs.mkdirSync(path.join(scratch, "stillwater", "vendor"), { recursive: true });
    fs.writeFileSync(
      path.join(scratch, "stillwater", "vendor", "probe.js"),
      "const colour = '#ff0000';\nconst size = '10px';\n"
    );
    const result = runGate(scratch);
    assert.equal(
      result.status,
      0,
      `gate must exit 0 on a vendored file carrying literals — got status ${result.status}:\n${result.stderr}`
    );
  } finally {
    fs.rmSync(scratch, { force: true, recursive: true });
  }
});

// The token file carries its own literals by design; the gate must never
// scan it. One probe at the exact excluded path — the scratch tree's only
// product file — so an exclusion regression turns the gate red.
check("the gate excludes stillwater/src/tokens.js from the scan", () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "check-tokens-token-probe-"));
  try {
    fs.mkdirSync(path.join(scratch, "stillwater", "src"), { recursive: true });
    fs.writeFileSync(
      path.join(scratch, "stillwater", "src", "tokens.js"),
      "export const probe = '#ab12cd';\n"
    );
    const result = runGate(scratch);
    assert.equal(
      result.status,
      0,
      `gate must exit 0 with a literal in the token file — got status ${result.status}:\n${result.stderr}`
    );
  } finally {
    fs.rmSync(scratch, { force: true, recursive: true });
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
