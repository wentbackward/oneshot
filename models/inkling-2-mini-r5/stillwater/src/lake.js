// stillwater/src/lake.js — the lake region rule and its shore band.
//
// The lake is { (x, z) : heightAt(x, z) < waterLevel }: the water plane
// fills the basin at the waterLevel token, and the visible shore is the
// level set heightAt(x, z) == waterLevel. The walker ticket reads this
// predicate; it never restates the number. Pure module: no three.js, no
// DOM, so hermetic tests can import it.
//
// The shore band (design review round 1, ticket 281): the flat water
// plane cuts the 2 m terrain grid, so a bare waterline steps in blocks.
// The band blends a narrow collar into the water on the SAME rule — the
// waterline row is the exact level set, sampled at half a degree, so the
// visible edge is one smooth curve. No new water-level number.

import { heightAt } from "./height.js";
import { colourFor } from "./colour.js";
import { tokens } from "./design/tokens.js";

const { waterLevel } = tokens;

export function isInLake(x, z) {
  return heightAt(x, z) < waterLevel;
}

// The lake plane: 300 x 300 m centred (0, 0) — the ticket's extent, sourced
// once here so the water plane and its waterline mask can never disagree.
export const LAKE_EXTENT_M = 300;

// The waterline mask (look review 281 round 2, findings c and d): the flat
// plane's own edge met the terrain on grid-scale straight lines and the
// mirror texture aliased along that junction, reading as a dark scalloped
// band at the far shore and a brown wedge with a hard straight edge at the
// left lake edge. The mask stores the signed height above the water line
// (metres, negative inside the lake) over a grid spanning the plane; the
// shader feathers the water out over featherM and fades its mirror
// content toward the shore tone over fadeM, so the visible waterline is
// one smooth irregular level set and the shore band of mirrored dirt
// dissolves into the water body instead of seaming against it.
export const SHORE_MASK = Object.freeze({
  size: 1024, // grid over the plane: one texel per 0.293 m, several under the feather
  // Look review 281 round 4 finding 3: at 0.8 m the water ended on a hard
  // wavy line against the bank. The ramp now spans a readable band, so the
  // near-water zone dissolves into the shore instead of meeting it. Round 5
  // finding 1: the dark seam was the shore TINT, not the feather — the
  // feather stays, and the mirror fade narrows to a thin shallow band that
  // picks up warm shore light (the waterShoreTint token) instead of the
  // ten-metre dark collar the old fade painted.
  featherM: 2.6, // metres across which the water's alpha ramps out
  fadeM: 4.5, // metres inside the level set over which the mirror fades
});

// Shore-band geometry (metres and counts; design values stay in the token
// file — these are construction tolerances, named here once). Look review
// round 6 finding 1 put the band wholly under the water: the climb rows stood
// proud of the bank as a smooth teal ribbon whose edges cut straight across
// the foreground; the direct-view waterline is the water mask's feather over
// the terrain, and the submerged band carries the shore edge for the mirror.
export const SHORE_BAND = Object.freeze({
  angleCount: 720, // samples around the basin: half a degree
  apronInset: 2.5, // m inside the water line the apron dips (hidden by the mirror)
  apronDrop: 0.35, // m below the water line the apron sits
  waterlineSink: 0.05, // m below the water line the waterline row sits
  scanStep: 2, // m radial scan step for the level set
  scanLimit: 150, // m outward limit: water-region.test pins dry ground beyond 45 m
  bisectIterations: 48, // halvings: the interval shrinks below 1e-4 m
  normalStep: 2, // m finite-difference step for the shading normals and slope
});

// The radius of the level set heightAt == waterLevel along theta, found by
// the shared isInLake rule: a radial scan for the first dry sample, then a
// bisection to 1e-4 m. Throws when a ray finds no shore — the bowl is a
// star-shaped basin, so this cannot happen on the shipped height field.
export function shoreRadiusAt(theta) {
  const dirX = Math.cos(theta);
  const dirZ = Math.sin(theta);
  const { scanStep, scanLimit, bisectIterations } = SHORE_BAND;
  let prevR = 0;
  for (let r = scanStep; r <= scanLimit; r += scanStep) {
    if (!isInLake(dirX * r, dirZ * r)) {
      let a = prevR;
      let b = r;
      for (let i = 0; i < bisectIterations && b - a > 1e-4; i++) {
        const m = (a + b) / 2;
        if (isInLake(dirX * m, dirZ * m)) a = m;
        else b = m;
      }
      return (a + b) / 2;
    }
    prevR = r;
  }
  throw new Error(`shoreRadiusAt: no shoreline along theta=${theta} within ${scanLimit} m`);
}

// The surface gradient by central differences at SHORE_BAND.normalStep: the
// slope metric and the band's shading normals read this one statement
// (code review 281 nit: the builder recomputed the same finite difference).
export function surfaceGradientAt(x, z) {
  const e = SHORE_BAND.normalStep;
  return [
    (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e),
    (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e),
  ];
}

// The slope metric from one gradient sample: 1 - normal.y of the unit
// normal over the height field. The single statement both slopeAt and the
// band builder read (fix-round nit: the builder reused slopeAt's finite
// difference instead of recomputing the normal).
export function slopeFromGradient(hx, hz) {
  return 1 - 1 / Math.hypot(hx, 1, hz);
}

// The slope metric colourFor reads: 1 - normal.y of the unit normal over
// the height field, by central differences at SHORE_BAND.normalStep.
// Exported so the band test can pin the ramp call, metric and all.
export function slopeAt(x, z) {
  const [hx, hz] = surfaceGradientAt(x, z);
  return slopeFromGradient(hx, hz);
}

// Builds the band as plain typed arrays (no three.js here; water.js wraps
// them in a BufferGeometry). Both rows sit under the water line: the apron
// inside the level set, the waterline row on it. Rows run inner to outer;
// the mirror camera, which looks up from below the plane, sees them as the
// shore edge; the direct view never shows the band.
// Colours and normals come from the same height field and ramp as the
// terrain, so the collar reads as a continuation of the shore ring.
export function buildShoreBand() {
  const { angleCount, apronInset, apronDrop, waterlineSink } = SHORE_BAND;
  const rowCount = 2;
  const positions = new Float32Array(angleCount * rowCount * 3);
  const colors = new Float32Array(angleCount * rowCount * 3);
  const normals = new Float32Array(angleCount * rowCount * 3);
  const indices = new Uint16Array(angleCount * (rowCount - 1) * 6);

  for (let i = 0; i < angleCount; i++) {
    const theta = (i / angleCount) * 2 * Math.PI;
    const dirX = Math.cos(theta);
    const dirZ = Math.sin(theta);
    const r = shoreRadiusAt(theta);
    for (let row = 0; row < rowCount; row++) {
      let radius;
      let y;
      if (row === 0) {
        radius = r - apronInset;
        y = waterLevel - apronDrop;
      } else {
        radius = r;
        y = waterLevel - waterlineSink;
      }
      const x = dirX * radius;
      const z = dirZ * radius;
      const v = (row * angleCount + i) * 3;
      positions[v] = x;
      positions[v + 1] = y;
      positions[v + 2] = z;
      const h = heightAt(x, z);
      const [hx, hz] = surfaceGradientAt(x, z);
      const slope = slopeFromGradient(hx, hz);
      const c = colourFor(x, z, h, slope);
      colors[v] = c.r;
      colors[v + 1] = c.g;
      colors[v + 2] = c.b;
      const len = Math.hypot(hx, 1, hz);
      normals[v] = -hx / len;
      normals[v + 1] = 1 / len;
      normals[v + 2] = -hz / len;
    }
  }

  // Closed ring: the seam column wraps by modulo, so the normals stay
  // continuous across theta = 0. Winding faces up (+y).
  let k = 0;
  for (let row = 0; row < rowCount - 1; row++) {
    for (let i = 0; i < angleCount; i++) {
      const j = (i + 1) % angleCount;
      const a = row * angleCount + i;
      const b = row * angleCount + j;
      const c = (row + 1) * angleCount + j;
      const d = (row + 1) * angleCount + i;
      indices[k++] = a; indices[k++] = b; indices[k++] = c;
      indices[k++] = a; indices[k++] = c; indices[k++] = d;
    }
  }

  return Object.freeze({ positions, colors, normals, indices, angleCount, rowCount });
}

// The waterline mask field: signed horizontal distance to the level set
// (metres, negative inside the lake) on the SHORE_MASK grid over the whole
// plane, row-major from z = -extent/2. The heights are sampled once; the
// gradient comes from the grid's own neighbours, so the distance divides
// the height deficit by the local slope and stays a horizontal measure — a
// vertical measure would fade the whole bowl, whose floor sits four metres
// under the water line. Pure data — water.js wraps it in a texture.
// 1024 x 1024 heightAt samples run in about 0.3 s at boot (measured).
export function buildShoreMask() {
  const { size } = SHORE_MASK;
  const cell = LAKE_EXTENT_M / size;
  const heights = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    const z = -LAKE_EXTENT_M / 2 + (j + 0.5) * cell;
    for (let i = 0; i < size; i++) {
      const x = -LAKE_EXTENT_M / 2 + (i + 0.5) * cell;
      heights[j * size + i] = heightAt(x, z) - waterLevel;
    }
  }
  const data = new Float32Array(size * size);
  const at = (i, j) => heights[Math.min(size - 1, Math.max(0, j)) * size
    + Math.min(size - 1, Math.max(0, i))];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const gx = (at(i + 1, j) - at(i - 1, j)) / (2 * cell);
      const gz = (at(i, j + 1) - at(i, j - 1)) / (2 * cell);
      const slope = Math.max(Math.hypot(gx, gz), 0.08);
      data[j * size + i] = Math.max(-60, Math.min(60, heights[j * size + i] / slope));
    }
  }
  return data;
}
