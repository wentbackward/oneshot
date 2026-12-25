#!/usr/bin/env node
// ================================================================
// Tests — the dawn light story (ticket #283, bundled fix round item 1).
//
// The design review measured the dawn frame with NO sun in it: the dawn
// sunAzimuth of 200 puts the disc behind the pinned camera, so the frame
// carried a grey-mauve sky and a brown-mud lake against a direction that
// names "pale pink and gold sky, low warm sun over the far hills, rose-gold
// light" and a target-dawn.jpg with a bright low sun over the hills.
//
// Pinned here, hermetically (the token file and the one height field):
//  1. the dawn disc azimuth sits inside the framed sky: the pinned frame
//     looks from PLAYER_START toward LOOK_AT and both carry x = 0, so the
//     view azimuth is 0 degrees (+z); the disc azimuth must stay inside the
//     phone frame's horizontal half-angle (the narrowest frame that has to
//     carry the sun) measured from that view azimuth;
//  2. the disc SEATS low over the hills: its elevation clears the ridge
//     silhouette the height field draws at its own azimuth (the sun reads
//     above the far hills, not buried in them) and stays low (no more than
//     three degrees over the saddle);
//  3. the dawn KEY elevation stays above the saddle + 0.6, the round-8
//     bisect bound: at or below the saddle the far rim throws its long
//     shadow across the whole bowl and the hills read unlit;
//  4. the dawn bloom seed clears the sampled bloom threshold (2.5 /
//     exposure, SKILL.md §11) by no more than 1.5 — the fix-round lesson:
//     a fat excess feeds the mip chain blocky rectangles and reads as a
//     diffuse blob instead of a small crisp disc;
//  5. the dawn water reads a rose-gold mirror: the body colour leads red
//     over green over blue, and the sky-mirror share is lifted (the review
//     measured brown mud (82,65,51) where the target mirrors the pink sky).
//
// Hermetic: the token module and the height module only. No network, no
// browser, no clock, no source-text reads.
// Run: node tests/dawn-light.test.mjs
// ================================================================
import { register } from "node:module";

register(new URL("./three-loader.mjs", import.meta.url).href, import.meta.url);

const { tokens } = await import("../stillwater/src/design/tokens.js");
const { heightAt } = await import("../stillwater/src/height.js");
// grass.js reaches three for PLAYER_START: the locked vendor copy loads
// through the test loader (night-light.test.mjs precedent). Static imports
// hoist above the register call, so these ride dynamic imports.
const { PLAYER_START } = await import("../stillwater/src/grass.js");

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

const dawn = tokens.times.dawn;
const hexChannels = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

// ---- 1. the disc azimuth is inside the framed sky -------------------------
// The pinned first frame looks from PLAYER_START (0, -36) toward LOOK_AT
// (0, 1.5, 40): both carry x = 0, so the view azimuth is 0 degrees (+z).
// The phone capture is the narrowest frame that has to carry the sun: its
// horizontal half-angle at the portrait FOV cap (ticket #284).
const PHONE_ASPECT = 390 / 844;
const halfAngle = (Math.atan(Math.tan((tokens.fov.portraitMax * Math.PI) / 360) * PHONE_ASPECT) * 180) / Math.PI;
const azOffView = Math.min(dawn.sunAzimuth, 360 - dawn.sunAzimuth);
check("the dawn sun azimuth sits inside the phone frame's horizontal half-angle of the view",
  azOffView <= halfAngle,
  `azimuth=${dawn.sunAzimuth} offView=${azOffView} halfAngle=${halfAngle.toFixed(1)}`);
check("the dawn disc elevation stays inside the framed vertical band",
  dawn.sunDiscElevation >= 0 && dawn.sunDiscElevation <= 20,
  `discElevation=${dawn.sunDiscElevation}`);

// ---- 2. the disc seats low over the far hills ------------------------------
// The saddle the pinned frame sees: the highest silhouette point along the
// sun azimuth, from the one height field (the dusk-light march, at the dawn
// azimuth). The disc clears it (the sun reads above the hills) and stays
// low (a low sun, per the direction).
const camY = heightAt(PLAYER_START.x, PLAYER_START.z) + tokens.eyeHeight;
const azRad = (dawn.sunAzimuth * Math.PI) / 180;
let saddle = -99;
for (let t = 5; t < 400; t += 1) {
  const x = PLAYER_START.x + Math.sin(azRad) * t;
  const z = PLAYER_START.z + Math.cos(azRad) * t;
  const el = (Math.atan2(heightAt(x, z) - camY, t) * 180) / Math.PI;
  if (el > saddle) saddle = el;
}
check("the dawn disc clears the ridge silhouette at its own azimuth",
  dawn.sunDiscElevation >= saddle - 0.2,
  `disc=${dawn.sunDiscElevation} saddle=${saddle.toFixed(2)}`);
check("the dawn disc stays low over the hills (within 3 degrees of the saddle)",
  dawn.sunDiscElevation <= saddle + 3,
  `disc=${dawn.sunDiscElevation} saddle=${saddle.toFixed(2)}`);
check("the dawn key elevation keeps the bowl lit (>= saddle + 0.6, round-8 bisect)",
  dawn.sunElevation >= saddle + 0.6,
  `elevation=${dawn.sunElevation} saddle=${saddle.toFixed(2)}`);

// ---- 3. the bloom seed clears the sampled threshold by no more than 1.5 ----
const seedExcess = dawn.sunSeedIntensity - 2.5 / dawn.exposure;
check("the dawn bloom seed clears the threshold by no more than 1.5 (a tight halo, not a blob)",
  seedExcess > 0 && seedExcess <= 1.5,
  `seed=${dawn.sunSeedIntensity} threshold=${(2.5 / dawn.exposure).toFixed(2)} excess=${seedExcess.toFixed(2)}`);

// ---- 4. the dawn water reads a rose-gold mirror ----------------------------
const [wr, wg, wb] = hexChannels(dawn.waterColor);
check("the dawn water body leads red over green over blue (rose-gold, not mud)",
  wr > wg && wg > wb,
  `waterColor=${dawn.waterColor}`);
check("the dawn water carries a lifted sky-mirror share (the lake mirrors the pink sky)",
  dawn.waterMirrorShare >= 1.5,
  `waterMirrorShare=${dawn.waterMirrorShare}`);

// ---- 6. the dawn sky and the dawn land response (fix round 283, cluster 3) ---
// The look review measured a grey-tan murk with a pale weak disc and hills
// that never caught the rose light. The retint pins: the zenith carries the
// rose (red leads blue and green), the horizon carries the warm gold (red
// leads green), and the sun's warm bloom stays lifted (halo and wide glow
// above the wash floors, the seed still inside the tight-halo bound above).
{
  const [zr, zg, zb] = hexChannels(dawn.skyZenithColor);
  check("the dawn zenith reads rose-pink (red leads the sky band)",
    zr > zg && zr > zb,
    `skyZenithColor=${dawn.skyZenithColor}`);
  const [hr, hg] = hexChannels(dawn.skyHorizonColor);
  check("the dawn horizon reads warm gold (red leads green)",
    hr > hg,
    `skyHorizonColor=${dawn.skyHorizonColor}`);
  check("the dawn sun carries a warm bloom (halo and wide glow lifted)",
    dawn.sunHaloIntensity >= 0.6 && dawn.sunGlowIntensity >= 0.25,
    `halo=${dawn.sunHaloIntensity} glow=${dawn.sunGlowIntensity}`);
  check("the dawn land response lifts (hemisphere fill and environment above the murk floors)",
    dawn.hemiIntensity >= 0.8 && dawn.envIntensity >= 0.55,
    `hemi=${dawn.hemiIntensity} env=${dawn.envIntensity}`);
}

if (failed) console.error(`${failed} check(s) failed`);
else console.log("dawn-light.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;