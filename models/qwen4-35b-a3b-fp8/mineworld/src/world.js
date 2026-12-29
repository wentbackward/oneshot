// world.js — the terrain shape and the block store. Ticket 304.
//
// One heightAt(x, z, seed) function shapes the terrain; the mesher, the
// store builder and (later) the movement code all consume it, so the
// height is never computed a second way. The store is a flat Uint8Array:
// cell (x, y, z) holds one of four block values. get/set treat y = 0 like
// any other cell, with no special case; below y = 0, outside the grid and
// above the top row are air. Floor-crossing containment belongs to the
// movement ticket.
//
// The noise is the skill's ImprovedNoise recipe (threejs-oneshot §6): the
// seed enters as the noise's third coordinate, so the same seed always
// builds the same world.

// The noise recipe is a checkout-local copy of the vendored three file
// (mineworld/src/improved-noise.js): the vendored jsm file bare-imports
// "three", which the gate's clean checkout (no node_modules) cannot
// resolve. See that file's header.
import { ImprovedNoise } from "./improved-noise.js";

export const GRID = 96; // the world is a fixed 96×96 grid of columns
export const MIN_HEIGHT = 5; // shortest column: grass + three dirt + one stone
export const MAX_HEIGHT = 20; // tallest column the terrain may build
export const ROWS = MAX_HEIGHT + 1; // store rows y = 0..20 (y = 20 stays open for placing)
export const RIM_WIDTH = 4; // the outermost four columns form the rim ridge
export const RIM_MIN = 18; // the rim ridge is at least 18 blocks tall

export const AIR = 0;
export const GRASS = 1;
export const DIRT = 2;
export const STONE = 3;

export const BLOCK_NAMES = ["air", "grass", "dirt", "stone"];
export const BLOCK_VALUES = Object.freeze({ air: AIR, grass: GRASS, dirt: DIRT, stone: STONE });

// The seed is fixed until the New world ticket (308) reseeds it: a reload
// rebuilds the identical world, which the determinism test requires.
export const WORLD_SEED = 20261228;

const perlin = new ImprovedNoise();

// fBm: several octaves of noise added together, each at double the
// frequency and half the strength (skill §6). Returns about -1..1.
function fbm(x, z, seed) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let freq = 0.022; // ~45-block wavelengths: rolling hills over 96 columns
  for (let octave = 0; octave < 4; octave++) {
    sum += amp * perlin.noise(x * freq, z * freq, seed + octave * 17.1);
    norm += amp;
    amp *= 0.5;
    freq *= 2.0;
  }
  return sum / norm;
}

// Rim crest variation (review round 3, rim finding): a uniform 18..21 crest
// read as one repeated stair motif with a single shade. Seeded noise adds 0
// to 3 blocks on top of the ridge line, so the far silhouette varies in
// height everywhere while staying at or above RIM_MIN.
function rimCrest(x, z, seed) {
  return Math.max(0, Math.round(perlin.noise(x * 0.06, z * 0.06, seed + 3.7) * 2.5));
}

// heightAt(x, z, seed) — the number of solid blocks in column (x, z), an
// integer between MIN_HEIGHT and MAX_HEIGHT inclusive. Layer y = 0 is stone
// in every column because the floor of 5 keeps the full stack: grass on
// top, dirt for three layers, stone below. The outermost RIM_WIDTH columns
// rise to at least RIM_MIN, a ridge that blocks the sight line past the
// world edge.
export function heightAt(x, z, seed) {
  // The raw fBm spread is narrow (about ±0.15); widen it before shaping so
  // the hills use the whole 5..20 band instead of a flat plain.
  const hills = Math.min(1, Math.max(0, fbm(x, z, seed) * 2.6 * 0.5 + 0.5));
  let h = MIN_HEIGHT + Math.round(hills * (MAX_HEIGHT - MIN_HEIGHT));
  const d = Math.min(x, z, GRID - 1 - x, GRID - 1 - z); // distance to the edge
  const crest = rimCrest(x, z, seed);
  if (d < RIM_WIDTH) h = Math.max(h, RIM_MIN + crest + (RIM_WIDTH - 1 - d));
  else if (d < 8) h = Math.max(h, Math.round(RIM_MIN + crest - (d - RIM_WIDTH + 1) * 2.4));
  return Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, h));
}

export function createWorld(seed) {
  const cells = new Uint8Array(GRID * GRID * ROWS);
  const indexOf = (x, y, z) => (y * GRID + z) * GRID + x;

  for (let z = 0; z < GRID; z++) {
    for (let x = 0; x < GRID; x++) {
      const h = heightAt(x, z, seed);
      for (let y = 0; y < h; y++) {
        // grass on top, dirt for three layers, stone below (y = 0 included).
        cells[indexOf(x, y, z)] = y === h - 1 ? GRASS : y >= h - 4 ? DIRT : STONE;
      }
    }
  }

  const inBounds = (x, y, z) =>
    Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(z) &&
    x >= 0 && x < GRID && z >= 0 && z < GRID && y >= 0 && y < ROWS;

  return {
    seed,
    // Numeric cell value; out of bounds and below y = 0 read as air.
    cell(x, y, z) {
      return inBounds(x, y, z) ? cells[indexOf(x, y, z)] : AIR;
    },
    // Named cell value for the window.mineworld hook.
    get(x, y, z) {
      return BLOCK_NAMES[this.cell(x, y, z)];
    },
    // Writes one cell. Unknown types and out-of-bounds cells change nothing.
    set(x, y, z, type) {
      const value = BLOCK_VALUES[type];
      if (value === undefined || !inBounds(x, y, z)) return false;
      cells[indexOf(x, y, z)] = value;
      return true;
    },
  };
}