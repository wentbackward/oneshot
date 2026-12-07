// asteroids/lasers.js — lasers: firing, drift, wrap, expiry, impact.
//
// Pure ESM module with no browser APIs — the browser renderer (render.js) consumes it
// and the tests drive it directly.
//
// Contract (locked by tests/asteroids-hazards.test.mjs and tests/asteroids-drones.test.mjs):
//   - firing is throttled by a cooldown — while Space is held, at most one laser is
//     created per cooldown window;
//   - a laser fires along the ship's heading from the ship's position at LASER_SPEED;
//   - lasers wrap around the screen edges (same toroid as the rocks and the ship);
//   - a laser expires after the fixed LASER_LIFETIME;
//   - hitTest() finds the first hazard a laser tip touches, on the wrapped toroid
//     (bounds is required so the delta is the short way around the edges);
//   - impactOn() is the laser-hit flow: a hit spawns bounded explosion particles at the
//     hit point and reports the points the wave should score.

import { wrap } from "./ship.js";
import { ROCK_POINTS } from "./hazards.js";
import { spawnExplosion } from "./particles.js";
import { wrapDelta, DRONE_POINTS } from "./drones.js";

// --- named-constant block (PRD §Tuning) ---

export const LASER_SPEED = 620;      // px/s — the laser's drift speed
export const LASER_LIFETIME = 1.2;   // s — fixed lifetime; a laser vanishes once spent
export const LASER_COOLDOWN = 0.22;  // s — earliest time a second laser may fire
export const LASER_HIT_RADIUS = 4;   // px — extra reach around the tip past the rock's edge

// A launcher holds the cooldown state. `cooldown` is the time until the next shot
// is allowed (0 means a shot is due).
export function createLaserLauncher() {
  return { cooldown: 0 };
}

// Spawn a laser at the ship's position, along its heading.
export function createLaser({ x, y, heading }) {
  return {
    x,
    y,
    heading,
    vx: Math.cos(heading) * LASER_SPEED,
    vy: Math.sin(heading) * LASER_SPEED,
    life: LASER_LIFETIME,
    maxLife: LASER_LIFETIME,
  };
}

// Fire a laser if the cooldown allows it. Input is { x, y, heading } (a ship object).
// Returns the laser on a successful shot, or null when the cooldown is still running.
export function tryFire(launcher, { x, y, heading }) {
  if (launcher.cooldown > 0) return null;
  const laser = createLaser({ x, y, heading });
  launcher.cooldown = LASER_COOLDOWN;
  return laser;
}

// Advance the launcher's cooldown. Mutates and returns the launcher.
export function stepLauncher(launcher, dt) {
  launcher.cooldown = Math.max(0, launcher.cooldown - dt);
  return launcher;
}

// Advance one laser by one step. Mutates and returns true while the laser is alive.
export function stepLaser(laser, dt, bounds) {
  const { w, h } = bounds;
  laser.x = wrap(laser.x + laser.vx * dt, w);
  laser.y = wrap(laser.y + laser.vy * dt, h);
  laser.life -= dt;
  return laser.life > 0;
}

// Advance every live laser in place; expired lasers are dropped. Mutates and returns `lasers`.
export function stepLasers(lasers, dt, bounds) {
  for (let i = lasers.length - 1; i >= 0; i -= 1) {
    if (!stepLaser(lasers[i], dt, bounds)) lasers.splice(i, 1);
  }
  return lasers;
}

// The hazard a laser tip touches, or null. Point-in-circle on the wrapped path —
// the same toroid the ship, the rocks, the lasers and the drones share (their
// positions are all wrapped each tick), with a small extra reach around the tip so
// edge hits register. `bounds` is the window's current size { w, h }, required so
// the delta is the short way around the toroid — the same convention stepDrone and
// stepLasers use. Returns { index, hazard, distance } where distance is the wrapped
// distance.
export function hitTest(laser, hazards, bounds) {
  const { w, h } = bounds;
  for (let i = 0; i < hazards.length; i += 1) {
    const hazard = hazards[i];
    const dx = wrapDelta(hazard.x - laser.x, w);
    const dy = wrapDelta(hazard.y - laser.y, h);
    const d = Math.hypot(dx, dy);
    if (d <= hazard.radius + LASER_HIT_RADIUS) return { index: i, hazard, distance: d };
  }
  return null;
}

// The laser-hit flow: the laser hits a hazard -> explosion particles spawn at the
// hit point and the points are reported. Works for both hazard families (rocks and
// drones) — points come from the hazard itself (`hazard.points`); the fallback for a
// caller-supplied hazard with no points of its own is DRONE_POINTS for a drone and the
// rock-size lookup for a rock.
// `bounds` is the window's current size, passed through to hitTest. Returns null when
// the laser misses.
export function impactOn(laser, hazards, bounds, rng = Math.random) {
  const hit = hitTest(laser, hazards, bounds);
  if (!hit) return null;
  const particles = spawnExplosion({ x: hit.hazard.x, y: hit.hazard.y }, { rng });
  const points = hit.hazard.points ?? (hit.hazard.kind === "drone" ? DRONE_POINTS : ROCK_POINTS[hit.hazard.size]);
  return { hit, particles, points };
}
