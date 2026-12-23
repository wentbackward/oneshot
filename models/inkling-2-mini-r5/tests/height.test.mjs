#!/usr/bin/env node
// ================================================================
// Tests — the valley height field (ticket #280, PRD "Terrain" row).
//
// Covers, per the ticket's acceptance criteria:
//  1. the basin floor sits below the waterLevel token;
//  2. the four terrainBounds edge midpoints stand above the water;
//  3. the pinned first-frame shore point (0, -36) is dry and walkable
//     (the point the grass ticket's placement rule relies on);
//  4. the basin rim is irregular: the radius where the bowl climbs out of
//     the water zone varies across angles (look review round 5: a perfect
//     ellipse reads as a crater);
//  5. no NaN over a 0.5 m sweep of the walkable bounds.
//
// Hermetic: pure modules only. No network, no browser, no clock.
// Run: node tests/height.test.mjs
// ================================================================
import { heightAt, terrainBounds } from "../stillwater/src/height.js";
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

check("basin floor sits at least 1 m below the water level",
  heightAt(0, 0) < waterLevel - 1,
  `heightAt(0,0)=${heightAt(0, 0)} waterLevel=${waterLevel}`);

const midpoints = [
  [terrainBounds.maxX, 0],
  [terrainBounds.minX, 0],
  [0, terrainBounds.maxZ],
  [0, terrainBounds.minZ],
];
for (const [x, z] of midpoints) {
  const h = heightAt(x, z);
  check(`edge midpoint (${x}, ${z}) stands above the water`, h > waterLevel + 1, `h=${h}`);
}

const step = 0.5;
const sx = 0;
const sz = -36;
const shore = heightAt(sx, sz);
check("pinned shore point (0, -36) is dry", shore >= waterLevel + 0.5, `h=${shore}`);
const slope = Math.max(
  Math.abs(heightAt(sx + step, sz) - shore),
  Math.abs(heightAt(sx - step, sz) - shore),
  Math.abs(heightAt(sx, sz + step) - shore),
  Math.abs(heightAt(sx, sz - step) - shore),
) / step;
check("pinned shore point slope is walkable", slope <= 0.6, `slope=${slope}`);

// 4. Round 5: the basin read as a perfect geometric ellipse ringed by a band —
//    a crater, not a bowl. The rim radius (where the ground climbs to -1 m on
//    the way out of the basin) must vary across SIXTEEN angles by at least 6 m:
//    a noise-warped rim, not a ruled contour. (Eight rays alias the warp
//    lobes; sixteen see them.) Look review round 6: the round-5 warp still
//    read as a punched circle on screen, so the warp gained a second octave
//    and the hill amplitude itself rides a lobe noise.
const rimRadii = [];
for (let a = 0; a < 16; a++) {
  const ang = (a / 16) * Math.PI * 2;
  let crossing = 60;
  for (let r = 5; r <= 70; r += 0.5) {
    if (heightAt(Math.cos(ang) * r, Math.sin(ang) * r) >= -1) {
      crossing = r;
      break;
    }
  }
  rimRadii.push(crossing);
}
const rimSpread = Math.max(...rimRadii) - Math.min(...rimRadii);
check("the basin rim is irregular — crossing radius varies across angles (>= 6 m)",
  rimSpread >= 6, `radii=${rimRadii.map((r) => r.toFixed(1)).join(",")} spread=${rimSpread.toFixed(2)}`);

// 5. Look review round 6: the hollow merged into the slopes with a WIDE bank,
//    not a hard crater wall: across the steepest sixteen-degree bank segment
//    the mean grade stays under 0.35 (the punched crater of round 5 ran
//    steeper).
let bankGrade = 0;
for (let a = 0; a < 16; a++) {
  const ang = (a / 16) * Math.PI * 2;
  const c = rimRadii[a];
  const g = Math.abs(
    heightAt(Math.cos(ang) * (c + 10), Math.sin(ang) * (c + 10))
    - heightAt(Math.cos(ang) * (c - 10), Math.sin(ang) * (c - 10)),
  ) / 20;
  bankGrade = Math.max(bankGrade, g);
}
check("the bank is a wide soft slope, not a hard crater wall (grade <= 0.35)",
  bankGrade <= 0.35, `worst bank grade=${bankGrade.toFixed(3)}`);

// 6. Look review round 6: the bowl floor must keep visible relief — a flat
//    disc reads as a punched floor even before colour. The height spread
//    inside r < 12 m reaches a standard deviation of at least 0.35 m.
const floorHeights = [];
for (let x = -12; x <= 12; x += 1) {
  for (let z = -12; z <= 12; z += 1) floorHeights.push(heightAt(x, z));
}
const floorMean = floorHeights.reduce((a, b) => a + b, 0) / floorHeights.length;
const floorSd = Math.sqrt(
  floorHeights.reduce((a, b) => a + (b - floorMean) ** 2, 0) / floorHeights.length,
);
check("the bowl floor keeps relief (height sd >= 0.35 m inside r 12)",
  floorSd >= 0.35, `sd=${floorSd.toFixed(3)}`);

// 7. Look review round 11 (#280): the mid-ground read as ONE flat smear band
//    behind the basin lip — only the far ridges carried depth layers. A
//    mid-distance ridge band now raises crests whose silhouettes cross the lip
//    line, so near (shore and bowl), middle (the band) and far (the hazy
//    ridge) each read. The pins look at the centre corridor the desktop AND
//    the phone frames share (|x| <= 30 over the band distance):
//    a. even a saddle between crests stands above the lip line;
//    b. the median crest stands clear of it;
//    c. crests and saddles differ by a readable amount — shapes, not a ramp.
//    The window starts at z 70: the band envelope rises from d 64, outside
//    the bank, so z 60-65 still belongs to the hollow's far bank.
const camY = heightAt(0, -36) + tokens.eyeHeight;
const elevAt = (x, z) =>
  (Math.atan2(heightAt(x, z) - camY, Math.hypot(x, z + 36)) * 180) / Math.PI;
const colElev = (z, half) => {
  let m = -99;
  for (let x = -half; x <= half; x += 2) m = Math.max(m, elevAt(x, z));
  return m;
};
let lip = -99;
for (let z = 20; z <= 60; z += 5) lip = Math.max(lip, colElev(z, 30));
const midElev = [];
for (let z = 70; z <= 130; z += 5) midElev.push(colElev(z, 30));
midElev.sort((a, b) => a - b);
const median = midElev[Math.floor(midElev.length / 2)];
check("the mid ridge band lifts its saddles above the basin lip line (min >= lip + 1.0 deg)",
  midElev[0] >= lip + 1.0,
  `min=${midElev[0].toFixed(2)} lip=${lip.toFixed(2)}`);
check("the mid ridge band crests clear of the lip line (median >= lip + 2.5 deg)",
  median >= lip + 2.5,
  `median=${median.toFixed(2)} lip=${lip.toFixed(2)}`);
check("the mid band carries crests and saddles, not a ramp (spread >= 1.5 deg)",
  midElev[midElev.length - 1] - midElev[0] >= 1.5,
  `spread=${(midElev[midElev.length - 1] - midElev[0]).toFixed(2)}`);

// 8. The band stands OUTSIDE the bowl: the pinned shore point, the bowl
//    floor and the bank keep their look-round-6 values, and the ridge saddle
//    the dusk sun disc rests on (tests/dusk-light.test.mjs) stays where the
//    token elevations expect: a band crest along the sun ray would raise the
//    saddle and wall the bowl in shadow.
const azRad = (tokens.times.dusk.sunAzimuth * Math.PI) / 180;
let saddle = -99;
for (let t = 5; t < 400; t += 1) {
  const x = Math.sin(azRad) * t;
  const z = -36 + Math.cos(azRad) * t;
  const el = (Math.atan2(heightAt(x, z) - camY, t) * 180) / Math.PI;
  if (el > saddle) saddle = el;
}
check("the mid band leaves the sun-ray saddle under the disc budget (<= 6.2 deg)",
  saddle <= 6.2, `saddle=${saddle.toFixed(2)} (disc ${tokens.times.dusk.sunDiscElevation})`);

// 9. Look review round 13 (ticket 280 bundle): the basin read as a flat plain
//    meeting the hills — a shallow pan, not an enclosed dish. The shore-to-
//    floor drop showed no shading cue and the middle ground never separated.
//    Two geometry pins fix the read from the pinned shore camera:
//    a. the bowl is a DISH: the core stands clearly below the inner bank
//       ring (a pan sat 1.61 m below its ring — a shade and a slope cannot
//       rescue a flat bottom);
//    b. the near shore SLOPES VISIBLY DOWN into the bowl: the corridor grade
//       from the camera front to the bowl mouth carries the drop, so the
//       frame shows shore sinking into floor before the floor flattens.
const ringHeights = [];
for (let a = 0; a < 16; a++) {
  const ang = (a / 16) * Math.PI * 2;
  ringHeights.push(heightAt(Math.cos(ang) * 20, Math.sin(ang) * 20));
}
const ringMean = ringHeights.reduce((a, b) => a + b, 0) / ringHeights.length;
const coreDrop = ringMean - heightAt(0, 0);
check("the bowl is a dish — the core stands >= 2.5 m below the inner bank ring",
  coreDrop >= 2.5, `ring=${ringMean.toFixed(2)} core=${heightAt(0, 0).toFixed(2)} drop=${coreDrop.toFixed(2)}`);

const corridorGrade = (heightAt(0, -34) - heightAt(0, -16)) / 18;
check("the near shore slopes visibly into the bowl (corridor grade >= 0.25)",
  corridorGrade >= 0.25, `grade=${corridorGrade.toFixed(3)}`);

let nonFinite = 0;
for (let x = terrainBounds.minX; x <= terrainBounds.maxX; x += step) {
  for (let z = terrainBounds.minZ; z <= terrainBounds.maxZ; z += step) {
    if (!Number.isFinite(heightAt(x, z))) nonFinite++;
  }
}
check("no NaN over a 0.5 m sweep of the bounds", nonFinite === 0, `${nonFinite} non-finite samples`);

if (failed) console.error(`${failed} check(s) failed`);
else console.log("height.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;