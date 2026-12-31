// fullscreen.test.mjs — ticket #319: full screen (the F key and the
// visible world-HUD button, STANDARDS.md §4.3), the touch-screen pause
// button (§4.1.2) and the controls registry the Help screen (ticket 307)
// documents from. The proofs drive the real product: F and clicks on the
// start screen, the HUD buttons and a tapped pause button, with the state
// read back through the window.mineworld hook and document.fullscreenElement.
//
// Measured in this gate's headless Chrome before the proofs were written:
// - requestFullscreen() succeeds headless and fires fullscreenchange; the
//   viewport size does not change, so the resize handler's output is read
//   through the canvas drawing buffer and the camera aspect.
// - Entering full screen keeps the pointer lock; leaving it drops the lock
//   (lock:lost measured before fs:off). The product's lock-loss rule then
//   pauses the game — the spec's response to a lock exit (§4.3). The F
//   proof therefore accepts the two settled outcomes after an exit: still
//   playing (the lock was kept) or paused with the menu open (the lock was
//   dropped). Both are honest; anything else is a defect.
// - Touch emulation (page.emulate with hasTouch) flips (pointer: coarse)
//   and navigator.maxTouchPoints, so the CSS-gated touch pause button is
//   reachable by a real tap; page.tap fires the click handlers.
//
// The pointer lock is not required for any proof here: the F key and the
// buttons work locked or not. The lock-dependent premise (entering full
// screen never pauses a locked game) skips through the ticket's clause
// when the browser refuses the lock, like the shell suite.
//
// Ticket #310 folded two input carries into this suite: the held-F repeat
// guard (review-319) and the transition-window guard (review-307), proved
// through request counters that delegate to the native methods. The suite's
// wait budgets are the named harness exports (READY/FRAME/FULLSCREEN/
// PHASE/LOCK_TIMEOUT_MS), never bare numbers (the review-319 carry).
//
// Hermetic: the shared local static server and system Chrome of
// world-harness.mjs, nothing downloaded at run time. Run from the sandbox
// folder:  node tests/fullscreen.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  createWorldSession,
  BROWSER_SKIP_REASON,
  PAGE,
  READY_TIMEOUT_MS,
  FRAME_TIMEOUT_MS,
  FULLSCREEN_TIMEOUT_MS,
  PHASE_TIMEOUT_MS,
  LOCK_TIMEOUT_MS,
} from "./world-harness.mjs";

const LOCK_SKIP_REASON =
  "pointer lock unavailable: the headless browser refused the capture, so the locked-premise proof is dropped (docs/DECISIONS.md)";

// The refused-lock stub, the one shell.test.mjs and look.test.mjs install:
// it goes in before the first load, so every navigation of the page keeps
// behaving like the refusing browser.
function refusePointerLock() {
  window.__nativeRequestPointerLock = HTMLCanvasElement.prototype.requestPointerLock;
  HTMLCanvasElement.prototype.requestPointerLock = function () {
    return Promise.reject(new DOMException("refused for the test", "NotAllowedError"));
  };
}

// Opens a dedicated auxiliary page on the session's browser: the lock
// refusal stub rides before the first load (the corner-hover proof pattern
// of shell.test.mjs), and the touch proofs add the emulated touch device.
// Console and page errors join the run's collectors, so the error guard at
// the end still sees them.
async function openAuxPage(session, { touch = false } = {}) {
  const page = await session.browser.newPage();
  page.on("console", (msg) => {
    if (msg.type() === "error") session.consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => session.pageErrors.push(String(err)));
  await page.evaluateOnNewDocument(refusePointerLock);
  if (touch) {
    await page.emulate({
      name: "touch-device",
      userAgent:
        "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
      viewport: { width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
    });
  } else {
    await page.setViewport({ width: 900, height: 600 });
  }
  await page.goto(session.baseUrl + PAGE, { waitUntil: "load", timeout: 30_000 });
  await page.waitForFunction("window.mineworld && window.mineworld.ready === true", {
    timeout: READY_TIMEOUT_MS,
  });
  // Simulation-only like the shell proofs: these are about the furniture,
  // not the pixels.
  await page.evaluate(() => window.mineworld.setPresentation(false));
  await page.waitForFunction("window.mineworld.frames() >= 2", { timeout: FRAME_TIMEOUT_MS });
  return page;
}

// Waits until the full screen state lands (the transition is asynchronous).
async function waitForFullscreen(page, on, timeoutMs = FULLSCREEN_TIMEOUT_MS) {
  await page.waitForFunction(
    (want) => Boolean(document.fullscreenElement) === want,
    { timeout: timeoutMs, polling: 50 },
    on,
  );
}

// Counts the full screen requests the product makes (the ticket #310 input
// carries). The wrappers delegate to the native methods, so the browser's
// real behaviour — and the fullscreenchange reconciliation — stay
// untouched; only the call counts are new. Installed per proof, restored
// in the proof's finally.
async function installFullscreenCounters(page) {
  await page.evaluate(() => {
    window.__fsCounters = { enter: 0, exit: 0 };
    const root = document.documentElement;
    window.__nativeRequestFullscreen = root.requestFullscreen.bind(root);
    root.requestFullscreen = function () {
      window.__fsCounters.enter += 1;
      return window.__nativeRequestFullscreen();
    };
    window.__nativeExitFullscreen = document.exitFullscreen.bind(document);
    document.exitFullscreen = function () {
      window.__fsCounters.exit += 1;
      return window.__nativeExitFullscreen();
    };
  });
}

async function readFullscreenCounts(page) {
  return page.evaluate(() => ({ ...window.__fsCounters }));
}

async function restoreFullscreenCounters(page) {
  await page.evaluate(() => {
    if (window.__nativeRequestFullscreen) {
      document.documentElement.requestFullscreen = window.__nativeRequestFullscreen;
    }
    if (window.__nativeExitFullscreen) {
      document.exitFullscreen = window.__nativeExitFullscreen;
    }
    delete window.__fsCounters;
  });
}

// Waits until the canvas drawing buffer and the camera aspect track the
// window size — the #305 resize proof extended over the full screen route
// (the resize handler writes all three).
async function waitForCanvasTracksViewport(page, width, height, timeoutMs = FRAME_TIMEOUT_MS) {
  await page.waitForFunction(
    ([w, h]) => {
      const canvas = document.getElementById("scene");
      const dpr = devicePixelRatio;
      return (
        canvas.width === Math.floor(w * dpr) &&
        canvas.height === Math.floor(h * dpr) &&
        Math.abs(window.mineworld.stage.camera.aspect - w / h) < 1e-6
      );
    },
    { timeout: timeoutMs, polling: 50 },
    [width, height],
  );
}

// Bridges back to the playing phase whatever an earlier proof left open
// (the full screen exit may have paused through the lock-loss rule).
async function ensurePlaying(page) {
  const phase = await page.evaluate(() => window.mineworld.phase);
  if (phase === "paused") {
    await page.keyboard.press("Enter"); // Resume holds the focus when the menu opens
    await page.waitForFunction(() => window.mineworld.phase === "playing", { timeout: PHASE_TIMEOUT_MS, polling: 50 });
  }
  assert.equal(await page.evaluate(() => window.mineworld.phase), "playing");
}

let session;

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  session = await createWorldSession({ width: 900, height: 600 });
  await session.openWorld({ presentation: false });
});

after(async () => {
  if (session) await session.close();
});

// --- the controls registry ---------------------------------------------------

// Criterion: "The controls list Help needs is exposed through a named hook
// (a controls registry or a documented list module), so #307 documents
// from the product's own declaration instead of hardcoding around it."
// The hook hands out the registry; the start screen summary renders from
// the same declaration, so the two can never drift apart.
test("fullscreen: the controls hook declares every control and the start screen renders the registry", { skip: BROWSER_SKIP_REASON }, async () => {
  const info = await session.page.evaluate(() => {
    const rows = {};
    for (const li of document.querySelectorAll("#start .controls [data-control]")) {
      rows[li.dataset.control] = li.textContent.trim();
    }
    return { controls: window.mineworld.controls, rows };
  });
  assert.ok(Array.isArray(info.controls), "window.mineworld.controls must be an array");
  assert.ok(info.controls.length >= 5, `the registry must declare the current controls, found ${info.controls.length}`);
  const ids = info.controls.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, `the registry carries duplicate ids: ${ids.join(", ")}`);
  for (const control of info.controls) {
    assert.equal(typeof control.id, "string");
    assert.ok(control.id.length > 0, "a registry entry needs an id");
    assert.equal(typeof control.label, "string");
    assert.ok(control.label.length > 0, `the ${control.id} entry needs a label`);
  }
  for (const id of ["walk", "jump", "look", "pause", "fullscreen", "touch-pause"]) {
    assert.ok(ids.includes(id), `the registry must declare the ${id} control`);
  }
  const touchPause = info.controls.find((c) => c.id === "touch-pause");
  assert.equal(touchPause.touch, true, "the touch-only entry must carry the touch flag");
  for (const control of info.controls) {
    if (control.touch) continue;
    assert.equal(info.rows[control.id], control.label,
      `the start screen must render the ${control.id} row from the registry`);
  }
  assert.equal(info.rows["touch-pause"], undefined,
    "the touch-only row stays out of the desktop start screen summary");
});

// --- the F key -----------------------------------------------------------------

// Criterion: "The F key toggles full screen ... Both routes work from
// keyboard and mouse alone ... No console errors on any route." Entering
// full screen never pauses: measured, the lock survives the entry, so the
// playing phase must hold through it.
test("fullscreen: F toggles full screen in play and entering never pauses the game", { skip: BROWSER_SKIP_REASON }, async (t) => {
  const page = session.page;
  // Ticket #307 widened the F route: the F key toggles full screen from the
  // start screen too (the Help screen's criterion presses it there), and
  // help.test.mjs owns that proof. This suite's premise is the playing
  // phase, so no pre-Play press rides here any more.
  await session.play();
  // The locked premise of the "never pauses" half: wait for the lock Play
  // requested to land; a refusing browser drops the proof (the ticket's
  // skip clause, the shell suite's pattern).
  const lockHeld = await page
    .waitForFunction(() => window.mineworld.locked === true, { timeout: LOCK_TIMEOUT_MS, polling: 50 })
    .then(() => true)
    .catch(() => false);
  if (!lockHeld) {
    t.skip(LOCK_SKIP_REASON);
    return;
  }
  await page.keyboard.press("KeyF");
  await waitForFullscreen(page, true);
  const entered = await page.evaluate(() => ({
    phase: window.mineworld.phase,
    pauseHidden: document.getElementById("pause").hidden,
  }));
  assert.equal(entered.phase, "playing", "entering full screen must not pause the game");
  assert.ok(entered.pauseHidden, "the pause menu must stay closed through the full screen entry");
  // Back out through F. Settled outcome, both honest (see the header):
  // playing when the exit kept the lock, paused with the menu open when
  // this browser dropped it — the product's lock-loss rule answering a
  // lock exit, exactly as STANDARDS.md §4.3 asks.
  await page.keyboard.press("KeyF");
  await waitForFullscreen(page, false);
  const before = await page.evaluate(() => window.mineworld.frames());
  await page.waitForFunction((n) => window.mineworld.frames() > n, { timeout: FRAME_TIMEOUT_MS, polling: 50 }, before);
  const exited = await page.evaluate(() => ({
    phase: window.mineworld.phase,
    pauseHidden: document.getElementById("pause").hidden,
  }));
  if (exited.phase === "playing") {
    assert.ok(exited.pauseHidden, "the menu must stay closed when the exit kept the game playing");
  } else {
    assert.equal(exited.phase, "paused",
      `the settled phase must be playing or paused, got "${exited.phase}"`);
    assert.ok(!exited.pauseHidden,
      "a paused exit (the lock-loss rule) must have opened the pause menu");
  }
});

// --- the input carries folded into ticket #310 ---------------------------------

// Carry from the #319 code review: "the F handler lacks an event.repeat
// guard; holding F re-fires the toggle on every repeat." A held key
// delivers auto-repeat keydowns with the repeat flag set; the product must
// fire the toggle once per press, not once per repeat. The counter proves
// it: without the guard the first repeat already calls exitFullscreen.
test("fullscreen: a held F fires the toggle once and its auto-repeats change nothing", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePlaying(page);
  // Premise: the windowed state, so the first press enters.
  if (await page.evaluate(() => Boolean(document.fullscreenElement))) {
    await page.keyboard.press("KeyF");
    await waitForFullscreen(page, false);
  }
  await installFullscreenCounters(page);
  try {
    await page.keyboard.press("KeyF");
    await waitForFullscreen(page, true);
    assert.deepEqual(await readFullscreenCounts(page), { enter: 1, exit: 0 },
      "one press requests full screen once");
    // The hold: three auto-repeat keydowns land in the session.
    const f0 = await page.evaluate(() => window.mineworld.frames());
    await page.evaluate(() => {
      for (let i = 0; i < 3; i++) {
        window.dispatchEvent(new KeyboardEvent("keydown", {
          code: "KeyF",
          repeat: true,
          bubbles: true,
          cancelable: true,
        }));
      }
    });
    await page.waitForFunction((n) => window.mineworld.frames() > n, {
      timeout: FRAME_TIMEOUT_MS,
      polling: 50,
    }, f0);
    assert.deepEqual(await readFullscreenCounts(page), { enter: 1, exit: 0 },
      "the auto-repeats of a held F must not fire the toggle again");
    assert.ok(await page.evaluate(() => Boolean(document.fullscreenElement)),
      "the full screen state must survive the hold");
    // The release: a fresh press exits, once.
    await page.keyboard.press("KeyF");
    await waitForFullscreen(page, false);
    assert.deepEqual(await readFullscreenCounts(page), { enter: 1, exit: 1 });
  } finally {
    await restoreFullscreenCounters(page);
  }
});

// Carry from the review-307 round 1: two F keydowns inside one transition
// window both read the null fullscreenElement and request full screen; the
// end state then follows the press parity, not the last intent. The
// product swallows presses while a transition is in flight and clears the
// guard on fullscreenchange or promise settle.
test("fullscreen: two presses inside one transition window request full screen once", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePlaying(page);
  if (await page.evaluate(() => Boolean(document.fullscreenElement))) {
    await page.keyboard.press("KeyF");
    await waitForFullscreen(page, false);
  }
  await installFullscreenCounters(page);
  try {
    // Two synchronous presses in one task: the transition from the first
    // is still in flight when the second reads document.fullscreenElement.
    await page.evaluate(() => {
      for (let i = 0; i < 2; i++) {
        window.dispatchEvent(new KeyboardEvent("keydown", {
          code: "KeyF",
          bubbles: true,
          cancelable: true,
        }));
      }
    });
    await waitForFullscreen(page, true);
    const f0 = await page.evaluate(() => window.mineworld.frames());
    await page.waitForFunction((n) => window.mineworld.frames() > n, {
      timeout: FRAME_TIMEOUT_MS,
      polling: 50,
    }, f0);
    assert.deepEqual(await readFullscreenCounts(page), { enter: 1, exit: 0 },
      "the second press inside the transition window must be swallowed");
    const settled = await page.evaluate(() => ({
      fs: Boolean(document.fullscreenElement),
      flag: window.mineworld.fullscreen,
    }));
    assert.ok(settled.fs && settled.flag,
      "the end state must follow the last intent, not the press parity");
    await page.keyboard.press("KeyF");
    await waitForFullscreen(page, false);
    assert.deepEqual(await readFullscreenCounts(page), { enter: 1, exit: 1 });
  } finally {
    await restoreFullscreenCounters(page);
  }
});

// Criterion: "Exiting full screen restores the canvas to window size and
// the resize handler still tracks (extends the #305 resize proof)." The
// viewport changes inside full screen prove the handler tracks there too;
// leaving it restores the windowed size. This headless Chrome holds the
// viewport size across the full screen transition (measured), so the
// buffer and the camera aspect are the honest witnesses.
test("fullscreen: the resize handler tracks through full screen and the exit restores the window size", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePlaying(page);
  if (!(await page.evaluate(() => Boolean(document.fullscreenElement)))) {
    await page.keyboard.press("KeyF");
    await waitForFullscreen(page, true);
  }
  // A viewport change inside full screen: the drawing buffer and the
  // camera aspect must follow while the full screen state holds.
  await page.setViewport({ width: 720, height: 460 });
  await page.waitForFunction(() => innerWidth === 720 && innerHeight === 460, { timeout: FRAME_TIMEOUT_MS });
  await waitForCanvasTracksViewport(page, 720, 460);
  assert.ok(await page.evaluate(() => Boolean(document.fullscreenElement)),
    "the resize proof must run inside the full screen state");
  // Leaving full screen restores the windowed size; the handler tracks it.
  await page.keyboard.press("KeyF");
  await waitForFullscreen(page, false);
  await page.setViewport({ width: 900, height: 600 });
  await page.waitForFunction(() => innerWidth === 900 && innerHeight === 600, { timeout: FRAME_TIMEOUT_MS });
  await waitForCanvasTracksViewport(page, 900, 600);
  const before = await page.evaluate(() => window.mineworld.frames());
  await page.waitForFunction((n) => window.mineworld.frames() > n, { timeout: FRAME_TIMEOUT_MS, polling: 50 }, before);
  assert.equal(await page.evaluate(() => Boolean(document.fullscreenElement)), false,
    "the full screen state must stay exited after the frames advanced");
});

// --- the visible full screen button --------------------------------------------

// Criterion: "a visible button toggles it too ... Both routes work from
// keyboard and mouse alone." The button proof runs on the documented
// lock-refusal path (the corner-hover pattern of shell.test.mjs): under a
// held lock the cursor is captured and a click cannot reach the corner.
// The touch pause button's absence on a fine pointer is proven here too —
// the two halves of the same furniture rule.
test("fullscreen: the visible HUD button toggles full screen and the touch pause button stays hidden on a fine pointer", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = await openAuxPage(session);
  try {
    await page.click("#play");
    await page.waitForFunction(() => window.mineworld.phase === "playing", { timeout: PHASE_TIMEOUT_MS, polling: 50 });
    assert.equal(await page.evaluate(() => document.pointerLockElement), null,
      "the refused stub keeps the game lock-free for the click proof");
    const furniture = await page.evaluate(() => {
      const fullScreen = document.getElementById("fullscreen");
      const touchPause = document.getElementById("touch-pause");
      const box = fullScreen.getBoundingClientRect();
      return {
        coarse: matchMedia("(pointer: coarse)").matches,
        fullScreenDisplay: getComputedStyle(fullScreen).display,
        fullScreenBox: [box.width, box.height],
        touchPauseDisplay: getComputedStyle(touchPause).display,
      };
    });
    assert.equal(furniture.coarse, false, "the premise: this page reports a fine pointer");
    assert.notEqual(furniture.fullScreenDisplay, "none", "the Full screen button must be visible in play");
    assert.ok(furniture.fullScreenBox[0] > 0 && furniture.fullScreenBox[1] > 0,
      `the Full screen button must have a box, got ${furniture.fullScreenBox}`);
    assert.equal(furniture.touchPauseDisplay, "none",
      "the touch pause button stays hidden without a coarse pointer");
    await page.click("#fullscreen");
    await waitForFullscreen(page, true);
    assert.equal(await page.evaluate(() => window.mineworld.phase), "playing",
      "the button toggles full screen without pausing the game");
    await page.click("#fullscreen");
    await waitForFullscreen(page, false);
    assert.ok(await page.evaluate(() => document.getElementById("pause").hidden),
      "the toggle must not open the pause menu");
  } finally {
    await page.close();
  }
});

// --- the touch pause button ------------------------------------------------------

// Criterion: "Touch screens get a visible pause button that opens the
// pause menu (4.1.2). It is reachable, activates by touch, and the menu
// behaves exactly as the keyboard route." The emulated touch device flips
// (pointer: coarse) (measured), so the CSS gate opens the button and the
// tap is a real touch activation.
test("fullscreen: the touch pause button appears on a touch screen, opens the menu by tap and Resume behaves the same", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = await openAuxPage(session, { touch: true });
  try {
    const coarse = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
    assert.equal(coarse, true, "the premise: the emulated device reports a coarse pointer");
    await page.tap("#play");
    await page.waitForFunction(() => window.mineworld.phase === "playing", { timeout: PHASE_TIMEOUT_MS, polling: 50 });
    const button = await page.evaluate(() => {
      const el = document.getElementById("touch-pause");
      const r = el.getBoundingClientRect();
      return {
        display: getComputedStyle(el).display,
        box: [r.width, r.height],
        inView: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth,
      };
    });
    assert.notEqual(button.display, "none", "the touch pause button must be visible on a touch screen");
    assert.ok(button.box[0] >= 40 && button.box[1] >= 40,
      `the touch target must be finger-sized, got ${button.box[0]}x${button.box[1]}`);
    assert.ok(button.inView, "the touch pause button must sit inside the viewport");
    await page.tap("#touch-pause");
    await page.waitForFunction(
      () => window.mineworld.phase === "paused" && !document.getElementById("pause").hidden,
      { timeout: PHASE_TIMEOUT_MS, polling: 50 },
    );
    const menu = await page.evaluate(() => ({
      active: document.activeElement ? document.activeElement.id : null,
    }));
    assert.equal(menu.active, "resume",
      "the menu opened by tap must carry the same focus the keyboard route gives");
    await page.tap("#resume");
    await page.waitForFunction(
      () => window.mineworld.phase === "playing" && document.getElementById("pause").hidden,
      { timeout: PHASE_TIMEOUT_MS, polling: 50 },
    );
  } finally {
    await page.close();
  }
});

// --- the error guard ---------------------------------------------------------------

// Criterion: "No console errors on any route." The whole run — the F
// proofs, both auxiliary pages, the touch taps included — stays clean.
test("fullscreen: the run stays free of console and page errors", { skip: BROWSER_SKIP_REASON }, () => {
  assert.deepEqual(session.pageErrors, [], `page errors: ${session.pageErrors.join("; ")}`);
  assert.deepEqual(session.consoleErrors, [], `console errors: ${session.consoleErrors.join("; ")}`);
});