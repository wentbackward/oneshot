// shell.test.mjs — ticket #306: the start screen, the pause menu and the
// frozen world they own. The proofs drive the real product through its
// controls (the Play button, Escape, Enter, Tab, a window blur, a pointer
// lock release) and read the state back through the window.mineworld hook.
//
// The suite mirrors the ticket's proof list in order: the start screen shows
// before any simulation moves; Play unfreezes the world and shows the hint;
// Escape opens the pause menu with the focus on Resume; Tab walks the menu
// and the focused item's outline is the accent token; the menu stays
// readable at 390 px; Enter on New world reseeds without a reload; Escape
// and Resume cycle again; blur and pointer-lock loss open the menu; and a
// second, reduced-motion run proves the hint appears and hides with zero
// transition and animation durations while the keyboard path logs no
// console errors. Two design-review proofs (comment 8205205618) ride along:
// the overlay scrim reads its opacity from the --scrim-opacity token, and
// the fixed corner exit link hides while an overlay is open and returns in
// gameplay. Two hover proofs (design run 4, look round 3 — one root cause)
// guard the one-amber direction: a hovered secondary button and the corner
// exit link wear a quiet border cue, never the accent token.
//
// Pointer lock in the gate's headless Chrome: the lock IS granted here
// (measured), so the lock-dependent proofs run; a browser that refuses it
// drops those proofs through the ticket's skip clause. The suite doubles as
// that refused run: MW_REFUSE_POINTER_LOCK=1 installs the refusal stub
// before the first load, so one whole run behaves like the refusing
// browser. Only the lock proofs drop there; every proof after them must
// establish its own premise instead of inheriting the skipped proofs'
// state. shell-isolation.test.mjs spawns the suite through this seam and
// requires a clean exit (code review round 4, should-fix 1).
// The Escape-to-menu
// proof establishes the lock before the press (waits on
// document.pointerLockElement). Design run 3 measured the locked path in
// the capture environment: the browser releases the lock first,
// pointerlockchange opens the menu, and the Escape keydown then arrives
// at the page and would resume on the same press. The proof asserts the
// menu is STILL open after the frame settles — the old form passed
// through the lock-less arrow-key path with a vacuous lockElement ===
// null premise. A second proof reproduces the capture delivery order
// (lock loss first, keydown after) with the same real key.
//
// Hermetic: a local static server on an ephemeral port, the system Chrome
// binary, nothing downloaded at run time. Run from the sandbox folder:
//   node tests/shell.test.mjs
//
// Timing stability under shared-machine load (ticket #323): every wait in
// this suite is a bounded interval wait on a signal the product or the
// browser exposes — frames(), phase, the menu's hidden flag, the lock
// subsystem's pending-promise count, the border colour a hover owns — and
// no fixed wall-clock gamble. The measured flake family on a loaded machine
// was the gamble: a 400 ms lock settle that expired into a stale grant, a
// 500 ms grace window that input latency overshot, and 250 ms sleeps that
// starved with the border transition. The proofs assert the same behaviour;
// only the wait for it changed.
//
// The family closes its last open shape (ticket #328): a wait that lands
// on one signal can still be beaten by a second signal landing late. The
// bounded reproduction measured two such shapes: the pointer-lock release
// event lagging the menu opening and re-pausing the game resumed after it
// (12 of 48 Enter-on-New-world cycles at load 8-14), and — in the help
// suite — the fullscreen flag reconciling hundreds of milliseconds after
// the DOM state. Both waits now land on the reconciling signal itself: the
// menu-open wait waits for the lock release, and the phase reads ride the
// harness's waitForPhase poll helper.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createWorldSession, BROWSER_SKIP_REASON, PAGE, READY_TIMEOUT_MS, FRAME_TIMEOUT_MS, waitForPhase } from "./world-harness.mjs";
import { HINT_HOLD_MS, SPAWN_X, SPAWN_Z } from "../mineworld/src/config.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const TAGLINE = "Explore, break and build";
const HINT_LINE = "W to walk · Space to jump · Esc pauses"; // · is U+00B7
const EXIT_HREF = "../../../index.html";
const LOCK_SKIP_REASON =
  "pointer lock unavailable: the headless browser refused the capture, so the lock-dependent proofs are dropped (docs/DECISIONS.md)";

// The refused-run seam (shell-isolation.test.mjs reads it): one whole run
// behaves like the browser that refuses the pointer lock. The stub is the
// one look.test.mjs installs for its arrow-key proof: it goes in before the
// first load, and the native API rides on window for the restore.
const REFUSE_LOCK = process.env.MW_REFUSE_POINTER_LOCK === "1";

function refusePointerLock() {
  window.__nativeRequestPointerLock = HTMLCanvasElement.prototype.requestPointerLock;
  HTMLCanvasElement.prototype.requestPointerLock = function () {
    return Promise.reject(new DOMException("refused for the test", "NotAllowedError"));
  };
}

// Counts the pointer-lock requests in flight (ticket #323). The product
// requests the lock on Play, Resume, New world and canvas click; a request
// whose grant lands after the caller's next action is the stale-lock-task
// family that reddened this suite under load (the two shapes #306 measured,
// plus the New world "paused after a resume" shape #319 reproduced on base).
// Chrome settles every request with a promise (the grant resolves, a refusal
// rejects), so counting the unsettled promises is the exact "no lock task in
// flight" signal — no wall-clock guess. The wrapper calls straight through to
// the native API and returns its promise untouched, so the product observes
// no difference. It rides only the page it is installed on and dies with a
// reload: the reduced-motion run still boots on the native prototype.
function trackPointerLockRequests() {
  if (window.__mwLockTracking) return;
  window.__mwLockTracking = true;
  window.__mwLockPending = 0;
  const native = HTMLCanvasElement.prototype.requestPointerLock;
  HTMLCanvasElement.prototype.requestPointerLock = function () {
    const request = native.apply(this, arguments);
    // An engine without the promise returns undefined: nothing to settle.
    if (request && typeof request.then === "function") {
      window.__mwLockPending++;
      const done = () => { window.__mwLockPending--; };
      request.then(done, done);
    }
    return request;
  };
}

let session;

// Parses "rgb(245, 168, 60)" or "#f5a83c" into [r, g, b] channel ints.
function parseChannels(css) {
  const text = css.trim();
  if (text.startsWith("#")) {
    const hex = text.slice(1);
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
    const n = parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = text.match(/(\d+)[^\d]+(\d+)[^\d]+(\d+)/);
  assert.ok(m, `cannot parse colour "${text}"`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

// A computed duration list ("0.4s", "0s, 0.2s") is zero only when every
// part parses to 0 — the reduced-motion proof reads it this way.
function durationsAreZero(value) {
  const parts = value.split(",").map((part) => parseFloat(part));
  assert.ok(parts.length > 0, `no durations parsed from "${value}"`);
  return parts.every((v) => v === 0);
}

// The computed background of a color-mix() scrim serialises as
// "color(srgb r g b / a)" in Chrome, and as rgba()/rgb() elsewhere. This
// reads the alpha channel whatever the form, so the scrim proof compares
// the resolved opacity against the token instead of pinning one string.
function parseBackgroundAlpha(css) {
  const text = css.trim();
  if (text.startsWith("color(")) {
    const slash = text.indexOf("/");
    return slash === -1 ? 1 : parseFloat(text.slice(slash + 1));
  }
  const nums = text.match(/[\d.]+/g);
  assert.ok(nums && nums.length >= 3, `cannot parse background colour "${text}"`);
  return nums.length >= 4 ? parseFloat(nums[3]) : 1;
}

// Waits until the pause menu opens (or closes), polling on a timer. The
// open wait also waits for the pointer-lock release to land (ticket
// #328): the Escape that opens the menu releases the lock, and the release
// event can lag the menu opening by hundreds of milliseconds under load —
// the bounded reproduction measured it landing on the game resumed after
// the menu opened and re-pausing it (12 of 48 cycles on the fixed base).
// A caller that acts right after the menu opens — the Enter on New world —
// must not have a lock event land on its resumed game; the release landing
// here closes that window. The close wait consults no lock: closing the
// menu owns no lock state.
async function waitForMenu(page, open, timeoutMs = 8000) {
  await page.waitForFunction(
    (wantOpen) => document.getElementById("pause").hidden === !wantOpen,
    { timeout: timeoutMs, polling: 50 },
    open,
  );
  if (!open) return;
  await page.waitForFunction(
    () => document.pointerLockElement === null,
    { timeout: timeoutMs, polling: 25 },
  );
}

// Establishes the locked === true premise the Escape proofs need: Play
// (or Resume) already requested the lock, so wait on
// document.pointerLockElement first, then re-acquire through the canvas
// click (the #305 capture path). Returns the locked element's id, or
// null when the browser refuses the lock; the caller skips the proof
// then (the ticket's skip clause).
async function acquireLock(page) {
  await page.waitForFunction(() => document.pointerLockElement !== null, { timeout: 2500, polling: 50 }).catch(() => {});
  if ((await page.evaluate(() => document.pointerLockElement)) === null) {
    await page.mouse.click(450, 300);
    await page.waitForFunction(() => document.pointerLockElement !== null, { timeout: 2500, polling: 50 }).catch(() => {});
  }
  return page.evaluate(() => (document.pointerLockElement ? document.pointerLockElement.id : null));
}

// Waits for one rendered frame from now: the keydown and the
// pointerlockchange tasks land around the press, so a frame after them
// proves the settled outcome, not a transient one.
async function settleOneFrame(page) {
  const before = await page.evaluate(() => window.mineworld.frames());
  await page.waitForFunction((n) => window.mineworld.frames() > n, { timeout: 15_000, polling: 50 }, before);
}

// Holds a key across exactly one rendered frame (ticket #323): the key goes
// DOWN, the frame baseline is read AFTER the delivery, and UP follows the
// admitted frame, so every frame the wait admits ran with the key in the
// input set. The baseline is read inside the helper, after keyboard.down: a
// baseline the caller read before the press let a frame land in the gap
// between the read and the delivery and satisfy the wait without the key
// held (review-323 SHOULD FIX 1, closed by #326). The finally arm releases
// the key even when the wait times out, so a page that stops rendering
// cannot leak a held key into the proofs that follow (review-323 SHOULD FIX
// 2). The budget defaults to the harness's worst-case ready budget, because
// a frozen-phase frame can take seconds apiece under load.
async function holdKeyAcrossFrame(page, code, timeoutMs = READY_TIMEOUT_MS) {
  await page.keyboard.down(code);
  try {
    const baseline = await page.evaluate(() => window.mineworld.frames());
    await page.waitForFunction((n) => window.mineworld.frames() > n, { timeout: timeoutMs, polling: 50 }, baseline);
  } finally {
    await page.keyboard.up(code);
  }
}

// Drains the pointer-lock queue before the caller acts. It waits on the
// exact signal — no requestPointerLock promise unsettled (the tracker
// installed in before()) — instead of a wall-clock window. The old form
// waited a fixed 400 ms and proceeded on expiry, a load-dependent gamble:
// a grant slower than the cap landed after the caller's Escape and re-paused
// the game the caller had just resumed (#306 flake shapes; ticket #323).
// The bounded timeout is a last resort against a promise that never settles;
// it expires only under a pathological stall, where the old form failed too.
async function settleLockRequest(page) {
  if (REFUSE_LOCK) return;
  await page.waitForFunction(
    () => window.__mwLockPending === 0,
    { timeout: 8000, polling: 25 },
  ).catch(() => {});
}

// Waits until an element's top border colour equals a design token's colour:
// the resting-premise signal for the hover proofs (ticket #323). The token is
// read as authored (hex) and normalised to the rgb() form the computed border
// serialises in, so the comparison needs no colour library.
async function waitForBorderAtToken(page, selector, tokenName, timeoutMs = 15_000) {
  await page.waitForFunction(
    ([sel, token]) => {
      const toRgb = (css) => {
        const text = css.trim();
        if (!text.startsWith("#")) return text;
        let hex = text.slice(1);
        if (hex.length === 3) hex = [...hex].map((c) => c + c).join("");
        const n = parseInt(hex, 16);
        return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
      };
      const border = getComputedStyle(document.querySelector(sel)).borderTopColor;
      const raw = getComputedStyle(document.documentElement).getPropertyValue(token);
      return border === toRgb(raw);
    },
    { timeout: timeoutMs, polling: 50 },
    [selector, tokenName],
  );
}

// Leaves the pause menu through its own Resume item, so the next proof
// starts in the playing phase whatever the previous proof left open.
async function ensurePlaying(page) {
  const phase = await page.evaluate(() => window.mineworld.phase);
  if (phase === "paused") {
    await page.keyboard.press("Enter"); // Resume holds the focus when the menu opens
    await waitForPhase(page, "playing", 8000);
    await settleLockRequest(page); // the Resume's lock request is in flight; let it land
  }
  assert.equal(await page.evaluate(() => window.mineworld.phase), "playing");
}

// Establishes the premises the menu proofs need: the playing phase
// (bridging whatever an earlier, possibly skipped, lock proof left) and
// the pause menu open. The product focuses Resume whenever it opens the
// menu, so the open menu also carries the focus premise. Each proof that
// reads the menu calls this instead of inheriting the state of a proof the
// ticket's skip clause may have dropped (code review round 4,
// should-fix 1): on a lock-refusing browser only the lock proofs drop.
async function ensurePaused(page) {
  await ensurePlaying(page);
  await settleLockRequest(page); // covers the already-playing path too
  await page.keyboard.press("Escape");
  await waitForMenu(page, true);
}

async function holdFor(page, code, ms) {
  await page.keyboard.down(code);
  await sleep(ms);
  await page.keyboard.up(code);
}

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  session = await createWorldSession({ width: 900, height: 600 });
  if (REFUSE_LOCK) await session.page.evaluateOnNewDocument(refusePointerLock);
  // Simulation-only run like the movement and look suites: software GL
  // renders this world below one frame per second and every proof here is
  // about the shell, not the pixels. The render loop keeps running behind
  // the start screen (the ticket allows it), so frames() still advances.
  await session.openWorld({ presentation: false });
  // The lock-request tracker goes in AFTER the first load: navigation wipes
  // it, and the reduced-motion proof's native-prototype assertion reads the
  // reload (code review round 4, should-fix 2). The refused mode has no lock
  // to track — settleLockRequest returns there without reading the counter.
  if (!REFUSE_LOCK) await session.page.evaluate(trackPointerLockRequests);
});

after(async () => {
  if (session) await session.close();
});

// --- the start screen -------------------------------------------------------

// Criterion: "On load the start screen shows ... The simulation is frozen
// until Play is chosen." Frozen means the simulation does not advance: the
// player does not move, not even with W held. The render loop may keep
// drawing (the ticket allows it), so frames() still advances.
test("shell: the start screen shows and the frozen world does not move before Play", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  const before = await page.evaluate(() => ({
    phase: window.mineworld.phase,
    pos: window.mineworld.player,
    startVisible: !document.getElementById("start").hidden,
    pauseHidden: document.getElementById("pause").hidden,
  }));
  assert.equal(before.phase, "start", "the product must open in the start phase");
  assert.ok(before.startVisible, "the start screen must show on load");
  assert.ok(before.pauseHidden, "the pause menu must not show before Play");
  // W held against the frozen world: nothing may move. The key goes DOWN,
  // the helper reads its frame baseline after the delivery, and UP follows
  // the admitted frame, so every frame the wait admits ran with W in the
  // input set — the freeze claim never rides on the hold overlapping a
  // frame by luck, nor on a frame landing in a pre-press gap (review-323
  // SHOULD FIX 1, closed by #326). The old form held for a fixed 400 ms and
  // waited afterwards: at the ~1 Hz frozen-phase rAF rate the admitted
  // frame could land after the release, and under load a single frame took
  // over 15 s and the wait timed out (ticket #323, captured three times).
  // The wait budget defaults to the harness's worst-case ready budget: a
  // frozen-phase frame can take seconds apiece on a loaded machine. The
  // helper's finally arm releases W even when the wait times out, so a
  // stalled page cannot leak a held key into the proofs that follow
  // (review-323 SHOULD FIX 2). The assertions below are unchanged.
  await holdKeyAcrossFrame(page, "KeyW");
  const after = await page.evaluate(() => ({
    pos: window.mineworld.player,
    phase: window.mineworld.phase,
  }));
  assert.equal(after.phase, "start", "the phase must not change without Play");
  assert.deepEqual(after.pos, before.pos, "the simulation moved while the start screen was up");
});

// Hermetic guards for holdKeyAcrossFrame — no browser, no session. They pin
// the regressions the helper prevents: a held key leaking when the frame
// wait times out (review-323 SHOULD FIX 2), the release landing before the
// admitted frame (the original #323 flake shape, where the hold only
// overlapped a frame by luck), and the frame baseline being read before the
// key delivery — a frame landing in that gap satisfies the wait without the
// key held (review-323 SHOULD FIX 1, closed by #326). A fake page cannot
// express the stale-baseline race itself; these guards pin the helper's
// order, so a regression that reads the baseline before the press reddens.
test("harness: the held-key frame wait releases the key when the frame wait times out", async () => {
  const events = [];
  const fakePage = {
    keyboard: {
      down: async (code) => { events.push(`down ${code}`); },
      up: async (code) => { events.push(`up ${code}`); },
    },
    evaluate: async () => 3,
    waitForFunction: async () => { throw new Error("TimeoutError"); },
  };
  await assert.rejects(() => holdKeyAcrossFrame(fakePage, "KeyW", 10));
  assert.deepEqual(events, ["down KeyW", "up KeyW"]);
});

test("harness: the held-key frame wait presses before the baseline read and releases after the admitted frame", async () => {
  const events = [];
  const fakePage = {
    keyboard: {
      down: async (code) => { events.push(`down ${code}`); },
      up: async (code) => { events.push(`up ${code}`); },
    },
    evaluate: async () => { events.push("baseline read"); return 3; },
    waitForFunction: async (_poll, _options, baseline) => {
      events.push("frame admitted");
      assert.equal(baseline, 3, "the wait must start from the baseline the helper read after the press");
    },
  };
  await holdKeyAcrossFrame(fakePage, "KeyW", 10);
  assert.deepEqual(events, ["down KeyW", "baseline read", "frame admitted", "up KeyW"]);
});

// --- signal-wait guards (ticket #328) -----------------------------------------

// The fake page for the signal-wait guards: waitForFunction polls the real
// predicate the way the page would — against the window/document shims the
// guard sets up — and honours the wait's bound. A guard can therefore pin
// both halves of the contract: the wait polls until the product's signal
// lands (never a single stale read — the sin this ticket exists for), and
// the wait fails at its bound instead of hanging when the signal never
// lands. The wait helpers are exercised here node-side on every checkout.
function fakeSignalPage(onPoll) {
  return {
    waitForFunction: async (pred, opts, arg) => {
      const start = Date.now();
      for (;;) {
        if (onPoll) onPoll();
        if (pred(arg) === true) return;
        if (Date.now() - start >= opts.timeout) throw new Error("TimeoutError: signal never landed");
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
    },
  };
}

test("harness: the phase wait polls until the phase matches instead of reading it once", async () => {
  globalThis.window = { mineworld: { phase: "paused" } };
  let polls = 0;
  const fakePage = fakeSignalPage(() => {
    polls += 1;
    if (polls === 4) globalThis.window.mineworld.phase = "playing"; // the signal lands on the fourth poll
  });
  try {
    await waitForPhase(fakePage, "playing", 5000);
    assert.ok(polls >= 4, `the wait must poll until the signal lands, it polled ${polls} time(s)`);
  } finally {
    delete globalThis.window;
  }
});

test("harness: the phase wait fails at its bound when the phase never matches", async () => {
  globalThis.window = { mineworld: { phase: "paused" } };
  try {
    await assert.rejects(() => waitForPhase(fakeSignalPage(), "playing", 20), /TimeoutError/);
  } finally {
    delete globalThis.window;
  }
});

// The menu-open wait carries the lock-release premise (ticket #328): the
// Escape that opens the menu releases the pointer lock, and the release
// event can lag the menu opening by hundreds of milliseconds under load.
// A caller that acts right after the menu opens — the Enter on New world —
// then has the delayed event land on the resumed game and re-pause it: the
// measured 12-of-48 failure shape of the bounded reproduction. The wait
// pins the release before the caller acts.
test("shell: the menu-open wait also waits for the pointer lock to be released", async () => {
  let lockPolls = 0;
  globalThis.document = {
    getElementById: () => ({ hidden: false }), // the menu is open from the first poll
    get pointerLockElement() {
      lockPolls += 1;
      return lockPolls >= 4 ? null : { id: "scene" }; // the release lands on the fourth poll
    },
  };
  try {
    await waitForMenu(fakeSignalPage(), true, 5000);
    assert.ok(lockPolls >= 4,
      `the open wait must poll the lock until it releases, it polled ${lockPolls} time(s)`);
  } finally {
    delete globalThis.document;
  }
});

test("shell: the menu-open wait fails at its bound when the lock never releases", async () => {
  globalThis.document = {
    getElementById: () => ({ hidden: false }),
    pointerLockElement: { id: "scene" }, // never null
  };
  try {
    await assert.rejects(() => waitForMenu(fakeSignalPage(), true, 20), /TimeoutError/);
  } finally {
    delete globalThis.document;
  }
});

test("shell: the menu-close wait never waits for the pointer lock", async () => {
  let lockTouches = 0;
  globalThis.document = {
    getElementById: () => ({ hidden: true }), // the menu is closed from the first poll
    get pointerLockElement() {
      lockTouches += 1;
      return { id: "scene" };
    },
  };
  try {
    await waitForMenu(fakeSignalPage(), false, 5000);
    assert.equal(lockTouches, 0, "the close wait must not consult the pointer lock");
  } finally {
    delete globalThis.document;
  }
});

// Criterion: "the start screen shows the product name `mineworld`, the line
// "Explore, break and build", a short control summary, a Play button". The
// summary covers only the controls that exist after the movement ticket:
// walk, jump, look and pause — one line each.
test("shell: the start screen names mineworld, shows the exact tagline, a Play button and one summary line per control", { skip: BROWSER_SKIP_REASON }, async () => {
  const info = await session.page.evaluate(() => {
    const start = document.getElementById("start");
    const text = (el) => (el ? el.textContent.trim() : null);
    const control = (name) => {
      const found = start.querySelectorAll('[data-control="' + name + '"]');
      return { count: found.length, text: text(found[0]) };
    };
    return {
      name: text(start.querySelector("#start-name")),
      tagline: text(start.querySelector("#tagline")),
      playTag: start.querySelector("#play")?.tagName ?? null,
      playText: text(start.querySelector("#play")),
      walk: control("walk"),
      jump: control("jump"),
      look: control("look"),
      pause: control("pause"),
    };
  });
  assert.equal(info.name, "mineworld", "the start screen must show the product name mineworld");
  assert.equal(info.tagline, TAGLINE, "the tagline must be the exact line");
  assert.equal(info.playTag, "BUTTON", "Play must be a button");
  assert.equal(info.playText, "Play");
  for (const control of [info.walk, info.jump, info.look, info.pause]) {
    assert.equal(control.count, 1, `expected exactly one summary line, found ${control.count}`);
    assert.ok(control.text && control.text.length > 0, "the summary line must carry text");
  }
});

// Criterion: "a static exit link to `../../../index.html`" on the start
// screen, and "Exit is a static link to the site picker" in the menu — the
// ticket's "Both menu screens contain the exit link".
test("shell: the start screen and the pause menu each carry a static exit link to the site picker", { skip: BROWSER_SKIP_REASON }, async () => {
  const links = await session.page.evaluate(() => ({
    start: document.querySelector("#start a[href]")?.getAttribute("href") ?? null,
    pause: document.querySelector("#pause a[href]")?.getAttribute("href") ?? null,
    startResolves: (() => {
      const a = document.querySelector("#start a[href]");
      return a ? new URL(a.getAttribute("href"), location.href).pathname : null;
    })(),
  }));
  assert.equal(links.start, EXIT_HREF, "the start screen exit link must be the static site-picker href");
  assert.equal(links.pause, EXIT_HREF, "the pause menu exit link must be the static site-picker href");
  assert.equal(links.startResolves, "/index.html", "the exit href must resolve to the site picker at the repo root");
});

// Criterion (design finding, comment 8205205618 item 2): the scrim is a
// design value, so the overlay reads its opacity from the --scrim-opacity
// token and the computed background resolves to that same opacity. A raw
// percentage in the CSS file would break the design-values rule (every
// visual value named in tokens.css).
test("shell: the overlay scrim opacity resolves from the --scrim-opacity token", { skip: BROWSER_SKIP_REASON }, async () => {
  const scrim = await session.page.evaluate(() => {
    const start = document.getElementById("start"); // the start screen is up before Play
    return {
      startVisible: !start.hidden,
      token: getComputedStyle(document.documentElement).getPropertyValue("--scrim-opacity"),
      background: getComputedStyle(start).backgroundColor,
    };
  });
  assert.ok(scrim.startVisible, "this proof reads the scrim while the start screen is up");
  const token = scrim.token.trim();
  assert.match(token, /^[\d.]+%$/, `--scrim-opacity must be a percentage token, got "${scrim.token}"`);
  const tokenPercent = parseFloat(token);
  const alpha = parseBackgroundAlpha(scrim.background);
  assert.ok(Math.abs(alpha * 100 - tokenPercent) <= 1,
    `the scrim resolves to alpha ${alpha} but --scrim-opacity is ${token} (background ${scrim.background})`);
});

// Criterion (design finding, comment 8205205618 item 1): the fixed corner
// exit link sits under the modal scrim, which dims it to about 2:1. While an
// overlay is open the corner link hides, so the in-panel Exit stays the only
// readable copy. This proof reads the start screen; the pause-menu and
// gameplay halves ride in the proof below.
test("shell: the corner exit link hides while the start screen is open", { skip: BROWSER_SKIP_REASON }, async () => {
  const state = await session.page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector(".exit-link"));
    return {
      startVisible: !document.getElementById("start").hidden,
      visible: cs.display !== "none" && cs.visibility !== "hidden",
      display: cs.display,
    };
  });
  assert.ok(state.startVisible, "this proof reads the corner link while the start screen is up");
  assert.equal(state.visible, false,
    `the corner exit link must hide under the start overlay (display ${state.display}); the in-panel Exit is the only readable copy`);
});

// --- Play, the hint, the freeze lifting --------------------------------------

// Criterion: "Play enters the world ... The simulation is frozen until Play
// is chosen" (inverted) and "After Play, a hint element with the exact line
// ... appears in the DOM". The hint check rides here because it must happen
// right after the click, inside the hint's hold window.
test("shell: Play unfreezes the world and shows the hint with the exact line", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await session.play();
  const state = await page.evaluate(() => ({
    phase: window.mineworld.phase,
    startHidden: document.getElementById("start").hidden,
    hintHidden: document.getElementById("hint").hidden,
    hintText: document.getElementById("hint").textContent.trim(),
  }));
  assert.equal(state.phase, "playing");
  assert.ok(state.startHidden, "the start screen must hide after Play");
  assert.ok(!state.hintHidden, "the hint must appear in the DOM after Play");
  assert.equal(state.hintText, HINT_LINE, "the hint must carry the exact line");
});

// Criterion: "The hint fades out ... It is gone or hidden once the fade
// completes." The wait budget is the hold plus the fade plus a margin; the
// fade length itself is read from the computed style by the product, so
// this side only waits for the end state.
test("shell: the hint is gone or hidden once the fade completes", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await page.waitForFunction(
    () => {
      const hint = document.getElementById("hint");
      return hint.hidden || getComputedStyle(hint).opacity === "0";
    },
    { timeout: HINT_HOLD_MS + 4000, polling: 100 },
  );
});

// --- the pause menu -----------------------------------------------------------

// Criterion: "Esc ... pause the game and open the pause menu ... The menu
// shows the normal cursor" — the pointer lock is released, so the cursor
// is the normal one again — "and ... Escape opens the menu with focus on
// Resume".
// Design run 3 (finding 1, must fix): one Escape press while the pointer
// lock is held can open the menu and close it on the same press. The old
// form of this proof passed through the lock-less arrow-key path with a
// vacuous lockElement === null premise. The proof now establishes
// locked === true before the press and asserts the menu is STILL open
// after the frame settles. The harness delivers the real press
// keydown-first (measured); the capture environment delivered it the
// other way round — the proof below reproduces that delivery too.
test("shell: one Escape while pointer-locked opens the pause menu and it stays open after the frame settles", { skip: BROWSER_SKIP_REASON }, async (t) => {
  const page = session.page;
  await ensurePlaying(page);
  const lockId = await acquireLock(page);
  if (lockId === null) {
    t.skip(LOCK_SKIP_REASON);
    return;
  }
  assert.equal(lockId, "scene", "the locked premise must be the product's own canvas");
  await page.keyboard.press("Escape");
  await settleOneFrame(page);
  const state = await page.evaluate(() => ({
    phase: window.mineworld.phase,
    pauseHidden: document.getElementById("pause").hidden,
    active: document.activeElement ? document.activeElement.id : null,
    lockElement: document.pointerLockElement ? document.pointerLockElement.id : null,
    cursor: getComputedStyle(document.getElementById("pause")).cursor,
  }));
  assert.equal(state.phase, "paused",
    "one Escape while locked must pause the game: the menu may not open and close on the same press (design run 3, finding 1)");
  assert.ok(!state.pauseHidden, "the pause menu must stay open after the Escape press settles");
  assert.equal(state.active, "resume", "the focus must land on Resume");
  assert.equal(state.lockElement, null, "the pause menu must give the cursor back: the pointer lock must be released");
  assert.notEqual(state.cursor, "none", "the menu must show the normal cursor");
});

// Criterion (design run 3, finding 1): the capture environment delivered
// the press the other way round — the browser released the pointer lock
// first, pointerlockchange opened the menu, and the Escape keydown
// arrived after it and resumed on the same press (4 of 4 runs). This
// proof reproduces that delivery with the product's own triggers and the
// same real key: release the lock, wait for the menu the lock loss
// opened, press Escape once inside the product's grace window, and
// assert the menu is STILL open after the frame settles. It is the red
// proof on the pre-fix content: the late keydown resumes the game the
// lock loss just paused.
test("shell: an Escape keydown delivered after the pointer-lock loss leaves the pause menu open", { skip: BROWSER_SKIP_REASON }, async (t) => {
  const page = session.page;
  await ensurePlaying(page);
  const lockId = await acquireLock(page);
  if (lockId === null) {
    t.skip(LOCK_SKIP_REASON);
    return;
  }
  assert.equal(lockId, "scene", "the locked premise must be the product's own canvas");
  // The browser's move on Esc: release the lock, and stage the keydown that
  // follows the loss in the capture environment. The staging rides the
  // product's own handler chain: the one-shot listener below is registered
  // after the product's pointerlockchange handler (page load), so on the
  // same event the product runs first — it stamps the loss and opens the
  // pause — and the listener then dispatches the Escape keydown inside that
  // same task. The delivery lands inside the product's grace window by
  // construction, whatever the machine load does to input latency. A real
  // CDP press cannot promise that: under load its round trips plus the
  // render backlog pushed the delivery outside the 500 ms grace and the
  // product resumed correctly (ticket #323, captured base failure). The
  // suite's blur proof stages its event the same way; the real-key delivery
  // order stays proven by the locked-premise Escape proof above.
  await page.evaluate(() => {
    const onLockChange = () => {
      if (document.pointerLockElement !== null) return; // only the loss stages
      document.removeEventListener("pointerlockchange", onLockChange);
      window.dispatchEvent(new KeyboardEvent("keydown", {
        code: "Escape", key: "Escape", bubbles: true, cancelable: true,
      }));
    };
    document.addEventListener("pointerlockchange", onLockChange);
    document.exitPointerLock();
  });
  await page.waitForFunction(() => window.mineworld.phase === "paused", { timeout: 8000, polling: 25 });
  await settleOneFrame(page);
  const state = await page.evaluate(() => ({
    phase: window.mineworld.phase,
    pauseHidden: document.getElementById("pause").hidden,
    active: document.activeElement ? document.activeElement.id : null,
    lockElement: document.pointerLockElement ? document.pointerLockElement.id : null,
  }));
  assert.equal(state.phase, "paused",
    "the Escape keydown after a lock loss must not resume the game the loss just paused (design run 3, finding 1)");
  assert.ok(!state.pauseHidden, "the pause menu must stay open after the late keydown");
  assert.equal(state.active, "resume", "the focus must stay on Resume");
  assert.equal(state.lockElement, null, "the pointer lock stays released while the menu is open");
});

// Criterion: "Every menu item is reachable and activates with the keyboard
// alone. ... Tab from Resume reaches New world and Exit." Ticket #307 adds
// the Help item between New world and Exit; ticket #308 adds Settings
// between Help and Exit; the walk covers all five.
test("shell: Tab from Resume reaches New world, Help, Settings and Exit, and wraps at the end", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePaused(page); // the lock proofs above may have dropped; the premise is established here
  const focusedId = () => page.evaluate(() => document.activeElement ? document.activeElement.id : null);
  assert.equal(await focusedId(), "resume", "the menu opens with the focus on Resume");
  await page.keyboard.press("Tab");
  assert.equal(await focusedId(), "new-world", "Tab from Resume must reach New world");
  await page.keyboard.press("Tab");
  assert.equal(await focusedId(), "pause-help", "Tab from New world must reach the Help item (ticket 307)");
  await page.keyboard.press("Tab");
  assert.equal(await focusedId(), "pause-settings", "Tab from Help must reach the Settings item (ticket 308)");
  await page.keyboard.press("Tab");
  assert.equal(await focusedId(), "exit-menu", "Tab from Settings must reach Exit");
  await page.keyboard.press("Tab");
  assert.equal(await focusedId(), "resume", "Tab past the last item must wrap to Resume: the menu stays keyboard-usable");
});

// Criterion: "The focus ring uses the accent token." The focused item's
// computed outline colour must equal the --color-accent token value.
test("shell: the focused menu item's outline colour equals the accent token", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePaused(page); // the Tab proof above may have dropped; the premise is established here
  const colours = await page.evaluate(() => {
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--color-accent");
    const focused = document.activeElement;
    const cs = getComputedStyle(focused);
    return { accent, outlineColor: cs.outlineColor, outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, id: focused.id };
  });
  assert.equal(colours.id, "resume", "the proof reads the focused menu item");
  assert.notEqual(colours.outlineStyle, "none", "the focused item must show a focus ring");
  assert.ok(parseFloat(colours.outlineWidth) > 0, "the focus ring must have a width");
  assert.deepEqual(parseChannels(colours.outlineColor), parseChannels(colours.accent),
    `the focus ring is ${colours.outlineColor}, the accent token is ${colours.accent}`);
});

// Criterion: "Menus stay readable at 390 px width" — the ticket's test
// wording: at a 390 px viewport the pause menu text computes to at least
// 14 px and the page has no horizontal overflow.
test("shell: at 390 px the pause menu text is at least 14 px and the page has no horizontal overflow", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await page.setViewport({ width: 390, height: 844 });
  await ensurePaused(page); // the menu proofs above may have dropped; the premise is established here
  const report = await page.evaluate(() => {
    const sizes = [];
    for (const el of document.querySelectorAll("#pause, #pause *")) {
      sizes.push({ tag: el.tagName, fontSize: parseFloat(getComputedStyle(el).fontSize) });
    }
    return {
      sizes,
      docScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });
  const small = report.sizes.filter((s) => s.fontSize < 14);
  assert.deepEqual(small, [], `menu text below 14 px at 390 px width: ${JSON.stringify(small)}`);
  assert.ok(report.docScrollWidth <= report.innerWidth,
    `the page overflows horizontally: scrollWidth ${report.docScrollWidth} > ${report.innerWidth}`);
  assert.ok(report.bodyScrollWidth <= report.innerWidth,
    `the body overflows horizontally: scrollWidth ${report.bodyScrollWidth} > ${report.innerWidth}`);
  await page.setViewport({ width: 900, height: 600 });
});

// Criterion: "New world regenerates the terrain from a fresh random seed
// and respawns the player with no page reload" — the ticket's test wording:
// Enter on New world changes the seed reported by the hook while a load
// marker stamped on window stays unchanged.
test("shell: Enter on New world changes the seed and keeps the load marker, with no page reload", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePaused(page); // the menu proofs above may have dropped; the premise is established here
  const seedBefore = await page.evaluate(() => window.mineworld.seed);
  const markerBefore = await page.evaluate(() => {
    // The load marker: performance.timeOrigin is stamped once per page
    // load. A reload would replace it; New world must not.
    window.__shellLoadMarker = { timeOrigin: performance.timeOrigin };
    document.getElementById("new-world").focus();
    return window.__shellLoadMarker;
  });
  await page.keyboard.press("Enter");
  await page.waitForFunction((seed) => window.mineworld.seed !== seed, { timeout: 15_000, polling: 50 }, seedBefore);
  // The seed flips the moment New world starts rebuilding; the phase and the
  // menu hide a beat later, once the new world boots. Reading them in the
  // same tick as the seed change raced the rebuild (a 150 ms failure on a
  // loaded machine); wait for the resumed state instead of asserting it.
  // The phase wait is the harness's poll helper (ticket #328), and the menu
  // hidden flag gets its own bounded wait beside it.
  await waitForPhase(page, "playing", 10_000);
  await page.waitForFunction(() => document.getElementById("pause").hidden, { timeout: 10_000, polling: 50 });
  const state = await page.evaluate(() => ({
    seed: window.mineworld.seed,
    marker: window.__shellLoadMarker,
    phase: window.mineworld.phase,
    pauseHidden: document.getElementById("pause").hidden,
    pos: window.mineworld.player,
  }));
  assert.notEqual(state.seed, seedBefore, "New world must report a fresh seed");
  assert.deepEqual(state.marker, markerBefore, "the load marker must survive New world untouched");
  assert.ok(Number.isFinite(state.marker?.timeOrigin), "the load marker must be intact");
  assert.equal(state.phase, "playing", "New world must close the menu and resume play");
  assert.ok(state.pauseHidden, "the pause menu must hide after New world");
  // The player respawned at the spawn column of the new world.
  await page.waitForFunction(() => window.mineworld.grounded === true, { timeout: 10_000, polling: 50 });
  const pos = await page.evaluate(() => window.mineworld.player);
  assert.ok(Math.abs(pos.x - (SPAWN_X + 0.5)) < 0.01, `respawn x is ${pos.x}, want ${SPAWN_X + 0.5}`);
  assert.ok(Math.abs(pos.z - (SPAWN_Z + 0.5)) < 0.01, `respawn z is ${pos.z}, want ${SPAWN_Z + 0.5}`);
});

// Criterion: "Escape opens the menu again. Resume hides the menu. Holding W
// moves the player again afterwards."
test("shell: Escape opens the menu again, Resume hides it and holding W moves the player", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePlaying(page); // the New world proof left play; the premise is established here
  await page.keyboard.press("Escape");
  await waitForMenu(page, true);
  assert.equal(await page.evaluate(() => window.mineworld.phase), "paused");
  await page.keyboard.press("Enter"); // Resume holds the focus when the menu opens
  await waitForMenu(page, false);
  assert.equal(await page.evaluate(() => window.mineworld.phase), "playing");
  await page.waitForFunction(() => window.mineworld.grounded === true, { timeout: 10_000, polling: 50 });
  const p0 = await page.evaluate(() => window.mineworld.player);
  await holdFor(page, "KeyW", 800);
  const p1 = await page.evaluate(() => window.mineworld.player);
  const travelled = Math.hypot(p1.x - p0.x, p1.z - p0.z);
  assert.ok(travelled >= 1, `the player travelled ${travelled.toFixed(2)} blocks after Resume, want at least 1`);
});

// Criterion: "window blur ... pause the game and open the pause menu".
test("shell: a window blur event opens the pause menu", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePlaying(page);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await waitForMenu(page, true);
  assert.equal(await page.evaluate(() => window.mineworld.phase), "paused");
});

// Criterion: "pointer-lock loss ... pause the game and open the pause menu".
// The gate's headless Chrome grants the lock (measured), so the proof runs;
// a browser that refuses it drops this proof through the ticket's clause.
test("shell: leaving the pointer lock opens the pause menu", { skip: BROWSER_SKIP_REASON }, async (t) => {
  const page = session.page;
  await ensurePlaying(page);
  let locked = await page.evaluate(() => window.mineworld.locked);
  if (!locked) {
    // Re-acquire through the canvas click, the #305 capture path.
    await page.mouse.click(450, 300);
    await page.waitForFunction(() => window.mineworld.locked === true, { timeout: 2500, polling: 50 }).catch(() => {});
    locked = await page.evaluate(() => window.mineworld.locked);
  }
  if (!locked) {
    t.skip(LOCK_SKIP_REASON);
    return;
  }
  await page.evaluate(() => document.exitPointerLock());
  await waitForMenu(page, true);
  assert.equal(await page.evaluate(() => window.mineworld.phase), "paused",
    "losing the pointer lock must pause the game and open the menu");
});

// Criterion (design finding, comment 8205205618 item 1): the corner exit
// link is visible again in gameplay (no overlay open) and hides while the
// pause menu is open. ensurePlaying bridges whatever phase the lock proof
// left, and the proof ends back in play so the error guard below is clean.
test("shell: the corner exit link shows in gameplay and hides while the pause menu is open", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  const cornerVisible = () => page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector(".exit-link"));
    return cs.display !== "none" && cs.visibility !== "hidden";
  });
  await ensurePlaying(page); // the lock proof above may leave the menu open
  assert.equal(await cornerVisible(), true, "the corner exit link must show in gameplay with no overlay");
  await page.keyboard.press("Escape");
  await waitForMenu(page, true);
  assert.equal(await cornerVisible(), false, "the corner exit link must hide while the pause menu is open");
  await page.keyboard.press("Enter"); // Resume holds the focus; back to play for the next proof
  await waitForMenu(page, false);
  assert.equal(await page.evaluate(() => window.mineworld.phase), "playing");
});

// --- the hover cue: one amber, three places (design run 4 + look round 3) ----

// Design run 4 on e5aebda and the look stage's ring finding share one root
// cause: .button:hover and .exit-link:hover painted the border with
// --color-accent, so the pause captures showed amber on the hovered Exit
// beside Resume's focus ring — two amber items where the direction (docs/
// design/mineworld.md) allows one. The direction reserves the single amber
// for the hotbar slot, the focus ring and the primary button. The hover cue
// is now a quiet border (--color-text-quiet); the accent stays for the ring
// and the primary fill. This proof hovers the pause menu's Exit, the exact
// element the capture cursor rested on; the :hover premise keeps the proof
// from passing vacuously.
test("shell: hovering a secondary menu button keeps the accent off its border", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePlaying(page); // an earlier proof may leave the menu open
  await page.keyboard.press("Escape");
  await waitForMenu(page, true);
  // Park the cursor away from the panel AFTER the menu opens: while the
  // lock is held the move is swallowed by the lock, and the capture cursor
  // rested at the old click point, so a menu item can open under a still
  // cursor and read as hovered before this proof touches it.
  await page.mouse.move(10, 590);
  // Wait for the border to converge on the resting token instead of a fixed
  // sleep: the --duration-fast transition advances only when a frame runs,
  // and under load a frame can take seconds (ticket #323). The resting
  // premise must be clean: a mid-transition read poisoned the resting colour
  // and made the cue assert below compare quiet against quiet.
  await waitForBorderAtToken(page, "#exit-menu", "--color-raised");
  const readState = () => page.evaluate(() => {
    const el = document.getElementById("exit-menu");
    return {
      hovered: el.matches(":hover"),
      border: getComputedStyle(el).borderTopColor,
      accent: getComputedStyle(document.documentElement).getPropertyValue("--color-accent"),
    };
  });
  const resting = await readState();
  await page.hover("#exit-menu");
  // Wait for the cue the hover owns — the border leaving the resting colour
  // once the transition has run — bounded, instead of a 250 ms sleep that
  // lost to frame starvation on the base (ticket #323).
  await page.waitForFunction(
    (restingBorder) => getComputedStyle(document.getElementById("exit-menu")).borderTopColor !== restingBorder,
    { timeout: 15_000, polling: 50 },
    resting.border,
  );
  const state = await readState();
  assert.ok(state.hovered, "the Exit button must be hovered for this proof to mean anything");
  assert.notDeepEqual(parseChannels(state.border), parseChannels(resting.border),
    `hover must still give a visible cue; the border stayed ${state.border}`);
  assert.notDeepEqual(parseChannels(state.border), parseChannels(state.accent),
    `hovering Exit painted ${state.border}; the accent token ${state.accent.trim()} belongs to the hotbar slot, the focus ring and the primary button only`);
  await page.keyboard.press("Enter"); // Resume holds the focus; back to play
  await waitForMenu(page, false);
});

// The same one look holds for the corner exit link (design run 4: "apply
// the same hover cue to .exit-link"). Under a held pointer lock the cursor
// is captured and :hover never lands, so the proof rides the documented
// lock-refusal path (main.js: "a refusal is silent, the arrow keys still
// look around"): the pre-load stub refuses the lock, exactly as look.test.
// mjs does for its arrow-key proof. The stub rides every navigation of the
// page it is installed on, so the proof runs on a dedicated page that
// closes with it (code review round 4, should-fix 2): the main page never
// sees the stub, and the reduced-motion run reloads a clean page. Errors
// on the dedicated page join the run's collectors, so the error guard
// below still sees them.
test("shell: hovering the corner exit link keeps the accent off its border", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = await session.browser.newPage();
  page.on("console", (msg) => { if (msg.type() === "error") session.consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => session.pageErrors.push(String(err)));
  try {
    await page.setViewport({ width: 900, height: 600 });
    await page.evaluateOnNewDocument(refusePointerLock);
    await page.goto(session.baseUrl + PAGE, { waitUntil: "load", timeout: 30_000 });
    await page.waitForFunction("window.mineworld && window.mineworld.ready === true", { timeout: READY_TIMEOUT_MS });
    await page.evaluate(() => window.mineworld.setPresentation(false));
    await page.waitForFunction("window.mineworld.frames() >= 2", { timeout: FRAME_TIMEOUT_MS });
    await page.waitForSelector("#play", { visible: true, timeout: 10_000 });
    await page.click("#play"); // the stubbed lock keeps the game in arrow-key mode
    await page.waitForFunction(() => window.mineworld.phase === "playing", { timeout: 10_000, polling: 50 });
    assert.equal(await page.evaluate(() => document.pointerLockElement), null,
      "the hover proof needs the lock-free path: under a lock the cursor is captured");
    const readState = () => page.evaluate(() => {
      const el = document.querySelector(".exit-link");
      return {
        hovered: el.matches(":hover"),
        border: getComputedStyle(el).borderTopColor,
        accent: getComputedStyle(document.documentElement).getPropertyValue("--color-accent"),
      };
    });
    const resting = await readState();
    await page.hover(".exit-link");
    // Wait for the cue instead of a fixed sleep: the --duration-fast
    // transition advances only when a frame runs, and under load a frame can
    // take seconds (ticket #323, captured base failure: the border sat at the
    // resting token for the whole 250 ms and the proof failed on a starved
    // frame, not a missing cue).
    await page.waitForFunction(
      (restingBorder) => getComputedStyle(document.querySelector(".exit-link")).borderTopColor !== restingBorder,
      { timeout: 15_000, polling: 50 },
      resting.border,
    );
    const state = await readState();
    assert.ok(state.hovered, "the corner exit link must be hovered for this proof to mean anything");
    assert.notDeepEqual(parseChannels(state.border), parseChannels(resting.border),
      `hover must still give a visible cue; the border stayed ${state.border}`);
    assert.notDeepEqual(parseChannels(state.border), parseChannels(state.accent),
      `hovering the corner link painted ${state.border}; the one amber stays reserved for the ring and the primary fill`);
    // No restore needed: the page closes with the stub on it, and the main
    // page never saw it.
  } finally {
    await page.close();
  }
});

// Capture hygiene (look round 4, folded into the fix round): the capture
// plan parks the virtual mouse off the menu controls before every menu
// screenshot — a click on the panel title (a non-control element with no
// click handler) moves the cursor away from the buttons, and Tab puts the
// keyboard focus back on Resume so the picture keeps its focus ring. The
// pause captures once caught the hover cue on Exit because the cursor
// rested at the Play click point. This proof drives the same two steps
// through the real controls: the park click must leave the menu open with
// the cursor off every control, and the Tab must restore the focus.
test("shell: the capture plan's park steps leave the pause menu open, unhovered and focused on Resume", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePaused(page);
  await page.click("#pause .menu-title"); // the plan's park step: the title is not a control
  await page.keyboard.press("Tab"); // the plan's focus restore: Resume takes the ring back
  await sleep(250); // let the border transitions settle
  const state = await page.evaluate(() => ({
    phase: window.mineworld.phase,
    menuOpen: !document.getElementById("pause").hidden,
    active: document.activeElement ? document.activeElement.id : null,
    hoveredControls: ["resume", "new-world", "pause-help", "exit-menu"].filter(
      (id) => document.getElementById(id).matches(":hover"),
    ),
    titleHovered: document.querySelector("#pause .menu-title").matches(":hover"),
  }));
  assert.equal(state.phase, "paused", "the park click must not change the phase");
  assert.ok(state.menuOpen, "the park click must not close the menu");
  assert.equal(state.active, "resume", "Tab must restore the focus to Resume after the park click blurs it");
  assert.deepEqual(state.hoveredControls, [],
    `no menu control may sit under the parked cursor; hovered: ${state.hoveredControls.join(", ")}`);
  assert.ok(state.titleHovered, "the cursor must rest on the panel title, the park target");
  await page.keyboard.press("Enter"); // Resume holds the focus; back to play for the next proof
  await waitForMenu(page, false);
});

// Criterion: the regression guard — "nothing logs a console error" during
// the whole first run, the start screen, the menu cycle and the lock proofs
// included.
test("shell: the first run stays free of console and page errors", { skip: BROWSER_SKIP_REASON }, () => {
  assert.deepEqual(session.pageErrors, [], `page errors: ${session.pageErrors.join("; ")}`);
  assert.deepEqual(session.consoleErrors, [], `console errors: ${session.consoleErrors.join("; ")}`);
});

// --- the reduced-motion second run --------------------------------------------

// Criterion: "In a second run, set ... reduced-motion, press Play, and
// assert the hint still appears and hides with no transition: its computed
// transition and animation durations are 0. It presses Escape, activates
// Resume with the keyboard and asserts zero console errors." The ticket
// names the agent-browser media command; the puppeteer equivalent is
// emulateMediaFeatures, set on the page before the reload.
test("shell: under reduced motion the hint appears and hides with zero durations and the keyboard path logs no errors", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  // Simulation-only like the first run: this proof reads the hint element
  // and computed styles, not pixels, so the composer stays off (ticket
  // #306, code review should-fix 1).
  await session.reloadWorld({ presentation: false });
  // The hover proof's lock-refusal stub must not ride a reload into this
  // run (code review round 4, should-fix 2): the page boots clean and the
  // prototype is native again. The refused-mode run stubs every page by
  // design, so the seam waives the check there.
  if (!REFUSE_LOCK) {
    const native = await page.evaluate(() =>
      HTMLCanvasElement.prototype.requestPointerLock.toString().includes("[native code]"));
    assert.ok(native,
      "the reduced-motion run must boot on a clean page: the hover proof's lock-refusal stub rode the reload into it; scope the stub to the run that needs it");
  }
  assert.equal(await page.evaluate(() => window.mineworld.phase), "start",
    "the reduced-motion run must open on the start screen");
  await session.play();
  const hint = await page.evaluate(() => {
    const el = document.getElementById("hint");
    const cs = getComputedStyle(el);
    return { hidden: el.hidden, text: el.textContent.trim(), transition: cs.transitionDuration, animation: cs.animationDuration };
  });
  assert.ok(!hint.hidden, "the hint must appear under reduced motion");
  assert.equal(hint.text, HINT_LINE, "the hint must carry the exact line under reduced motion");
  assert.ok(durationsAreZero(hint.transition), `the hint transition must be 0 under reduced motion, got "${hint.transition}"`);
  assert.ok(durationsAreZero(hint.animation), `the hint animation must be 0 under reduced motion, got "${hint.animation}"`);
  await page.waitForFunction(
    () => {
      const el = document.getElementById("hint");
      return el.hidden || getComputedStyle(el).opacity === "0";
    },
    { timeout: HINT_HOLD_MS + 4000, polling: 100 },
  );
  // The keyboard path: Escape opens the menu, Enter activates Resume, and
  // nothing logs a console error on the way.
  const errorsBefore = session.consoleErrors.length + session.pageErrors.length;
  await page.keyboard.press("Escape");
  await waitForMenu(page, true);
  await page.keyboard.press("Enter");
  await waitForMenu(page, false);
  assert.equal(await page.evaluate(() => window.mineworld.phase), "playing");
  const errorsAfter = session.consoleErrors.length + session.pageErrors.length;
  assert.equal(errorsAfter, errorsBefore,
    `the reduced-motion keyboard path logged: ${session.consoleErrors.slice(errorsBefore).join("; ")}`);
});
