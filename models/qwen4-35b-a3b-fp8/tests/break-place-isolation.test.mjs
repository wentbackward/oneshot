// tests/break-place-isolation.test.mjs — ticket #329, review-309 round 3
// should-fix 2: the refused-lock seam in break-place.test.mjs had no gate
// launcher (the shell suite has shell-isolation.test.mjs for exactly this),
// so the gate never exercised the refused mode of this suite. This file
// runs the whole break/place suite through that refused mode — the
// MW_REFUSE_POINTER_LOCK=1 seam break-place.test.mjs reads — and requires
// a clean exit. The break/place proofs gate on the shell phase, not the
// lock, so the run is identical either way (docs/DECISIONS.md, #309); what
// this guards is the future edit that makes a proof lean on the lock: such
// an edit hangs or fails only in the refused child, and reddens here.
//
// The child wait follows shell-isolation.test.mjs (#323's measurement
// family): interval-based, one idle kill on the only hang signal a child
// gives — node:test streams one TAP line per finished proof, so silence is
// the hang. The refused break/place run measured 14.2 s on the review's
// machine; 90 s of idle leaves margin over its startup silence (the before
// hook's ready wait) and the gate's 300 s per-file timeout stays the
// absolute backstop.
//
// Hermetic like the suite it spawns: local static server, system Chrome,
// nothing downloaded at run time. Run from the sandbox folder:
//   node tests/break-place-isolation.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { BROWSER_SKIP_REASON } from "./world-harness.mjs";

const SUITE = path.resolve(import.meta.dirname, "break-place.test.mjs");
const SANDBOX = path.resolve(import.meta.dirname, "..");
const CHILD_IDLE_TIMEOUT_MS = 90_000;
const SEAM_MARKER = "MW_REFUSE_POINTER_LOCK=1: the lock-refusal seam armed for this run";

test("break-place: the whole suite passes on a lock-refusing browser, so a lock-leaning edit reddens here", { skip: BROWSER_SKIP_REASON }, async () => {
  // The child env scrubs the two runner markers node --test leaves in its
  // own process env (the shell-isolation.test.mjs lesson): inherited, they
  // flip the grandchild into the worker event protocol, which prints no TAP
  // summary for the parser below to read.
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
  // chunk boundary, and the summary line ("ℹ fail 0") then never matches
  // the parser below — a false proof failure that rides on pipe timing.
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
  // Anti-vacuity: the seam must actually have armed in the child, so the
  // refused run really ran the refused mode. A child that ignored the seam
  // would pass everything and prove nothing about isolation.
  assert.ok(out.includes(SEAM_MARKER),
    `the refused-lock run never armed the seam; the launcher proved nothing about isolation. Tail:\n${tail}`);
  const failMatch = out.match(/^ℹ fail (\d+)$/m);
  assert.equal(failMatch && Number(failMatch[1]), 0, `the refused-lock run failed a proof. Tail:\n${tail}`);
});
