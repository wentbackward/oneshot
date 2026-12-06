// worldgen.js — seeded, deterministic voxel world generation. No dependencies.
//
// A world is a grid of square columns. Each column is a vertical stack of
// blocks, top-first (index 0 = top): grass on top, dirt directly beneath it,
// stone at the bottom, no gaps. Heights vary smoothly across the grid so the
// world is hilly. Identical seeds return an identical world; different seeds
// return a different one.
//
// This module is shared by the browser (mineworld/main.js) and the tests,
// so it must stay plain ESM with no browser or node APIs.

export const WORLD_WIDTH = 16;
export const WORLD_DEPTH = 16;
export const MIN_HEIGHT = 4;
export const MAX_HEIGHT = 8;
export const GRASS = "grass";
export const DIRT = "dirt";
export const STONE = "stone";

function normalizeSeed(seed) {
  return Math.floor(Number(seed)) >>> 0;
}

// A fresh 32-bit seed for the "New world" action. `rng` injects the
// random source (default Math.random) so tests can mint deterministic
// seeds; the return value is always a finite 32-bit unsigned integer.
export function freshSeed(rng = Math.random) {
  return Math.floor(Number(rng()) * 0x100000000) >>> 0;
}

// 2D hash → [0, 1). Pure and deterministic for every (seed, x, y).
function hash2d(seed, x, y) {
  let h = seed >>> 0;
  h = Math.imul(h ^ Math.imul(x + 0x9e3779b1, 0x85ebca6b), 0x27d4eb2d);
  h = Math.imul(h ^ Math.imul(y + 0x27d4eb2d, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297d8541);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

// Smooth 2D value noise over grid coordinates, in [0, 1].
function noise2(seed, x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2d(seed, xi, yi);
  const b = hash2d(seed, xi + 1, yi);
  const c = hash2d(seed, xi, yi + 1);
  const d = hash2d(seed, xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function heightFor(seed, x, y) {
  // Two octaves wide enough to read as hills over a 16x16 grid.
  const n =
    noise2(seed, x * 0.32, y * 0.32) * 0.6 +
    noise2((seed ^ 0x9e3779b9) >>> 0, x * 0.71, y * 0.71) * 0.4;
  const h = Math.round(MIN_HEIGHT + (MAX_HEIGHT - MIN_HEIGHT) * n);
  return Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, h));
}

// Top-first stack: one block of grass, two of dirt, then stone down to the bottom.
function blocksFor(height) {
  const blocks = [GRASS, DIRT, DIRT];
  while (blocks.length < height) blocks.push(STONE);
  return blocks;
}

export function generateWorld(seed) {
  const s = normalizeSeed(seed);
  const columns = [];
  for (let y = 0; y < WORLD_DEPTH; y++) {
    for (let x = 0; x < WORLD_WIDTH; x++) {
      const height = heightFor(s, x, y);
      columns.push({ x, y, height, blocks: blocksFor(height) });
    }
  }
  return { seed: s, width: WORLD_WIDTH, depth: WORLD_DEPTH, columns };
}
