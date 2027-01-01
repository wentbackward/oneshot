// tests/settings.test.mjs — ticket #308: the Settings screen. The proofs
// drive the real product: the start screen's Settings button and the pause
// menu's Settings item open the panel, Esc and Close return to the screen
// it came from with the focus back on the opener, the five controls apply
// live (the look code, the camera and the stored sound pair) and persist
// across a reload through the one localStorage key.
//
// Pointer lock: the gate's headless Chrome GRANTS the lock, but the
// sensitivity proof must run with the lock INACTIVE (the ticket's clause —
// the arrow-key coupling is the unlocked mode's look). The suite therefore
// installs the lock refusal on the page BEFORE the product loads (the
// look.test.mjs pattern): every requestPointerLock rejects, the product
// catches it silently, and the whole suite runs in the arrow-key mode.
//
// The sensitivity proof measures per-frame yaw rate (yaw delta over frames
// advanced, the frames() counter normalising the frame time): the larger
// sensitivity must turn further per frame through the same held key.
//
// Suite economy: the proofs chain through their premise helpers instead of
// paying a reload each — the slider proofs drive to a TARGET derived from
// the current value, so no proof inherits a value another proof left
// behind. The three reloads that remain are the ones the criteria name:
// the persistence reload, the corrupt-payload boot and the missing-data
// boot.
//
// Hermetic: the shared local static server and system Chrome of
// world-harness.mjs, nothing downloaded at run time. Run from the sandbox
// folder:  node tests/settings.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createWorldSession, BROWSER_SKIP_REASON } from "./world-harness.mjs";
import { SETTINGS_DEFAULTS } from "../mineworld/src/config.js";
import { SETTINGS_STORAGE_KEY } from "../mineworld/src/settings.js";

// The slider geometry the keyboard proofs drive (mirrors the config
// constants; the product itself sets the ranges from config.js).
const SENSITIVITY_STEP = 0.1;
const FOV_STEP = 1;
const VOLUME_STEP = 0.05;

// The panels' visibility waits (the hidden attribute is the state; the
// wait keeps the proof off a fixed sleep).
async function waitForSettings(page, open, timeoutMs = 8000) {
  await page.waitForFunction(
    (want) => (document.getElementById("settings").hidden === false) === want,
    { timeout: timeoutMs, polling: 50 },
    open,
  );
}

async function waitForHelp(page, open, timeoutMs = 8000) {
  await page.waitForFunction(
    (want) => (document.getElementById("help").hidden === false) === want,
    { timeout: timeoutMs, polling: 50 },
    open,
  );
}

async function waitPhase(page, phase, timeoutMs = 10_000) {
  await page.waitForFunction(
    (want) => window.mineworld && window.mineworld.phase === want,
    { timeout: timeoutMs, polling: 50 },
    phase,
  );
}

async function waitPaused(page) {
  await page.waitForFunction(
    () => window.mineworld.phase === "paused" && !document.getElementById("pause").hidden,
    { timeout: 8000, polling: 50 },
  );
}

// Closes any open panel (settings or help) with Esc, whatever an earlier
// proof left up. The suite's contract: every proof establishes its own
// premise instead of inheriting state.
async function closeOverlays(page) {
  for (;;) {
    const open = await page.evaluate(() => ({
      settings: !document.getElementById("settings").hidden,
      help: !document.getElementById("help").hidden,
    }));
    if (!open.settings && !open.help) return;
    await page.keyboard.press("Escape");
    if (open.settings) await waitForSettings(page, false);
    else await waitForHelp(page, false);
  }
}

// Ensures the world runs: closes overlays, then plays or resumes through
// the real controls.
async function ensurePlaying(page) {
  await closeOverlays(page);
  const phase = await page.evaluate(() => window.mineworld.phase);
  if (phase === "start") {
    await page.click("#play");
    await waitPhase(page, "playing");
  } else if (phase === "paused") {
    await page.click("#resume");
    await waitPhase(page, "playing");
  }
}

// Opens the Settings screen through the pause-menu item, whatever phase or
// overlay the previous proof left: play or resume, Esc to the menu, then
// the item. The proof that follows finds the panel up.
async function openSettingsViaPause(page) {
  await ensurePlaying(page);
  await page.keyboard.press("Escape");
  await waitPaused(page);
  await page.click("#pause-settings");
  await waitForSettings(page, true);
}

// A fresh boot on clean storage — only the three reload-named proofs need
// it; the rest chain through the premise helpers.
async function freshStart(page) {
  await page.evaluate((key) => {
    try {
      localStorage.removeItem(key);
    } catch {
      /* a blocked store reads as missing data anyway */
    }
  }, SETTINGS_STORAGE_KEY);
  await session.reloadWorld({ presentation: false });
  await page.waitForFunction(
    () => !document.getElementById("start").hidden && window.mineworld.phase === "start",
    { timeout: 10_000, polling: 50 },
  );
}

// Reads a control's value or checked state.
const readValue = (page, sel) =>
  page.evaluate((s) => Number(document.querySelector(s).value), sel);
const readChecked = (page, sel) =>
  page.evaluate((s) => document.querySelector(s).checked, sel);
const readText = (page, sel) =>
  page.evaluate((s) => document.querySelector(s).textContent, sel);

// Drives a range input to `target` with the arrow keys, the press count
// derived from the current value — the proof works from any stored
// starting point and witnesses the keyboard moves.
async function driveRangeTo(page, selector, target, step) {
  await page.focus(selector);
  const from = await readValue(page, selector);
  const presses = Math.round(Math.abs(target - from) / step);
  if (presses > 0) {
    const key = target > from ? "ArrowRight" : "ArrowLeft";
    for (let i = 0; i < presses; i++) await page.keyboard.press(key);
  }
  const value = await readValue(page, selector);
  assert.ok(Math.abs(value - target) < 1e-6,
    `${selector} must reach ${target}, got ${value}`);
  return value;
}

// Flips a checkbox to `want` with Space, the press count derived from the
// current state; the proof witnesses the Space move whenever a flip is
// due.
async function setToggleTo(page, selector, want) {
  await page.focus(selector);
  if ((await readChecked(page, selector)) !== want) {
    await page.keyboard.press("Space");
  }
  assert.equal(await readChecked(page, selector), want,
    `${selector} must read ${want}`);
}

// The arrow-turn measurement: hold ArrowRight, let the frame loop advance
// the counter by TURN_FRAMES frames, release, and read the yaw delta. The
// rate normalises by the frames actually advanced, so the frame time
// cancels and the comparison between two sensitivities rides the input
// sequence alone (same held key, same wait signal).
const TURN_FRAMES = 90;
async function measureArrowTurn(page) {
  await page.evaluate(() => {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  });
  const before = await page.evaluate(() => ({
    yaw: window.mineworld.yaw,
    frames: window.mineworld.frames(),
  }));
  await page.keyboard.down("ArrowRight");
  try {
    await page.waitForFunction(
      (n) => window.mineworld.frames() >= n,
      { timeout: 20_000, polling: 30 },
      before.frames + TURN_FRAMES,
    );
  } finally {
    await page.keyboard.up("ArrowRight");
  }
  const after = await page.evaluate(() => ({
    yaw: window.mineworld.yaw,
    frames: window.mineworld.frames(),
  }));
  return {
    yawDelta: after.yaw - before.yaw,
    rate: Math.abs(after.yaw - before.yaw) / Math.max(1, after.frames - before.frames),
  };
}

// Drives the sensitivity slider to `target` through the pause menu route
// (Esc, the Settings item, the keyboard on the slider, Esc, Resume) and
// returns to play.
async function driveSensitivityViaMenu(page, target) {
  await openSettingsViaPause(page);
  await driveRangeTo(page, "#setting-sensitivity", target, SENSITIVITY_STEP);
  await page.keyboard.press("Escape");
  await waitForSettings(page, false);
  await page.click("#resume");
  await waitPhase(page, "playing");
}

// The lock refusal the whole suite runs under (header note). Installed
// before the product loads; the native function stays on window for any
// proof that wants it back.
function refusePointerLock() {
  window.__nativeRequestPointerLock = HTMLCanvasElement.prototype.requestPointerLock;
  HTMLCanvasElement.prototype.requestPointerLock = function () {
    return Promise.reject(new DOMException("refused for the test", "NotAllowedError"));
  };
}

let session;

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  session = await createWorldSession({ width: 900, height: 600 });
  await session.page.evaluateOnNewDocument(refusePointerLock);
  await session.openWorld({ presentation: false });
});

after(async () => {
  if (session) await session.close();
});

// --- the markup: the two openings, and Help stays reachable -----------------

test("settings: the start screen carries a Settings button, the pause menu a Settings item, and Help stays on both", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  // The premise is the fresh boot openWorld just made: the start screen is
  // up, the storage untouched.
  await page.waitForFunction(() => !document.getElementById("start").hidden, {
    timeout: 10_000, polling: 50,
  });
  const audit = await page.evaluate(() => {
    const desc = (sel) => {
      const el = document.querySelector(sel);
      return el ? { tag: el.tagName, text: el.textContent.trim() } : null;
    };
    return {
      startSettings: desc("#start-settings"),
      startHelp: desc("#start-help"),
      pauseSettings: desc("#pause-settings"),
      pauseHelp: desc("#pause-help"),
      settingsTitle: desc("#settings-title"),
    };
  });
  assert.equal(audit.startSettings?.tag, "BUTTON", "the start screen carries a Settings button");
  assert.equal(audit.startSettings?.text, "Settings", "the start button reads Settings");
  assert.equal(audit.pauseSettings?.tag, "BUTTON", "the pause menu carries a Settings item");
  assert.equal(audit.pauseSettings?.text, "Settings", "the pause item reads Settings");
  assert.ok(audit.startHelp, "the start screen keeps its Help entry");
  assert.ok(audit.pauseHelp, "the pause menu keeps its Help entry: Help stays reachable from every screen");
  assert.equal(audit.settingsTitle?.text, "Settings", "the panel is titled Settings");
});

// --- the two origins, both close routes, the focus return --------------------

test("settings: the start screen's Settings button opens the screen and Escape returns with the focus on the opener", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await closeOverlays(page);
  await page.waitForFunction(() => !document.getElementById("start").hidden, {
    timeout: 10_000, polling: 50,
  });
  await page.click("#start-settings");
  await waitForSettings(page, true);
  const open = await page.evaluate(() => ({
    startHidden: document.getElementById("start").hidden,
    phase: window.mineworld.phase,
    active: document.activeElement ? document.activeElement.id : null,
  }));
  assert.ok(open.startHidden, "Settings replaces the start screen while it is open");
  assert.equal(open.phase, "start", "opening Settings from the start screen keeps the phase");
  assert.equal(open.active, "settings-close", "Settings opens with the focus on the Close button");
  await page.keyboard.press("Escape");
  await waitForSettings(page, false);
  const back = await page.evaluate(() => ({
    startHidden: document.getElementById("start").hidden,
    phase: window.mineworld.phase,
    active: document.activeElement ? document.activeElement.id : null,
  }));
  assert.ok(!back.startHidden, "Esc returns to the start screen");
  assert.equal(back.phase, "start", "the phase never moved while Settings was open");
  assert.equal(back.active, "start-settings", "the focus returns to the control that opened Settings");
});

test("settings: the Close button returns to the start screen with the focus on the opener", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  // The premise chains: the proof above closed Settings back on the start
  // screen with the focus on the opener.
  await page.waitForFunction(() => !document.getElementById("start").hidden, {
    timeout: 10_000, polling: 50,
  });
  await page.click("#start-settings");
  await waitForSettings(page, true);
  await page.click("#settings-close");
  await waitForSettings(page, false);
  const back = await page.evaluate(() => ({
    startHidden: document.getElementById("start").hidden,
    active: document.activeElement ? document.activeElement.id : null,
  }));
  assert.ok(!back.startHidden, "the Close button returns to the start screen");
  assert.equal(back.active, "start-settings", "the focus returns to the control that opened Settings");
});

test("settings: the pause menu's Settings item opens the screen; Escape and Close return with the focus on the item", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePlaying(page);
  await page.keyboard.press("Escape");
  await waitPaused(page);
  // Escape route.
  await page.click("#pause-settings");
  await waitForSettings(page, true);
  const open = await page.evaluate(() => ({
    phase: window.mineworld.phase,
    pauseHidden: document.getElementById("pause").hidden,
    active: document.activeElement ? document.activeElement.id : null,
  }));
  assert.equal(open.phase, "paused", "Settings from the menu keeps the paused phase");
  assert.ok(open.pauseHidden, "Settings replaces the pause menu while it is open");
  assert.equal(open.active, "settings-close", "Settings opens with the focus on the Close button");
  await page.keyboard.press("Escape");
  await waitForSettings(page, false);
  const escBack = await page.evaluate(() => ({
    phase: window.mineworld.phase,
    pauseHidden: document.getElementById("pause").hidden,
    active: document.activeElement ? document.activeElement.id : null,
  }));
  assert.equal(escBack.phase, "paused", "Esc on Settings returns to the menu, not to the game");
  assert.ok(!escBack.pauseHidden, "the pause menu is back");
  assert.equal(escBack.active, "pause-settings", "the focus returns to the menu's Settings item");
  // Close-button route.
  await page.click("#pause-settings");
  await waitForSettings(page, true);
  await page.click("#settings-close");
  await waitForSettings(page, false);
  const closeBack = await page.evaluate(() => ({
    pauseHidden: document.getElementById("pause").hidden,
    active: document.activeElement ? document.activeElement.id : null,
  }));
  assert.ok(!closeBack.pauseHidden, "the Close button returns to the menu");
  assert.equal(closeBack.active, "pause-settings", "the focus returns to the menu's Settings item");
  await page.click("#resume");
  await waitPhase(page, "playing");
});

// --- the pause menu's five items ---------------------------------------------

test("settings: the pause menu holds Resume, New world, Help, Settings and Exit, and Tab reaches each of them", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePlaying(page);
  await page.keyboard.press("Escape");
  await waitPaused(page);
  const items = await page.evaluate(() =>
    Array.from(document.querySelectorAll("#pause button, #pause a"), (el) => ({
      id: el.id,
      text: el.textContent.trim(),
    })),
  );
  assert.deepEqual(items.map((i) => i.id),
    ["resume", "new-world", "pause-help", "pause-settings", "exit-menu"],
    "the menu carries the five items in order");
  assert.deepEqual(items.map((i) => i.text),
    ["Resume", "New world", "Help", "Settings", "Exit"],
    "the five items carry their names");
  // The keyboard walk: every item is a tab stop, and the walk wraps.
  const focusedId = () => page.evaluate(() => document.activeElement ? document.activeElement.id : null);
  assert.equal(await focusedId(), "resume", "the menu opens with the focus on Resume");
  const expected = ["new-world", "pause-help", "pause-settings", "exit-menu", "resume"];
  for (const id of expected) {
    await page.keyboard.press("Tab");
    assert.equal(await focusedId(), id, `Tab must reach ${id}: every item is keyboard-reachable`);
  }
  // Activation with the keyboard alone: Enter on Resume resumes the game.
  await page.keyboard.press("Enter");
  await waitPhase(page, "playing");
});

// --- the keyboard-only contract over every control ----------------------------

test("settings: every slider and toggle works with the keyboard alone and applies live", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await openSettingsViaPause(page);
  // The tab stops: the five controls, Close and the exit link, in DOM order.
  const stops = await page.evaluate(() =>
    Array.from(document.querySelectorAll("#settings a[href], #settings button, #settings input"), (el) => el.id),
  );
  assert.deepEqual(stops, [
    "setting-sensitivity", "setting-invert-y", "setting-field-of-view",
    "setting-sound", "setting-volume", "settings-close", "settings-exit",
  ], "the panel's focusable items are the five controls plus Close and the exit link");
  const focusedId = () => page.evaluate(() => document.activeElement ? document.activeElement.id : null);
  assert.equal(await focusedId(), "settings-close", "the panel opens with the focus on Close");
  // Walk the stops backwards to the first control, then drive each one.
  await page.keyboard.press("Tab");
  assert.equal(await focusedId(), "settings-exit", "Tab from Close reaches the exit link");
  await page.keyboard.press("Tab");
  assert.equal(await focusedId(), "setting-sensitivity", "Tab past the last stop wraps to the first control");
  // Sensitivity: park on 1.0, then ArrowRight raises it by two steps, live.
  await driveRangeTo(page, "#setting-sensitivity", SETTINGS_DEFAULTS.sensitivity, SENSITIVITY_STEP);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  const sensValue = await readValue(page, "#setting-sensitivity");
  assert.ok(Math.abs(sensValue - 1.2) < 1e-6,
    `the slider must reach 1.2 through two ArrowRight presses, got ${sensValue}`);
  assert.equal(await readText(page, "#sensitivity-value"), "1.2\u00d7",
    "the sensitivity read-out shows the current value");
  assert.ok(Math.abs(await page.evaluate(() => window.mineworld.sensitivity) - 1.2) < 1e-6,
    "the applied sensitivity follows the slider live");
  // Invert-Y: park Off through the same key, then Space flips it On, live.
  await page.keyboard.press("Tab");
  assert.equal(await focusedId(), "setting-invert-y", "Tab reaches the invert-Y toggle");
  await setToggleTo(page, "#setting-invert-y", false);
  assert.equal(await readText(page, "#invert-y-value"), "Off",
    "the invert-Y read-out shows Off");
  await page.keyboard.press("Space");
  assert.equal(await readChecked(page, "#setting-invert-y"), true,
    "Space checks the invert-Y toggle");
  assert.equal(await readText(page, "#invert-y-value"), "On",
    "the invert-Y read-out shows On");
  assert.equal(await page.evaluate(() => window.mineworld.invertY), true,
    "the applied invert-Y flag follows the toggle live");
  // Field of view: park on the default, then ArrowRight raises it, the
  // camera follows.
  await page.keyboard.press("Tab");
  assert.equal(await focusedId(), "setting-field-of-view", "Tab reaches the field-of-view slider");
  await driveRangeTo(page, "#setting-field-of-view", SETTINGS_DEFAULTS.fieldOfView, FOV_STEP);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  assert.equal(await readText(page, "#field-of-view-value"), "80\u00b0",
    "the field-of-view read-out shows the current value");
  await page.waitForFunction(() => window.mineworld.fov === 80, { timeout: 8000, polling: 50 });
  // Sound: park On through the same key, then Space turns it Off.
  await page.keyboard.press("Tab");
  assert.equal(await focusedId(), "setting-sound", "Tab reaches the sound toggle");
  await setToggleTo(page, "#setting-sound", true);
  assert.equal(await readText(page, "#sound-value"), "On",
    "the sound read-out shows On");
  await page.keyboard.press("Space");
  assert.equal(await readText(page, "#sound-value"), "Off",
    "the sound read-out shows Off");
  assert.equal(await page.evaluate(() => window.mineworld.sound), false,
    "the stored sound preference follows the toggle");
  // Volume: park on the default, then ArrowLeft lowers it by two steps.
  await page.keyboard.press("Tab");
  assert.equal(await focusedId(), "setting-volume", "Tab reaches the volume slider");
  await driveRangeTo(page, "#setting-volume", SETTINGS_DEFAULTS.volume, VOLUME_STEP);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  const volume = await page.evaluate(() => window.mineworld.volume);
  assert.ok(Math.abs(volume - 0.7) < 1e-6, `the volume must reach 0.7, got ${volume}`);
  assert.equal(await readText(page, "#volume-value"), "70%",
    "the volume read-out shows the current value");
  // The walk home: Tab lands on Close, Enter closes, focus returns.
  await page.keyboard.press("Tab");
  assert.equal(await focusedId(), "settings-close", "Tab from the volume slider reaches Close");
  await page.keyboard.press("Enter");
  await waitForSettings(page, false);
  assert.equal(await focusedId(), "pause-settings",
    "the focus returns to the opener after the tour");
});

// --- the live couplings the ticket names individually -------------------------

test("settings: the field-of-view control updates the camera and the hook reports the new FOV", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await openSettingsViaPause(page);
  await driveRangeTo(page, "#setting-field-of-view", SETTINGS_DEFAULTS.fieldOfView, FOV_STEP);
  // Park on the default, then fifteen steps up: 75 -> 90.
  for (let i = 0; i < 15; i++) await page.keyboard.press("ArrowRight");
  assert.equal(await readText(page, "#field-of-view-value"), "90\u00b0",
    "the read-out shows 90 degrees");
  await page.waitForFunction(() => window.mineworld.fov === 90, { timeout: 8000, polling: 50 });
  const cameraFov = await page.evaluate(() => window.mineworld.stage.camera.fov);
  assert.equal(cameraFov, 90, "the camera itself carries the new field of view");
  await page.keyboard.press("Escape");
  await waitForSettings(page, false);
});

test("settings: the invert-Y toggle flips the applied look flag both ways", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await openSettingsViaPause(page);
  await setToggleTo(page, "#setting-invert-y", false);
  await page.keyboard.press("Space");
  assert.equal(await page.evaluate(() => window.mineworld.invertY), true,
    "the applied look flag flips on");
  await page.keyboard.press("Space");
  assert.equal(await page.evaluate(() => window.mineworld.invertY), false,
    "the applied look flag flips back");
  await page.keyboard.press("Escape");
  await waitForSettings(page, false);
});

// --- the sensitivity coupling, measured with the arrow keys -------------------

test("settings: arrow-key turning obeys the sensitivity — the larger value turns further per frame, lock inactive", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePlaying(page);
  // The ticket's clause: the proof runs with the pointer lock inactive.
  // The suite's lock refusal (header note) makes it so for every load.
  assert.equal(await page.evaluate(() => window.mineworld.locked), false,
    "the premise: the pointer lock is inactive");
  // High sensitivity first (-> 2.0), then low (-> 0.5): the same held
  // ArrowRight sequence runs at each, and the frame-normalised rate must
  // grow with the sensitivity.
  await driveSensitivityViaMenu(page, 2.0);
  const high = await measureArrowTurn(page);
  await driveSensitivityViaMenu(page, 0.5);
  const low = await measureArrowTurn(page);
  assert.ok(high.yawDelta < 0, `ArrowRight must turn one way, got delta ${high.yawDelta}`);
  assert.ok(low.yawDelta < 0, `ArrowRight must turn the same way at the low sensitivity, got ${low.yawDelta}`);
  assert.ok(high.rate > 0 && low.rate > 0, "both runs must actually turn");
  // The sensitivities differ 4x; the threshold keeps a wide margin for the
  // frame-time jitter the normalisation leaves.
  assert.ok(high.rate > low.rate * 2.5,
    `the larger sensitivity must yield the larger yaw rate per frame: high ${high.rate.toFixed(6)} vs low ${low.rate.toFixed(6)}`);
});

// --- persistence across a reload ----------------------------------------------

test("settings: the five values persist across a reload and the reopened screen shows them", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await openSettingsViaPause(page);
  // Drive all five controls to their targets through the keyboard, each
  // press count derived from the current value.
  await driveRangeTo(page, "#setting-sensitivity", 1.5, SENSITIVITY_STEP);
  await setToggleTo(page, "#setting-invert-y", true);
  await driveRangeTo(page, "#setting-field-of-view", 90, FOV_STEP);
  await setToggleTo(page, "#setting-sound", false);
  await driveRangeTo(page, "#setting-volume", 0.7, VOLUME_STEP);
  // The live state matches.
  await page.waitForFunction(() => window.mineworld.fov === 90, { timeout: 8000, polling: 50 });
  const live = await page.evaluate(() => ({
    sensitivity: window.mineworld.sensitivity,
    invertY: window.mineworld.invertY,
    fov: window.mineworld.fov,
    sound: window.mineworld.sound,
    volume: window.mineworld.volume,
  }));
  assert.ok(Math.abs(live.sensitivity - 1.5) < 1e-6, `live sensitivity 1.5, got ${live.sensitivity}`);
  assert.equal(live.invertY, true, "live invert-Y on");
  assert.equal(live.fov, 90, "live camera FOV 90");
  assert.equal(live.sound, false, "live sound off");
  assert.ok(Math.abs(live.volume - 0.7) < 1e-6, `live volume 0.7, got ${live.volume}`);
  // The store holds exactly the one key.
  const stored = await page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
    return { raw, keys };
  }, SETTINGS_STORAGE_KEY);
  assert.deepEqual(stored.keys, [SETTINGS_STORAGE_KEY], "the preferences live in exactly one key");
  const storedValues = JSON.parse(stored.raw);
  assert.ok(Math.abs(storedValues.sensitivity - 1.5) < 1e-6, `stored sensitivity 1.5, got ${storedValues.sensitivity}`);
  assert.equal(storedValues.invertY, true, "stored invert-Y on");
  assert.equal(storedValues.fieldOfView, 90, `stored field of view 90, got ${storedValues.fieldOfView}`);
  assert.equal(storedValues.sound, false, "stored sound off");
  assert.ok(Math.abs(storedValues.volume - 0.7) < 1e-6, `stored volume 0.7, got ${storedValues.volume}`);
  // Reload: the hook and the DOM both show the stored values.
  await session.reloadWorld({ presentation: false });
  await page.waitForFunction(
    () => !document.getElementById("start").hidden && window.mineworld.phase === "start",
    { timeout: 10_000, polling: 50 },
  );
  const reloaded = await page.evaluate(() => ({
    sensitivity: window.mineworld.sensitivity,
    invertY: window.mineworld.invertY,
    fov: window.mineworld.fov,
    sound: window.mineworld.sound,
    volume: window.mineworld.volume,
  }));
  assert.ok(Math.abs(reloaded.sensitivity - 1.5) < 1e-6, `reloaded sensitivity 1.5, got ${reloaded.sensitivity}`);
  assert.equal(reloaded.invertY, true, "reloaded invert-Y on");
  assert.equal(reloaded.fov, 90, "reloaded camera FOV 90");
  assert.equal(reloaded.sound, false, "reloaded sound off");
  assert.ok(Math.abs(reloaded.volume - 0.7) < 1e-6, `reloaded volume 0.7, got ${reloaded.volume}`);
  // The screen opens from the start screen and its controls show the values.
  await page.click("#start-settings");
  await waitForSettings(page, true);
  const dom = await page.evaluate(() => ({
    sensitivity: document.getElementById("setting-sensitivity").value,
    invertY: document.getElementById("setting-invert-y").checked,
    fov: document.getElementById("setting-field-of-view").value,
    sound: document.getElementById("setting-sound").checked,
    volume: document.getElementById("setting-volume").value,
    sensitivityText: document.getElementById("sensitivity-value").textContent,
    fovText: document.getElementById("field-of-view-value").textContent,
    volumeText: document.getElementById("volume-value").textContent,
  }));
  assert.ok(Math.abs(Number(dom.sensitivity) - 1.5) < 1e-6, `the slider shows 1.5, got ${dom.sensitivity}`);
  assert.equal(dom.invertY, true, "the toggle shows on");
  assert.equal(Number(dom.fov), 90, `the slider shows 90, got ${dom.fov}`);
  assert.equal(dom.sound, false, "the toggle shows off");
  assert.ok(Math.abs(Number(dom.volume) - 0.7) < 1e-6, `the slider shows 0.7, got ${dom.volume}`);
  assert.equal(dom.sensitivityText, "1.5\u00d7", "the sensitivity read-out shows the stored value");
  assert.equal(dom.fovText, "90\u00b0", "the field-of-view read-out shows the stored value");
  assert.equal(dom.volumeText, "70%", "the volume read-out shows the stored value");
  // Clean up: the stored key goes, the next proof boots on the defaults.
  await page.keyboard.press("Escape");
  await waitForSettings(page, false);
  await page.evaluate((key) => localStorage.removeItem(key), SETTINGS_STORAGE_KEY);
});

// --- corrupt and missing payloads ----------------------------------------------

test("settings: a corrupt payload boots clean on the imported defaults", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await closeOverlays(page);
  await page.evaluate((key) => localStorage.setItem(key, "{{{ not json at all"), SETTINGS_STORAGE_KEY);
  const errorsBefore = session.consoleErrors.length;
  await session.reloadWorld({ presentation: false });
  await page.waitForFunction(
    () => !document.getElementById("start").hidden && window.mineworld.phase === "start",
    { timeout: 10_000, polling: 50 },
  );
  assert.equal(session.consoleErrors.length, errorsBefore, "the corrupt boot logs no console error");
  const state = await page.evaluate(() => ({
    sensitivity: window.mineworld.sensitivity,
    invertY: window.mineworld.invertY,
    fov: window.mineworld.fov,
    sound: window.mineworld.sound,
    volume: window.mineworld.volume,
  }));
  assert.equal(state.sensitivity, SETTINGS_DEFAULTS.sensitivity, "sensitivity falls back to the default");
  assert.equal(state.invertY, SETTINGS_DEFAULTS.invertY, "invert-Y falls back to the default");
  assert.equal(state.fov, SETTINGS_DEFAULTS.fieldOfView, "field of view falls back to the default");
  assert.equal(state.sound, SETTINGS_DEFAULTS.sound, "sound falls back to the default");
  assert.equal(state.volume, SETTINGS_DEFAULTS.volume, "volume falls back to the default");
  // The DOM shows the defaults too.
  await page.click("#start-settings");
  await waitForSettings(page, true);
  const dom = await page.evaluate(() => ({
    sensitivity: document.getElementById("setting-sensitivity").value,
    invertY: document.getElementById("setting-invert-y").checked,
    fov: document.getElementById("setting-field-of-view").value,
    sound: document.getElementById("setting-sound").checked,
    volume: document.getElementById("setting-volume").value,
  }));
  assert.equal(Number(dom.sensitivity), SETTINGS_DEFAULTS.sensitivity, "the slider sits on the default");
  assert.equal(dom.invertY, SETTINGS_DEFAULTS.invertY, "the toggle sits on the default");
  assert.equal(Number(dom.fov), SETTINGS_DEFAULTS.fieldOfView, "the FOV slider sits on the default");
  assert.equal(dom.sound, SETTINGS_DEFAULTS.sound, "the sound toggle sits on the default");
  assert.ok(Math.abs(Number(dom.volume) - SETTINGS_DEFAULTS.volume) < 1e-6,
    "the volume slider sits on the default");
  await page.keyboard.press("Escape");
  await waitForSettings(page, false);
});

test("settings: missing data boots clean on the imported defaults", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await page.evaluate((key) => localStorage.removeItem(key), SETTINGS_STORAGE_KEY);
  const errorsBefore = session.consoleErrors.length;
  await session.reloadWorld({ presentation: false });
  await page.waitForFunction(
    () => !document.getElementById("start").hidden && window.mineworld.phase === "start",
    { timeout: 10_000, polling: 50 },
  );
  assert.equal(session.consoleErrors.length, errorsBefore, "the clean boot logs no console error");
  const state = await page.evaluate(() => ({
    sensitivity: window.mineworld.sensitivity,
    invertY: window.mineworld.invertY,
    fov: window.mineworld.fov,
    sound: window.mineworld.sound,
    volume: window.mineworld.volume,
  }));
  assert.deepEqual(state, {
    sensitivity: SETTINGS_DEFAULTS.sensitivity,
    invertY: SETTINGS_DEFAULTS.invertY,
    fov: SETTINGS_DEFAULTS.fieldOfView,
    sound: SETTINGS_DEFAULTS.sound,
    volume: SETTINGS_DEFAULTS.volume,
  }, "every value equals the imported default");
});

// --- readability at 390 px -------------------------------------------------------

test("settings: the screen stays readable at 390 px wide with no horizontal overflow", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  // The premise chains: the proof above booted clean on the start screen.
  await page.waitForFunction(() => !document.getElementById("start").hidden, {
    timeout: 10_000, polling: 50,
  });
  await page.setViewport({ width: 390, height: 844 });
  try {
    await page.click("#start-settings");
    await waitForSettings(page, true);
    const audit = await page.evaluate(() => {
      const de = document.documentElement;
      const inner = window.innerWidth;
      const crossing = [];
      for (const el of document.querySelectorAll("#settings, #settings *")) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        if (rect.left < -0.5 || rect.right > inner + 0.5) {
          crossing.push(el.id || el.tagName);
        }
      }
      return {
        scrollWidth: de.scrollWidth,
        clientWidth: de.clientWidth,
        crossing,
        labelSizes: Array.from(
          document.querySelectorAll("#settings .setting-label"),
          (el) => parseFloat(getComputedStyle(el).fontSize),
        ),
      };
    });
    assert.ok(audit.scrollWidth <= audit.clientWidth,
      `the page must not scroll sideways: scrollWidth ${audit.scrollWidth} vs clientWidth ${audit.clientWidth}`);
    assert.deepEqual(audit.crossing, [],
      `no settings element may cross the viewport horizontally, got ${audit.crossing.join(", ")}`);
    for (const size of audit.labelSizes) {
      assert.ok(size >= 14, `every control label stays at least 14 px, got ${size}`);
    }
    // Close the panel so the next proof chains on the start screen.
    await page.keyboard.press("Escape");
    await waitForSettings(page, false);
  } finally {
    await page.setViewport({ width: 900, height: 600 });
  }
});

// --- the panel's copy -------------------------------------------------------------

test("settings: the control labels are at least 14 px", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  // The premise chains: the 390 px proof closed Settings back on the start
  // screen and restored the viewport.
  await page.waitForFunction(() => !document.getElementById("start").hidden, {
    timeout: 10_000, polling: 50,
  });
  await page.click("#start-settings");
  await waitForSettings(page, true);
  const sizes = await page.evaluate(() =>
    Array.from(document.querySelectorAll("#settings .setting-label"), (el) => ({
      text: el.textContent.trim(),
      size: parseFloat(getComputedStyle(el).fontSize),
    })),
  );
  assert.equal(sizes.length, 5, "the panel carries five control labels");
  for (const label of sizes) {
    assert.ok(label.size >= 14, `the "${label.text}" label must be at least 14 px, got ${label.size}`);
  }
  await page.keyboard.press("Escape");
  await waitForSettings(page, false);
});

test("settings: the Settings screen holds no Help control", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await page.click("#start-settings");
  await waitForSettings(page, true);
  const audit = await page.evaluate(() => {
    const panel = document.getElementById("settings");
    const controls = Array.from(panel.querySelectorAll("a, button, input"));
    return {
      helpTexts: controls.filter((el) => /help/i.test(el.textContent || "")).map((el) => el.id),
      helpIds: controls.filter((el) => /help/i.test(el.id)).map((el) => el.id),
      dataControls: panel.querySelectorAll("[data-control]").length,
      controlTexts: controls.map((el) => (el.textContent || "").trim()),
    };
  });
  assert.deepEqual(audit.helpTexts, [], "no control in the panel reads Help");
  assert.deepEqual(audit.helpIds, [], "no control id in the panel names Help");
  assert.equal(audit.dataControls, 0, "the panel carries no control-registry rows");
  assert.ok(!audit.controlTexts.some((text) => /help/i.test(text)),
    `no panel text may offer Help, got ${audit.controlTexts.join(" | ")}`);
  await page.keyboard.press("Escape");
  await waitForSettings(page, false);
});

// --- the error guard ----------------------------------------------------------------

test("settings: the run stays free of console and page errors", { skip: BROWSER_SKIP_REASON }, () => {
  assert.deepEqual(session.pageErrors, [], `page errors: ${session.pageErrors.join("; ")}`);
  assert.deepEqual(session.consoleErrors, [], `console errors: ${session.consoleErrors.join("; ")}`);
});
// Ticket #312 look round 2 finding 8: the Off checkbox drew as a bare white
// square while the On box was an orange ticked box — two styles on one
// control. Both states now wear one token-driven box: the native skin is
// off, the box keeps one border width and one border colour in both states,
// and only the fill swaps between the raised-panel token and the accent.
// The probe reads the computed styles of the two states and pins the tokens
// they wear, parsed from the token file so the test states product values.
test("settings: both toggle states wear one token-driven box style", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await closeOverlays(page);
  await page.click("#start-settings");
  await page.waitForFunction(() => !document.getElementById("settings").hidden, {
    timeout: 10_000, polling: 50,
  });
  const read = await page.evaluate(() => {
    const el = document.getElementById("setting-invert-y");
    const snap = () => {
      const s = getComputedStyle(el);
      return {
        appearance: s.appearance,
        bg: s.backgroundColor,
        bw: s.borderTopWidth,
        bc: s.borderTopColor,
        w: s.width,
        h: s.height,
      };
    };
    const off = snap();
    el.click();
    const on = snap();
    el.click();
    const raised = getComputedStyle(document.documentElement).getPropertyValue("--color-raised").trim();
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--color-accent").trim();
    return { off, on, raised, accent };
  });
  const hexToRgb = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
  };
  assert.equal(read.off.appearance, "none", "the checkbox still wears the native skin: two styles on one control");
  assert.equal(read.on.appearance, "none", "the checked box still wears the native skin");
  assert.equal(read.off.bw, read.on.bw, "the border width changes between the two states");
  assert.equal(read.off.bc, read.on.bc, "the border colour changes between the two states");
  assert.equal(read.off.w, read.on.w, "the box grows or shrinks between the two states");
  assert.equal(read.off.h, read.on.h, "the box grows or shrinks between the two states");
  assert.equal(read.off.bg, hexToRgb(read.raised), "the Off box does not wear the raised-panel token");
  assert.equal(read.on.bg, hexToRgb(read.accent), "the On box does not wear the accent token");
});
