// stillwater/src/height.js — the one height field of the valley (STILLWATER PRD, "Terrain").
//
// A pure ES module: no three.js, no DOM. The terrain mesh, the colour ramp,
// the water edge of a later ticket and the walker all read heightAt, so they
// can never disagree about the ground.
//
// Height = fBm rolling hills (seeded gradient noise, amplitude growing away
// from the basin, .pi/skills/threejs-oneshot/SKILL.md §7) + small ripple +
// the basin disc: centred (0, 0), radius carved -6.5 * (1 - smooth(8, 40, d)).
// Look review round 6: the round-5 warp (one slow octave, +-25%) still left a
// near-perfect circle on screen — a punched crater. The rim now carries TWO
// noise octaves at the hills' own scales (a 33 m lobe and a 13 m ripple),
// the bank carved smooth(8, 40, d) — wider than the ticket's smooth(15, 37.5) — so the hollow merges into the slopes,
// and the floor keeps a masked roll so relief reads before the water lands.
// Look review round 13: the bowl still read as a FLAT PLAIN meeting the hills
// — a shallow pan, not an enclosed dish. Two shapes fix the read from the
// pinned shore camera, both tapering to zero outside their windows so the
// rim, the bank grade and the mid band do not move: a CORE term deepens the
// inner bowl (the floor drops clear of the sand ring and sits visibly below
// the bank ring), and a SHORE term steepens the camera-side drop so the near
// shore slopes visibly DOWN into the bowl before the floor flattens.

import { smooth } from './smooth.js';

// Seed chosen by sweep: the basin floor, the pinned shore point (0, -36) and
// the four terrainBounds edge midpoints all clear waterLevel with margin.
const SEED = 637;

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ImprovedNoise-style gradient noise over a seeded permutation table.
const PERM = (() => {
  const rand = mulberry32(SEED);
  const p = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  const doubled = new Uint8Array(512);
  for (let i = 0; i < 512; i++) doubled[i] = p[i & 255];
  return doubled;
})();

function grad(hash, x, y) {
  switch (hash & 7) {
    case 0: return x + y;
    case 1: return -x + y;
    case 2: return x - y;
    case 3: return -x - y;
    case 4: return x;
    case 5: return -x;
    case 6: return y;
    default: return -y;
  }
}

function perlin2(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const X = xi & 255;
  const Y = yi & 255;
  const aa = PERM[PERM[X] + Y];
  const ab = PERM[PERM[X] + Y + 1];
  const ba = PERM[PERM[X + 1] + Y];
  const bb = PERM[PERM[X + 1] + Y + 1];
  const mix = (a, b, t) => a + (b - a) * t;
  return mix(
    mix(grad(aa, xf, yf), grad(ba, xf - 1, yf), u),
    mix(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u),
    v,
  );
}

// fBm: octaves of noise added together, each at double the frequency and
// half the strength (SKILL.md §6). Returns about -1..1.
function fbm(x, z, octaves, freq, offset) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let f = freq;
  for (let i = 0; i < octaves; i++) {
    sum += amp * perlin2(x * f + offset + i * 17.1, z * f - offset - i * 9.3);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

// Position band in (x, z), 0..1: the grass-ticket placement and the colour
// ramp both read this, so the greens vary the same way in both places.
export function bandNoise(x, z) {
  return perlin2(x * 0.05 + 3.3, z * 0.05 - 1.7) * 0.5 + 0.5;
}

// Metre-scale patch band, 0..1: the colour ramp mixes faint dry and dirt
// blotches from this, so the ground keeps patches at dusk (look review).
export function patchNoise(x, z) {
  return perlin2(x * 0.22 + 9.1, z * 0.22 - 4.3) * 0.5 + 0.5;
}

// The warped radial distance of the bowl: the same two-octave warp that
// bends the carve, so anything keyed to the bowl edge (the colour ramp's
// hollow shade) follows the meandering rim instead of ruling a circle.
// Look review round 13, ticket 280.
export function warpDistance(x, z) {
  const warp = 1
    + 0.3 * perlin2(x * 0.03 + 5.7, z * 0.03 - 3.1)
    + 0.1 * perlin2(x * 0.075 - 2.2, z * 0.075 + 8.4);
  return Math.hypot(x, z) * warp;
}

export function heightAt(x, z) {
  // Two octaves of rim warp: the slow lobe bends the bowl, the finer octave
  // breaks the bend into an irregular lake-bay edge (look review round 6).
  const d = warpDistance(x, z);
  // The hill amplitude itself rides a slow noise (look review round 6: "break
  // the circle with the layered noise that shapes the hills"): the rim radius
  // follows the same lobes as the hills, so the bowl edge meanders like the
  // slopes around it instead of ruling a circle.
  const lobe = 1 + 0.45 * perlin2(x * 0.045 + 7.9, z * 0.045 - 2.6);
  const hills = (fbm(x, z, 5, 0.008, 1.3) * 0.5 + 0.5) * (3 + 38 * smooth(45, 220, d)) * lobe;
  // Round 6: the ripple softened to a whisper — at the old 0.6 m its crest
  // facets caught the raking key as dashed bright seams along the far ridge;
  // at 0.12 m the key rakes the landforms, not the ripple noise.
  const ripple = fbm(x, z, 3, 0.06, 7.7) * 0.05;
  // The bowl floor keeps a shaped relief: the carve depth rides a slow noise
  // (wavelength ~16 m, eight terrain cells), so the floor reads as undulating
  // meadow ground instead of a flat disc, and the shore stays dry.
  const depthMod = 1 + 0.28 * perlin2(x * 0.06 + 1.1, z * 0.06 - 4.4);
  // Round 13: the core deepens the inner bowl only (falloff CORE_R m), so the
  // dish has a floor below the bank ring without touching the bank grade pin.
  const core = 1 + CORE_BUMP * (1 - smooth(0, CORE_R, d));
  // Round 13: the shore dip steepens the camera-side drop into the bowl. The
  // radial window ends at SHORE_DIP_R + SHORE_DIP_FADE m, where the shore
  // point (0, -36) and its dryness pin stand; the z window opens behind the
  // camera front so the dip never reaches the pinned shore itself.
  const shoreW = (1 - smooth(SHORE_DIP_R, SHORE_DIP_R + SHORE_DIP_FADE, d))
    * smooth(-4, -14, z);
  const basin = -6.5 * (1 - smooth(8, 40, d)) * depthMod * core - SHORE_DIP * shoreW;
  return hills + ripple + basin + midRidgeBand(x, z, d);
}

// --- mid-distance ridge band (look review round 11, ticket 280) -------------
// The middle ground between the basin lip (~45 m out) and the rising far
// hills (~150 m) was a smooth ramp: one flat smear band with no overlapping
// forms, so near, middle and far did not separate. The band raises a noise
// ridge at mid distance whose silhouettes cross the lip line from the pinned
// camera — three layers read, as the overlapping silhouettes of
// design/references/stillwater/target-dusk.jpg show. The envelope starts
// beyond the bank, so the rim, shore and floor pins do not move; the outer
// fade hands the band to the hills' own growth so no seam shows where it
// ends. The crest line wanders on a slow noise and the crest height rides a
// ridged (sharp-crested) noise, so the silhouette alternates crests and
// saddles instead of ruling a ring wall across the basin.
const BAND_INNER = 64; // m from the basin centre: outside the bank's toe
const BAND_RAMP = 20; // m, the inner ramp width
const BAND_OUTER = 134; // m, where the band hands over to the far hills
const BAND_FADE = 22; // m, the outer fade width
const BAND_CREST = 9; // m, the nominal crest above the surrounding ground

// Round-13 bowl shaping (look review round 13, ticket 280): the dish read.
const CORE_BUMP = 0.35; // fraction of extra carve at the bowl centre
const CORE_R = 12; // m, the core's falloff radius — inside the bank's steepest segment
const SHORE_DIP = 1.2; // m, extra drop on the camera-side shore
const SHORE_DIP_R = 20; // m, inner radius where the shore dip switches on
const SHORE_DIP_FADE = 14; // m, outer fade of the shore dip (ends at the shore point)

function midRidgeBand(x, z, d) {
  const env = smooth(BAND_INNER, BAND_INNER + BAND_RAMP, d)
    * (1 - smooth(BAND_OUTER - BAND_FADE, BAND_OUTER, d));
  if (env <= 0) return 0;
  const wander = perlin2(x * 0.011 + 17.3, z * 0.011 - 9.6);
  const ridge = 1 - Math.abs(perlin2(x * 0.024 - 6.4, z * 0.024 + 3.9));
  const shape = Math.max(0, Math.min(1, ridge * 1.25 - 0.3 + 0.25 * wander)) ** 1.4;
  return BAND_CREST * env * shape;
}

// The walkable extent, inside the fog-hidden edge of the 600 m terrain.
export const terrainBounds = Object.freeze({ minX: -100, maxX: 100, minZ: -100, maxZ: 100 });