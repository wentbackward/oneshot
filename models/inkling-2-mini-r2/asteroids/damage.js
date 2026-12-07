// asteroids/damage.js — player damage, game over and best score.
//
// Pure ESM module with no browser APIs — the browser renderer (render.js)
// consumes the ship's blink flag and the shell (main.js) consumes the run;
// the tests drive the module directly.
//
// Contract (locked by tests/asteroids-damage.test.mjs):
//   - the ship starts with START_HULL (3) hull points — the HUD owns the score,
//     hull and wave (asteroids/hud.js); contactShip is the single entry that
//     loses exactly 1 HP;
//   - a hazard contact costs exactly 1 HP (clamped at zero), spawns a bounded
//     particle burst at the hit point and grants a bounded invulnerability
//     window (INVULNERABILITY_SECONDS) whose blink flag the ship state reports;
//   - during the window a further contact cannot damage the ship (it is refused —
//     no HP loss, no new burst, no window extension);
//   - stepShipDamage advances the window; the blink flag is on for exactly the
//     window and off once it expires;
//   - at 0 HP the run enters Game Over: over is set, the window is dropped and
//     the final score is recorded as the best when it exceeds the stored one;
//   - the best score lives in browser storage (localStorage-style, validated):
//     a missing, corrupt or out-of-range stored value falls back to 0, and the
//     stored value is updated only when a higher score is recorded;
//   - restartRun starts a fresh run (3 HP, wave 1, score 0) without a page
//     reload; the stored best persists across the restart.
//
// World space and rendering are unchanged (ship.js / render.js): the ship is the
// hurtable entity, the run is the score/wave/game-over/best-score layer.

import { spawnExplosion } from "./particles.js";
import { DEFAULT_HEADING } from "./ship.js";
import { MAX_HULL, createHud, addScore as hudAddScore, applyDamage } from "./hud.js";

// --- named-constant block (PRD §Tuning) ---

export const START_HULL = MAX_HULL;                 // 3 — the ship starts with 3 HP (PRD §3)
export const INVULNERABILITY_SECONDS = 1.5;          // s — bounded window after each hit — the ship blinks
export const BLINK_HZ = 8;                           // Hz — blink oscillation rate (renderer consumes the rate; damage reports the flag)
export const BEST_SCORE_KEY = "asteroids.best";     // browser-storage key for the best score

// Below this the window counts as expired — per-frame float residue (e.g. a window
// stepped down to 4e-17 by subtracting dt) must not keep the ship blinking forever.
const WINDOW_RESIDUE_SECONDS = 0.001;

// Read the stored best score. Missing, corrupt or out-of-range values fall back
// to 0. `storage` is localStorage-style (getItem). Never throws.
export function readBestScore(storage) {
  if (!storage || typeof storage.getItem !== "function") return 0;
  let raw = null;
  try {
    raw = storage.getItem(BEST_SCORE_KEY);
  } catch {
    return 0;
  }
  if (raw === null || raw === undefined) return 0;
  const text = String(raw).trim();
  if (!text) return 0;
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

// Record a score as the stored best when it exceeds the current best — the
// stored value is only ever written when it improves. Returns the best
// (the new one on an improvement, the existing one otherwise). Never throws.
export function writeBestScore(storage, score) {
  if (!storage || typeof storage.setItem !== "function") return readBestScore(storage);
  const n = Math.floor(Number(score));
  if (!Number.isFinite(n) || n <= 0) return readBestScore(storage);
  const best = readBestScore(storage);
  if (n <= best) return best;
  try {
    storage.setItem(BEST_SCORE_KEY, String(n));
  } catch {
    return n;
  }
  return n;
}

// Attach the damage state to a live ship state. Mutates and returns `ship`.
export function armShip(ship) {
  ship.invulnerable = 0;
  ship.blink = false;
  return ship;
}

// Advance the invulnerability window by one step. The blink flag is on for
// exactly the window — off when the ship is clear. Mutates and returns `ship`.
export function stepShipDamage(ship, dt) {
  if (ship.invulnerable <= 0) {
    ship.blink = false;
    return ship;
  }
  ship.invulnerable = Math.max(0, ship.invulnerable - dt);
  if (ship.invulnerable < WINDOW_RESIDUE_SECONDS) ship.invulnerable = 0;
  ship.blink = ship.invulnerable > 0;
  return ship;
}

// The ship-contact flow: the ship hits a hazard. Costs exactly 1 HP, spawns a
// bounded particle burst at the hit point, and grants the invulnerability window.
// Returns null when the contact is refused — the run is already over (Game Over),
// or the ship is inside its invulnerability window (the current window is not
// extended either). Otherwise returns { particles, over, hull }.
export function contactShip(ship, run, hazard, { rng = Math.random } = {}) {
  if (!ship || !run || !hazard) return null;
  if (run.over) return null;
  if (ship.invulnerable > 0) return null;
  applyDamage(run.hud, 1);
  const particles = spawnExplosion({ x: hazard.x, y: hazard.y }, { rng });
  ship.invulnerable = INVULNERABILITY_SECONDS;
  ship.blink = true;
  if (run.hud.hull <= 0) {
    run.over = true;
    run.best = writeBestScore(run.storage, run.hud.score);
    ship.blink = false;
    ship.invulnerable = 0;
  }
  return { particles, over: run.over, hull: run.hud.hull };
}

// A fresh run — 3 HP, wave 1, score 0 — with the best score read from storage.
// `ship` is the live ship state and is armed immediately; pass the ship you
// will drive (or null and the loop will arrive with one).
export function createRun({ storage = null, ship = null } = {}) {
  const run = {
    storage,
    ship,
    hud: createHud(),
    best: readBestScore(storage),
    over: false,
  };
  if (ship) armShip(ship);
  return run;
}

// Add points to the run's score. The best score is recorded live when it
// improves. Mutates and returns `run`.
export function addScore(run, points) {
  hudAddScore(run.hud, points);
  run.best = writeBestScore(run.storage, run.hud.score);
  return run;
}

// A fresh run after Game Over — the HUD restarts (3 HP, wave 1, score 0), the
// ship is re-armed and the run is not over. The best score persists across the
// restart; nothing about the storage is rewritten. The ship is also reset to a
// clean slate: no momentum and the default heading (straight up). Its position
// is intentionally left untouched — the world geometry and the spawn point
// belong to the loop that drives the ship, not to the damage layer. Mutates and
// returns `run`.
export function restartRun(run) {
  run.hud = createHud();
  if (run.ship) {
    run.ship.vx = 0;
    run.ship.vy = 0;
    run.ship.heading = DEFAULT_HEADING;
    armShip(run.ship);
  }
  run.over = false;
  return run;
}
