// Stillwater settings — the shell's stored settings, and their load/save.
//
// The settings are the shell's stored settings: mouse sensitivity,
// invert-Y, field of view, render quality, volume and reduced motion.
// They live in browser storage (localStorage) as one JSON value under
// STORAGE_KEY. load() validates every key and falls back to the token
// defaults — per key, not all or nothing — so one corrupt entry never
// discards a valid sibling. Missing or unparseable data means the
// defaults. The reduced-motion setting is the one field where the
// browser's own preference fills the gap: a stored boolean wins, but
// with no stored preference the OS preference is followed.

import { tokens } from "./tokens.js";

export const STORAGE_KEY = "stillwater-settings";

const SENSITIVITY_MIN = 0.0001;
const SENSITIVITY_MAX = 0.05;
const FOV_MIN = 20;
const FOV_MAX = 120;
const QUALITY_NAMES = ["low", "medium", "high"];

// Sanitize one raw value into the settings object, keeping only the
// keys that validate — everything else falls back to the tokens.
export function sanitizeSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const num = (v, min, max) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);
  const sensitivity = num(src.mouseSensitivity, SENSITIVITY_MIN, SENSITIVITY_MAX);
  const fov = num(src.fieldOfView, FOV_MIN, FOV_MAX);
  const volume = num(src.volume, 0, 1);
  return {
    mouseSensitivity: sensitivity ?? tokens.defaults.mouseSensitivity,
    invertY: typeof src.invertY === "boolean" ? src.invertY : tokens.defaults.invertY,
    fieldOfView: fov ?? tokens.defaults.fieldOfView,
    renderQuality: QUALITY_NAMES.includes(src.renderQuality) ? src.renderQuality : tokens.defaults.renderQuality,
    volume: volume ?? tokens.defaults.volume,
    reducedMotion: typeof src.reducedMotion === "boolean" ? src.reducedMotion : tokens.defaults.reducedMotion,
  };
}

// Load the settings from browser storage. osReducedMotion is the
// page's own matchMedia answer — used only when storage holds no
// explicit reducedMotion choice. Never throws: missing or corrupt
// storage means the token defaults (with the OS preference for
// reduced motion).
export function load(storage, osReducedMotion) {
  let raw = null;
  try {
    if (storage) raw = JSON.parse(storage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    raw = null;
  }
  const settings = sanitizeSettings(raw);
  const hasStoredReducedMotion =
    raw && typeof raw === "object" && typeof raw.reducedMotion === "boolean";
  if (!hasStoredReducedMotion) {
    settings.reducedMotion = osReducedMotion === true;
  }
  return settings;
}

// Persist the settings. The value stored is always a sanitized,
// valid object — corrupt or malformed input never reaches storage.
export function save(storage, settings) {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(sanitizeSettings(settings)));
    return true;
  } catch {
    return false;
  }
}

export default { load, save, sanitizeSettings, STORAGE_KEY };
