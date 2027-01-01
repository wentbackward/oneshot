// settings.js — the settings store (ticket 308): one storage key, one
// schema check, one fallback.
//
// The preferences ride a single key under the page's origin storage. The
// payload is JSON; the schema check accepts exactly the five settings the
// screen owns — sensitivity, invert-Y, field of view, sound and volume —
// each at its config.js type and range. Anything else (a broken parse, a
// wrong type, a value outside its range, a missing field) fails the whole
// payload and the defaults load: corrupt or missing data never reaches the
// look code, the camera or the console.
//
// The module names no DOM global — main.js passes the storage in — so a
// node test drives it with fakes, including storages that throw (the
// blocked-storage route): a throw reads as missing data on load and a
// silent loss on save. A NULL storage — the safe door's answer when the
// localStorage accessor itself throws (ticket 338, src/storage-safe.js) —
// reads the same way; only a missing or malformed handle stays the loud
// wiring fault. The defaults themselves live in config.js, the one
// source the screen, the store and the tests all read.

import {
  SETTINGS_DEFAULTS,
  SENSITIVITY_MIN,
  SENSITIVITY_MAX,
  FIELD_OF_VIEW_MIN,
  FIELD_OF_VIEW_MAX,
  VOLUME_MIN,
  VOLUME_MAX,
  setLookSpeed,
  setInvertY,
  setFieldOfView,
} from "./config.js";

// The one key the five preferences live under.
export const SETTINGS_STORAGE_KEY = "mineworld.settings";

// The schema: one entry per setting. A number carries its inclusive range;
// a boolean carries none. Unknown extras in a payload are ignored (they
// never ride along — canonical() below keeps the shape exact).
const SCHEMA = {
  sensitivity: { kind: "number", min: SENSITIVITY_MIN, max: SENSITIVITY_MAX },
  invertY: { kind: "boolean" },
  fieldOfView: { kind: "number", min: FIELD_OF_VIEW_MIN, max: FIELD_OF_VIEW_MAX },
  sound: { kind: "boolean" },
  volume: { kind: "number", min: VOLUME_MIN, max: VOLUME_MAX },
};

function isValidSettings(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  for (const [key, rule] of Object.entries(SCHEMA)) {
    const v = value[key];
    if (rule.kind === "boolean") {
      if (typeof v !== "boolean") return false;
    } else {
      if (typeof v !== "number" || !Number.isFinite(v)) return false;
      if (v < rule.min || v > rule.max) return false;
    }
  }
  return true;
}

// The canonical five fields, in order — the shape the store writes and
// hands back, whatever a stored payload carried beyond them.
function canonical(settings) {
  return {
    sensitivity: settings.sensitivity,
    invertY: settings.invertY,
    fieldOfView: settings.fieldOfView,
    sound: settings.sound,
    volume: settings.volume,
  };
}

// Load the stored preferences through the schema check. Missing data, a
// broken parse, a failing schema, a storage that throws or the null the
// safe door answers on a blocked accessor all read as the defaults;
// nothing here ever writes to the console (the ticket's clean-boot clause).
export function loadSettings(storage) {
  if (storage === null) return { ...SETTINGS_DEFAULTS }; // a blocked accessor reads as missing data (ticket 338)
  assertStorage(storage);
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (raw === null || raw === undefined) return { ...SETTINGS_DEFAULTS };
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ...SETTINGS_DEFAULTS }; // corrupt payload: the defaults
    }
    if (!isValidSettings(parsed)) return { ...SETTINGS_DEFAULTS };
    return canonical(parsed);
  } catch {
    return { ...SETTINGS_DEFAULTS }; // a blocked storage reads as missing data
  }
}

// Store the five preferences under the one key. A blocked or full storage
// loses the write silently: the session keeps its live values and the next
// save retries. The null the safe door answers on a blocked accessor loses
// the write the same way (ticket 338). A MISSING storage argument is a
// wiring fault, not a blocked store: it throws loudly instead of vanishing
// into the silent catch.
export function saveSettings(settings, storage) {
  if (storage === null) return; // a blocked accessor swallows the write (ticket 338)
  assertStorage(storage);
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(canonical(settings)));
  } catch {
    // The write is lost; nothing breaks and nothing logs.
  }
}

// The storage precondition: the caller passes a localStorage-shaped object
// (main.js passes the page's localStorage); a missing or malformed one is
// a programming fault the tests and the console should hear about.
function assertStorage(storage) {
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
    throw new TypeError("the settings store needs a storage with getItem and setItem");
  }
}

// Push the look trio into the live object the look code and the camera
// read (config.js). The sound pair rides the caller's preferences object
// for the audio work to consume — ticket 311's mixer reads it live per cue.
export function applySettings(settings) {
  setLookSpeed(settings.sensitivity);
  setInvertY(settings.invertY);
  setFieldOfView(settings.fieldOfView);
}
