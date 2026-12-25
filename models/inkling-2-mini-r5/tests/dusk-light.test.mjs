#!/usr/bin/env node
// ================================================================
// Tests — the dusk light floors (ticket #280, look review round 2,
// narrowed in round 8 by code review SHOULD 1).
//
// Round 8 narrowing: this file used to assert on the scene.js SOURCE TEXT
// (FOV derivation, box-averaged normals, token reads, rotation, bias parses).
// Those checks broke on benign refactors and proved no behaviour, so they are
// gone. The colour-literal rule is guarded by scripts/check-tokens.mjs (the
// sandbox gate); the FOV by tests/fov.test.mjs; the axis-aligned lattice by
// tests/detail.test.mjs; the token ranges and keys by tests/tokens.test.mjs.
// What stays here is behaviour on the tokens and the height field:
//  1. the ridge SEATS the visible sun disc as a half-disc: the disc
//     elevation sits at the saddle the pinned frame sees — its base grazes
//     the ridge and its dome stays clear above it — while the KEY elevation
//     stays above the saddle so the far rim does not shadow the whole bowl
//     (look review round 14: the review asks for a glowing half-disc seated
//     on the ridge, replacing round 8's small clipped cap; design review
//     round 8's two elevations, one sun, still hold);
//  2. the sun disc core SURVIVES ACES TONE MAPPING AS ORANGE: the core+halo
//     stack lands red-led with no white clip through the tone map (design
//     review round 8: the old radiance clipped to a pale cream disc);
//  3. the disc body STAYS OUT OF THE BLOOM: the bloom pass would wash it back
//     to milk, so the effective threshold sits above the disc radiance and the
//     glow comes from the additive halo and the horizon shell;
//  4. the halo is a soft bloom glow around the disc (round 14: the round-8
//     whisper grew into the glow that reads as bloom on the ridge);
//  5. the fog seats the middle ridges and spares the near shore (round 7);
//  6. the key sun dominates the hemisphere fill;
//  7. the environment bake is a token fill, never a second sun.
//
// Hermetic: the token module and the height module only. No network, no
// browser, no clock, no source-text reads.
// Run: node tests/dusk-light.test.mjs
// ================================================================
import { tokens } from "../stillwater/src/design/tokens.js";
import { heightAt } from "../stillwater/src/height.js";

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

const dusk = tokens.times.dusk;
const fogDensity = 1 / dusk.fogDistance;

// The saddle the pinned frame sees: the highest silhouette point along the
// sun azimuth, from the one height field. Round 14: the ridge SEATS the
// visible disc — its centre sits at the saddle, the base grazes the ridge and
// the dome reads as a half-disc — while the KEY elevation stays above the
// saddle: at or below the saddle the far rim throws a long shadow across the
// whole bowl (bisected in captures).
const camY = heightAt(0, -36) + tokens.eyeHeight;
const azRad = (dusk.sunAzimuth * Math.PI) / 180;
let saddle = -99;
for (let t = 5; t < 400; t += 1) {
  const x = Math.sin(azRad) * t;
  const z = -36 + Math.cos(azRad) * t;
  const el = (Math.atan2(heightAt(x, z) - camY, t) * 180) / Math.PI;
  if (el > saddle) saddle = el;
}
const discRadius = dusk.sunCoreDegrees / 2;
check("the disc seats on the ridge as a half-disc (centre at the saddle)",
  dusk.sunDiscElevation >= saddle - 0.2 && dusk.sunDiscElevation <= saddle + 0.2,
  `disc=${dusk.sunDiscElevation} saddle=${saddle.toFixed(2)}`);
check("the disc keeps at least half its dome above the ridge",
  dusk.sunDiscElevation + discRadius - saddle >= discRadius - 0.4,
  `cap=${(dusk.sunDiscElevation + discRadius - saddle).toFixed(2)} of radius ${discRadius}`);
check("the key elevation keeps the bowl lit (>= saddle + 0.6, round-8 bisect)",
  dusk.sunElevation >= saddle + 0.6,
  `elevation=${dusk.sunElevation} saddle=${saddle.toFixed(2)}`);
check("the sun core reads as a dome on the ridge (2.6-3.8 degrees, round 14)",
  dusk.sunCoreDegrees >= 2.6 && dusk.sunCoreDegrees <= 3.8,
  `sunCoreDegrees=${dusk.sunCoreDegrees}`);

// --- the disc through the tone map (design review round 8) ---------------
// three.js ACESFilmicToneMapping (vendored three@0.187.0, the tonemapping
// chunk): colour scaled by exposure / 0.6, ACES input matrix, RRTAndODTFit,
// ACES output matrix, saturate. The disc body is OPAQUE (scene.js normal-
// blends it over the sky), so its radiance is the hot hue at the core
// intensity: it must land as ORANGE after the tone map and the sRGB encode —
// red leads green and no channel clips to white.
const s2lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lin = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => s2lin(v / 255));
};
const fit = (v) =>
  (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
const mul = (m, v) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
const ACES_IN = [
  [0.59719, 0.35458, 0.04823],
  [0.076, 0.90834, 0.01566],
  [0.0284, 0.13383, 0.83777],
];
const ACES_OUT = [
  [1.60475, -0.53108, -0.07367],
  [-0.10208, 1.10813, -0.00605],
  [-0.00327, -0.07276, 1.07602],
];
const srgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
function acesOut(stack, exposure) {
  const v = stack.map((c) => (c * exposure) / 0.6);
  const w = mul(ACES_IN, v).map(fit);
  return mul(ACES_OUT, w).map(srgb);
}
const hot = lin(dusk.sunCoreHotColor);
const stack = hot.map((c) => c * dusk.sunCoreIntensity);
const tone = acesOut(stack, dusk.exposure);
check("the sun disc body survives ACES as orange, not a white clip",
  tone[0] - tone[1] >= 0.25 && tone[0] <= 0.985,
  `tone=${tone.map((v) => v.toFixed(3)).join(",")} stack=${stack.map((v) => v.toFixed(2)).join(",")}`);

// The bloom pass sees the scene before exposure. Ticket #283 pins the
// threshold to the SAMPLED exposure on every frame the time changes:
// 2.5 / exposure (SKILL.md §11). A disc that clears the bloom blooms back
// to milk, so the body luminance stays UNDER the effective threshold: the
// glow comes from the halo, the ridge glow and the horizon shell, not the
// bloom.
const stackLuma = 0.2126 * stack[0] + 0.7152 * stack[1] + 0.0722 * stack[2];
const effectiveThreshold = 2.5 / dusk.exposure;
check("the disc body stays out of the bloom (stack luminance under the threshold)",
  stackLuma < effectiveThreshold,
  `luma=${stackLuma.toFixed(2)} effective=${effectiveThreshold.toFixed(2)}`);

// Round 14: the round-8 whisper grew into the soft glow that reads as bloom
// around the seated half-disc; the ring stays narrow enough not to wash the
// frame (round 8: the wide pale halo washed the frame).
check("the halo is a soft bloom glow around the disc (6-12 degrees, intensity 0.7-1.2)",
  dusk.sunHaloDegrees >= 6 && dusk.sunHaloDegrees <= 12
  && dusk.sunHaloIntensity >= 0.7 && dusk.sunHaloIntensity <= 1.2,
  `degrees=${dusk.sunHaloDegrees} intensity=${dusk.sunHaloIntensity}`);

// Fix round 283 (look 3, the diffuse white blob): the bloom seed clears the
// sampled bloom threshold (2.5 / exposure) so the UnrealBloomPass kernel
// wraps the seated disc in a tight halo — but only just. A fat excess feeds
// the mip chain blocky rectangles and reads as a diffuse white blob instead
// of a small crisp warm disc with a tight bloom halo.
const seedExcess = dusk.sunSeedIntensity - 2.5 / dusk.exposure;
check("the bloom seed clears the threshold by no more than 1.5 (a tight halo, not a blob)",
  seedExcess > 0 && seedExcess <= 1.5,
  `seed=${dusk.sunSeedIntensity} threshold=${(2.5 / dusk.exposure).toFixed(2)} excess=${seedExcess.toFixed(2)}`);

// --- fog (round 5 density, round 7 aerial perspective) -------------------
check("dusk fog fades the far hills but spares the middle (density 0.0020-0.0030)",
  fogDensity >= 0.002 && fogDensity <= 0.003, `density=${fogDensity.toFixed(5)}`);
const fogFactor = (d) => 1 - Math.exp(-Math.pow(fogDensity * d, 2));
check("the middle ridges carry aerial-perspective haze (factor >= 0.26 at 200 m, round 7)",
  fogFactor(200) >= 0.26, `factor(200)=${fogFactor(200).toFixed(3)}`);
check("the near shore stays crisp under the fog (factor <= 0.015 at 40 m, round 7)",
  fogFactor(40) <= 0.015, `factor(40)=${fogFactor(40).toFixed(4)}`);
{
  const hex = dusk.fogColor.replace("#", "");
  const fr = parseInt(hex.slice(0, 2), 16) / 255;
  const fg = parseInt(hex.slice(2, 4), 16) / 255;
  const fb = parseInt(hex.slice(4, 6), 16) / 255;
  check("the dusk fog is a warm haze (red leads blue by >= 0.40, round 7)",
    fr > fg && fg > fb && fr - fb >= 0.4,
    `fogColor=${dusk.fogColor} r-b=${(fr - fb).toFixed(3)}`);
}

// --- light balance --------------------------------------------------------
check("the key sun dominates the fill (sunIntensity >= 2.5 x hemiIntensity)",
  dusk.sunIntensity >= 2.5 * dusk.hemiIntensity,
  `sun=${dusk.sunIntensity} hemi=${dusk.hemiIntensity}`);
check("the key sun carries the shaping (sunIntensity >= 5, round 6)",
  dusk.sunIntensity >= 5, `sun=${dusk.sunIntensity}`);
check("the hemisphere stays a fill (intensity <= 1.8)",
  dusk.hemiIntensity <= 1.8, `hemiIntensity=${dusk.hemiIntensity}`);
check("the fill lifts the basin bowl without drowning the key (hemiIntensity >= 0.8)",
  dusk.hemiIntensity >= 0.8, `hemiIntensity=${dusk.hemiIntensity}`);

// Round 2: the sun reads as a light source, not a sticker. The environment
// bake is a dusk token (round 5): a fill, never a second sun.
check("the environment bake is a token fill (0.3-0.8, round 5)",
  typeof dusk.envIntensity === "number" && dusk.envIntensity >= 0.3 && dusk.envIntensity <= 0.8,
  `environmentIntensity=${dusk.envIntensity}`);

if (failed) console.error(`${failed} check(s) failed`);
else console.log("dusk-light.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;