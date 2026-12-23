#!/usr/bin/env node
// ================================================================
// Tests — the terrain detail maps (ticket #280).
//
// Two reviews shaped these pins, and three more turned them into a pendulum.
// The look review (round 1) found smeared streaks and a flat ground: the noise
// must be isotropic, the normal map must vary on both axes, the tile must wrap
// seamlessly and repeat often. The design review (round 2) then found the
// widened window reads as busy high-contrast speckle and narrowed it to a calm
// band. Look review round 4 found the calm fix overshot: the near ground reads
// as blur, not grain. Look review round 5 then found the round-4 grain reads as
// uniform salt-and-pepper speckle, and the strong normal relief at the 6 degree
// dusk sun smears into horizontal streaks in the near band. The architectural
// fix: the maps carry only a whisper of relief and albedo; the visible ground
// variation lives in the broad position-based colour bands (colour.js).
// These tests pin the pure detail module (no three.js, no browser):
//  1. the grey window sits in the calm whisper band — texture, not speckle;
//  2. the normal scale stays a whisper — relief shapes without smearing;
//  3. the noise is isotropic — no horizontal bias that would streak;
//  4. the normal map varies on BOTH axes — no axis-aligned normal streak;
//  5. the tile wraps seamlessly — sampling stays correct at tile edges;
//  6. the grain cell stays at arm's length: visible up close, smooth far.
//
// Hermetic: pure module only. No network, no browser, no clock.
// Run: node tests/detail.test.mjs
// ================================================================
import { DETAIL_SPEC, greyData, mapFragmentGlsl, normalData, normalFragmentGlsl, tileableNoise } from "../stillwater/src/detail.js";

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

const { size, period, octaves, seed, greyLo, greyHi, normalStrength, repeat } = DETAIL_SPEC;
const h = tileableNoise(size, period, octaves, seed);
const grey = greyData(DETAIL_SPEC);
const nrm = normalData(h, size, normalStrength);

// 1. Grain band: round 5 found the 0.24-wide window reads as uniform
//    salt-and-pepper speckle. The window closes to a whisper (0.08-0.18):
//    the albedo map carries a faint texture only; the broad colour bands in
//    colour.js carry the visible variation. Round 6 mixes a cool grass and a
//    warm earth tint into the bytes, so the band is measured on LUMINANCE:
//    the tints shift hue, not contrast.
let lumMin = 255;
let lumMax = 0;
for (let i = 0; i < size * size; i++) {
  const lum = 0.299 * grey[i * 4] + 0.587 * grey[i * 4 + 1] + 0.114 * grey[i * 4 + 2];
  if (lum < lumMin) lumMin = lum;
  if (lum > lumMax) lumMax = lum;
}
const span = (lumMax - lumMin) / 255;
const window = +(greyHi - greyLo).toFixed(3); // float-safe: 1.07 - 0.89 is 0.18000000000000005 in binary float
check("grey detail window sits in the calm whisper band (0.08-0.18 wide)",
  window >= 0.08 && window <= 0.18, `lo=${greyLo} hi=${greyHi} width=${window}`);
check("grey detail bytes span the calm whisper band", span >= 0.08 && span <= 0.18,
  `span=${span.toFixed(3)}`);

// 2. Whisper relief: round 5 found the round-4 normal scale (0.38) smears at
//    the grazing dusk sun into horizontal streaks in the near band. The scale
//    drops to a whisper: relief shapes the grain without shading streaks.
//    Round 14 (look review, the shore-grain finding) steps it to 0.24 so the
//    fine grain survives the shore's grazing key — still half of round 4's
//    smeared 0.38.
check("detail normal scale stays a whisper (<= 0.26)", DETAIL_SPEC.normalScale <= 0.26,
  `normalScale=${DETAIL_SPEC.normalScale}`);

// 3. Streak guard: the mean neighbour step along x and along y must be
//    close, or the noise favours one axis and smears in horizontal streaks.
let dxSum = 0;
let dySum = 0;
let pairs = 0;
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size - 1; x++) {
    dxSum += Math.abs(grey[(y * size + x) * 4] - grey[(y * size + x + 1) * 4]);
    pairs++;
  }
}
for (let y = 0; y < size - 1; y++) {
  for (let x = 0; x < size; x++) {
    dySum += Math.abs(grey[(y * size + x) * 4] - grey[((y + 1) * size + x) * 4]);
    pairs++;
  }
}
const dx = dxSum / pairs;
const dy = dySum / pairs;
const ratio = Math.max(dx, dy) / Math.max(Math.min(dx, dy), 1e-9);
check("detail noise is isotropic — no horizontal streak bias", ratio <= 1.25,
  `dx=${dx.toFixed(3)} dy=${dy.toFixed(3)} ratio=${ratio.toFixed(3)}`);

// 4. The normal map must vary along BOTH axes inside its rows and columns:
//    a flat row or column of normals is a streak line across the terrain.
//    (Row MEANS telescope to ~0 on a wrapped tile, so the spread of row
//    means proves nothing at a soft normal strength; the within-row and
//    within-column deviations are the streak signal.)
const madBoth = (data, ch) => {
  let rowMad = 0;
  let colMad = 0;
  for (let y = 0; y < size; y++) {
    let rowSum = 0;
    for (let x = 0; x < size; x++) rowSum += data[(y * size + x) * 4 + ch];
    const rowMean = rowSum / size;
    for (let x = 0; x < size; x++) rowMad += Math.abs(data[(y * size + x) * 4 + ch] - rowMean);
  }
  for (let x = 0; x < size; x++) {
    let colSum = 0;
    for (let y = 0; y < size; y++) colSum += data[(y * size + x) * 4 + ch];
    const colMean = colSum / size;
    for (let y = 0; y < size; y++) colMad += Math.abs(data[(y * size + x) * 4 + ch] - colMean);
  }
  const n = size * size;
  return { row: rowMad / n, col: colMad / n };
};
const rm = madBoth(nrm, 0);
const gm = madBoth(nrm, 1);
check("normal map varies along both axes — no axis-aligned streak",
  rm.row > 1 && rm.col > 1 && gm.row > 1 && gm.col > 1,
  `red=${JSON.stringify(rm)} green=${JSON.stringify(gm)}`);

// 5. Seamless wrap: the jump across the tile edge is no larger than the
//    jump between inner neighbours, or a grid line shows in the terrain.
let seamH = 0;
let innerH = 0;
for (let y = 0; y < size; y++) {
  seamH += Math.abs(grey[(y * size + 0) * 4] - grey[(y * size + size - 1) * 4]);
  innerH += Math.abs(grey[(y * size + 0) * 4] - grey[(y * size + 1) * 4]);
}
check("detail tile wraps seamlessly at the edges", seamH <= innerH * 1.5 + 1,
  `seam=${seamH.toFixed(1)} inner=${innerH.toFixed(1)}`);

// 6. Grain cell: round 1's fine speckle and round 4's blur are the two ends
//    of one pendulum, and round 6 found the round-5 10 m tile smears into
//    vertical hair at eye height. The world cell of the base octave is
//    (600 m / repeat) / period: 0.2-0.8 m reads as grain at arm's length and
//    mip-smooths into haze at distance instead of streaking.
const TERRAIN_M = 600; // the terrain plane is a 600 m square (scene.js)
const cell = TERRAIN_M / repeat / period;
check("grain cell stays at arm's length (0.2-0.8 m)", cell >= 0.2 && cell <= 0.8,
  `cell=${cell.toFixed(2)} m (repeat=${repeat} period=${period})`);

// 7. Round 6: the ground smears into streaks and the near bank is a flat tan
//    blur — the detail maps read like stretched noise, not grain. The albedo
//    map therefore carries a small COLOUR speckle (warm dirt against olive),
//    not only a grey window: per-pixel channel deviation averages >= 0.015.
let speckle = 0;
for (let i = 0; i < size * size; i++) {
  const r = grey[i * 4];
  const g = grey[i * 4 + 1];
  const b = grey[i * 4 + 2];
  const mean = (r + g + b) / 3;
  speckle += (Math.abs(r - mean) + Math.abs(g - mean) + Math.abs(b - mean)) / 3 / 255;
}
speckle /= size * size;
check("the albedo detail carries a colour speckle (mean channel deviation >= 0.015)",
  speckle >= 0.015, `speckle=${speckle.toFixed(4)}`);

// 8. Round 7 (look review): a ROTATED repeated lattice moires — at minified
//    distances the rotated tile grid beats against the pixel grid and reads as
//    a faint vertical darker-green band across the mid ground (the x=160 seam).
//    The spec therefore keeps the UV lattice axis-aligned; the whisper grain is
//    isotropic noise, so an aligned lattice still reads as grain, not hair.
check("the detail UV lattice stays axis-aligned: a rotated repeat lattice moires into vertical bands at distance",
  DETAIL_SPEC.rotation === 0,
  `rotation=${DETAIL_SPEC.rotation}`);

//  9. Round 8 (design review, both frames): a regular dot-lattice grain covered
//    the near ground and read as halftone dither, the busiest part of the frame.
//    The tile grows (repeat 60 -> 10 m tiles, period 16 -> 0.625 m base cells),
//    one octave less dots at distance, the grey window closes further and the
//    cool/warm tints calm to a hue whisper, so minified distance mips into a
//    smooth haze and the visible variation lives in the colour.js bands.
check("the detail tile is coarse and calm (repeat 40-80, period >= 12, octaves <= 3)",
  repeat >= 40 && repeat <= 80 && period >= 12 && DETAIL_SPEC.octaves <= 3,
  `repeat=${repeat} period=${period} octaves=${DETAIL_SPEC.octaves}`);
check("the grey window sits at the whisper floor (greyLo >= 0.88)",
  greyLo >= 0.88, `greyLo=${greyLo}`);
const tintSpread = (t) => Math.max(...t) - Math.min(...t);
check("the cool/warm tints stay a hue whisper (channel spread <= 0.1)",
  tintSpread(DETAIL_SPEC.tintCool) <= 0.1 && tintSpread(DETAIL_SPEC.tintWarm) <= 0.1,
  `cool=${JSON.stringify(DETAIL_SPEC.tintCool)} warm=${JSON.stringify(DETAIL_SPEC.tintWarm)}`);

// 10. Round 8: a repeated tile reads as a regular grid at mid distance even
//     when its contrast is low (the periodicity shows, not the contrast). The
//     detail maps therefore FADE with view distance: the lattice stops
//     resolvable before the pixel grid can beat it, and the colour bands of
//     colour.js carry the ground beyond the fade.
check("the detail maps fade with view distance (25-80 m band)",
  DETAIL_SPEC.fadeNear >= 10 && DETAIL_SPEC.fadeNear <= 40
  && DETAIL_SPEC.fadeFar > DETAIL_SPEC.fadeNear && DETAIL_SPEC.fadeFar <= 120,
  `fadeNear=${DETAIL_SPEC.fadeNear} fadeFar=${DETAIL_SPEC.fadeFar}`);

// 11. Round 12 (look review): the middle ground was a pale grey-green wash and
//     the far ridges flat single-tone cutouts. One root cause: the distance
//     fade mixed the WHOLE albedo — vertex colour included — toward white, so
//     the ground lost its bands with distance. The fade now belongs to the map
//     sample alone; the builders below are the one source of the injected GLSL
//     and these pins keep the vertex colour out of the wash.
const mapGlsl = mapFragmentGlsl(DETAIL_SPEC);
const normalGlsl = normalFragmentGlsl();
check("the distance fade neutralises only the map sample, not the vertex colour",
  mapGlsl.includes("sampledDiffuseColor.rgb = mix( vec3( 1.0 ), sampledDiffuseColor.rgb, detailFade );")
  && mapGlsl.includes("diffuseColor *= sampledDiffuseColor;"),
  mapGlsl);
check("the fade never mixes the whole diffuse toward white",
  !/mix\(\s*vec3\(\s*1\.0\s*\)\s*,\s*diffuseColor/.test(mapGlsl), mapGlsl);
check("the fade band is baked into the injected map shader and reused by the normal shader",
  mapGlsl.includes(`smoothstep(${DETAIL_SPEC.fadeNear.toFixed(1)}, ${DETAIL_SPEC.fadeFar.toFixed(1)}`)
  && normalGlsl.includes("detailFade"),
  mapGlsl);
check("the normal fade relaxes to flat normals with distance",
  normalGlsl.includes("mix(vec3(0.0, 0.0, 1.0), normal, detailFade)"), normalGlsl);

if (failed) console.error(`${failed} check(s) failed`);
else console.log("detail.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;