// scripts/repro-328.mjs — bounded reproduction rig for ticket #328: the
// signal-wait flake family in the shell and help suites. Loops the
// Enter-on-New-world proof (its premise path and its body), the
// outline-colour proof's premise path and the help suite's F-key proof for
// a bounded trial count, under a synthetic load the rig spawns and always
// reaps. An in-page timeline records every phase/lock/menu transition and
// every blur, pointerlockchange and keydown event; a failing cycle dumps
// the timeline and names the mechanism that fired.
//
// Why the load: every measurement on record (review-326, the 311 rebase
// table, review-312 round 2) caught the family under load, and the help
// F-key proof passed on isolated reruns. The rig reproduces that condition
// with --workers busy-loop node processes (one core each) for the run's
// lifetime, then kills them on exit — including on signals.
//
// The gate does not run this file: checks.json globs tests/*.test.mjs. It
// is diagnostic tooling, the sibling of scripts/diagnose-r6.mjs; the
// bounded-trial evidence it produces rides the ticket.
//
// Hermetic: the shared local static server and system Chrome of
// world-harness.mjs, nothing downloaded at run time. Run from the sandbox
// folder:
//   node scripts/repro-328.mjs [--cycles 24] [--workers 6] [--mode both]
// Modes: newworld | outline | fkey | both (newworld + outline + fkey).

import { createWorldSession } from "../tests/world-harness.mjs";
import os from "node:os";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";

// The suite's own wait budgets, mirrored exactly so the rig times waits the
// way the proofs do (a different budget measures a different experiment).
const SEED_WAIT_MS = 15_000; // the New-world proof's seed wait
const RESUME_WAIT_MS = 10_000; // the New-world proof's phase+menu wait
const SUITE_PHASE_WAIT_MS = 8_000; // ensurePlaying's phase wait
const MENU_WAIT_MS = 8_000; // waitForMenu's default budget
const DRAIN_WAIT_MS = 8_000; // settleLockRequest's bounded drain
const LOCK_ACQUIRE_WAIT_MS = 2_500; // acquireLock's per-wait budget
const FLAG_WAIT_MS = 8_000; // the help F proof's fullscreen waits
const SAMPLER_INTERVAL_MS = 10; // the timeline's state sampler
const TIMELINE_CAP = 4000; // entries kept; oldest dropped past the cap

// --fixed-premise: the menu-open wait also waits for the pointer-lock
// release, the shape the suite's waitForMenu grew in the fix round. The
// base run measures the old shape; the fixed run measures the same cycles
// with the fix's premise — the A/B pair that attributes the failures.
const FIXED_PREMISE = process.argv.includes("--fixed-premise");

// --- load --------------------------------------------------------------------

// Spawns `count` busy-loop workers for `lifetimeMs` and returns the kill
// handle. The workers burn one core each — the measured failure condition
// was load peak 5.0 from other sessions; the rig reproduces the condition
// itself instead of waiting for a neighbour to provide it.
function startLoadWorkers(count, lifetimeMs) {
  const kids = [];
  const code =
    `const end = Date.now() + ${lifetimeMs};` +
    " while (Date.now() < end) { Math.sqrt(Math.random() * 1e9); }";
  for (let i = 0; i < count; i++) {
    kids.push(spawn(process.execPath, ["-e", code], { stdio: "ignore" }));
  }
  const kill = () => {
    for (const kid of kids) {
      try { kid.kill("SIGKILL"); } catch { /* already gone */ }
    }
  };
  process.on("exit", kill);
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => { kill(); process.exit(130); });
  }
  return kill;
}

// --- in-page instrumentation ---------------------------------------------------

// The lock-request tracker, the shell suite's own shape: counts unsettled
// requestPointerLock promises, call-through, dies with the navigation.
function lockTrackerScript() {
  if (window.__mwLockTracking) return;
  window.__mwLockTracking = true;
  window.__mwLockPending = 0;
  const native = HTMLCanvasElement.prototype.requestPointerLock;
  HTMLCanvasElement.prototype.requestPointerLock = function () {
    const request = native.apply(this, arguments);
    if (request && typeof request.then === "function") {
      window.__mwLockPending++;
      const done = () => { window.__mwLockPending--; };
      request.then(done, done);
    }
    return request;
  };
}

// The timeline: exact event records (keydown, pointerlockchange, blur) plus
// a state sampler over (phase, pointerLockElement, locked, menu hidden,
// unsettled lock promises). Self-contained: page.evaluate transfers function
// source only, so the tunables ride as arguments.
function timelineScript(cap, intervalMs) {
  window.__tl = [];
  window.__tlCap = cap;
  window.__tlRec = (kind, detail) => {
    if (window.__tl.length >= window.__tlCap) window.__tl.shift();
    window.__tl.push(Object.assign({ t: Math.round(performance.now()), kind }, detail ?? {}));
  };
  document.addEventListener("pointerlockchange", () => {
    window.__tlRec("lockchange", {
      el: document.pointerLockElement ? document.pointerLockElement.id : null,
      locked: window.mineworld.locked,
    });
  });
  window.addEventListener("blur", () => window.__tlRec("blur"));
  window.addEventListener("focus", () => window.__tlRec("focus"));
  window.addEventListener("keydown", (e) => window.__tlRec("keydown", { code: e.code }), true);
  window.__tlLast = "";
  window.__tlPoll = () => {
    const mw = window.mineworld;
    if (!mw) return;
    const snap = [
      mw.phase,
      document.pointerLockElement ? document.pointerLockElement.id : null,
      mw.locked,
      document.getElementById("pause").hidden,
      window.__mwLockPending ?? -1,
    ].join("|");
    if (snap !== window.__tlLast) {
      window.__tlLast = snap;
      const [phase, el, locked, pauseHidden, pending] = snap.split("|");
      window.__tlRec("state", {
        phase,
        el: el === "null" ? null : el,
        locked: locked === "true",
        pauseHidden: pauseHidden === "true",
        pending: Number(pending),
      });
    }
  };
  setInterval(window.__tlPoll, intervalMs);
}

async function instrument(page) {
  await page.evaluate(lockTrackerScript);
  await page.evaluate(timelineScript, TIMELINE_CAP, SAMPLER_INTERVAL_MS);
}

// --- wait mirrors (the suite's shapes, self-contained in the rig) --------------

async function waitForPhase(page, want, timeoutMs) {
  await page.waitForFunction(
    (w) => window.mineworld.phase === w,
    { timeout: timeoutMs, polling: 50 },
    want,
  );
}

async function waitForMenuOpen(page, timeoutMs = MENU_WAIT_MS) {
  await page.waitForFunction(
    () => document.getElementById("pause").hidden === false,
    { timeout: timeoutMs, polling: 50 },
  );
  if (FIXED_PREMISE) {
    // The fix's premise: the release event has landed before the caller acts.
    await page.waitForFunction(
      () => document.pointerLockElement === null,
      { timeout: timeoutMs, polling: 25 },
    );
  }
}

async function settleLockRequest(page) {
  await page.waitForFunction(
    () => window.__mwLockPending === 0,
    { timeout: DRAIN_WAIT_MS, polling: 25 },
  ).catch(() => {});
}

// --- failure dump and classification -------------------------------------------

let dumpSeq = 0;

// Reads the timeline and the live state, writes the timeline to a temp file,
// and names the mechanism: the last transition into paused, and the event
// that preceded it. The sampler runs at 10 ms and the event records are
// exact, so a re-pause always carries its trigger within one record.
async function dumpFailure(page, err, tag) {
  dumpSeq += 1;
  const dump = await page.evaluate(() => {
    const mw = window.mineworld;
    return {
      phase: mw.phase,
      el: document.pointerLockElement ? document.pointerLockElement.id : null,
      locked: mw.locked,
      pauseHidden: document.getElementById("pause").hidden,
      pending: window.__mwLockPending ?? -1,
      frames: mw.frames(),
      seed: mw.seed,
      timeline: window.__tl ?? [],
    };
  }).catch(() => ({ error: String(err) }));
  const file = path.join(os.tmpdir(), `repro-328-${process.pid}-${tag}-${dumpSeq}.json`);
  try { writeFileSync(file, JSON.stringify(dump, null, 1)); } catch { /* evidence nicety */ }

  const timeline = Array.isArray(dump.timeline) ? dump.timeline : [];
  // The mechanism: the last playing sample opens the window; the first
  // paused sample after it is the re-pause; the first event record inside
  // the window names the trigger (lock-loss, blur, Escape keydown). The
  // sampler runs at 10 ms and the event records are exact, so the trigger
  // is never older than one record.
  let cause = "no-repause-observed";
  let repauseAt = null;
  let pIdx = -1;
  for (let i = timeline.length - 1; i >= 0; i--) {
    if (timeline[i].kind === "state" && timeline[i].phase === "playing") { pIdx = i; break; }
  }
  if (pIdx >= 0) {
    for (let i = pIdx + 1; i < timeline.length; i++) {
      const e = timeline[i];
      if (e.kind !== "state" || e.phase !== "paused") continue;
      repauseAt = e.t;
      for (let j = i - 1; j > pIdx; j--) {
        const ev = timeline[j];
        if (ev.kind === "state") break;
        if (ev.kind === "lockchange") { cause = ev.el === null ? "lock-loss-after-action" : `lockchange-held(${ev.el})`; break; }
        if (ev.kind === "blur") { cause = "blur"; break; }
        if (ev.kind === "keydown") { cause = `keydown(${ev.code})`; break; }
      }
      break;
    }
  }
  // The gap between the last playing sample and the re-pause: how long the
  // resumed state survived before the trigger landed.
  const survivalMs = repauseAt !== null && pIdx >= 0 ? repauseAt - timeline[pIdx].t : null;
  return {
    error: String(err).split("\n")[0],
    file,
    cause,
    repauseAt,
    survivalMs,
    state: {
      phase: dump.phase, el: dump.el, locked: dump.locked,
      pauseHidden: dump.pauseHidden, pending: dump.pending, frames: dump.frames,
    },
    tail: timeline.slice(-12),
  };
}

// --- the cycles -------------------------------------------------------------------

// One Enter-on-New-world cycle: the proof's premise (ensurePaused: playing
// or start, Escape, menu open) and its body (focus New world, Enter, the
// seed wait, the phase+menu wait). The rich variant adds the suite's lock
// acquisition (canvas click, the acquireLock path) before the Escape, the
// state the lock proofs leave behind.
async function newWorldCycle(page, variant) {
  const t0 = Date.now();
  let phase = await page.evaluate(() => window.mineworld.phase);
  if (phase === "start") {
    await page.click("#play");
    await waitForPhase(page, "playing", SUITE_PHASE_WAIT_MS);
  } else if (phase === "paused") {
    await page.keyboard.press("Enter"); // Resume holds the focus
    await waitForPhase(page, "playing", SUITE_PHASE_WAIT_MS);
    await settleLockRequest(page);
  }
  if (variant === "rich") {
    await page.waitForFunction(
      () => document.pointerLockElement !== null,
      { timeout: LOCK_ACQUIRE_WAIT_MS, polling: 50 },
    ).catch(() => {});
    if ((await page.evaluate(() => document.pointerLockElement)) === null) {
      await page.mouse.click(450, 300);
      await page.waitForFunction(
        () => document.pointerLockElement !== null,
        { timeout: LOCK_ACQUIRE_WAIT_MS, polling: 50 },
      ).catch(() => {});
    }
  }
  await page.keyboard.press("Escape");
  await waitForMenuOpen(page);

  const seedBefore = await page.evaluate(() => window.mineworld.seed);
  await page.evaluate(() => document.getElementById("new-world").focus());
  const tEnter = Date.now();
  await page.keyboard.press("Enter");
  try {
    await page.waitForFunction(
      (s) => window.mineworld.seed !== s,
      { timeout: SEED_WAIT_MS, polling: 50 },
      seedBefore,
    );
    await page.waitForFunction(
      () => window.mineworld.phase === "playing" && document.getElementById("pause").hidden,
      { timeout: RESUME_WAIT_MS, polling: 50 },
    );
    return { ok: true, ms: Date.now() - t0, enterToDoneMs: Date.now() - tEnter };
  } catch (err) {
    return { ok: false, ms: Date.now() - t0, dump: await dumpFailure(page, err, `newworld-${variant}`) };
  }
}

// One outline-premise cycle. The suite-faithful start: the Tab proof leaves
// the pause menu open, so the outline proof's ensurePlaying takes the
// paused branch (Enter resume, drain) before its Escape. The cycle reaches
// that state first, then walks the ensurePaused path the proof runs on
// (its 8 s failures were premise waits — the phase wait after the Resume
// Enter, or the menu wait after the Escape).
async function outlinePremiseCycle(page) {
  const t0 = Date.now();
  try {
    // Prelude: reach the menu-open paused state the suite hands the proof.
    let phase = await page.evaluate(() => window.mineworld.phase);
    if (phase === "start") {
      await page.click("#play");
      await waitForPhase(page, "playing", SUITE_PHASE_WAIT_MS);
    }
    if (phase !== "paused") {
      await page.keyboard.press("Escape");
      await waitForMenuOpen(page);
    }
    // The ensurePaused cycle proper.
    phase = await page.evaluate(() => window.mineworld.phase);
    if (phase === "paused") {
      await page.keyboard.press("Enter"); // Resume holds the focus
      await waitForPhase(page, "playing", SUITE_PHASE_WAIT_MS);
      await settleLockRequest(page);
    }
    await page.keyboard.press("Escape");
    await waitForMenuOpen(page);
    const state = await page.evaluate(() => ({
      phase: window.mineworld.phase,
      active: document.activeElement ? document.activeElement.id : null,
      outlineColor: getComputedStyle(document.activeElement).outlineColor,
    }));
    const ok = state.phase === "paused" && state.active === "resume";
    return ok ? { ok: true, ms: Date.now() - t0 } : { ok: false, ms: Date.now() - t0, state, dump: await dumpFailure(page, new Error(`premise state ${JSON.stringify(state)}`), "outline") };
  } catch (err) {
    return { ok: false, ms: Date.now() - t0, dump: await dumpFailure(page, err, "outline") };
  }
}

// One F-key cycle, the help proof's shape: press F, wait for the DOM full
// screen (the branch decision), then — the pre-fix proof's move — read the
// hook flag right after the DOM settled. The rig records whether that read
// was stale (the flag not yet reconciled) on both the grant and the clear
// side, measures the reconciliation lag, and carries the flag lineage
// (before the press, right after it, after the DOM wait, after the flag
// wait) so an anomalous cycle names where the lineage broke. Runs in
// whatever phase the rig is in: the F handler is phase-independent, and
// the reloads would dominate the cycle time.
async function fKeyCycle(page) {
  const t0 = Date.now();
  const domBefore = await page.evaluate(() => Boolean(document.fullscreenElement));
  const flagBefore = await page.evaluate(() => window.mineworld.fullscreen);
  if (domBefore) {
    // Premise breach: a previous cycle left the full screen up. Clear it
    // through the product's own exit route and count the cycle as an
    // anomaly instead of measuring a tainted transition.
    await page.evaluate(() => document.exitFullscreen());
    await page.waitForFunction(() => !document.fullscreenElement, { timeout: FLAG_WAIT_MS, polling: 50 }).catch(() => {});
    return { ok: false, refused: false, anomaly: "dom-already-set", flagBefore, ms: Date.now() - t0 };
  }
  await page.keyboard.press("KeyF");
  const flagAfterPress1 = await page.evaluate(() => window.mineworld.fullscreen);
  let granted = true;
  const tDomSet = Date.now();
  try {
    await page.waitForFunction(() => Boolean(document.fullscreenElement), { timeout: FLAG_WAIT_MS, polling: 50 });
  } catch {
    granted = false; // the browser refused (the ticket's fallback clause)
  }
  const domSetMs = Date.now() - tDomSet;
  if (!granted) {
    await page.keyboard.press("KeyF"); // the refusal branch toggles the flag back
    return { ok: true, refused: true, flagBefore, flagAfterPress1, ms: Date.now() - t0 };
  }
  // The pre-fix read: the flag right after the DOM settled. Then the
  // fixed-shape read: wait for the flag itself, as the fixed proof does.
  const grantStaleRead = await page.evaluate(() => window.mineworld.fullscreen);
  const grantLag = await measureFlagLag(page, true);
  const flagAfterGrantWait = await page.evaluate(() => window.mineworld.fullscreen);
  await page.keyboard.press("KeyF");
  const flagAfterPress2 = await page.evaluate(() => window.mineworld.fullscreen);
  let cleared = true;
  const tDomClear = Date.now();
  try {
    await page.waitForFunction(() => !document.fullscreenElement, { timeout: FLAG_WAIT_MS, polling: 50 });
  } catch {
    cleared = false;
  }
  const domClearMs = Date.now() - tDomClear;
  const clearStaleRead = cleared ? await page.evaluate(() => window.mineworld.fullscreen) : null;
  const clearLag = cleared ? await measureFlagLag(page, false) : null;
  const flagAfterClearWait = cleared ? await page.evaluate(() => window.mineworld.fullscreen) : null;
  return {
    ok: granted && cleared && grantLag !== null && (!cleared || clearLag !== null),
    refused: false,
    grantStale: grantStaleRead !== true,
    clearStale: cleared && clearStaleRead !== false,
    grantFixedStale: grantLag === null || flagAfterGrantWait !== true,
    clearFixedStale: !cleared || clearLag === null || flagAfterClearWait !== false,
    grantLagMs: grantLag,
    clearLagMs: clearLag,
    lineage: {
      flagBefore, flagAfterPress1, domSetMs,
      grantStaleRead, flagAfterGrantWait,
      flagAfterPress2, domClearMs, clearStaleRead, flagAfterClearWait,
    },
    ms: Date.now() - t0,
  };
}

// The reconciliation lag: milliseconds from "now" until the hook flag
// equals `want`, polled at 5 ms. Null when the flag never reconciled
// inside the budget — the fixed-shape read failing, which is a failure,
// not a measurement.
async function measureFlagLag(page, want) {
  const t0 = Date.now();
  try {
    await page.waitForFunction(
      (w) => window.mineworld.fullscreen === w,
      { timeout: FLAG_WAIT_MS, polling: 5 },
      want,
    );
    return Date.now() - t0;
  } catch {
    return null;
  }
}

// --- the run ---------------------------------------------------------------------

const args = process.argv.slice(2);
function argNum(name, dflt) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : dflt;
}
const CYCLES = argNum("cycles", 24);
const WORKERS = argNum("workers", 6);
const MODE = (() => {
  const i = args.indexOf("--mode");
  return i >= 0 ? args[i + 1] : "both";
})();

if (!Number.isInteger(CYCLES) || CYCLES < 1) throw new Error("--cycles must be a positive integer");
if (!["newworld", "outline", "fkey", "both"].includes(MODE)) throw new Error(`unknown --mode "${MODE}"`);

const loadKill = WORKERS > 0 ? startLoadWorkers(WORKERS, 60 * 60 * 1000) : null;
const loadStart = os.loadavg()[0];
console.log(`== repro-328 == mode=${MODE} cycles=${CYCLES} workers=${WORKERS} loadavg(start)=${loadStart.toFixed(2)} nproc=${os.cpus().length}`);

const session = await createWorldSession({ width: 900, height: 600 });
try {
  await session.openWorld({ presentation: false });
  await instrument(session.page);

  let loadMax = loadStart;
  const sampleLoad = () => { loadMax = Math.max(loadMax, os.loadavg()[0]); };
  const results = { newWorldPlain: [], newWorldRich: [], outline: [], fKey: [] };

  const runCycles = async (bucket, label, cycleFn) => {
    for (let i = 0; i < CYCLES; i++) {
      sampleLoad();
      const r = await cycleFn(session.page);
      results[bucket].push(r);
      if (r.anomaly) {
        console.log(`${label} cycle ${i + 1}/${CYCLES}: anomaly ${r.anomaly} (flagBefore=${r.flagBefore}) ${r.ms} ms`);
        // The cycle cleared the full screen through the product's own exit
        // route; continue on the same page.
      } else if (!r.ok) {
        console.log(`${label} cycle ${i + 1}/${CYCLES}: FAIL after ${r.ms} ms — ${r.dump.cause} (survival ${r.dump.survivalMs} ms) ${r.dump.error}`);
        console.log(`${label}   state ${JSON.stringify(r.dump.state)} tail ${JSON.stringify(r.dump.tail)}`);
        console.log(`${label}   timeline: ${r.dump.file}`);
        // Recover on a clean page: the navigation wipes the trackers and
        // the timeline with them, so both go back in.
        await session.reloadWorld({ presentation: false });
        await instrument(session.page);
      } else if (r.refused) {
        console.log(`${label} cycle ${i + 1}/${CYCLES}: refused (browser declined full screen) ${r.ms} ms`);
      } else if (r.grantStale || r.clearStale || r.grantFixedStale || r.clearFixedStale) {
        console.log(`${label} cycle ${i + 1}/${CYCLES}: stale read (grant=${r.grantStale} clear=${r.clearStale} fixedGrant=${r.grantFixedStale} fixedClear=${r.clearFixedStale}) ${r.ms} ms lineage ${JSON.stringify(r.lineage)}`);
      } else {
        console.log(`${label} cycle ${i + 1}/${CYCLES}: ok ${r.ms} ms` +
          (r.grantLagMs !== undefined ? ` grantLag=${r.grantLagMs} ms clearLag=${r.clearLagMs} ms` : ""));
      }
    }
  };

  if (MODE === "newworld" || MODE === "both") {
    await runCycles("newWorldPlain", "newworld-plain", () => newWorldCycle(session.page, "plain"));
    await runCycles("newWorldRich", "newworld-rich", () => newWorldCycle(session.page, "rich"));
  }
  if (MODE === "outline" || MODE === "both") {
    await runCycles("outline", "outline-premise", () => outlinePremiseCycle(session.page));
  }
  if (MODE === "fkey" || MODE === "both") {
    await runCycles("fKey", "fkey", () => fKeyCycle(session.page));
  }

  // Summary.
  const tally = (list, pred) => list.filter(pred).length;
  const nw = (bucket) => {
    const list = results[bucket];
    return `${list.length} cycles, ${tally(list, (r) => r.ok)} ok, ${tally(list, (r) => !r.ok)} fail`;
  };
  console.log("== summary ==");
  if (MODE === "newworld" || MODE === "both") {
    console.log(`newworld plain: ${nw("newWorldPlain")}`);
    console.log(`newworld rich:  ${nw("newWorldRich")}`);
    for (const [bucket, list] of [["plain", results.newWorldPlain], ["rich", results.newWorldRich]]) {
      const causes = {};
      for (const r of list) if (!r.ok) causes[r.dump.cause] = (causes[r.dump.cause] ?? 0) + 1;
      if (Object.keys(causes).length) console.log(`  ${bucket} failure causes: ${JSON.stringify(causes)}`);
      const lags = list.filter((r) => r.ok).map((r) => r.enterToDoneMs);
      if (lags.length) console.log(`  ${bucket} enter->done ms: min ${Math.min(...lags)} med ${lags.sort((a, b) => a - b)[Math.floor(lags.length / 2)]} max ${Math.max(...lags)}`);
    }
  }
  if (MODE === "outline" || MODE === "both") {
    console.log(`outline premise: ${nw("outline")}`);
  }
  if (MODE === "fkey" || MODE === "both") {
    const list = results.fKey;
    const refusals = tally(list, (r) => r.refused);
    const anomalies = tally(list, (r) => r.anomaly);
    const run = list.filter((r) => !r.refused && !r.anomaly);
    console.log(`fkey: ${list.length} cycles, ${refusals} refusals, ${anomalies} anomalies, ${run.length} granted runs,` +
      ` old-shape grant-stale ${tally(run, (r) => r.grantStale)}, clear-stale ${tally(run, (r) => r.clearStale)},` +
      ` fixed-shape grant-stale ${tally(run, (r) => r.grantFixedStale)}, clear-stale ${tally(run, (r) => r.clearFixedStale)}`);
    const gl = run.map((r) => r.grantLagMs).filter((v) => v !== null);
    const cl = run.map((r) => r.clearLagMs).filter((v) => v !== null);
    if (gl.length) console.log(`  flag lag after DOM settle (ms): grant min ${Math.min(...gl)} med ${gl.sort((a, b) => a - b)[Math.floor(gl.length / 2)]} max ${Math.max(...gl)}`);
    if (cl.length) console.log(`  flag lag after DOM settle (ms): clear min ${Math.min(...cl)} med ${cl.sort((a, b) => a - b)[Math.floor(cl.length / 2)]} max ${Math.max(...cl)}`);
  }
  console.log(`loadavg(start)=${loadStart.toFixed(2)} max=${loadMax.toFixed(2)} end=${os.loadavg()[0].toFixed(2)}`);
} finally {
  await session.close();
  if (loadKill) loadKill();
}
