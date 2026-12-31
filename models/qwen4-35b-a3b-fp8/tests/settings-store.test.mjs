// tests/settings-store.test.mjs — ticket #308: the settings store module
// (mineworld/src/settings.js) under pure node. The store owns the one
// localStorage key, the schema check and the fallback to defaults; the
// browser suite (settings.test.mjs) proves the screen and the reload on top
// of it. Hermetic: no browser, no storage, no network — the tests pass fake
// storage objects, including ones that throw (the blocked-storage route).
//
// Run from the sandbox folder:  node tests/settings-store.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SETTINGS_DEFAULTS,
  LOOK_SETTINGS,
  SENSITIVITY_MIN,
  SENSITIVITY_MAX,
  FIELD_OF_VIEW_MIN,
  FIELD_OF_VIEW_MAX,
  VOLUME_MIN,
  VOLUME_MAX,
} from "../mineworld/src/config.js";
import {
  SETTINGS_STORAGE_KEY,
  loadSettings,
  saveSettings,
} from "../mineworld/src/settings.js";

// A minimal localStorage-shaped fake backed by a Map.
function fakeStore(initial) {
  const map = new Map(Object.entries(initial ?? {}));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    clear: () => map.clear(),
    get snapshot() {
      return Object.fromEntries(map);
    },
  };
}

// A storage that throws on every call: the private-mode / quota route. The
// store must swallow it — no throw, no console output (the console stays
// clean per the ticket).
function throwingStore() {
  const boom = () => {
    throw new DOMException("storage blocked", "SecurityError");
  };
  return { getItem: boom, setItem: boom, removeItem: boom, clear: boom };
}

// The ticket's default numbers, pinned against the config module the
// screen and the tests import them from.
test("settings store: the defaults are the ticket's numbers — sensitivity 1.0, invert-Y off, FOV 75, sound on, volume 0.8", () => {
  assert.equal(SETTINGS_DEFAULTS.sensitivity, 1.0, "default sensitivity is 1.0");
  assert.equal(SETTINGS_DEFAULTS.invertY, false, "default invert-Y is off");
  assert.equal(SETTINGS_DEFAULTS.fieldOfView, 75, "default field of view is 75 degrees");
  assert.equal(SETTINGS_DEFAULTS.sound, true, "default sound is on");
  assert.equal(SETTINGS_DEFAULTS.volume, 0.8, "default volume is 0.8");
  // The live look object starts on the same numbers.
  assert.equal(LOOK_SETTINGS.lookSpeed, SETTINGS_DEFAULTS.sensitivity);
  assert.equal(LOOK_SETTINGS.invertY, SETTINGS_DEFAULTS.invertY);
  assert.equal(LOOK_SETTINGS.fieldOfView, SETTINGS_DEFAULTS.fieldOfView);
});

test("settings store: missing data falls back to the defaults", () => {
  const loaded = loadSettings(fakeStore());
  assert.deepEqual(loaded, SETTINGS_DEFAULTS, "an empty store loads the defaults");
});

test("settings store: a corrupt payload falls back to the defaults without a console error", () => {
  const consoleCalls = [];
  const realLog = console.log;
  const realError = console.error;
  const realWarn = console.warn;
  console.log = (...a) => consoleCalls.push(a);
  console.error = (...a) => consoleCalls.push(a);
  console.warn = (...a) => consoleCalls.push(a);
  try {
    const corruptPayloads = [
      "{{{ not json at all",
      "",
      "null",
      "[]",
      '"a string"',
      "42",
      "{}", // parses, but carries none of the five fields
      '{"sensitivity": 1, "invertY": false}', // partial payload
    ];
    for (const payload of corruptPayloads) {
      const store = fakeStore({ [SETTINGS_STORAGE_KEY]: payload });
      assert.deepEqual(loadSettings(store), SETTINGS_DEFAULTS,
        `payload ${JSON.stringify(payload)} must fall back to the defaults`);
    }
  } finally {
    console.log = realLog;
    console.error = realError;
    console.warn = realWarn;
  }
  assert.deepEqual(consoleCalls, [], "loading must never write to the console");
});

test("settings store: a payload failing the schema falls back to the defaults", () => {
  const badPayloads = [
    // wrong types
    JSON.stringify({ ...SETTINGS_DEFAULTS, sensitivity: "2" }),
    JSON.stringify({ ...SETTINGS_DEFAULTS, invertY: "yes" }),
    JSON.stringify({ ...SETTINGS_DEFAULTS, fieldOfView: "wide" }),
    JSON.stringify({ ...SETTINGS_DEFAULTS, sound: 1 }),
    JSON.stringify({ ...SETTINGS_DEFAULTS, volume: null }),
    // out of range
    JSON.stringify({ ...SETTINGS_DEFAULTS, sensitivity: SENSITIVITY_MIN - 0.1 }),
    JSON.stringify({ ...SETTINGS_DEFAULTS, sensitivity: SENSITIVITY_MAX + 0.1 }),
    JSON.stringify({ ...SETTINGS_DEFAULTS, fieldOfView: FIELD_OF_VIEW_MIN - 1 }),
    JSON.stringify({ ...SETTINGS_DEFAULTS, fieldOfView: FIELD_OF_VIEW_MAX + 1 }),
    JSON.stringify({ ...SETTINGS_DEFAULTS, volume: -0.1 }),
    JSON.stringify({ ...SETTINGS_DEFAULTS, volume: 1.1 }),
    // non-finite numbers JSON can carry
    '{"sensitivity": 1e999, "invertY": false, "fieldOfView": 75, "sound": true, "volume": 0.8}',
  ];
  for (const payload of badPayloads) {
    const store = fakeStore({ [SETTINGS_STORAGE_KEY]: payload });
    assert.deepEqual(loadSettings(store), SETTINGS_DEFAULTS,
      `payload ${payload} must fall back to the defaults`);
  }
});

test("settings store: the schema boundaries are valid — min and max on every numeric control", () => {
  const edgePayloads = [
    { ...SETTINGS_DEFAULTS, sensitivity: SENSITIVITY_MIN },
    { ...SETTINGS_DEFAULTS, sensitivity: SENSITIVITY_MAX },
    { ...SETTINGS_DEFAULTS, fieldOfView: FIELD_OF_VIEW_MIN },
    { ...SETTINGS_DEFAULTS, fieldOfView: FIELD_OF_VIEW_MAX },
    { ...SETTINGS_DEFAULTS, volume: VOLUME_MIN },
    { ...SETTINGS_DEFAULTS, volume: VOLUME_MAX },
    { ...SETTINGS_DEFAULTS, invertY: true, sound: false },
  ];
  for (const settings of edgePayloads) {
    const store = fakeStore({ [SETTINGS_STORAGE_KEY]: JSON.stringify(settings) });
    assert.deepEqual(loadSettings(store), settings,
      `boundary payload ${JSON.stringify(settings)} must load as itself`);
  }
});

test("settings store: save round-trips through the one key and nothing else", () => {
  const store = fakeStore();
  const settings = { ...SETTINGS_DEFAULTS, sensitivity: 1.7, invertY: true, fieldOfView: 90, sound: false, volume: 0.35 };
  saveSettings(settings, store);
  assert.deepEqual(Object.keys(store.snapshot), [SETTINGS_STORAGE_KEY],
    "the store writes exactly one key");
  assert.deepEqual(loadSettings(store), settings, "the saved settings load back unchanged");
  // Saving twice overwrites, never appends.
  saveSettings(SETTINGS_DEFAULTS, store);
  assert.deepEqual(Object.keys(store.snapshot), [SETTINGS_STORAGE_KEY],
    "a second save keeps the one key");
  assert.deepEqual(loadSettings(store), SETTINGS_DEFAULTS, "the second save replaces the first");
});

test("settings store: a missing storage argument is a wiring fault and throws loudly", () => {
  // The silent-catch contract covers a storage that THROWS; a caller that
  // passes no storage at all must not vanish into it (the bug shape the
  // persistence proof caught: live values applied, nothing stored).
  assert.throws(() => saveSettings(SETTINGS_DEFAULTS), TypeError,
    "saveSettings without a storage must throw");
  assert.throws(() => saveSettings(SETTINGS_DEFAULTS, {}), TypeError,
    "saveSettings with a malformed storage must throw");
  assert.throws(() => loadSettings(), TypeError,
    "loadSettings without a storage must throw");
});

test("settings store: a storage that throws never throws and never logs", () => {
  const consoleCalls = [];
  const realLog = console.log;
  const realError = console.error;
  const realWarn = console.warn;
  console.log = (...a) => consoleCalls.push(a);
  console.error = (...a) => consoleCalls.push(a);
  console.warn = (...a) => consoleCalls.push(a);
  try {
    assert.doesNotThrow(() => assert.deepEqual(loadSettings(throwingStore()), SETTINGS_DEFAULTS),
      "a blocked store reads as missing data: the defaults");
    assert.doesNotThrow(() => saveSettings(SETTINGS_DEFAULTS, throwingStore()),
      "a blocked store swallows the write");
  } finally {
    console.log = realLog;
    console.error = realError;
    console.warn = realWarn;
  }
  assert.deepEqual(consoleCalls, [], "the store never writes to the console");
});

test("settings store: the module stays DOM-free so node can import it", () => {
  const source = readFileSync(new URL("../mineworld/src/settings.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /from\s*["']three["']/, "settings.js must not import three");
  // The storage arrives as a parameter (main.js passes localStorage); the
  // module itself names no DOM global, so node can import and test it.
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, "") // strip block comments
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, "")) // strip line comments
    .join("\n");
  assert.doesNotMatch(code, /\b(document|window|navigator|location)\b/,
    "settings.js must stay DOM-free");
  assert.doesNotMatch(code, /(^|[^.\w])localStorage\b/,
    "settings.js must receive the storage, never reach for the global");
});