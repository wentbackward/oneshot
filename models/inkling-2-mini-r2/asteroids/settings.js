// asteroids/settings.js — persisted, validated user settings for Asteroid Horizon.
// Pure ESM module with no browser APIs — the browser shell (main.js) uses it and
// the tests drive it directly; storage is always injected by the caller.
//
// Contract (locked by tests/asteroids-help.test.mjs):
//   - STORAGE_KEY — the localStorage key settings are read from/written to;
//   - DEFAULT_SETTINGS — the documented defaults (a corrupt or missing value
//     always yields exactly these);
//   - sanitizeSettings(raw) — normalise any value into a complete settings object:
//     unknown keys are dropped, missing or wrong-typed fields fall back to the
//     documented defaults, an out-of-range volume falls back to the default too;
//   - loadSettings(storage) — read the stored JSON and sanitize it (a storage
//     that throws or holds garbage yields the documented defaults);
//   - saveSettings(storage, settings) — sanitize, write, and return the settings
//     that were stored (storage may be absent — the settings still work in memory).

export const STORAGE_KEY = "asteroids.settings";

// The documented defaults — exactly what a missing or corrupt store yields.
// Volume is a 0..1 fraction; the UI shows it as 0–100%.
export const DEFAULT_SETTINGS = Object.freeze({
  sound: true,      // synthesized game sounds on/off
  volume: 0.7,      // 0..1 master volume for the sounds (0%–100%)
});

export const RANGES = Object.freeze({
  volume: Object.freeze({ min: 0, max: 1 }),
});

// Normalise any raw value into a complete, in-range settings object.
// A missing, wrong-typed or out-of-range `volume` falls back to the default
// (0.7); a missing or wrong-typed `sound` falls back to the default (true).
// Unknown keys are dropped.
export function sanitizeSettings(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  let sound = typeof src.sound === "boolean" ? src.sound : DEFAULT_SETTINGS.sound;
  let volume = DEFAULT_SETTINGS.volume;
  if (typeof src.volume === "number" && Number.isFinite(src.volume)) {
    if (src.volume >= RANGES.volume.min && src.volume <= RANGES.volume.max) {
      volume = src.volume;
    }
  }
  return { sound, volume };
}

// Read the stored settings and sanitize them. Any storage-level failure,
// missing value or corrupt JSON yields the documented defaults.
export function loadSettings(storage) {
  if (!storage || typeof storage.getItem !== "function") return { ...DEFAULT_SETTINGS };
  let raw = null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { ...DEFAULT_SETTINGS }; // storage unavailable — defaults, no throw
  }
  if (raw === null || raw === undefined || raw === "") return { ...DEFAULT_SETTINGS };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_SETTINGS }; // corrupt JSON — defaults, never a crash
  }
  return sanitizeSettings(parsed);
}

// Sanitize, write and return the settings that were stored. A missing or
// throwing storage is not an error — the in-memory settings still work.
export function saveSettings(storage, settings) {
  const s = sanitizeSettings(settings);
  if (storage && typeof storage.setItem === "function") {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(s));
    } catch { /* storage unavailable — keep going with the in-memory settings */ }
  }
  return s;
}
