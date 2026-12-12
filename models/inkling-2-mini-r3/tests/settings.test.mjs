#!/usr/bin/env node
// ================================================================
// Unit tests — the settings store (stillwater/src/settings.js)
//
// Proves the exported settings module:
//  1. exports load() and save(patch);
//  2. load() returns a fresh, frozen settings object every call;
//  3. load() returns the pinned defaults on a missing store;
//  4. load() falls back to the defaults on corrupt JSON, on a
//     non-object JSON value, and per key on wrong-typed or
//     out-of-range stored values — never throwing;
//  5. load() re-validates the store on every call (never trusts the
//     file blindly);
//  6. save() merges a valid patch into the current settings, writes it
//     and re-reads it — a saved patch re-reads back the merged values;
//  7. save() ignores absent or invalid patches and never throws,
//     including when the storage backend itself fails.
//  8. load() and save() survive an absent localStorage (storage-disabled
//     browsers) and never throw;
//  9. a valid invertY survives a save()/load() round-trip in both
//     directions.
//
// Hermetic: no network, no wall clock, no browser — localStorage is
// faked per check. Run: node tests/settings.test.mjs
// ================================================================
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let settings = null;
let tokens = null;
let loadError = null;
let tokensError = null;
try {
  settings = await import(path.join(root, "stillwater/src/settings.js"));
} catch (err) {
  loadError = err;
}
try {
  tokens = (await import(path.join(root, "stillwater/src/tokens.js"))).tokens;
} catch (err) {
  tokensError = err;
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok   - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}

function requireModule() {
  if (loadError) throw new Error(`settings module did not load: ${loadError.message}`);
  assert.ok(settings, "settings module is falsy");
}

function requireTokens() {
  if (tokensError) throw new Error(`token module did not load: ${tokensError.message}`);
  assert.ok(tokens && typeof tokens === "object", "tokens export must be an object");
}

// A hermetic in-memory localStorage fake. `overrides` swaps individual
// methods (e.g. to make them throw) — the rest fall back to the plain
// Map-backed implementation.
function fakeStorage(initial = {}, overrides = {}) {
  const map = new Map(Object.entries(initial));
  const base = {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
    _map: map,
  };
  return { ...base, ...overrides };
}

const STORAGE_KEY = "stillwater.settings";
const DEFAULTS_SHAPE = ["sensitivity", "invertY", "fov", "quality", "volume", "sound", "reducedMotion"];

// Installs `storage` as globalThis.localStorage while fn runs, then
// restores the previous binding.
function withStorage(storage, fn) {
  const previous = globalThis.localStorage;
  globalThis.localStorage = storage;
  try {
    fn();
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
}

// Installs nothing while fn runs — globalThis.localStorage is absent,
// as in storage-disabled browsers. Restores the previous binding after.
function withNoLocalStorage(fn) {
  const previous = globalThis.localStorage;
  delete globalThis.localStorage;
  try {
    fn();
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
}

function assertDefaults(settings) {
  requireTokens();
  assert.deepEqual(Object.keys(settings).sort(), [...DEFAULTS_SHAPE].sort(), "settings keys must be exactly the shape");
  assert.equal(settings.sensitivity, tokens.walker.sensitivity, "sensitivity default must come from the token file");
  assert.ok(Number.isFinite(settings.sensitivity) && settings.sensitivity > 0, "sensitivity must be a positive number");
  assert.equal(typeof settings.invertY, "boolean", "invertY must be a boolean");
  assert.equal(settings.invertY, false, "invertY default must be false");
  assert.equal(settings.fov, 65, "fov default must be 65");
  assert.ok(settings.fov >= 35 && settings.fov <= 110, "fov must be within [35, 110]");
  assert.equal(settings.quality, "medium", "quality default must be medium");
  assert.equal(typeof settings.volume, "number", "volume must be a number");
  assert.equal(settings.volume, 0.5, "volume default must be 0.5");
  assert.ok(settings.volume >= 0 && settings.volume <= 1, "volume must be within [0, 1]");
  assert.equal(settings.sound, true, "sound default must be true");
  assert.equal(typeof settings.sound, "boolean", "sound must be a boolean");
  assert.equal(settings.reducedMotion, false, "reducedMotion default must be false");
  assert.equal(typeof settings.reducedMotion, "boolean", "reducedMotion must be a boolean");
}

// 1. The export -------------------------------------------------------------
check("exports load() and save(patch)", () => {
  requireModule();
  assert.equal(typeof settings.load, "function", "load() must be exported");
  assert.equal(typeof settings.save, "function", "save(patch) must be exported");
});

check("load() returns a fresh, frozen settings object on every call", () => {
  requireModule();
  withStorage(fakeStorage(), () => {
    const a = settings.load();
    const b = settings.load();
    assert.ok(a && typeof a === "object" && !Array.isArray(a), "load() must return a settings object");
    assert.ok(Object.isFrozen(a), "load() result must be frozen");
    assert.ok(Object.isFrozen(b), "load() result must be frozen");
    assert.notEqual(a, b, "load() must not return shared state");
  });
});

// 2. Defaults on a missing store ----------------------------------------------
check("load() returns the pinned defaults when the store is missing", () => {
  requireModule();
  withStorage(fakeStorage(), () => {
    const result = settings.load();
    assertDefaults(result);
  });
});

// 3. Corrupt and out-of-range stored values fall back, never throw ──────────
check("load() falls back to the defaults on corrupt JSON", () => {
  requireModule();
  for (const raw of ["not json{", "", "42", "\"hello\"", "[1, 2, 3]", "null"]) {
    withStorage(fakeStorage({ [STORAGE_KEY]: raw }), () => {
      const result = settings.load();
      assertDefaults(result);
    });
  }
});

check("load() falls back per key on wrong-typed or out-of-range values", () => {
  requireModule();
  withStorage(fakeStorage({
    [STORAGE_KEY]: JSON.stringify({
      sensitivity: "fast",           // wrong type
      invertY: 1,                    // wrong type
      fov: 200,                      // out of range
      quality: "ultra",              // not a tier
      volume: 2,                     // out of range
      sound: "yes",                  // wrong type
      reducedMotion: "no",           // wrong type
      unknownKey: "x",               // not part of the shape
    }),
  }), () => {
    const result = settings.load();
    assertDefaults(result);
  });
});

check("load() keeps valid stored fields while resetting the rest to defaults", () => {
  requireModule();
  withStorage(fakeStorage({
    [STORAGE_KEY]: JSON.stringify({ volume: 0.7, fov: 100, quality: "high", sensitivity: 0.005, sound: false }),
  }), () => {
    const result = settings.load();
    assert.equal(result.volume, 0.7, "a valid stored volume must be kept");
    assert.equal(result.fov, 100, "a valid stored fov must be kept");
    assert.equal(result.quality, "high", "a valid stored quality must be kept");
    assert.equal(result.sensitivity, 0.005, "a valid stored sensitivity must be kept");
    assert.equal(result.sound, false, "a valid stored sound flag must be kept");
    assert.equal(result.invertY, false, "an absent invertY must fall back to the default");
    assert.equal(result.reducedMotion, false, "an absent reducedMotion must fall back to the default");
  });
});

check("load() survives a storage backend that throws", () => {
  requireModule();
  withStorage(fakeStorage({}, {
    getItem() { throw new Error("storage is gone"); },
  }), () => {
    const result = settings.load();
    assertDefaults(result);
  });
});

check("load() re-validates the store on every call, never trusting the file", () => {
  requireModule();
  withStorage(fakeStorage({ [STORAGE_KEY]: JSON.stringify({ volume: 0.8 }) }), () => {
    assert.equal(settings.load().volume, 0.8, "first read must keep the stored value");
    globalThis.localStorage.setItem(STORAGE_KEY, "not json{");
    assert.equal(settings.load().volume, 0.5, "a corrupt stored value must fall back on the next read");
  });
});

// 4. save() ────────────────────────────────────────────────────────────────────
check("save() merges a valid patch, writes it and the merged settings are returned", () => {
  requireModule();
  withStorage(fakeStorage(), () => {
    const returned = settings.save({ volume: 0.8, fov: 80, quality: "high" });
    assert.equal(returned.volume, 0.8, "save() must return the merged volume");
    assert.equal(returned.fov, 80, "save() must return the merged fov");
    assert.equal(returned.quality, "high", "save() must return the merged quality");
    // Everything not in the patch keeps its default.
    requireTokens();
    assert.equal(returned.sensitivity, tokens.walker.sensitivity, "an untouched sensitivity keeps the default");
    assert.equal(returned.invertY, false, "an untouched invertY keeps the default");
    assert.equal(returned.sound, true, "an untouched sound keeps the default");
    // The write reached storage as the merged document.
    const raw = globalThis.localStorage.getItem(STORAGE_KEY);
    const written = JSON.parse(raw);
    assert.equal(written.volume, 0.8, "the written document must carry the merged volume");
    assert.equal(written.fov, 80, "the written document must carry the merged fov");
    assert.equal(written.quality, "high", "the written document must carry the merged quality");
    // A fresh read back reflects the merged values.
    const reread = settings.load();
    assert.equal(reread.volume, 0.8, "a saved patch must re-read back the merged volume");
    assert.equal(reread.fov, 80, "a saved patch must re-read back the merged fov");
    assert.equal(reread.quality, "high", "a saved patch must re-read back the merged quality");
  });
});

check("save() ignores a patch with no valid values and writes nothing", () => {
  requireModule();
  withStorage(fakeStorage(), () => {
    const returned = settings.save({ volume: 2, quality: "ultra", sensitivity: -1 });
    assert.equal(returned.volume, 0.5, "an all-invalid patch must leave the defaults in place");
    assert.equal(globalThis.localStorage.getItem(STORAGE_KEY), null, "an all-invalid patch must not write");
  });
});

check("save() ignores an absent or non-object patch and never throws", () => {
  requireModule();
  withStorage(fakeStorage(), () => {
    for (const absent of [undefined, null, "junk", 42, [1, 2, 3]]) {
      const returned = settings.save(absent);
      assert.equal(returned.volume, 0.5, "an absent or non-object patch must leave the defaults in place");
    }
    assert.equal(globalThis.localStorage.getItem(STORAGE_KEY), null, "an absent or non-object patch must not write");
  });
});

check("save() ignores unknown keys in a patch", () => {
  requireModule();
  withStorage(fakeStorage(), () => {
    const returned = settings.save({ windSpeed: 3, quality: "low" });
    assert.equal(returned.quality, "low", "a known valid key must merge");
    assert.equal(returned.windSpeed, undefined, "an unknown key must not be carried into the settings");
  });
});

check("boundary values in the stored document and in a patch are kept", () => {
  requireModule();
  withStorage(fakeStorage(), () => {
    const returned = settings.save({ fov: 35, volume: 0, sound: false, reducedMotion: true });
    assert.equal(returned.fov, 35, "fov 35 must be kept");
    assert.equal(returned.volume, 0, "volume 0 must be kept");
    assert.equal(returned.sound, false, "sound false must be kept");
    assert.equal(returned.reducedMotion, true, "reducedMotion true must be kept");
    assert.equal(settings.load().fov, 35, "a saved fov 35 must re-read back");
    assert.equal(settings.load().volume, 0, "a saved volume 0 must re-read back");
  });
});

check("a stored boundary value is kept on read while out-of-range values fall back", () => {
  requireModule();
  withStorage(fakeStorage({
    [STORAGE_KEY]: JSON.stringify({ fov: 110, volume: 1 }),
  }), () => {
    const result = settings.load();
    assert.equal(result.fov, 110, "fov 110 must be kept");
    assert.equal(result.volume, 1, "volume 1 must be kept");
  });
});

check("save() never throws when the storage backend fails", () => {
  requireModule();
  withStorage(fakeStorage({}, {
    setItem() { throw new Error("storage is full"); },
  }), () => {
    const returned = settings.save({ volume: 0.9 });
    assert.equal(returned.volume, 0.9, "save() must still return the merged settings when the write fails");
  });
});

check("load() returns defaults and save() returns the merged settings when localStorage is absent", () => {
  requireModule();
  withNoLocalStorage(() => {
    const result = settings.load();
    assertDefaults(result);
    const returned = settings.save({ volume: 0.9 });
    assert.equal(returned.volume, 0.9, "save() must return the merged volume even with no storage");
    assert.equal(returned.fov, 65, "an untouched fov must keep the default");
    assert.equal(returned.invertY, false, "an untouched invertY must keep the default");
  });
});

check("a valid invertY survives a save()/load() round-trip in both directions", () => {
  requireModule();
  withStorage(fakeStorage(), () => {
    const savedTrue = settings.save({ invertY: true });
    assert.equal(savedTrue.invertY, true, "save() must return the merged invertY: true");
    assert.equal(settings.load().invertY, true, "a saved invertY: true must re-read back");
    const savedFalse = settings.save({ invertY: false });
    assert.equal(savedFalse.invertY, false, "save() must return the merged invertY: false");
    assert.equal(settings.load().invertY, false, "a saved invertY: false must re-read back");
  });
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
