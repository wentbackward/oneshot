// Stillwater — settings store.
//
// The one place browser storage is read and written for the product.
// Settings persist under the storage key stillwater.settings; every read
// validates the stored document on the way in, so a missing, corrupt or
// out-of-range value falls back to the pinned defaults — never anything
// else, never a throw. Consumers get a fresh frozen object per call.
//
// Values are the product's persisted state, not design tokens: the
// reduced-motion and quality fields are what the walk, the sound cues and
// the quality tiers read. Sensitivity takes its default from the token
// file (tokens.walker.sensitivity); the rest are recorded in
// docs/DECISIONS.md.

import { tokens } from "./tokens.js";

export const STORAGE_KEY = "stillwater.settings";

const QUALITY_TIERS = Object.freeze(["low", "medium", "high"]);

const MIN_FOV = 35;
const MAX_FOV = 110;

// Sensitivity defaults from the token file so the walk can never drift
// from it; every other default is recorded in docs/DECISIONS.md.
const DEFAULTS = Object.freeze({
  sensitivity: tokens.walker.sensitivity,
  invertY: false,
  fov: 65,
  quality: "medium",
  volume: 0.5,
  sound: true,
  reducedMotion: false,
});

const SHAPE = Object.freeze(Object.keys(DEFAULTS));

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

// Validates one key against its rule. Returns the value when it is usable,
// or undefined when it is wrong-typed, out of range or unknown — the
// caller treats undefined as "fall back to the default".
function sanitizeValue(key, value) {
  switch (key) {
    case "sensitivity":
      return isFiniteNumber(value) && value > 0 ? value : undefined;
    case "invertY":
      return typeof value === "boolean" ? value : undefined;
    case "fov":
      return isFiniteNumber(value) && value >= MIN_FOV && value <= MAX_FOV ? value : undefined;
    case "quality":
      return typeof value === "string" && QUALITY_TIERS.includes(value) ? value : undefined;
    case "volume":
      return isFiniteNumber(value) && value >= 0 && value <= 1 ? value : undefined;
    case "sound":
      return typeof value === "boolean" ? value : undefined;
    case "reducedMotion":
      return typeof value === "boolean" ? value : undefined;
    default:
      return undefined;
  }
}

function storage() {
  try {
    const s = globalThis.localStorage;
    return s && typeof s.getItem === "function" && typeof s.setItem === "function" ? s : null;
  } catch {
    return null;
  }
}

function readStored() {
  const s = storage();
  if (!s) return null;
  try {
    const raw = s.getItem(STORAGE_KEY);
    return typeof raw === "string" && raw !== "" ? raw : null;
  } catch {
    return null;
  }
}

function writeStored(json) {
  const s = storage();
  if (!s) return false;
  try {
    s.setItem(STORAGE_KEY, json);
    return true;
  } catch {
    return false;
  }
}

// Validates one stored document. A document that is not JSON, or not an
// object, falls back entirely; otherwise every field is validated on the
// way in and only usable values carry through.
function validateStored(raw) {
  if (raw == null) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const merged = { ...DEFAULTS };
  for (const key of SHAPE) {
    const value = sanitizeValue(key, parsed[key]);
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}

function frozen(settings) {
  return Object.freeze({ ...settings });
}

export function load() {
  return frozen(validateStored(readStored()) ?? DEFAULTS);
}

// Merges a valid patch into the current settings and writes the result.
// Absent or non-object patches are ignored entirely; unknown keys and
// wrong-typed or out-of-range values are ignored per key. The write is
// best-effort — a storage backend that throws is never surfaced.
export function save(patch) {
  const current = load();
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return frozen(current);
  }
  const next = { ...current };
  let merged = false;
  for (const key of SHAPE) {
    if (!(key in patch)) continue;
    const value = sanitizeValue(key, patch[key]);
    if (value !== undefined) {
      next[key] = value;
      merged = true;
    }
  }
  if (merged) writeStored(JSON.stringify(next));
  return frozen(next);
}
