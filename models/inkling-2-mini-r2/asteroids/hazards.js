// asteroids/hazards.js — asteroid (rock) hazards: creation, drift, splitting, scoring.
//
// Pure ESM module with no browser APIs — the browser renderer (render.js) consumes it
// and the tests drive it directly.
//
// Contract (locked by tests/asteroids-hazards.test.mjs):
//   - three sizes with half-radius growth steps: large -> medium -> small;
//   - each rock carries an irregular >=5-vertex polygon outline (relative to its
//     centre, so drifting never re-computes it) that differs between instances of
//     the same size;
//   - rocks drift at a speed within the documented range, in a random direction;
//   - a large rock destroyed splits into exactly 2 medium rocks of half size, a medium
//     into exactly 2 small rocks, a small is gone;
//   - scoring is 20/10/5 per size;
//   - positions wrap around the screen edges (the world is a toroid on both axes).
//
// Sizes are radius steps: large 32px, medium 16px (half), small 8px (quarter).
// The outline is relative to the rock centre; `x`, `y` are absolute.

import { wrap } from "./ship.js";

// --- named-constant block (PRD §Tuning) ---

export const ROCK_RADII = Object.freeze({ large: 32, medium: 16, small: 8 });
export const ROCK_POINTS = Object.freeze({ large: 20, medium: 10, small: 5 });
export const ROCK_SIZES = Object.freeze(["large", "medium", "small"]);

// Drift speed bounds (px/s) — every rock drifts at a speed inside this range.
export const MIN_DRIFT_SPEED = 40;
export const MAX_DRIFT_SPEED = 120;

// Irregular outline: 5..8 vertices, radii jittered around the rock's radius.
export const MIN_VERTEX_COUNT = 5;
export const MAX_VERTEX_COUNT = 8;
export const OUTLINE_MIN_SCALE = 0.72;
export const OUTLINE_MAX_SCALE = 1.28;
// Angular jitter of the vertex angle (radians) — keeps the outline organic without
// letting it fold back on itself.
export const OUTLINE_ANGLE_JITTER = 0.5;

const TWO_PI = Math.PI * 2;

// `rng` is the rock's random source (injectable for deterministic tests).
export function createRock({ size = "large", x = 0, y = 0, rng = Math.random } = {}) {
  const radius = ROCK_RADII[size];
  if (!radius) throw new Error(`unknown rock size: ${size}`);
  const speed = MIN_DRIFT_SPEED + rng() * (MAX_DRIFT_SPEED - MIN_DRIFT_SPEED);
  const direction = rng() * TWO_PI;
  const vertexCount = MIN_VERTEX_COUNT + Math.floor(rng() * (MAX_VERTEX_COUNT - MIN_VERTEX_COUNT + 1));
  const outline = [];
  for (let i = 0; i < vertexCount; i += 1) {
    const angle = (i / vertexCount) * TWO_PI + (rng() - 0.5) * OUTLINE_ANGLE_JITTER;
    const scale = OUTLINE_MIN_SCALE + rng() * (OUTLINE_MAX_SCALE - OUTLINE_MIN_SCALE);
    const r = radius * scale;
    outline.push({ x: Math.cos(angle) * r, y: Math.sin(angle) * r });
  }
  return {
    size,
    radius,
    points: ROCK_POINTS[size],
    x,
    y,
    vx: Math.cos(direction) * speed,
    vy: Math.sin(direction) * speed,
    outline,
  };
}

// Advance one rock by one step. Mutates and returns the rock.
export function stepRock(rock, dt, bounds) {
  const { w, h } = bounds;
  rock.x = wrap(rock.x + rock.vx * dt, w);
  rock.y = wrap(rock.y + rock.vy * dt, h);
  return rock;
}

// Advance every rock in place. Mutates and returns `hazards`.
export function stepHazards(hazards, dt, bounds) {
  for (let i = 0; i < hazards.length; i += 1) stepRock(hazards[i], dt, bounds);
  return hazards;
}

// Destroy one rock: it is gone and either drops exactly 2 children of the next
// size down (large -> medium, medium -> small), or spawns no children (small).
// Children are born at the parent position as fresh rocks (fresh outline, drift).
// Returns { points, children } — the points the wave should score for the kill.
export function splitRock(rock, rng = Math.random) {
  const childSize = rock.size === "large" ? "medium" : rock.size === "medium" ? "small" : null;
  const children = [];
  if (childSize) {
    for (let i = 0; i < 2; i += 1) {
      children.push(createRock({ size: childSize, x: rock.x, y: rock.y, rng }));
    }
  }
  return { points: ROCK_POINTS[rock.size], children };
}
