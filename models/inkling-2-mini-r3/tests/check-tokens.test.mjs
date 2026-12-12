#!/usr/bin/env node
// ================================================================
// Unit tests — the design-token gate (scripts/check-tokens.mjs)
//
// Guards the single failure mode the gate exists for: the vendored
// three.js tree (stillwater/vendor/**) is excluded from the scan, so
// literal colours/sizes inside it are not findings. A token file or
// vendored file must never turn the gate red.
//
// Hermetic: no network, no wall clock. Creates one throwaway probe
// file inside stillwater/vendor/ and removes it (and the vendor
// directory, only if this test created it) afterwards.
// Run: node tests/check-tokens.test.mjs
// ================================================================
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const vendorDir = path.join(root, "stillwater", "vendor");
const vendorProbe = path.join(vendorDir, "probe.js");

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

function runGate() {
  return spawnSync(process.execPath, [path.join(root, "scripts", "check-tokens.mjs")], {
    cwd: root,
    encoding: "utf8",
  });
}

// The vendored three.js lands later (by design); the gate must never scan it.
check("the gate excludes vendored three.js literals from the scan", () => {
  const vendorExisted = fs.existsSync(vendorDir);
  if (!vendorExisted) fs.mkdirSync(vendorDir, { recursive: true });
  fs.writeFileSync(vendorProbe, "const colour = '#ff0000';\nconst size = '10px';\n");
  try {
    const result = runGate();
    assert.equal(
      result.status,
      0,
      `gate must exit 0 on a vendored file carrying literals — got status ${result.status}:\n${result.stderr}`
    );
  } finally {
    fs.rmSync(vendorProbe, { force: true });
    if (!vendorExisted) fs.rmSync(vendorDir, { force: true, recursive: true });
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
