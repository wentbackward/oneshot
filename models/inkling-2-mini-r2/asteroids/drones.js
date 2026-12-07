// asteroids/drones.js — enemy drones: creation, chase steering, scoring.
//
// Pure ESM module with no browser APIs — the browser renderer (render.js) consumes it
// and the tests drive it directly.
//
// Contract (locked by tests/asteroids-drones.test.mjs):
//   - drones spawn from wave 2 onward and never in wave 1 or below; the count grows
//     with the wave number (wave 2 -> 1, wave 3 -> 2, wave 4 -> 3, ...);
//   - each drone steers toward the player every tick along the shortest wrapped path
//     (the world is a toroid, same as rocks, lasers and the ship) and never overshoots
//     the player — the step is clamped to the remaining distance, so the drone's
//     wrapped distance to the player decreases every tick and it can never oscillate;
//   - a drone scores DRONE_POINTS (25 — more than any rock) when a laser destroys it;
//   - drones are never split into children; destroying one drops nothing.
//
// `phase` is the drone's own visual pulse phase, carried in the state so the renderer
// reads the drone — never a global timer — for its pulse.

import { wrap } from "./ship.js";

// --- named-constant block (PRD §Tuning) ---

export const DRONE_RADIUS = 10;   // px — half-size of the spiky marker
export const DRONE_POINTS = 25;   // points — more than any rock (rocks score 20/10/5)
export const DRONE_SPEED = 90;    // px/s — chase speed toward the player

// How many drones a wave spawns. Integer waves only — the wave machine always increments
// by 1 — so the count is exactly waveNumber - 1; wave 1 and below spawn none.
export function droneCount(waveNumber) {
  return waveNumber >= 2 ? waveNumber - 1 : 0;
}

// `phase` sets the visual pulse phase explicitly (tests and renderers); otherwise it
// is drawn from the injectable rng in [0, 2*PI).
export function createDrone({ x = 0, y = 0, phase, rng = Math.random } = {}) {
  return {
    kind: "drone",
    x,
    y,
    radius: DRONE_RADIUS,
    points: DRONE_POINTS,
    phase: phase ?? rng() * Math.PI * 2,
  };
}

// Shortest wrapped delta: the signed short-way distance from 0 to `d` on a toroid of
// the given size — never longer than half the size. Returns 0 only when the two are
// effectively the same position. Shared with the laser hit test (lasers.js) so the
// whole world toroids the same way.
export function wrapDelta(d, size) {
  return ((((d + size / 2) % size) + size) % size) - size / 2;
}

// Steer the drone toward `target` by one step. `bounds` is the window's current size
// { w, h }. Mutates and returns the drone. The step is clamped to the remaining
// distance, so the drone lands exactly on the player instead of overshooting it
// (no oscillation, no fixed offset). The target that is exactly the drone holds still.
export function stepDrone(drone, dt, target, bounds) {
  const { w, h } = bounds;
  const dx = wrapDelta(target.x - drone.x, w);
  const dy = wrapDelta(target.y - drone.y, h);
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return drone;
  const step = Math.min(DRONE_SPEED * dt, dist);
  drone.x = wrap(drone.x + (dx / dist) * step, w);
  drone.y = wrap(drone.y + (dy / dist) * step, h);
  return drone;
}
