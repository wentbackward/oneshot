// Stillwater — terrain: the pure height/slope math.
//
// No WebGL, no clock, no network — a pure function of the world
// coordinates, so the scene, the tests and the mesh builder all agree
// on one definition of the ground.
//
// heightAt(x, z) — the ground elevation in metres. Rolling hills made of
// layered sinusoidal octaves with a gaussian dip at the lake basin, and a
// hard floor below the lake water level inside the lake bounds (a still
// basin, not a ditch). A deterministic pseudo-noise — no randomness, no
// external assets.
//
// colorRamp(height, slope) — an RGB tuple in [0, 1] that varies with BOTH
// the altitude (lowlands muted, heights pale) and the slope (steep faces
// grey and darker — they read as rock under sunlight).
import { tokens } from "./tokens.js";

const LAKE_CX = (tokens.lake.minX + tokens.lake.maxX) / 2;
const LAKE_CZ = (tokens.lake.minZ + tokens.lake.maxZ) / 2;

const LAKE_DIP_SIGMA = 52.0; // metres — how wide the basin hollow is
const LAKE_DIP_DEPTH = 5.6; // metres of gaussian dip at the lake centre

// The low-relief octaves, in metres. Hills rise far enough above the
// lake basin that the span measures >= 5 m (see tests/terrain.test.mjs).
const HILL_A = 3.0;
const HILL_B = 1.9;
const HILL_C = 1.2;
const BASE_HEIGHT = 4.9;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function heightAt(x, z) {
  const hills =
    HILL_A * Math.sin(x * 0.021 + 0.7) * Math.cos(z * 0.017 - 0.3)
    + HILL_B * Math.sin((x + z) * 0.011 + 1.9)
    + HILL_C * Math.sin(x * 0.043 - 2.1) * Math.sin(z * 0.037 + 0.4);
  const ddx = x - LAKE_CX;
  const ddz = z - LAKE_CZ;
  const d2 = ddx * ddx + ddz * ddz;
  const dip = LAKE_DIP_DEPTH * Math.exp(-d2 / (2 * LAKE_DIP_SIGMA * LAKE_DIP_SIGMA));
  let h = BASE_HEIGHT + hills - dip;
  // Inside the lake bounds the basin floor is held below the water level so
  // the still-water plane (a later ticket's look) always has its basin.
  if (x >= tokens.lake.minX && x <= tokens.lake.maxX && z >= tokens.lake.minZ && z <= tokens.lake.maxZ) {
    h = Math.min(h, tokens.lake.waterLevel - 0.4);
  }
  return h;
}

// Finite-difference slope — the same width the mesh and the tests use.
const SLOPE_SAMPLE = 2.0;

export function slopeAt(x, z) {
  const gx = (heightAt(x + SLOPE_SAMPLE, z) - heightAt(x - SLOPE_SAMPLE, z)) / (2 * SLOPE_SAMPLE);
  const gz = (heightAt(x, z + SLOPE_SAMPLE) - heightAt(x, z - SLOPE_SAMPLE)) / (2 * SLOPE_SAMPLE);
  return Math.hypot(gx, gz);
}

// Colour stops, in sRGB-ish [0, 1] space. The low end leans muted lowland
// green-brown; the high end leans pale rock.
const RAMP_LOW = [0.28, 0.34, 0.20];
const RAMP_HIGH = [0.78, 0.68, 0.54];
// Steep faces grey toward rock and read darker, so a hillside separates
// from its flat top by more than the altitude band does.
const ROCK = [0.66, 0.58, 0.50];
const SLOPE_FULL = 0.75; // slope at which the rock response is full

export function colorRamp(height, slope) {
  const band = clamp((height - 0.5) / 11.5, 0, 1.2);
  const base = RAMP_LOW.map((v, i) => v + (RAMP_HIGH[i] - v) * band);
  const steep = clamp(slope / SLOPE_FULL, 0, 1);
  return base.map((v, i) => clamp((v + (ROCK[i] - v) * steep) * (1 - 0.22 * steep), 0, 1));
}

// Relative shading for the terrain mesh: the altitude band brightens the
// low-to-high range and steep faces darken — a [0.4, 1.0] multiplier the
// scene seeds as the vertex colours (multiplied by the palette material
// tint, so the ground stays palette-coloured).
export function relativeShade(height, slope) {
  const band = clamp((height - 0.5) / 11.5, 0, 1.2);
  const steep = clamp(slope / SLOPE_FULL, 0, 1);
  const altitude = 0.45 + 0.55 * Math.min(1, band);
  return Math.max(0.4, Math.min(1, altitude * (1 - 0.22 * steep)));
}
