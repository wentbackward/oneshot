// asteroids/waves.js — the wave machine: spawn, completion, pause, banner, next wave.
//
// Pure ESM module with no browser APIs — the browser renderer (render.js) consumes it
// and the tests drive it directly.
//
// Contract (locked by tests/asteroids-hazards.test.mjs and
// tests/asteroids-drones.test.mjs):
//   - a wave is created with createWave() and filled by startWave() (large rocks at a
//     count that grows with the wave number, plus drones from wave 2 onward) — every
//     hazard spawns inside the bounds, and clear of an optional `avoid` point
//     (the ship's position): never within (hazard radius + SHIP_SPAWN_MARGIN) of it;
//   - a wave completes only when every live hazard — including split children — AND
//     every live drone is destroyed; destroying a hazard drops 0 or 2 children into
//     the same wave, destroying a drone drops nothing;
//   - on completion the wave pauses ~3 s, shows a banner announcing the next wave, then
//     starts the next wave (more large rocks, and more drones);
//   - kills report their points via destroyHazard() for the HUD to score.
//
// Drones live in `wave.drones` (not `wave.hazards`) so the rock-safety contract of
// the #200 wave machine is untouched: rocks and drones are two hazard families, one
// both tracked for completion.
//
// State machine: idle -> active -> pause -> banner -> active(next wave).

import { createRock, splitRock, stepHazards, ROCK_RADII, ROCK_POINTS } from "./hazards.js";
import { createDrone, droneCount, DRONE_RADIUS, DRONE_POINTS, wrapDelta } from "./drones.js";

// --- named-constant block (PRD §Tuning) ---

export const WAVE_PAUSE_SECONDS = 3;     // s — pause between the completed wave and the next
export const WAVE_BANNER_SECONDS = 1.5;    // s — banner length before the next wave spawns
export const BASE_LARGE_ROCKS = 3;         // large rocks in wave 1 base = BASE_LARGE_ROCKS + wave number

// Large-rock count for a wave: wave 1 -> 4, wave 2 -> 5, wave 3 -> 6, ...
export function largeRockCount(waveNumber) {
  return BASE_LARGE_ROCKS + waveNumber;
}

// Spawn safety margin: a freshly spawned hazard must never land within (its
// own radius + SHIP_SPAWN_MARGIN) of the ship — the ship's contact radius plus
// a little extra room, so the first tick of a fresh wave never costs the player
// a hit and the blink window. Matches the loop's SHIP_HIT_RADIUS (8 px).
export const SHIP_SPAWN_MARGIN = 8;   // px

// Bounds the spawn rejection loop — a fresh wave virtually always spawns a
// hazard inside the first attempts; the fallback below covers tiny bounds.
const SPAWN_ATTEMPTS = 16;

// Spawn position inside the bounds: radius margin on every edge, and — when an
// `avoid` point is given (the ship's position) — never within
// (radius + SHIP_SPAWN_MARGIN) of it, measured on the toroid the world wraps.
// The position is rejection-sampled (bounded attempts); when every attempt is
// rejected (only on very small bounds) the position falls back to the farthest
// corner from the avoid point — still inside the bounds, honest and best-effort.
function spawnPosition(bounds, radius, rng, avoid) {
  const w = bounds.w;
  const h = bounds.h;
  const margin = radius + SHIP_SPAWN_MARGIN;
  for (let attempt = 0; attempt < SPAWN_ATTEMPTS; attempt += 1) {
    const x = radius + rng() * Math.max(1, w - 2 * radius);
    const y = radius + rng() * Math.max(1, h - 2 * radius);
    if (!avoid) return { x, y };
    const dx = wrapDelta(x - avoid.x, w);
    const dy = wrapDelta(y - avoid.y, h);
    if (Math.hypot(dx, dy) > margin) return { x, y };
  }
  const corners = [
    [radius, radius],
    [Math.max(radius, w - radius), radius],
    [radius, Math.max(radius, h - radius)],
    [Math.max(radius, w - radius), Math.max(radius, h - radius)],
  ];
  let best = corners[0];
  let bestDistance = -1;
  for (const [cx, cy] of corners) {
    const dx = wrapDelta(cx - avoid.x, w);
    const dy = wrapDelta(cy - avoid.y, h);
    const distance = Math.hypot(dx, dy);
    if (distance > bestDistance) {
      bestDistance = distance;
      best = [cx, cy];
    }
  }
  return { x: best[0], y: best[1] };
}

export function createWave(number = 1) {
  return {
    number,
    state: "idle",      // "idle" | "active" | "pause" | "banner"
    timer: 0,           // s remaining in the pause/banner state
    hazards: [],        // live rocks (incl. split children)
    drones: [],         // live drones (none before wave 2)
    banner: null,       // { text, ttl } while state === "banner", else null
  };
}

// Spawn the wave's large rocks inside the bounds and start it. From wave 2 onward,
// the same wave also spawns drones (a count that grows with the wave number), born
// inside the bounds at the same margin rule as the rocks — and, when an `avoid`
// point is given (the ship's position), clear of it: a hazard never spawns on
// the ship's contact radius (see SHIP_SPAWN_MARGIN).
export function startWave(wave, bounds, rng = Math.random, avoid = null) {
  const count = largeRockCount(wave.number);
  wave.hazards = [];
  const radius = ROCK_RADII.large;
  for (let i = 0; i < count; i += 1) {
    const { x, y } = spawnPosition(bounds, radius, rng, avoid);
    wave.hazards.push(createRock({ size: "large", x, y, rng }));
  }
  const droneCountFor = droneCount(wave.number);
  wave.drones = [];
  for (let i = 0; i < droneCountFor; i += 1) {
    const { x, y } = spawnPosition(bounds, DRONE_RADIUS, rng, avoid);
    wave.drones.push(createDrone({ x, y, rng }));
  }
  wave.state = "active";
  wave.timer = 0;
  wave.banner = null;
  return wave;
}

// Destroy one live hazard: it leaves the wave, drops its split children into the
// same wave, and reports the points carried by the hazard itself (ROCK_POINTS or
// DRONE_POINTS from the constructors). Drones drop nothing — they never split — and
// a caller-supplied bare hazard without points of its own falls back to the size
// lookup (rocks) or DRONE_POINTS (drones). Returns null for a foreign hazard.
export function destroyHazard(wave, hazard, rng = Math.random) {
  const droneIndex = wave.drones.indexOf(hazard);
  if (droneIndex !== -1) {
    wave.drones.splice(droneIndex, 1);
    return { points: hazard.points ?? DRONE_POINTS, hazard, children: [] };
  }
  const index = wave.hazards.indexOf(hazard);
  if (index === -1) return null;
  const { children } = splitRock(hazard, rng);
  wave.hazards.splice(index, 1);
  for (const child of children) wave.hazards.push(child);
  return { points: hazard.points ?? ROCK_POINTS[hazard.size], hazard, children };
}

// Advance the wave by one step: drift the live hazards, or run the
// pause -> banner -> next-wave transition. Mutates and returns the wave.
export function stepWave(wave, dt, bounds, rng = Math.random, avoid = null) {
  if (wave.state === "active") {
    stepHazards(wave.hazards, dt, bounds);
    if (wave.hazards.length === 0 && wave.drones.length === 0) {
      wave.state = "pause";
      wave.timer = WAVE_PAUSE_SECONDS;
      wave.banner = null;
    }
  } else if (wave.state === "pause") {
    wave.timer -= dt;
    if (wave.timer <= 0) {
      wave.state = "banner";
      wave.timer = WAVE_BANNER_SECONDS;
      wave.banner = { text: `WAVE ${wave.number + 1}`, ttl: WAVE_BANNER_SECONDS };
    }
  } else if (wave.state === "banner") {
    wave.timer -= dt;
    if (wave.banner) wave.banner = { ...wave.banner, ttl: Math.max(0, wave.timer) };
    if (wave.timer <= 0) {
      wave.number += 1;
      startWave(wave, bounds, rng, avoid);
    }
  }
  return wave;
}
