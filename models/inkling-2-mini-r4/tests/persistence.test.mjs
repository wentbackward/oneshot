#!/usr/bin/env node
// ================================================================
// Persistence test — the shipped stillwater.html (ticket #259)
//
// Boots the page, changes every setting in the settings dialog,
// asserts the stored data in browser storage, then boots a FRESH
// window against the same storage and asserts the settings survive
// the simulated reload. Missing or corrupt stored data falls back to
// the token defaults — per key, never all or nothing.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/persistence.test.mjs
// ================================================================
import { bootPage, keydown, dispatchChange, elementKeydown } from "./boot.mjs";
import { STORAGE_KEY } from "../assets/settings.js";
import { tokens } from "../assets/tokens.js";

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try { await fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

// The stored values the settings dialog writes.
const STORED = {
  mouseSensitivity: 0.004,
  invertY: true,
  fieldOfView: 92,
  renderQuality: "low",
  volume: 0.4,
  reducedMotion: true,
};

const storage = new Map();

async function boot(options = {}) {
  return bootPage({ motionAnswer: false, storage, ...options });
}

// Fresh store — a first-time visit, and the corrupt-store fallbacks
// exercise the same path they boot.
await check("the defaults apply to a missing store", async () => {
  const result = await boot();
  assert(!result.bootError, "the page did not boot");
  assert(result.app.camera.fov === tokens.defaults.fieldOfView,
    `the camera fov is ${result.app.camera.fov}, not the default ${tokens.defaults.fieldOfView}`);
  assert(result.app.walker.sensitivity === tokens.defaults.mouseSensitivity,
    `the walker sensitivity is ${result.app.walker.sensitivity}, not the default`);
  assert(result.app.walker.invertY === tokens.defaults.invertY, "the walker invert-Y is not the default");
});

await check("every setting survives a simulated reload", async () => {
  const boot1 = await boot();
  assert(!boot1.bootError, "boot 1 did not run");
  // Enter the walk and open the settings dialog, then change every control.
  boot1.elements.get("walk").click();
  keydown(boot1.window, "Escape");
  elementKeydown(boot1.elements.get("settings"), "Enter");
  const els1 = boot1.elements;
  assert(els1.get("settings-dialog").style.display === "flex", "the settings dialog did not open");

  const sens = els1.get("mouse-sensitivity");
  sens.value = String(STORED.mouseSensitivity);
  dispatchChange(sens);
  const invertY = els1.get("invert-y");
  invertY.checked = true;
  dispatchChange(invertY);
  const fov = els1.get("field-of-view");
  fov.value = String(STORED.fieldOfView);
  dispatchChange(fov);
  const low = els1.get("quality-low");
  low.checked = true;
  dispatchChange(low);
  const volume = els1.get("volume");
  volume.value = String(STORED.volume);
  dispatchChange(volume);
  const reduced = els1.get("reduced-motion");
  reduced.checked = true;
  dispatchChange(reduced);

  const stored = JSON.parse(storage.get(STORAGE_KEY));
  assert(stored && stored.mouseSensitivity === STORED.mouseSensitivity, `stored sensitivity ${stored && stored.mouseSensitivity}`);
  assert(stored.invertY === true, `stored invertY ${stored && stored.invertY}`);
  assert(stored.fieldOfView === STORED.fieldOfView, `stored fov ${stored && stored.fieldOfView}`);
  assert(stored.renderQuality === "low", `stored quality ${stored && stored.renderQuality}`);
  assert(stored.volume === STORED.volume, `stored volume ${stored && stored.volume}`);
  assert(stored.reducedMotion === true, `stored reduced motion ${stored && stored.reducedMotion}`);

  // A fresh boot against the same storage re-applies the settings.
  const boot2 = await boot();
  assert(!boot2.bootError, "boot 2 did not run");
  assert(boot2.app.camera.fov === STORED.fieldOfView,
    `boot 2 camera fov is ${boot2.app.camera.fov}, not ${STORED.fieldOfView}`);
  assert(boot2.app.walker.sensitivity === STORED.mouseSensitivity,
    `boot 2 walker sensitivity is ${boot2.app.walker.sensitivity}, not ${STORED.mouseSensitivity}`);
  assert(boot2.app.walker.invertY === true, "boot 2 walker invert-Y is not set");
  assert(boot2.app.grass.mesh.count === Math.round(tokens.grassCount * tokens.renderQualities.low.grassScale),
    `boot 2 grass count is ${boot2.app.grass.mesh.count}, not the low-quality count`);
  assert(boot2.raf.calls === 0, `boot 2 registered ${boot2.raf.calls} animation loop(s) — the stored reduced motion should hold the scene still`);

  // The settings dialog shows the stored values on open.
  boot2.elements.get("walk").click();
  keydown(boot2.window, "Escape");
  elementKeydown(boot2.elements.get("settings"), "Enter");
  const els2 = boot2.elements;
  assert(els2.get("field-of-view").value === String(STORED.fieldOfView),
    `boot 2 field of view control is at ${els2.get("field-of-view").value}`);
  assert(els2.get("mouse-sensitivity").value === String(STORED.mouseSensitivity),
    `boot 2 sensitivity control is at ${els2.get("mouse-sensitivity").value}`);
  assert(els2.get("invert-y").checked === true, "boot 2 invert-Y control is not checked");
  assert(els2.get("volume").value === String(STORED.volume),
    `boot 2 volume control is at ${els2.get("volume").value}`);
  assert(els2.get("reduced-motion").checked === true, "boot 2 reduced-motion control is not checked");
  assert(els2.get("quality-low").checked === true, "boot 2 low-quality radio is not checked");
});

await check("corrupt JSON falls back to the defaults", async () => {
  storage.set(STORAGE_KEY, "not json{[");
  const result = await boot();
  assert(!result.bootError, "the corrupt store did not boot");
  assert(result.app.camera.fov === tokens.defaults.fieldOfView,
    `the camera fov is ${result.app.camera.fov}, not the default`);
  assert(result.app.walker.sensitivity === tokens.defaults.mouseSensitivity,
    `the walker sensitivity is ${result.app.walker.sensitivity}, not the default`);
});

await check("corrupt values fall back per key; valid siblings are kept", async () => {
  storage.set(STORAGE_KEY, JSON.stringify({
    mouseSensitivity: "fast",      // invalid → default
    fieldOfView: 500,               // invalid → default
    volume: 0.4,                    // valid
    invertY: "yes",                 // invalid → default (false)
    renderQuality: "ultra",         // invalid → default (medium)
    reducedMotion: true,            // valid
  }));
  const result = await boot();
  assert(!result.bootError, "the per-key store did not boot");
  assert(result.app.camera.fov === tokens.defaults.fieldOfView,
    `field of view is ${result.app.camera.fov} — should fall back to the default`);
  assert(result.app.walker.sensitivity === tokens.defaults.mouseSensitivity,
    `sensitivity is ${result.app.walker.sensitivity} — should fall back to the default`);
  assert(result.app.walker.invertY === false, "invert-Y should fall back to false");
  assert(result.app.grass.mesh.count === tokens.grassCount,
    `grass count is ${result.app.grass.mesh.count} — should be the token count (medium default)`);
  assert(result.raf.calls === 0, "the stored reduced motion should hold the scene still at boot");
  const stored = JSON.parse(storage.get(STORAGE_KEY));
  assert(stored.volume === 0.4, `the valid volume was lost (${stored && stored.volume})`);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
