#!/usr/bin/env node
// tests/settings.test.mjs — the persisted settings module (pure ESM, hermetic:
// storage is injected, no browser APIs). Covers the acceptance criteria:
//   - missing / corrupt stored data yields the documented defaults;
//   - a save round-trips through storage;
//   - sensitivity scales the mouse deltas; invert-Y inverts the vertical delta;
//   - the field of view feeds camera.fov.
// Run: node tests/settings.test.mjs
let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok   - ${name}`);
  } catch (err) {
    failures += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
function assertAlmostEqual(actual, expected, label) {
  const diff = Math.abs(actual - expected);
  assert(diff < 1e-9, `${label}: expected ${expected}, got ${actual}`);
}

// ---- fake storage -----------------------------------------------------------
function fakeStorage(initial, { throwOnGet = false } = {}) {
  const map = new Map(initial ? Object.entries(initial) : []);
  return {
    getItem: (key) => {
      if (throwOnGet) throw new Error("storage unavailable (fake)");
      return map.has(key) ? map.get(key) : null;
    },
    setItem: (key, value) => { map.set(key, String(value)); },
    dump: () => Object.fromEntries(map),
  };
}

// ---- the module under test --------------------------------------------------
const {
  STORAGE_KEY,
  DEFAULT_SETTINGS,
  BASE_MOUSE_SENSITIVITY,
  sanitizeSettings,
  loadSettings,
  saveSettings,
  applyMouseDelta,
  applyCameraFov,
} = await import("../mineworld/settings.js");

function fakeCamera() {
  return { fov: 999, updates: 0, updateProjectionMatrix() { this.updates += 1; } };
}

const scenarios = [
  ["missing stored data yields the documented defaults", async () => {
    const s = loadSettings(null);
    assert(JSON.stringify(s) === JSON.stringify(DEFAULT_SETTINGS),
      `defaults were ${JSON.stringify(s)}, expected ${JSON.stringify(DEFAULT_SETTINGS)}`);
    const empty = loadSettings(fakeStorage());
    assert(JSON.stringify(empty) === JSON.stringify(DEFAULT_SETTINGS), "empty storage did not yield defaults");
  }],
  ["corrupt stored data yields the documented defaults", async () => {
    const bad = fakeStorage({ [STORAGE_KEY]: "not json {" });
    assert(JSON.stringify(loadSettings(bad)) === JSON.stringify(DEFAULT_SETTINGS),
      "corrupt JSON did not yield defaults");
    const wrongShape = fakeStorage({ [STORAGE_KEY]: JSON.stringify(42) });
    assert(JSON.stringify(loadSettings(wrongShape)) === JSON.stringify(DEFAULT_SETTINGS),
      "non-object JSON did not yield defaults");
  }],
  ["a throwing storage read yields the documented defaults", async () => {
    const s = loadSettings(fakeStorage(null, { throwOnGet: true }));
    assert(JSON.stringify(s) === JSON.stringify(DEFAULT_SETTINGS),
      `throwing storage did not yield defaults (${JSON.stringify(s)})`);
  }],
  ["wrong-typed fields are replaced per-field with the defaults", async () => {
    const stored = { sensitivity: "loud", invertY: "yes", fov: "wide", sound: "on", volume: "loud", unused: 1 };
    const s = sanitizeSettings(stored);
    assert(JSON.stringify(s) === JSON.stringify(DEFAULT_SETTINGS),
      `wrong-typed fields did not fall back (${JSON.stringify(s)})`);
    assert(!("unused" in s), "unknown keys were carried through");
  }],
  ["partial stored data merges with the defaults", async () => {
    const s = sanitizeSettings({ volume: 0.25 });
    assert(s.volume === 0.25, "known partial field was dropped");
    assert(s.sensitivity === DEFAULT_SETTINGS.sensitivity, "default sensitivity was not merged");
    assert(s.fov === DEFAULT_SETTINGS.fov && s.invertY === DEFAULT_SETTINGS.invertY
      && s.sound === DEFAULT_SETTINGS.sound, "missing fields did not fall back to defaults");
  }],
  ["out-of-range numbers are clamped, never spread", async () => {
    const s = sanitizeSettings({ sensitivity: 99, fov: 10, volume: 2 });
    assert(s.sensitivity === 3, `sensitivity was not clamped to its max (${s.sensitivity})`);
    assert(s.fov === 40, `fov was not clamped to its min (${s.fov})`);
    assert(s.volume === 1, `volume was not clamped to its max (${s.volume})`);
  }],
  ["a save round-trips through storage", async () => {
    const storage = fakeStorage();
    const saved = saveSettings(storage, { sensitivity: 2, invertY: true, fov: 80, sound: false, volume: 0.5 });
    assert(JSON.stringify(saved) === JSON.stringify({
      sensitivity: 2, invertY: true, fov: 80, sound: false, volume: 0.5,
    }), `sanitized save was ${JSON.stringify(saved)}`);
    const back = loadSettings(storage);
    assert(JSON.stringify(back) === JSON.stringify(saved),
      `round-trip changed the settings (${JSON.stringify(back)})`);
  }],
  ["sensitivity scales the mouse deltas", async () => {
    const base = applyMouseDelta(0, 0, 200, 100, { sensitivity: 1 });
    const doubled = applyMouseDelta(0, 0, 200, 100, { sensitivity: 2 });
    const tripled = applyMouseDelta(0, 0, 200, 100, { sensitivity: 3 });
    assertAlmostEqual(base.yaw, -200 * BASE_MOUSE_SENSITIVITY * 1, "yaw delta at sensitivity 1");
    assertAlmostEqual(doubled.yaw, base.yaw * 2, "yaw delta at sensitivity 2");
    assertAlmostEqual(tripled.yaw, base.yaw * 3, "yaw delta at sensitivity 3");
    assertAlmostEqual(doubled.pitch, base.pitch * 2, "pitch delta at sensitivity 2");
  }],
  ["invert-Y flips the vertical delta only", async () => {
    const normal = applyMouseDelta(0, 0, 200, 100, { sensitivity: 1, invertY: false });
    const inverted = applyMouseDelta(0, 0, 200, 100, { sensitivity: 1, invertY: true });
    assertAlmostEqual(inverted.yaw, normal.yaw, "invert-Y must not touch the horizontal delta");
    assert(inverted.pitch !== normal.pitch, "invert-Y left the vertical delta unchanged");
    assertAlmostEqual(inverted.pitch, -normal.pitch, "invert-Y did not flip the vertical delta");
  }],
  ["the field of view feeds camera.fov", async () => {
    const camera = fakeCamera();
    const s = applyCameraFov(camera, { fov: 80 });
    assert(camera.fov === 80, `camera.fov was not applied (${camera.fov})`);
    assert(camera.updates === 1, "camera.updateProjectionMatrix was not called");
    assert(s.fov === 80, "applyCameraFov returned a different fov");
    const camera2 = fakeCamera();
    const s2 = applyCameraFov(camera2, { fov: "wide" });
    assert(camera2.fov === DEFAULT_SETTINGS.fov, "corrupt fov did not fall back to the default");
    assert(s2.fov === DEFAULT_SETTINGS.fov, "returned settings did not fall back to the default");
    const s3 = applyCameraFov(null, { fov: 90 });
    assert(s3.fov === 90, "applyCameraFov must not throw without a camera");
  }],
  ["saveSettings without storage still returns the sanitized settings", async () => {
    const s = saveSettings(null, { sensitivity: 2, invertY: true, fov: 80, sound: false, volume: 0.5 });
    assert(s.sensitivity === 2 && s.invertY === true && s.fov === 80 && s.sound === false && s.volume === 0.5,
      `save returned the wrong settings (${JSON.stringify(s)})`);
  }],
];

(async () => {
  for (const [name, fn] of scenarios) await check(name, fn);
  console.log(`\n${failures === 0 ? "ALL PASSED" : "FAILURES"} — ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
