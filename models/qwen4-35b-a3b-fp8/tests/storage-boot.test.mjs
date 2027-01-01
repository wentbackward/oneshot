// tests/storage-boot.test.mjs — ticket #338, item 1: the settings boot
// path under a blocked storage, and the working path beside it.
//
// The proofs drive the real product. The blocked session installs a
// throwing localStorage accessor BEFORE the product loads (the
// evaluateOnNewDocument pattern the settings suite uses for the lock
// refusal): every access raises a SecurityError, the private-mode /
// blocked-webview shape. The old boot read the global directly, so the
// throw escaped main() and the ready hook never arrived — openWorld's
// ready wait is the red line. The working session runs the same boot on
// ordinary storage: a stored payload loads into the controls and a move
// stores back under the one key, so the working path stays as it was.
//
// Hermetic: the shared local static server and system Chrome of
// world-harness.mjs, nothing downloaded at run time. Run from the sandbox
// folder:  node tests/storage-boot.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createWorldSession, BROWSER_SKIP_REASON } from "./world-harness.mjs";
import { SETTINGS_DEFAULTS } from "../mineworld/src/config.js";
import { SETTINGS_STORAGE_KEY } from "../mineworld/src/settings.js";

// Installed before every document load of the blocked session: the
// localStorage accessor itself throws, so any direct read takes the boot
// path with it (the review-308 finding's shape).
function blockStorage() {
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    get() {
      throw new DOMException("The operation is insecure.", "SecurityError");
    },
  });
}

// The stored payload the working-path proof seeds and reads back: five
// values none of the defaults carry, so a load that ignores the payload
// cannot pass by coincidence.
const SEEDED = { sensitivity: 1.7, invertY: true, fieldOfView: 90, sound: false, volume: 0.35 };

async function waitForSettings(page, open, timeoutMs = 8000) {
  await page.waitForFunction(
    (want) => (document.getElementById("settings").hidden === false) === want,
    { timeout: timeoutMs, polling: 50 },
    open,
  );
}

let blocked; // the session under the throwing accessor
let working; // the session on ordinary storage

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  blocked = await createWorldSession({ width: 900, height: 600 });
  await blocked.page.evaluateOnNewDocument(blockStorage);
  // The ready wait IS the boot-path proof: a throw that escapes main()
  // never sets the hook, and this call rejects on the timeout.
  await blocked.openWorld({ presentation: false });
  working = await createWorldSession({ width: 900, height: 600 });
  await working.openWorld({ presentation: false });
});

after(async () => {
  if (blocked) await blocked.close();
  if (working) await working.close();
});

// --- the blocked session: the boot path survives the throwing accessor ----

test("storage boot: a throwing localStorage accessor does not take the boot path — the hook, the start screen and a clean console all arrive", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = blocked.page;
  // The premise holds: the accessor still throws on this page.
  const threw = await page.evaluate(() => {
    try {
      void localStorage;
      return false;
    } catch {
      return true;
    }
  });
  assert.equal(threw, true, "the blocked session must run under a throwing accessor");
  assert.deepEqual(blocked.pageErrors, [], "boot must not raise a page error");
  assert.deepEqual(blocked.consoleErrors, [], "boot must keep the console clean");
  const state = await page.evaluate(() => ({
    ready: Boolean(window.mineworld) && window.mineworld.ready === true,
    startVisible: !document.getElementById("start").hidden,
    fatalShown: !document.getElementById("fatal").hidden,
  }));
  assert.equal(state.ready, true, "the ready hook must arrive through a blocked storage");
  assert.equal(state.startVisible, true, "the start screen must open");
  assert.equal(state.fatalShown, false, "the fatal screen must stay hidden");
});

test("storage boot: settings read and write survive the blocked store — the defaults load, the slider applies live, nothing crashes", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = blocked.page;
  await page.click("#start-settings");
  await waitForSettings(page, true);
  // The read path: the blocked store reads as missing data, so the panel
  // paints the config.js defaults.
  const defaults = await page.evaluate(() => ({
    sensitivity: Number(document.querySelector("#setting-sensitivity").value),
    sensitivityText: document.getElementById("sensitivity-value").textContent,
    fovText: document.getElementById("field-of-view-value").textContent,
    volumeText: document.getElementById("volume-value").textContent,
    invertY: document.getElementById("setting-invert-y").checked,
    sound: document.getElementById("setting-sound").checked,
    hookSensitivity: window.mineworld.sensitivity,
  }));
  assert.equal(defaults.sensitivity, SETTINGS_DEFAULTS.sensitivity, "the slider sits on the default sensitivity");
  assert.equal(defaults.sensitivityText, `${SETTINGS_DEFAULTS.sensitivity.toFixed(1)}\u00d7`, "the sensitivity read-out shows the default");
  assert.equal(defaults.fovText, `${Math.round(SETTINGS_DEFAULTS.fieldOfView)}\u00b0`, "the FOV read-out shows the default");
  assert.equal(defaults.volumeText, `${Math.round(SETTINGS_DEFAULTS.volume * 100)}%`, "the volume read-out shows the default");
  assert.equal(defaults.invertY, SETTINGS_DEFAULTS.invertY, "invert-Y sits on the default");
  assert.equal(defaults.sound, SETTINGS_DEFAULTS.sound, "sound sits on the default");
  assert.equal(defaults.hookSensitivity, SETTINGS_DEFAULTS.sensitivity, "the look code holds the default sensitivity");
  // The write path: a move applies live and persists through the blocked
  // store — the persist call runs against the null handle without a throw.
  await page.focus("#setting-sensitivity");
  await page.keyboard.press("ArrowRight");
  const moved = await page.evaluate(() => ({
    sensitivity: window.mineworld.sensitivity,
    sensitivityText: document.getElementById("sensitivity-value").textContent,
  }));
  assert.ok(Math.abs(moved.sensitivity - (SETTINGS_DEFAULTS.sensitivity + 0.1)) < 1e-6,
    `the slider step must apply live, got ${moved.sensitivity}`);
  assert.equal(moved.sensitivityText, `${(SETTINGS_DEFAULTS.sensitivity + 0.1).toFixed(1)}\u00d7`, "the read-out follows the move");
  assert.deepEqual(blocked.pageErrors, [], "the move must not raise a page error");
  assert.deepEqual(blocked.consoleErrors, [], "the move must keep the console clean");
});

test("storage boot: play survives the blocked store — the world runs behind the start screen's successor", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = blocked.page;
  await page.keyboard.press("Escape"); // the settings panel closes back to the start screen
  await waitForSettings(page, false);
  await page.click("#play");
  await page.waitForFunction(() => window.mineworld.phase === "playing", { timeout: 10_000, polling: 50 });
  assert.deepEqual(blocked.pageErrors, [], "entering play must not raise a page error");
});

// --- the working session: the unchanged path beside it ---------------------

test("storage boot: the working path is unchanged — a stored payload loads into the controls and a move stores back under the one key", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = working.page;
  await page.evaluate((key, payload) => {
    localStorage.setItem(key, JSON.stringify(payload));
  }, SETTINGS_STORAGE_KEY, SEEDED);
  await working.reloadWorld({ presentation: false });
  await page.waitForFunction(
    () => !document.getElementById("start").hidden && window.mineworld.phase === "start",
    { timeout: 10_000, polling: 50 },
  );
  await page.click("#start-settings");
  await waitForSettings(page, true);
  // The read path: every control shows the seeded value.
  const loaded = await page.evaluate(() => ({
    sensitivity: Number(document.querySelector("#setting-sensitivity").value),
    sensitivityText: document.getElementById("sensitivity-value").textContent,
    fovText: document.getElementById("field-of-view-value").textContent,
    volumeText: document.getElementById("volume-value").textContent,
    invertY: document.getElementById("setting-invert-y").checked,
    sound: document.getElementById("setting-sound").checked,
  }));
  assert.equal(loaded.sensitivity, SEEDED.sensitivity, "the slider shows the stored sensitivity");
  assert.equal(loaded.sensitivityText, "1.7\u00d7", "the sensitivity read-out shows the stored value");
  assert.equal(loaded.fovText, "90\u00b0", "the FOV read-out shows the stored value");
  assert.equal(loaded.volumeText, "35%", "the volume read-out shows the stored value");
  assert.equal(loaded.invertY, SEEDED.invertY, "invert-Y shows the stored value");
  assert.equal(loaded.sound, SEEDED.sound, "sound shows the stored value");
  // The write path: a move stores back under the one key.
  await page.focus("#setting-volume");
  await page.keyboard.press("ArrowLeft"); // 0.35 -> 0.30 on the 0.05 step
  const stored = await page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  }, SETTINGS_STORAGE_KEY);
  assert.ok(stored, "the key must hold a payload after the move");
  assert.ok(Math.abs(stored.volume - 0.3) < 1e-6, `the stored volume must follow the move, got ${stored.volume}`);
  assert.equal(stored.sensitivity, SEEDED.sensitivity, "the untouched fields ride along unchanged");
  // Clean up: the stored key goes, the session ends on defaults.
  await page.evaluate((key) => localStorage.removeItem(key), SETTINGS_STORAGE_KEY);
});
