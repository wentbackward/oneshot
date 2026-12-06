// settings.js — persisted, validated user settings for MineWorld. Pure ESM
// shared by the browser renderer (main.js) and the node tests: no browser
// APIs are used here, and storage is always injected by the caller (main.js
// passes localStorage; tests pass a fake).
//
// Contract:
//   - STORAGE_KEY — the localStorage key settings are read from/written to;
//   - DEFAULT_SETTINGS — the documented defaults (a corrupt or missing value
//     always yields exactly these);
//   - sanitizeSettings(raw) — normalise any value into a complete, in-range
//     settings object: unknown keys are dropped, missing or wrong-typed fields
//     fall back to the documented defaults, numbers are clamped to their range;
//   - loadSettings(storage) — read the stored JSON and sanitize it (a storage
//     that throws or holds garbage yields the defaults);
//   - saveSettings(storage, settings) — sanitize, write, and return the settings
//     that were stored (storage may be absent — the settings still work in memory);
//   - applyMouseDelta(yaw, pitch, movementX, movementY, settings) — apply the
//     mouse look: the (multiplied) sensitivity scales both deltas, and invertY
//     flips only the vertical delta;
//   - applyCameraFov(camera, settings) — write the field of view into the camera
//     and ask it to update its projection matrix.

export const STORAGE_KEY = "mineworld.settings";

// Radians per mouse pixel before the sensitivity setting multiplies them —
// matches the value the mouse-look contract was tuned with.
export const BASE_MOUSE_SENSITIVITY = 0.0022;

// The documented defaults — exactly what a missing or corrupt store yields.
export const DEFAULT_SETTINGS = Object.freeze({
  sensitivity: 1.0, // multiplier on the base rate (0 = mouse-look frozen)
  invertY: false,   // invert the vertical mouse delta
  fov: 60,          // vertical field of view in degrees (camera)
  sound: true,      // synthesized break/place sounds on/off
  volume: 0.7,      // 0..1 master volume for the sounds
});

export const RANGES = Object.freeze({
  sensitivity: Object.freeze({ min: 0, max: 3 }),
  fov: Object.freeze({ min: 40, max: 100 }),
  volume: Object.freeze({ min: 0, max: 1 }),
});

// A number in [min, max], or the documented fallback for missing/wrong-typed
// values (NaN,Infinity, strings and other objects are all "missing").
function clampNumber(value, range, fallback) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(range.max, Math.max(range.min, value));
}

// Normalise any raw value into a complete, in-range settings object.
export function sanitizeSettings(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    sensitivity: clampNumber(src.sensitivity, RANGES.sensitivity, DEFAULT_SETTINGS.sensitivity),
    invertY: src.invertY === true, // strict: anything but true is the default (false)
    fov: clampNumber(src.fov, RANGES.fov, DEFAULT_SETTINGS.fov),
    sound: typeof src.sound === "boolean" ? src.sound : DEFAULT_SETTINGS.sound,
    volume: clampNumber(src.volume, RANGES.volume, DEFAULT_SETTINGS.volume),
  };
}

// Read the stored settings and sanitize them. Any storage-level failure,
// missing value or corrupt JSON yields the documented defaults.
export function loadSettings(storage) {
  if (!storage || typeof storage.getItem !== "function") return { ...DEFAULT_SETTINGS };
  let raw;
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

// Apply the mouse look to a (yaw, pitch) pair: the sensitivity multiplier
// scales both deltas; invertY flips only the vertical one. The pitch clamp
// stays the caller's concern (it is a view-feel limit, not a setting).
export function applyMouseDelta(yaw, pitch, movementX, movementY, settings) {
  const s = sanitizeSettings(settings);
  const k = s.sensitivity * BASE_MOUSE_SENSITIVITY;
  return {
    yaw: yaw - movementX * k,
    pitch: pitch + (s.invertY ? 1 : -1) * movementY * k,
  };
}

// Write the field of view into the camera (a camera may be absent before the
// world boots — the settings still carry the value). Asks the camera to
// recompute its projection matrix when it knows how.
export function applyCameraFov(camera, settings) {
  const s = sanitizeSettings(settings);
  if (camera) {
    camera.fov = s.fov;
    if (typeof camera.updateProjectionMatrix === "function") camera.updateProjectionMatrix();
  }
  return s;
}
