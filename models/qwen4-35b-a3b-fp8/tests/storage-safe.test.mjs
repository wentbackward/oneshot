// tests/storage-safe.test.mjs — ticket #338, item 1: the safe storage
// helper (mineworld/src/storage-safe.js) and the store's null contract.
//
// The review-308 finding: the settings boot path read the localStorage
// global directly, and where the ACCESSOR itself throws (a
// storage-blocked context — private mode with storage denied, some
// embedded webviews) the throw escaped main() and took the whole boot
// path to the fatal screen. The helper extends the store's blocked-storage
// guard to that one property access: a working accessor rides through as
// the same handle (so the working path is identical by construction), a
// throwing one answers null, and an absent one stays the loud wiring fault.
//
// Hermetic: node only, no browser, no network — the tests swap the
// globalThis.localStorage descriptor per proof and restore it after.
// Run from the sandbox folder:  node tests/storage-safe.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { SETTINGS_DEFAULTS } from "../mineworld/src/config.js";
import { SETTINGS_STORAGE_KEY, loadSettings, saveSettings } from "../mineworld/src/settings.js";
import { safeLocalStorage } from "../mineworld/src/storage-safe.js";

// The descriptor the global carried before a proof swapped it, so the
// restore puts the world back byte-for-byte (or removes the proof's own
// property when node carried none).
const ORIGINAL = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

function withLocalStorage(descriptor, body) {
  Object.defineProperty(globalThis, "localStorage", descriptor);
  try {
    return body();
  } finally {
    if (ORIGINAL) Object.defineProperty(globalThis, "localStorage", ORIGINAL);
    else delete globalThis.localStorage;
  }
}

// A minimal localStorage-shaped fake backed by a Map (the settings-store
// suite's shape).
function fakeStore(initial) {
  const map = new Map(Object.entries(initial ?? {}));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    get snapshot() {
      return Object.fromEntries(map);
    },
  };
}

test("safe storage: a working accessor rides through as the same handle — the store reads and writes it unchanged", () => {
  const stored = { ...SETTINGS_DEFAULTS, sensitivity: 1.7 };
  const fake = fakeStore({ [SETTINGS_STORAGE_KEY]: JSON.stringify(stored) });
  withLocalStorage({ value: fake, configurable: true, writable: true, enumerable: true }, () => {
    const handle = safeLocalStorage();
    // Identity, not a copy: the working handle IS the page's storage, so
    // every read and write rides the same calls — identical behaviour by
    // construction (the ticket's byte-identical clause).
    assert.equal(handle, fake, "the working handle is the page's own storage");
    assert.deepEqual(loadSettings(handle), stored, "the stored payload loads through the handle");
    const moved = { ...SETTINGS_DEFAULTS, sensitivity: 2.2, volume: 0.35 };
    saveSettings(moved, handle);
    assert.deepEqual(loadSettings(handle), moved, "the save rode through the same handle");
    assert.deepEqual(Object.keys(fake.snapshot), [SETTINGS_STORAGE_KEY], "the write touches exactly one key");
  });
});

test("safe storage: a throwing accessor yields null — the store reads defaults and swallows the write without a console word", () => {
  // The blocked-storage shape: the property access itself throws.
  const blocked = {
    configurable: true,
    get() {
      throw new DOMException("The operation is insecure.", "SecurityError");
    },
  };
  const consoleCalls = [];
  const realLog = console.log;
  const realError = console.error;
  const realWarn = console.warn;
  withLocalStorage(blocked, () => {
    assert.equal(safeLocalStorage(), null, "the blocked accessor answers null");
    console.log = (...a) => consoleCalls.push(a);
    console.error = (...a) => consoleCalls.push(a);
    console.warn = (...a) => consoleCalls.push(a);
    try {
      // The null the helper answers reads as missing data on load and as
      // a silent loss on save — the store's existing blocked-storage
      // semantics (settings-store.test.mjs pins the throwing-store shape).
      assert.deepEqual(loadSettings(null), SETTINGS_DEFAULTS, "null storage loads the defaults");
      assert.doesNotThrow(() => saveSettings(SETTINGS_DEFAULTS, null), "null storage swallows the write");
    } finally {
      console.log = realLog;
      console.error = realError;
      console.warn = realWarn;
    }
  });
  assert.deepEqual(consoleCalls, [], "the blocked route never writes to the console");
});

test("safe storage: an absent accessor stays a wiring fault — the store hears about it", () => {
  // The silent-null contract covers the accessor THROWING. An environment
  // with no storage global at all is a wiring fault the tests and the
  // console should hear about (the settings-store suite pins the same
  // clause for missing and malformed handles).
  withLocalStorage({ value: undefined, configurable: true, writable: true, enumerable: true }, () => {
    assert.equal(safeLocalStorage(), undefined, "absent storage is not the blocked route");
    assert.throws(() => loadSettings(undefined), TypeError, "loadSettings without a storage must throw");
    assert.throws(() => saveSettings(SETTINGS_DEFAULTS, undefined), TypeError,
      "saveSettings without a storage must throw");
  });
});
