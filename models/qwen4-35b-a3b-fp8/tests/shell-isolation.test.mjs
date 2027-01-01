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
// Ticket #323 rebuilt the child wait. The old form was one fixed 55 s
// wall-clock cap: on a loaded machine the refused suite legitimately runs
// past it (measured 91 s at load 40+, 122.8 s at load ~50, ~137 s at load
// 61 and past 140 s at load 70+ on this machine) and the cap reddened a
// healthy child. A fixed total cap can only ever fire before the gate's own
// 300 s per-file timeout, so it trades recovered runs for no protection:
// the gate is the absolute backstop for a child that overruns everything.
// The replacement is interval-based and watches the one signal a child
// actually controls — output. node:test streams one TAP line per finished
// proof, so a child that goes silent for longer than the idle cap is hung
// (a deadlocked renderer, a zombie browser) and is killed with an "idle"
// reason, while a merely slow child runs to completion. The idle cap is
// sized from measurement on this machine: the widest legitimate silence is
// a 32.3 s proof at load ~50, ~71 s at load 90+, plus the startup silence
// of the before hook and the first proof (ready wait up to its 45 s budget
// plus the first proof) — 90 s keeps margin over both. Recorded in
// docs/DECISIONS.md (#323).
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
const CHILD_IDLE_TIMEOUT_MS = 90_000;

test("shell: the whole suite passes on a lock-refusing browser, so only the lock proofs drop", { skip: BROWSER_SKIP_REASON }, async () => {
  // The child env scrubs the two runner markers node --test leaves in its
  // own process env: inherited, they flip the grandchild into the worker
  // event protocol, which prints no TAP summary for the parser below to
  // read (the run passes and the wrapper still reddens).
  const childEnv = { ...process.env, MW_REFUSE_POINTER_LOCK: "1" };
  delete childEnv.NODE_TEST_CONTEXT;
  delete childEnv.NODE_TEST_WORKER_ID;
  const child = spawn(process.execPath, [SUITE], {
    cwd: SANDBOX,
    env: childEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  // Chunks arrive as Buffers and concatenate to a string only at the end:
  // decoding per chunk splits every multi-byte character that lands on a
  // chunk boundary, and the summary line ("ℹ fail 0") then never matches the
  // parser below — a false proof failure that rides on pipe timing.
  const chunks = [];
  const result = await new Promise((resolve) => {
    let idleTimer;
    const finish = (outcome) => {
      clearTimeout(idleTimer);
      resolve(outcome);
    };
    // Any output is progress: node:test streams one TAP line per finished
    // proof, so silence is the only reliable hang signal a child gives.
    const armIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        child.kill("SIGKILL");
        finish({ timedOut: true, reason: `no output for ${CHILD_IDLE_TIMEOUT_MS} ms (hung child)`, code: null });
      }, CHILD_IDLE_TIMEOUT_MS);
    };
    const onData = (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      armIdle();
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("close", (code) => finish({ timedOut: false, code }));
    // Arm the first idle window: a child that never prints anything.
    armIdle();
  });
  const out = Buffer.concat(chunks).toString("utf8");
  const tail = out.slice(-4000);
  assert.ok(!result.timedOut, `the refused-lock suite run was killed: ${result.reason}. Tail:\n${tail}`);
  assert.equal(result.code, 0, `the refused-lock suite run exited ${result.code}. Tail:\n${tail}`);
  // Anti-vacuity: the seam must actually have refused the lock, so the lock
  // proofs dropped through the skip clause. A child that ignored the seam
  // would pass everything and prove nothing about isolation.
  assert.ok(out.includes("pointer lock unavailable"),
    `the refused-lock run never dropped a lock proof; the seam did not take effect. Tail:\n${tail}`);
  const failMatch = out.match(/^ℹ fail (\d+)$/m);
  assert.equal(failMatch && Number(failMatch[1]), 0, `the refused-lock run failed a proof. Tail:\n${tail}`);
});
