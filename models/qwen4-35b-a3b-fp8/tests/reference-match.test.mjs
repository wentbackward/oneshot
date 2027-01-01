// reference-match.test.mjs — the shipped look constants are DRIVEN FROM the
// reference JPEGs' own numbers (ticket #312 look round 5 anti-oscillation
// directive).
//
// Rounds 2-4 tuned by eye against each judge's words and oscillated
// (round 3 wanted warm haze, round 4 pale blue-white; scores swung). This
// suite pins the constants to measurements taken with
// scripts/sample-reference.mjs from design/references/mineworld/*.jpg, so a
// future round cannot drift back without reddening here first. The sampled
// numbers are quoted in every clause. Pure node: paintTile draws pixel
// arrays, SCENE_TUNING and the tint math are pure numbers. Run from the
// sandbox folder: node tests/reference-match.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PAINT_WARMTH, paintTile, TILE_SRC, STONE_CRACK_SHADE, STONE_RIM_SHADE } from "../mineworld/src/atlas.js";
import { SCENE_TUNING } from "../mineworld/src/scene-tuning.js";

const SANDBOX = path.resolve(import.meta.dirname, "..");

// The token hexes, parsed from the pinned token file (one source, never two).
const css = readFileSync(path.join(SANDBOX, "mineworld", "style", "tokens.css"), "utf8");
const token = (name) => {
  const m = css.match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})`));
  assert.ok(m, `token ${name} missing`);
  const n = parseInt(m[1].slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
const hsv = (r, g, b) => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const df = mx - mn || 1;
  const hue = mx === g ? 60 * ((b - r) / df + 2) : mx === r ? 60 * ((g - b) / df) : 60 * ((r - g) / df + 4);
  return { hue, sat: df / mx, val: mx / 255, chroma: df };
};

function mulberry32(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const tileMean = (kind) => {
  const tokens = {
    grass: token("--color-grass"),
    dirt: token("--color-dirt"),
    stone: token("--color-stone"),
  };
  const palette = {
    grass: tokens.grass.map((v, i) => clamp255(v * PAINT_WARMTH.grass[i])),
    dirt: tokens.dirt.map((v, i) => clamp255(v * PAINT_WARMTH.dirt[i])),
    stone: tokens.stone.map((v, i) => clamp255(v * PAINT_WARMTH.stone[i])),
  };
  const px = paintTile(kind, palette, mulberry32(12345));
  let r = 0, g = 0, b = 0;
  const n = px.length / 4;
  for (let i = 0; i < n; i++) { r += px[i * 4]; g += px[i * 4 + 1]; b += px[i * 4 + 2]; }
  return hsv(r / n, g / n, b / n);
};

// The horizon tint the scene builds from the sun and haze tokens: the same
// lerp scene.js applies, in the LINEAR working space THREE.Color mixes in
// (not the sRGB bytes the old proxy lerped), at the shipped share. scene.js
// then scales the tint by horizonValue before the rolloff; the clauses below
// pin the mix's hue, saturation and paleness, so the value scale stays out
// of the mirror.
const srgbToLinear = (c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const linearToSrgbByte = (c) => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.round(v * 255);
};
const horizonTint = () => {
  const sun = token("--color-sun").map(srgbToLinear);
  const haze = token("--color-haze").map(srgbToLinear);
  const s = SCENE_TUNING.horizonShare;
  return sun.map((v, i) => linearToSrgbByte(v + (haze[i] - v) * s));
};

// Sampled reference numbers (scripts/sample-reference.mjs, 2026-12-31):
//   target-walk.jpg  farHill  rgb(152,126,113) hue 21 sat 0.26 val 0.60
//                    lumSd 16.2 (residual texture the haze must keep)
//                    fogBand rgb(137,127,127) sat 0.07 (the band is pale,
//                    not a saturated tan wall)
//                    grassLit rgb(131,154,28) hue 71 sat 0.82 val 0.60
//                    grassShade val 0.44 hue 40 (shade stays warm, never black)
//   target-closeup.jpg stoneLit rgb(183,184,188) val 0.74 sat 0.03 hue 227
//                    stoneShade rgb(122,129,144) val 0.57 sat 0.16 hue 220
//                    cornerSeam val 0.10 against wall val 0.42 (deep corner)

test("reference: the horizon tint is the reference's pale warm band, not a saturated tan", () => {
  const t = horizonTint();
  const { hue, sat, val } = hsv(t[0], t[1], t[2]);
  // The reference band reads neutral-warm (fogBand sat 0.07, farHill sat
  // 0.26 hue 21). A saturated tan wall (the round-4 ship at share 0.25 sat
  // 0.20 val 0.95 over a 64-block fog) is what the judge called a tan wall;
  // the pale share keeps the tint between those readings.
  assert.ok(sat <= 0.24, `horizon tint saturation ${sat.toFixed(2)}: too tan for the reference's pale band (0.07-0.26)`);
  assert.ok(hue >= 15 && hue <= 60, `horizon tint hue ${hue.toFixed(0)}: outside the reference's warm band 21-40 deg`);
  assert.ok(val >= 0.85, `horizon tint value ${val.toFixed(2)}: the band must stay pale like the reference's`);
});

test("reference: the fog leaves residual texture on the far hills and still melts the rim", () => {
  // Linear fog factor: 0 at fogNear, 1 at fogFar. The reference far hills
  // keep lumSd 16.2 of texture through the haze, so no capture distance may
  // reach full saturation; the rim (67-122 blocks out) must still melt most
  // of the way (the reference's far layer sits at val 0.60 against the near
  // lawn's lit body).
  const n = SCENE_TUNING.fogNear;
  const f = SCENE_TUNING.fogFar;
  const factor = (d) => Math.min(1, Math.max(0, (d - n) / (f - n)));
  assert.ok(factor(110) <= 0.9, `far rim saturates at ${(factor(110) * 100).toFixed(0)}%: the reference keeps faint texture (sd 16.2) there, need <= 90%`);
  assert.ok(factor(90) <= 0.75, `mid-far saturates at ${(factor(90) * 100).toFixed(0)}%: the reference far layer keeps texture`);
  assert.ok(factor(50) >= 0.1, `near-mid never fades (${(factor(50) * 100).toFixed(0)}%): the gradient must grow from the middle band out`);
  assert.ok(f > n + 40, `fog span ${f - n} too short for a gradual melt`);
});

test("reference: the dome horizon rides the fog radiance so the band edge melts", () => {
  // A dome horizon brighter than the fog draws the hard band edge the round
  // 4 judge flagged ("the band top edge cuts the sky hard"). The reference
  // sky mid (val 1.00 sat 0.34) meets the haze without a step.
  assert.ok(SCENE_TUNING.domeHorizonGain <= 1.2,
    `dome horizon gain ${SCENE_TUNING.domeHorizonGain}: above ~1.2 the dome band outshines the fog and re-draws the hard edge`);
});

test("reference: the grass paint sits one step warmer than the round-4 ship, inside the sampled band", () => {
  // target-walk grassLit hue 71 sat 0.82 val 0.60; target-closeup grassFloor
  // hue 68. Round 4 painted hue ~75. One step warmer means the tile mean
  // lands at or under the sampled hue, still yellow-green and saturated.
  const m = tileMean("grassTop");
  assert.ok(m.hue <= 71.5, `grass tile hue ${m.hue.toFixed(1)}: not one step warmer than the reference's 71 (round 4 sat at 75)`);
  assert.ok(m.hue >= 64, `grass tile hue ${m.hue.toFixed(1)}: fell out of the sampled yellow-green 68-71`);
  assert.ok(m.sat >= 0.78, `grass tile saturation ${m.sat.toFixed(2)}: the reference lawn reads sat 0.82-0.92`);
  assert.ok(m.val >= 0.55, `grass tile value ${m.val.toFixed(2)}: the reference lawn reads val 0.60`);
});

test("reference: the stone paint is a light cool grey with thin low-contrast cracks", () => {
  // target-closeup stoneShade val 0.57 sat 0.16 hue 220; stoneLit val 0.74.
  // The round-4 ship painted val 0.48 warm-grey with 0.34-black 2 px cracks
  // ("dark charcoal with thick black squiggles"). The base must sit in the
  // sampled band, cool (blue channel leads), and the crack and rim shades
  // must stay light: thin grey cells, not black hatching.
  const base = tileMean("stone");
  assert.ok(base.val >= 0.55 && base.val <= 0.75, `stone tile value ${base.val.toFixed(2)}: outside the sampled 0.57-0.74`);
  const t = token("--color-stone");
  const warm = PAINT_WARMTH.stone;
  assert.ok(warm[2] >= warm[0], `stone paint warm[2] ${warm[2]} < warm[0] ${warm[0]}: the base must stay cool (reference hue 220-227)`);
  assert.ok(t[2] >= t[0], "token stone must stay cool for the hue clause to mean anything");
  // Crack/rim shades are the exported constants (review-312 r2 carry): the
  // clause asserts the shipped numbers, not the atlas source text.
  assert.ok(STONE_CRACK_SHADE >= 0.5, `stone crack shade ${STONE_CRACK_SHADE}: the reference cracks are thin LOW-CONTRAST grey cells, not black squiggles (round 4 sat at 0.34)`);
  assert.ok(STONE_RIM_SHADE >= 0.5, `stone rim shade ${STONE_RIM_SHADE}: the cell rims stay light grey cells too, not dark hatching`);
});

test("reference: the sun azimuth splits the two pit walls the close-up sees", () => {
  // target-closeup warms one wall face and shades the other; the round-4
  // ship (azimuth 90, due east) left BOTH visible pit walls (-x and -z
  // normals) unlit, so the pit read directionless. One visible wall must
  // take the key, the other must not.
  const az = (SCENE_TUNING.sunAzimuth * Math.PI) / 180;
  const lx = Math.sin(az), lz = Math.cos(az);
  const northWall = -lz; // a -z facing wall is lit when the sun sits south of it
  const westWall = -lx;  // a -x facing wall is lit when the sun sits west
  const lit = Math.max(northWall, westWall);
  const dark = Math.min(northWall, westWall);
  assert.ok(lit >= 0.5, `the best visible pit wall takes N.L ${lit.toFixed(2)}: no face lights the pit (round 4 read directionless)`);
  assert.ok(dark <= 0.1, `both visible pit walls light (${northWall.toFixed(2)}, ${westWall.toFixed(2)}): no azimuth split`);
});

test("reference: the grass tile carries no dark edge band or deep specks (softened seams)", () => {
  // Look round 4 finding 10: thin dark lines marked every block border on
  // the lawn. The tile is the first carrier: if its edge band or its darkest
  // flecks sit far under the field mean, every block boundary repaints that
  // darkness as a seam line. The round-5 paint keeps the edge band within a
  // whisker of the interior and the 5th percentile above 0.62 of the median.
  const tokens = {
    grass: token("--color-grass"),
    dirt: token("--color-dirt"),
    stone: token("--color-stone"),
  };
  const palette = {
    grass: tokens.grass.map((v, i) => clamp255(v * PAINT_WARMTH.grass[i])),
    dirt: tokens.dirt.map((v, i) => clamp255(v * PAINT_WARMTH.dirt[i])),
    stone: tokens.stone.map((v, i) => clamp255(v * PAINT_WARMTH.stone[i])),
  };
  const px = paintTile("grassTop", palette, mulberry32(12345));
  const lumAt = (x, y) => {
    const i = (y * TILE_SRC + x) * 4;
    return 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
  };
  let edge = 0, en = 0, inner = 0, inn = 0;
  const all = [];
  for (let y = 0; y < TILE_SRC; y++) {
    for (let x = 0; x < TILE_SRC; x++) {
      const L = lumAt(x, y);
      all.push(L);
      if (x < 2 || y < 2 || x > TILE_SRC - 3 || y > TILE_SRC - 3) { edge += L; en++; }
      else { inner += L; inn++; }
    }
  }
  all.sort((a, b) => a - b);
  const med = all[all.length >> 1];
  assert.ok(Math.abs(edge / en - inner / inn) <= 12,
    `tile edge band reads ${(edge / en).toFixed(1)} against interior ${(inner / inn).toFixed(1)}: a dark rim would repaint as a seam on every block border`);
  assert.ok(all[Math.floor(all.length * 0.05)] >= 0.62 * med,
    `darkest 5% of tile pixels sit under 0.62 of the median: deep specks read as seam cuts`);
});

test("reference: the corner vignette is gone (neither reference shows corner shading)", () => {
  assert.ok(!("vignetteStrength" in SCENE_TUNING), "SCENE_TUNING still carries vignetteStrength");
  assert.ok(!("vignetteSize" in SCENE_TUNING), "SCENE_TUNING still carries vignetteSize");
});
