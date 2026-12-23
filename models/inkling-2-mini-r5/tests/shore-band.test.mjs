#!/usr/bin/env node
// ================================================================
// Tests — the shore band (ticket #281, design review round 1).
//
// The design review measured the waterline as coarse stairs: the flat
// water plane cuts the 2 m terrain grid, so the edge steps in blocks at
// the far shore and at both lake sides, and the stepped edge chops the
// mirrored ridge into blocks. The review's fix: blend a narrow shore
// band into the water using the SAME heightAt and waterLevel rule — the
// band states no new water-level number.
//
// This suite pins the pure builder in stillwater/src/lake.js:
//  1. shoreRadiusAt finds the level set heightAt == waterLevel in every
//     direction — a finite radius inside the terrain, no missing sector;
//  2. the radius agrees with isInLake across the boundary — the band and
//     the walker read the one rule;
//  3. the radius is continuous around the basin — no grid-scale jumps;
//  4. the band's waterline row sits ON the level set at half-degree
//     sampling — the mirror's shore edge is one smooth curve, and the
//     geometry is closed (indices reference real vertices);
//  5. every band row sits at or below the water line (look review round 6
//     finding 1: the climb rows stood proud of the bank as a smooth teal
//     ribbon with straight edges cut across the foreground; the direct-view
//     waterline is the water mask's feather over the terrain, and the band
//     now hides under the mirror carrying the shore edge);
//  6. the waterline carries the shore ramp colours (warm sand/dirt, not
//     grass green) — the band continues the terrain's own colour rule.
//
// Hermetic: pure modules only. No network, no browser, no three.js.
// Run: node tests/shore-band.test.mjs
// ================================================================
import { heightAt } from "../stillwater/src/height.js";
import { colourFor } from "../stillwater/src/colour.js";
import { isInLake, shoreRadiusAt, buildShoreBand, slopeAt } from "../stillwater/src/lake.js";
import { tokens } from "../stillwater/src/design/tokens.js";

const waterLevel = tokens.waterLevel;
let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

// --- 1. every direction finds a shore --------------------------------------
// The basin is a bowl about the origin: every ray meets the level set
// once, at a radius well inside the terrain (the water-plane extent test
// in water-region.test.mjs pins dry ground beyond 45 m).
const ANGLES = 720; // half a degree, the band's own sampling
let missing = 0;
let outOfRange = 0;
const radius = [];
for (let i = 0; i < ANGLES; i++) {
  const theta = (i / ANGLES) * 2 * Math.PI;
  const r = shoreRadiusAt(theta);
  radius.push(r);
  if (!Number.isFinite(r)) missing++;
  else if (r < 10 || r > 140) outOfRange++;
}
check("shoreRadiusAt finds a finite shoreline in every direction",
  missing === 0,
  `${missing} direction(s) without a crossing`);
check("every shoreline radius lies inside the water plane extent",
  outOfRange === 0,
  `${outOfRange} radius/radii outside (10, 140) m`);

// --- 2. the radius is the level set the predicate states -------------------
// Just inside the radius the ground is lake, just outside it is dry: the
// band rides the same heightAt < waterLevel rule as isInLake, with no
// second water-level number.
let sideErrors = 0;
for (let i = 0; i < ANGLES; i += 7) {
  const theta = (i / ANGLES) * 2 * Math.PI;
  const r = radius[i];
  const dirX = Math.cos(theta);
  const dirZ = Math.sin(theta);
  if (!isInLake(dirX * (r - 0.05), dirZ * (r - 0.05))) sideErrors++;
  if (isInLake(dirX * (r + 0.05), dirZ * (r + 0.05))) sideErrors++;
}
check("the radius separates lake from dry ground at isInLake's tolerance",
  sideErrors === 0,
  `${sideErrors} side error(s) across the boundary`);

// --- 3. the contour is continuous, not a grid stair -------------------------
// Half a degree of arc at the 60 m far shore is 0.52 m. A radius jump of
// half a terrain cell (1 m) or more between neighbouring samples is the
// 2 m grid stair the review rejected; a smooth contour moves far less.
let biggestJump = 0;
for (let i = 0; i < ANGLES; i++) {
  const d = Math.abs(radius[(i + 1) % ANGLES] - radius[i]);
  if (d > biggestJump) biggestJump = d;
}
check("the shoreline radius is continuous between half-degree neighbours",
  biggestJump < 1,
  `largest jump: ${biggestJump.toFixed(3)} m`);

// --- 4. the band's waterline row is the smooth level set ---------------------
const band = buildShoreBand();
const { positions, colors, indices, angleCount, rowCount } = band;
check("the band samples the waterline at half a degree or finer",
  angleCount >= 720 && rowCount >= 2,
  `angleCount=${angleCount} rowCount=${rowCount}`);
check("the band geometry is closed over real vertices",
  positions.length === angleCount * rowCount * 3
    && colors.length === angleCount * rowCount * 3
    && indices.length > 0
    && indices.every((v) => v >= 0 && v < angleCount * rowCount),
  `positions=${positions.length} colors=${colors.length} indices=${indices.length}`);

// The waterline row (row 1, the first row above the submerged apron) sits
// on the level set: every vertex's ground height equals waterLevel to the
// bisection tolerance. The mirror's shore edge is then one smooth curve.
let worstLevelSet = 0;
for (let i = 0; i < angleCount; i++) {
  const v = (1 * angleCount + i) * 3;
  const err = Math.abs(heightAt(positions[v], positions[v + 2]) - waterLevel);
  if (err > worstLevelSet) worstLevelSet = err;
}
check("the waterline row lies on heightAt == waterLevel at every sample",
  worstLevelSet < 0.005,
  `worst level-set error: ${worstLevelSet}`);

// --- 5. the band hides under the mirror in every direction -----------------
// Look review round 6 finding 1: the climb rows stood proud of the bank as a
// smooth teal ribbon whose edges cut straight across the foreground. The
// direct-view waterline is the water mask's feather over the terrain; the
// band now sits wholly below the water line and carries the shore edge for
// the mirror camera, which looks up from beneath the plane.
let above = 0;
for (let i = 0; i < angleCount; i++) {
  for (let row = 0; row < rowCount; row++) {
    const y = positions[(row * angleCount + i) * 3 + 1];
    if (y > waterLevel) above++;
  }
}
check("every band row sits at or below the water line in every direction",
  above === 0,
  `${above} vertex/vertices above the water line`);

let radialOrder = 0;
for (let i = 0; i < angleCount; i += 5) {
  let prev = -1;
  for (let row = 0; row < rowCount; row++) {
    const v = (row * angleCount + i) * 3;
    const r = Math.hypot(positions[v], positions[v + 2]);
    if (r <= prev) radialOrder++;
    prev = r;
  }
}
check("the band rows run from the lake interior up the bank",
  radialOrder === 0,
  `${radialOrder} ordering violation(s)`);

// --- 6. the waterline carries the shore ramp, not the grass ramp -------------
// The terrain ramp paints the water line with warm sand and shore dirt
// (SAND/SAND_WET/DIRT all lead red over green); grass leads green. The
// band reuses colourFor, so its waterline must read warm like the shore
// ring it continues.
let cold = 0;
for (let i = 0; i < angleCount; i++) {
  const c = (1 * angleCount + i) * 3;
  if (!(colors[c] > colors[c + 1])) cold++;
}
check("the waterline row is painted with the warm shore ramp",
  cold === 0,
  `${cold} waterline vertex/vertices leading green`);

// Spot-check one waterline vertex against the pure ramp itself: the band
// colour equals colourFor at the vertex's own ground height and slope
// metric — the band reuses the terrain's colour rule, not a copy of it.
{
  const i = 0;
  const v = (1 * angleCount + i) * 3;
  const x = positions[v];
  const z = positions[v + 2];
  const expect = colourFor(x, z, heightAt(x, z), slopeAt(x, z));
  const drift = Math.max(
    Math.abs(colors[v] - expect.r),
    Math.abs(colors[v + 1] - expect.g),
    Math.abs(colors[v + 2] - expect.b),
  );
  check("a waterline vertex equals colourFor at the water-line height",
    drift < 0.02,
    `drift: ${drift}`);
}

if (failed) console.error(`${failed} check(s) failed`);
else console.log("shore-band.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;