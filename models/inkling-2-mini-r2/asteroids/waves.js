// asteroids/waves.js — the wave machine: spawn, completion, pause, banner, next wave.
//
// Pure ESM module with no browser APIs — the browser renderer (render.js) consumes it
// and the tests drive it directly.
//
// Contract (locked by tests/asteroids-hazards.test.mjs):
//   - a wave is created with createWave() and filled by startWave() (large rocks at a
//     count that grows with the wave number);
//   - a wave completes only when every live hazard — including split children — is
//     destroyed; destroying one hazard drops 0, 1 or 2 children into the same wave;
//   - on completion the wave pauses ~3 s, shows a banner announcing the next wave, then
//     starts the next wave (more large rocks);
//   - kills report their points via destroyHazard() for the HUD to score.
//
// State machine: idle -> active -> pause -> banner -> active(next wave).

import { createRock, splitRock, stepHazards, ROCK_RADII } from "./hazards.js";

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
    banner: null,       // { text, ttl } while state === "banner", else null
  };
}

// Spawn the wave's large rocks inside the bounds and start it.
export function startWave(wave, bounds, rng = Math.random) {
  const count = largeRockCount(wave.number);
  wave.hazards = [];
  const radius = ROCK_RADII.large;
  for (let i = 0; i < count; i += 1) {
    const x = radius + rng() * Math.max(1, bounds.w - 2 * radius);
    const y = radius + rng() * Math.max(1, bounds.h - 2 * radius);
    wave.hazards.push(createRock({ size: "large", x, y, rng }));
  }
  wave.state = "active";
  wave.timer = 0;
  wave.banner = null;
  return wave;
}

// Destroy one live hazard: it leaves the wave, drops its split children into the
// same wave, and reports the points to score. Returns null for a foreign hazard.
export function destroyHazard(wave, hazard, rng = Math.random) {
  const index = wave.hazards.indexOf(hazard);
  if (index === -1) return null;
  const { points, children } = splitRock(hazard, rng);
  wave.hazards.splice(index, 1);
  for (const child of children) wave.hazards.push(child);
  return { points, hazard, children };
}

// Advance the wave by one step: drift the live hazards, or run the
// pause -> banner -> next-wave transition. Mutates and returns the wave.
export function stepWave(wave, dt, bounds, rng = Math.random) {
  if (wave.state === "active") {
    stepHazards(wave.hazards, dt, bounds);
    if (wave.hazards.length === 0) {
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
