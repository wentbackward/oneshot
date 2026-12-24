#!/usr/bin/env node
// check-tokens.test.mjs — scripts/check-tokens.mjs fails on colour literals
// in the product tree and exempts the token file and /vendor/ (ticket #279,
// dev-method extra). Hermetic: temporary roots from os.tmpdir(), cleaned up.
//
// Asserts:
//   - a hex literal planted in <tmp>/stillwater/src/fake.js makes
//     `node scripts/check-tokens.mjs <tmp>` exit non-zero;
//   - the token file itself and a /vendor/ file with the same literal pass;
//   - a missing root exits 0 and prints "nothing to scan";
//   - the real sandbox tree passes (only the exempt tokens.js exists under
//     stillwater/ at the time of this ticket).
//
// Run: node tests/check-tokens.test.mjs
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "scripts", "check-tokens.mjs");

if (!existsSync(script)) {
  console.error(`check-tokens.test: FAIL — missing ${path.relative(root, script)}`);
  process.exit(1);
}

const run = (...args) => {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  return { code: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
};

const problems = [];
const fail = (msg) => problems.push(msg);

const tmp = mkdtempSync(path.join(tmpdir(), "check-tokens-"));
try {
  // 1. A hex literal in the product tree fails the check.
  mkdirSync(path.join(tmp, "stillwater", "src"), { recursive: true });
  writeFileSync(path.join(tmp, "stillwater", "src", "fake.js"), "const c = '#ff0000';\n");
  let r = run(tmp);
  if (r.code === 0) fail("a hex literal in stillwater/src/fake.js did not fail the check");

  // 2. Exemptions: the token file itself and anything under /vendor/.
  rmSync(path.join(tmp, "stillwater", "src", "fake.js"));
  mkdirSync(path.join(tmp, "stillwater", "src", "design"), { recursive: true });
  mkdirSync(path.join(tmp, "stillwater", "vendor"), { recursive: true });
  writeFileSync(path.join(tmp, "stillwater", "src", "design", "tokens.js"), "export const x = '#0000ff';\n");
  writeFileSync(path.join(tmp, "stillwater", "vendor", "lib.js"), "const v = '#00ff00';\n");
  r = run(tmp);
  if (r.code !== 0) fail(`the token file and /vendor/ exemptions failed: ${r.out.trim()}`);

  // 3. A missing root prints "nothing to scan" and exits 0.
  r = run(path.join(tmp, "no-such-root"));
  if (r.code !== 0) fail(`a missing root exited ${r.code}, want 0`);
  if (!r.out.includes("nothing to scan")) fail(`a missing root did not print "nothing to scan" (got: ${r.out.trim()})`);

  // 4. The real sandbox tree passes.
  r = run(root);
  if (r.code !== 0) fail(`the real sandbox tree failed the check: ${r.out.trim()}`);

  // 5. Fix round 3 SHOULD I: the checker must not flag the setHSL METHOD
  //    (a word-boundary before hsl( ), so `setHSL(` no longer matches), but
  //    a true `hsl(...)` literal still fails.
  rmSync(path.join(tmp, "stillwater", "src", "design"), { recursive: true, force: true });
  writeFileSync(path.join(tmp, "stillwater", "src", "method.js"),
    "const c = new Color();\nc.setHSL(0.2, 0.3, 0.4);\n");
  r = run(tmp);
  if (r.code !== 0) fail(`a setHSL method call was flagged as a colour literal: ${r.out.trim()}`);
  writeFileSync(path.join(tmp, "stillwater", "src", "literal.js"),
    "const c = 'hsl(120, 50%, 50%)';\n");
  r = run(tmp);
  if (r.code === 0) fail("an hsl(...) colour literal did not fail the check");
  rmSync(path.join(tmp, "stillwater", "src", "literal.js"), { force: true });
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (problems.length > 0) {
  console.error(`check-tokens.test: FAIL (${problems.length} problem(s))`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("check-tokens.test: ok");