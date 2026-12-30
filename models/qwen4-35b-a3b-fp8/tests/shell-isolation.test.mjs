// shell-isolation.test.mjs — ticket #306, code review round 4 should-fix 1
// and 2: on a browser that refuses the pointer lock, only the lock proofs
// drop (the ticket's skip clause), and the hover proof's refusal stub must
// not ride a reload into the reduced-motion run. This file runs the whole
// shell suite through that refused mode — the MW_REFUSE_POINTER_LOCK=1 seam
// shell.test.mjs reads — and requires a clean exit. Red first: before the
// isolation fix the child died at 'Tab from Resume' with a wrong reason —
// the skipped Escape proofs left no open menu, and the proof inherited the
// premise instead of establishing it.
//
// Hermetic like the suites it spawns: local static server, system Chrome,
// nothing downloaded at run time. Run from the sandbox folder:
//   node tests/shell-isolation.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { BROWSER_SKIP_REASON } from "./world-harness.mjs";

const SUITE = path.resolve(import.meta.dirname, "shell.test.mjs");
const SANDBOX = path.resolve(import.meta.dirname, "..");
// The refused run burns the lock proofs' acquire timeouts (~5 s each) on
// top of the normal suite. 55 s keeps the child inside the gate's 60 s
// per-file cap with margin for the parent's own startup.
const CHILD_TIMEOUT_MS = 55_000;

test("shell: the whole suite passes on a lock-refusing browser, so only the lock proofs drop", { skip: BROWSER_SKIP_REASON }, async () => {
  const child = spawn(process.execPath, [SUITE], {
    cwd: SANDBOX,
    env: { ...process.env, MW_REFUSE_POINTER_LOCK: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  const result = await new Promise((resolve) => {
    const timer = setTimeout(() => { child.kill("SIGKILL"); resolve({ timedOut: true, code: null }); }, CHILD_TIMEOUT_MS);
    child.on("close", (code) => { clearTimeout(timer); resolve({ timedOut: false, code }); });
  });
  const tail = out.slice(-4000);
  assert.ok(!result.timedOut, `the refused-lock suite run did not finish within ${CHILD_TIMEOUT_MS} ms`);
  assert.equal(result.code, 0, `the refused-lock suite run exited ${result.code}. Tail:\n${tail}`);
  // Anti-vacuity: the seam must actually have refused the lock, so the lock
  // proofs dropped through the skip clause. A child that ignored the seam
  // would pass everything and prove nothing about isolation.
  assert.ok(out.includes("pointer lock unavailable"),
    `the refused-lock run never dropped a lock proof; the seam did not take effect. Tail:\n${tail}`);
  const failMatch = out.match(/^ℹ fail (\d+)$/m);
  assert.equal(failMatch && Number(failMatch[1]), 0, `the refused-lock run failed a proof. Tail:\n${tail}`);
});
