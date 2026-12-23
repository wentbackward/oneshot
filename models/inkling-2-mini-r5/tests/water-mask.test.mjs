#!/usr/bin/env node
// ================================================================
// Tests — the waterline mask (ticket #281, look review round 2 findings c/d).
//
// The look review found two waterline artefacts on the captured frame: a
// dark scalloped band along the far shore and a brown wedge with a hard
// straight edge at the left lake edge. Both sit where the water plane's
// own edge meets the terrain: the flat 300 m plane ends on grid-scale
// lines, and the mirror texture's shore silhouette aliases there. The
// review's fix: mask the water plane to one smooth level set — the water
// exists only where heightAt < waterLevel, feathered across a named
// width so the visible edge is one smooth irregular curve.
//
// This suite pins the PURE builder in stillwater/src/lake.js (no three.js,
// no DOM — hermetic):
//  1. the signed mask (metres above the water line, negative inside the
//     lake) agrees with the shared isInLake rule wherever it is not
//     inside the feather band;
//  2. the basin centre is wet and dry ground beyond the shore ring is
//     dry — the mask follows the bowl;
//  3. the feather band spans several texels — a ramp thinner than a
//     texel aliases back into the hard edge the mask removes;
//  4. every value is finite and inside a sane metre range;
//  5. the lake plane extent stays the ticket's 300 m;
//  6. the shore feather is a readable band (look review 281 round 4
//     finding 3: the dark near-water zone met the green bank in a hard
//     wavy line; the water-side alpha ramp must read as a soft shore);
//  7. the shore transition picks up warm shore light instead of the dark
//     navy collar (look review 281 round 5 finding 1: the wide near-black
//     band between water and shore must not return — warm tint, light
//     value, readable mirror weight, thin fade band);
//  8. the mirror fade toward the shore tone stays a thin band (the
//     round-4 collar was wide as well as dark).
//
// Run: node tests/water-mask.test.mjs
// ================================================================
import { heightAt } from "../stillwater/src/height.js";
import { isInLake, buildShoreMask, SHORE_MASK, LAKE_EXTENT_M } from "../stillwater/src/lake.js";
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

const mask = buildShoreMask();
const { size } = SHORE_MASK;
const extentM = LAKE_EXTENT_M; // the mask grid spans the plane's own extent
const cellM = extentM / size;

// --- 1. the mask sign agrees with the shared lake rule --------------------
// Sampled off the texel centres; points inside the feather band (|d| small)
// are skipped because the mask stores the underlying height, not the
// feathered coverage.
let mismatches = 0;
let compared = 0;
const STRIDE = 7; // ~146 samples per axis over 1024: a fraction of a second
for (let j = 0; j < size; j += STRIDE) {
  for (let i = 0; i < size; i += STRIDE) {
    const x = -extentM / 2 + (i + 0.5) * cellM;
    const z = -extentM / 2 + (j + 0.5) * cellM;
    const d = mask[j * size + i];
    if (Math.abs(d) < 0.25) continue; // feather / bilinear band
    compared++;
    const wet = heightAt(x, z) < waterLevel;
    const maskWet = d < 0;
    if (wet !== maskWet) mismatches++;
  }
}
check("the mask sign follows isInLake wherever it is not in the feather band",
  mismatches === 0 && compared > 5000,
  `${mismatches} mismatch(es) over ${compared} samples`);

// --- 2. the bowl is wet, the ground beyond the shore ring is dry ----------
const centreD = mask[Math.floor(size / 2) * size + Math.floor(size / 2)];
check("the basin centre sits under the mask as wet", centreD < -1, `d=${centreD}`);
let dryBeyond = 0;
let dryTotal = 0;
for (let j = 0; j < size; j += STRIDE) {
  for (let i = 0; i < size; i += STRIDE) {
    const x = -extentM / 2 + (i + 0.5) * cellM;
    const z = -extentM / 2 + (j + 0.5) * cellM;
    const r = Math.hypot(x, z);
    if (r < 60) continue; // inside the shore ring: wet or shore, not pinned here
    dryTotal++;
    if (mask[j * size + i] > 0.25) dryBeyond++;
  }
}
check("ground beyond 60 m from the basin centre reads dry on the mask",
  dryTotal > 0 && dryBeyond === dryTotal, `${dryBeyond}/${dryTotal} dry`);

// --- 3. the feather band spans several texels -----------------------------
check("the feather band is several mask texels wide",
  SHORE_MASK.featherM / cellM >= 2,
  `feather ${SHORE_MASK.featherM} m over ${cellM.toFixed(3)} m texels`);

// --- 4. finite and sane ---------------------------------------------------
let bad = 0;
let min = Infinity;
let max = -Infinity;
for (let k = 0; k < mask.length; k++) {
  const v = mask[k];
  if (!Number.isFinite(v) || v < -60 || v > 60) bad++;
  if (v < min) min = v;
  if (v > max) max = v;
}
check("every mask value is finite inside the +-60 m clamp", bad === 0, `min ${min}, max ${max}`);

// --- 5. the plane extent stays the ticket's 300 m -------------------------
check("the lake plane extent is the ticket's 300 m",
  LAKE_EXTENT_M === 300 && extentM === 300, `plane ${LAKE_EXTENT_M}, mask ${extentM}`);

// --- 6. the shore feather reads as a soft shore -----------------------------
// Look review 281 round 4 finding 3: at the old 0.8 m feather the water
// ended on a hard wavy line against the bank. The ramp now spans a band
// wide enough to read as a soft shoreline at the capture's distances.
check("the shore feather is a readable band, not a hard line",
  SHORE_MASK.featherM >= 2.5, `feather ${SHORE_MASK.featherM} m`);

// --- 7. the shore transition is warm and light, not a dark navy collar ------
// Look review 281 round 5 finding 1 (REGRESSION): the round-4 feather
// exposed the old shore fade — a near-black navy tint at 0.85 weight over
// ten metres — as a wide dark collar separating the orange water from the
// green shore at every edge. The replacement transition must PICK UP WARM
// SHORE LIGHT instead: the tint runs warm (red leads blue), stays light
// enough that the near water keeps its reflected glow, and the fade weight
// stays low enough that the mirrored shapes remain readable.
const tintHex = tokens.times.dusk.waterShoreTint;
const tintRgb = [1, 3, 5].map((i) => parseInt(tintHex.slice(i, i + 2), 16));
const toLinear = (c) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const tintLum = 0.2126 * toLinear(tintRgb[0])
  + 0.7152 * toLinear(tintRgb[1])
  + 0.0722 * toLinear(tintRgb[2]);
check("the shore transition tint is warm, not a cool navy",
  tintRgb[0] > tintRgb[1] && tintRgb[1] > tintRgb[2],
  `#${tintHex} r${tintRgb[0]} g${tintRgb[1]} b${tintRgb[2]}`);
check("the shore transition tint is light, not a near-black collar",
  tintLum >= 0.1, `luminance ${tintLum.toFixed(3)} of #${tintHex}`);
check("the shore fade weight keeps the mirror readable",
  tokens.times.dusk.waterShoreFade <= 0.6,
  `weight ${tokens.times.dusk.waterShoreFade}`);

// --- 8. the mirror fade stays a thin band ------------------------------------
// The round-4 collar was wide as well as dark: the fade ran ten metres
// inside the level set. Round 5 asks for a thin shallow transition, so the
// fade stays well under the old width.
check("the shore fade band stays thin",
  SHORE_MASK.fadeM <= 6, `fade ${SHORE_MASK.fadeM} m`);

if (failed) console.error(`${failed} check(s) failed`);
else console.log("water-mask.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;