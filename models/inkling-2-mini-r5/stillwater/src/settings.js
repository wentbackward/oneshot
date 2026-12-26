// stillwater/src/settings.js — the persisted settings (ticket 288).
//
// Pure ES module: no three.js, no DOM. The seven settings the PRD's Settings
// row and STANDARDS §4.1.4 name — mouse sensitivity, invert-Y, field of
// view, render quality, volume, sound on/off and reduced motion — plus one
// localStorage adapter under the pinned key. Every field is type- and
// range-checked; a missing, corrupt, partial or wrong-shaped record falls
// back to the defaults PER FIELD, and a storage backend that throws (a
// privacy mode, a full quota) degrades to the defaults with no exception:
// the product always boots, with whatever the storage can carry.
//
// The ranges and defaults read the token file (tokens.settings, tokens.fov,
// tokens.quality, tokens.audio.defaultVolume); the only value the module
// takes from outside is the reduced-motion fallback — the matchMedia
// preference at first run — which the caller injects.
//
// The tests drive the whole surface with fake storage objects
// (tests/settings.test.mjs): hermetic, no browser, no network.

import { tokens } from "./design/tokens.js";

// The one storage key, named in the token file.
export const SETTINGS_KEY = tokens.settings.key;

// The quality tiers: every key of tokens.quality except `default`. Derived,
// never restated, so adding a tier to the token file extends the enum.
const QUALITY_TIERS = Object.keys(tokens.quality).filter((name) => name !== "default");

// The seven defaults. `reducedMotion` is the one injected value: the OS
// matchMedia preference at first run (the caller reads it from the shared
// product state, which already queried the media query).
export function defaultSettings(reducedMotion = false) {
  return {
    mouseSensitivity: tokens.settings.sensitivityDefault,
    invertY: false,
    fov: tokens.fov.default,
    quality: tokens.quality.default,
    volume: tokens.audio.defaultVolume,
    soundOn: true,
    reducedMotion: Boolean(reducedMotion),
  };
}

const inBand = (v, lo, hi) =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const isBool = (v) => typeof v === "boolean";

// The pure validation/merge: `raw` is whatever the record held (anything —
// the shape is never trusted), `fallbacks` carries the per-field defaults.
// Every field stands alone: a wrong-typed field falls back, the rest of a
// valid record survives. Never throws.
export function sanitizeSettings(raw, fallbacks) {
  const src = (raw !== null && typeof raw === "object" && !Array.isArray(raw)) ? raw : {};
  return {
    mouseSensitivity: inBand(src.mouseSensitivity, tokens.settings.sensitivityMin, tokens.settings.sensitivityMax)
      ? src.mouseSensitivity : fallbacks.mouseSensitivity,
    invertY: isBool(src.invertY) ? src.invertY : fallbacks.invertY,
    fov: inBand(src.fov, tokens.fov.min, tokens.fov.max) ? src.fov : fallbacks.fov,
    quality: QUALITY_TIERS.includes(src.quality) ? src.quality : fallbacks.quality,
    volume: inBand(src.volume, tokens.settings.volumeMin, tokens.settings.volumeMax)
      ? src.volume : fallbacks.volume,
    soundOn: isBool(src.soundOn) ? src.soundOn : fallbacks.soundOn,
    reducedMotion: isBool(src.reducedMotion) ? src.reducedMotion : fallbacks.reducedMotion,
  };
}

// The load: read the record, parse it, sanitize it. A throwing storage, a
// missing record, corrupt JSON or a wrong shape all land on the defaults —
// the call never throws.
export function loadSettings(storage, fallbacks) {
  let text = null;
  try {
    text = storage ? storage.getItem(SETTINGS_KEY) : null;
  } catch {
    text = null; // the storage itself refuses (privacy mode, quota)
  }
  if (typeof text !== "string") return { ...fallbacks };
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ...fallbacks };
  }
  return sanitizeSettings(parsed, fallbacks);
}

// The save: serialize the whole record under the pinned key. A throwing
// storage degrades to "nothing persisted this time" — no exception, the
// in-memory values still serve.
export function saveSettings(storage, settings) {
  try {
    if (storage) storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // The persistence is best-effort by contract; the session keeps running.
  }
}

// The store the scene drives: one load at creation, then set(field, value)
// validates the patched record, persists it and calls onChange with the
// merged values. An unknown field is refused (false), never written.
export function createSettingsStore({ storage = null, fallbacks, onChange = null }) {
  let current = loadSettings(storage, fallbacks);
  return {
    get: () => current,
    set(field, value) {
      if (!Object.prototype.hasOwnProperty.call(current, field)) return false;
      current = sanitizeSettings({ ...current, [field]: value }, fallbacks);
      saveSettings(storage, current);
      if (onChange) onChange(current);
      return true;
    },
  };
}
