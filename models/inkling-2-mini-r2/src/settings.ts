/**
 * Settings store for the 2048 product — pure, headless.
 *
 * No DOM, no timers, no network, no browser globals: the walk-and-import
 * scaffold test imports this module under stock node without flags.
 * Erasable-only TypeScript: no enums, namespaces, or parameter properties.
 *
 * Contract (documented in docs/DECISIONS.md):
 *  - one record at storage key `2048.settings` (the product-wide settings, not
 *    per grid size): `{ gridSize, sound, volume, animationSpeed, autoPlaySpeed }`
 *  - gridSize is an integer in [3, 5] (the engine's grid-size contract — the
 *    one definition lives there); sound is a boolean; volume is a finite
 *    fraction in [0, 1] stepped on 0.05; animationSpeed is a finite number
 *    in [0.5, 3] stepped on 0.25; autoPlaySpeed is a finite number in
 *    [50, 1000] ms (the HUD's range) stepped on the 50 ms grid of that slider
 *  - loadSettings validates every field independently: a missing, corrupt
 *    or unreadable record loads to the documented defaults (grid size 4,
 *    sound on, volume 1, animation speed 1, auto-play speed 250 ms), and a
 *    garbage field falls back on its own while a good field survives —
 *    per-field fallback, never an all-or-nothing reject; load never throws
 *  - saveSettings sanitizes, writes the record and never throws; every
 *    other write failure is swallowed and the record it was asked to write
 *    is returned (the caller already holds exactly that record)
 */

import {
  MIN_GRID_SIZE,
  MAX_GRID_SIZE,
  DEFAULT_GRID_SIZE,
} from "./engine/index.ts";

export const SETTINGS_KEY = "2048.settings";

/** The animation-speed range — CSS durations divide by this multiplier. */
export const ANIMATION_SPEED_MIN = 0.5;
export const ANIMATION_SPEED_MAX = 3;
export const ANIMATION_SPEED_STEP = 0.25;
/** The auto-play step interval range (ms) — matches the HUD's slider. */
export const AUTO_PLAY_SPEED_MIN = 50;
export const AUTO_PLAY_SPEED_MAX = 1000;
/** The auto-play step interval step (ms) — matches the HUD's slider step. */
export const AUTO_PLAY_SPEED_STEP = 50;
/** The master-volume range — a fraction of the peak peak, displayed 0-100%. */
export const VOLUME_MIN = 0;
export const VOLUME_MAX = 1;
export const VOLUME_STEP = 0.05;

export interface Settings {
  gridSize: number;
  sound: boolean;
  volume: number;
  animationSpeed: number;
  autoPlaySpeed: number;
}

/** The first-run default — documented in docs/DECISIONS.md. */
export function defaultSettings(): Settings {
  return {
    gridSize: DEFAULT_GRID_SIZE,
    sound: true,
    volume: 1,
    animationSpeed: 1,
    autoPlaySpeed: 250,
  };
}

function sanitizeGridSize(value: unknown): number {
  const n = typeof value === "number" ? value : NaN;
  if (!Number.isInteger(n) || n < MIN_GRID_SIZE || n > MAX_GRID_SIZE) {
    return DEFAULT_GRID_SIZE;
  }
  return n;
}

function sanitizeSound(value: unknown): boolean {
  return typeof value === "boolean" ? value : true;
}

function sanitizeAnimationSpeed(value: unknown): number {
  const n = typeof value === "number" ? value : NaN;
  if (!Number.isFinite(n) || n < ANIMATION_SPEED_MIN || n > ANIMATION_SPEED_MAX) return 1;
  // snap to the documented step so the slider and the stored value agree
  return Math.round(n / ANIMATION_SPEED_STEP) * ANIMATION_SPEED_STEP;
}

function sanitizeAutoPlaySpeed(value: unknown): number {
  const n = typeof value === "number" ? value : NaN;
  if (!Number.isFinite(n) || n < AUTO_PLAY_SPEED_MIN || n > AUTO_PLAY_SPEED_MAX) return 250;
  // snap to the documented step so the slider, the readout and the driver agree
  return Math.round(n / AUTO_PLAY_SPEED_STEP) * AUTO_PLAY_SPEED_STEP;
}

function sanitizeVolume(value: unknown): number {
  const n = typeof value === "number" ? value : NaN;
  if (!Number.isFinite(n)) return 1;
  const clamped = Math.min(VOLUME_MAX, Math.max(VOLUME_MIN, n));
  // snap to the documented step so the slider and the stored value agree
  return Math.round(clamped / VOLUME_STEP) * VOLUME_STEP;
}

/** Storage-like — only getItem/setItem are required; never the rest of the API. */
export interface StorageLike {
  getItem(key: string): string | null | undefined;
  setItem(key: string, value: string): void;
}

/**
 * Validate every field independently, with its own fallback: a missing,
 * corrupt or unreadable record loads to the defaults, and a garbage field
 * falls back on its own while a good field survives. Never throws.
 */
export function loadSettings(storage: StorageLike | null | undefined): Settings {
  const defaults = defaultSettings();
  if (!storage || typeof storage.getItem !== "function") return defaults;
  let raw: unknown;
  try {
    raw = storage.getItem(SETTINGS_KEY);
  } catch {
    return defaults;
  }
  if (raw == null) return defaults;
  const text = String(raw).trim();
  if (!text) return defaults;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return defaults;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return defaults;
  const v = parsed as Record<string, unknown>;
  return {
    gridSize: sanitizeGridSize(v.gridSize),
    sound: sanitizeSound(v.sound),
    volume: sanitizeVolume(v.volume),
    animationSpeed: sanitizeAnimationSpeed(v.animationSpeed),
    autoPlaySpeed: sanitizeAutoPlaySpeed(v.autoPlaySpeed),
  };
}

/**
 * Validate and write the record. Never throws — every write failure is
 * swallowed and the record that was asked to be written is returned.
 */
export function saveSettings(storage: StorageLike | null | undefined, settings: Settings): Settings {
  const record: Settings = {
    gridSize: sanitizeGridSize(settings.gridSize),
    sound: sanitizeSound(settings.sound),
    volume: sanitizeVolume(settings.volume),
    animationSpeed: sanitizeAnimationSpeed(settings.animationSpeed),
    autoPlaySpeed: sanitizeAutoPlaySpeed(settings.autoPlaySpeed),
  };
  if (!storage || typeof storage.setItem !== "function") return record;
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(record));
  } catch {
    // Storage unavailable (quota, blocked third-party storage) — the record
    // is returned optimistically; the caller already holds it.
  }
  return record;
}

export {
  sanitizeGridSize,
  sanitizeVolume,
  sanitizeAnimationSpeed,
  sanitizeAutoPlaySpeed,
};
