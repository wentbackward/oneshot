// asteroids/hud.js — the HUD state: score, hull, wave (PRD §3).
//
// Pure ESM module with no browser APIs — the browser renderer (render.js, drawHud)
// consumes the state; the tests drive it directly.
//
// Contract (locked by tests/asteroids-hazards.test.mjs):
//   - score starts at 0 and only grows via addScore (points from a hazard kill);
//   - hull starts at MAX_HULL and only shrinks via applyDamage — the hull is
//     clamped to [0, maxHull]; a negative or non-finite amount is ignored;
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
// A non-finite amount is ignored (NaN/Infinity never move the score).
export function addScore(hud, points) {
  if (!Number.isFinite(points)) return hud;
  hud.score += points;
  return hud;
}

// Lose hull points (a ship hit, never a hazard hit). Clamped to [0, maxHull];
// a negative or non-finite amount is ignored.
// Mutates and returns the hud.
export function applyDamage(hud, amount = 1) {
  if (!Number.isFinite(amount) || amount <= 0) return hud;
  hud.hull = Math.max(0, Math.min(hud.hull - amount, hud.maxHull));
  return hud;
}

// Point the HUD at the current wave. Mutates and returns the hud.
// A non-finite wave is ignored.
export function setWave(hud, wave) {
  if (!Number.isFinite(wave)) return hud;
  hud.wave = wave;
  return hud;
}
