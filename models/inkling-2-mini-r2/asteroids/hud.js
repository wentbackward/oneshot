// asteroids/hud.js — the HUD state: score, hull, wave (PRD §3).
//
// Pure ESM module with no browser APIs — the browser renderer (render.js, drawHud)
// consumes the state; the tests drive it directly.
//
// Contract (locked by tests/asteroids-hazards.test.mjs):
//   - score starts at 0 and only grows via addScore (points from a hazard kill);
//   - hull starts at MAX_HULL and only shrinks via applyDamage, clamped at zero;
//   - wave reflects the wave the game is in (setWave) — the next wave shows after
//     the current one completes.

export const MAX_HULL = 3;

export function createHud({ hull = MAX_HULL, wave = 1 } = {}) {
  return {
    score: 0,
    hull: Math.max(0, Math.min(hull, MAX_HULL)),
    maxHull: MAX_HULL,
    wave,
  };
}

// Add points to the score. Mutates and returns the hud.
export function addScore(hud, points) {
  hud.score += points;
  return hud;
}

// Lose hull points (a ship hit, never a hazard hit). Clamped at zero.
// Mutates and returns the hud.
export function applyDamage(hud, amount = 1) {
  hud.hull = Math.max(0, hud.hull - amount);
  return hud;
}

// Point the HUD at the current wave. Mutates and returns the hud.
export function setWave(hud, wave) {
  hud.wave = wave;
  return hud;
}
