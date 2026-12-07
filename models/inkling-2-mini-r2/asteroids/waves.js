// asteroids/waves.js — the wave machine: spawn, completion, pause, banner, next wave.
//
// Pure ESM module with no browser APIs — the browser renderer (render.js) consumes it
// and the tests drive it directly.
//
// Contract (locked by tests/asteroids-hazards.test.mjs and
// tests/asteroids-drones.test.mjs):
//   - a wave is created with createWave() and filled by startWave() (large rocks at a
//     count that grows with the wave number, plus drones from wave 2 onward);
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
import { createDrone, droneCount, DRONE_RADIUS, DRONE_POINTS } from "./drones.js";

// --- named-constant block (PRD §Tuning) ---

export const WAVE_PAUSE_SECONDS = 3;     // s — pause between the completed wave and the next
export const WAVE_BANNER_SECONDS = 1.5;    // s — banner length before the next wave spawns
export const BASE_LARGE_ROCKS = 3;         // large rocks in wave 1 base = BASE_LARGE_ROCKS + wave number

// Large-rock count for a wave: wave 1 -> 4, wave 2 -> 5, wave 3 -> 6, ...
export function largeRockCount(waveNumber) {
  return BASE_LARGE_ROCKS + waveNumber;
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
// inside the bounds at the same margin rule as the rocks.
export function startWave(wave, bounds, rng = Math.random) {
  const count = largeRockCount(wave.number);
  wave.hazards = [];
  const radius = ROCK_RADII.large;
  for (let i = 0; i < count; i += 1) {
    const x = radius + rng() * Math.max(1, bounds.w - 2 * radius);
    const y = radius + rng() * Math.max(1, bounds.h - 2 * radius);
    wave.hazards.push(createRock({ size: "large", x, y, rng }));
  }
  const droneCountFor = droneCount(wave.number);
  wave.drones = [];
  for (let i = 0; i < droneCountFor; i += 1) {
    const x = DRONE_RADIUS + rng() * Math.max(1, bounds.w - 2 * DRONE_RADIUS);
    const y = DRONE_RADIUS + rng() * Math.max(1, bounds.h - 2 * DRONE_RADIUS);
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
export function stepWave(wave, dt, bounds, rng = Math.random) {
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
      startWave(wave, bounds, rng);
    }
  }
  return wave;
}
