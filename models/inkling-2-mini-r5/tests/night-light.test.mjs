#!/usr/bin/env node
// ================================================================
// Tests — the night light story (ticket #283 fix round, items 1 and 2).
//
// The bundled fix round names two hermetic jobs:
//  1. the NIGHT GATE: the emissive washes (the terrain slope wash, the dome
//     sun-side warmth, the cloud core light) are day terms. With no sun
//     above the horizon they must die, or the night meadow carries a bright
//     band while the sky goes dark — the orchestrator measured mid-left
//     (76,86,121) against a (12,33,79) night sky at head 4ac1063. The gate
//     itself is pinned in tests/time.test.mjs (daylightGate); this file pins
//     the token side: the night stop's sun elevation sits at or below the
//     gate's low bound, so the wash is dead at the stop the night capture
//     judges, and the night meadow lever stays cool (the bronze-carpet
//     regression the palette-light lever fixed).
//  2. the MOON PATH on the night lake: the ticket body asks the moon path to
//     read on the lake at night. The water's sun path is the specular
//     column under the blended key vector; on flat water its mirror point
//     sits at eyeHeightAboveWater / tan(moonElevation) metres from the eye
//     along the moon's azimuth. The night stop's moon must place that point
//     INSIDE the visible lake band the pinned frame sees (between the water
//     onset and the far shore along the same azimuth, from the one height
//     field), and inside the phone frame's horizontal half-angle so the path
//     is in shot on a phone too. At the old elevation 35 the mirror point
//     sat 7 m out — on the bank, before the water even starts.
//
// Hermetic: the height field, the tokens and the seeded placement start;
// three only through the locked vendor copy for PLAYER_START. No network,
// no browser, no clock.
// Run: node tests/night-light.test.mjs
// ================================================================
import { register } from "node:module";

register(new URL("./three-loader.mjs", import.meta.url).href, import.meta.url);

const { PLAYER_START } = await import(new URL("../stillwater/src/grass.js", import.meta.url).href);
const { heightAt } = await import(new URL("../stillwater/src/height.js", import.meta.url).href);
const { tokens } = await import(new URL("../stillwater/src/design/tokens.js", import.meta.url).href);
const { DAYLIGHT_GATE_LO, daylightGate } = await import(new URL("../stillwater/src/time.js", import.meta.url).href);

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

const night = tokens.times.night;

// ---- 1. the night gate closes at the night stop ----------------------------
check("the night stop's sun elevation sits at or below the daylight gate's low bound",
  night.sunElevation <= DAYLIGHT_GATE_LO && daylightGate(night.sunElevation) === 0,
  `night=${night.sunElevation} lo=${DAYLIGHT_GATE_LO}`);
check("the night meadow lever stays cool (blue leads red, no bronze carpet)",
  (() => {
    const hex = night.meadowLightColor.replace("#", "");
    const r = parseInt(hex.slice(0, 2), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return b > r;
  })(),
  `meadowLightColor=${night.meadowLightColor}`);

// ---- 2. the moon path lands on the visible lake -----------------------------
// The water onset and the far shore along the moon's azimuth, from the one
// height field: the band the pinned frame's lake occupies along that ray.
const azRad = (night.moonAzimuth * Math.PI) / 180;
const dirX = Math.sin(azRad);
const dirZ = Math.cos(azRad);
let onset = null;
let farShore = null;
for (let t = 0; t <= 250; t += 0.25) {
  const wet = heightAt(PLAYER_START.x + dirX * t, PLAYER_START.z + dirZ * t) < tokens.waterLevel;
  if (wet && onset === null) onset = t;
  if (!wet && onset !== null && t > onset + 5 && farShore === null) farShore = t;
}
const eyeAboveWater = heightAt(PLAYER_START.x, PLAYER_START.z) + tokens.eyeHeight - tokens.waterLevel;
const mirrorDist = eyeAboveWater / Math.tan((night.moonElevation * Math.PI) / 180);
check("the moon ray crosses water inside the batch disc",
  onset !== null && farShore !== null,
  `onset=${onset} far=${farShore}`);
check("the moon's mirror point sits inside the visible lake band",
  onset !== null && farShore !== null
  && mirrorDist > onset + 4 && mirrorDist < farShore - 4,
  `mirror=${mirrorDist.toFixed(1)} band=[${onset?.toFixed(1)}, ${farShore?.toFixed(1)}]`);

// The phone frame's horizontal half-angle: the capture's phone aspect with
// the vertical FOV capped at fov.portraitMax (ticket #284). The moon azimuth
// must stay inside it, or the path leaves the shot on a phone.
const PHONE_ASPECT = 390 / 844;
const halfAngle = (Math.atan(Math.tan((tokens.fov.portraitMax * Math.PI) / 360) * PHONE_ASPECT) * 180) / Math.PI;
const azOffView = Math.min(night.moonAzimuth, 360 - night.moonAzimuth);
check("the moon azimuth stays inside the phone frame's horizontal half-angle",
  azOffView <= halfAngle,
  `azimuth=${night.moonAzimuth} halfAngle=${halfAngle.toFixed(1)}`);

// ---- 3. the night look levers (bundled fix round items 7-10) ---------------
// The review measured the night hills at (1,2,2) — pure black — against a
// direction that names "dark blue-grey hills" under a cool side moonlight.
// The fill levers must carry: a strong hemisphere fill with a cool sky
// colour, a moon key that stays a fill, and a ridge haze low enough that
// the hills keep their own tone instead of dissolving into the dark fog.
check("the night hemisphere keeps a strong cool fill (>= 0.9, blue leads red)",
  night.hemiIntensity >= 0.9 && (() => {
    const hex = night.hemiSkyColor.replace("#", "");
    return parseInt(hex.slice(4, 6), 16) > parseInt(hex.slice(0, 2), 16);
  })(),
  `hemiIntensity=${night.hemiIntensity} hemiSkyColor=${night.hemiSkyColor}`);
check("the night moon key stays a fill (0.75-1.5, never a second sun)",
  night.sunIntensity >= 0.75 && night.sunIntensity <= 1.5,
  `sunIntensity=${night.sunIntensity}`);
// Fix round 283 (look 6): the night foreground and hills crushed to black;
// the ambient lifts carry the shapes to dark blue-grey. The hemisphere
// fill and the environment fill both step above the round-2 floors.
check("the night ambient lifts above the crushed-black floors (hemi >= 1.8, env >= 0.45)",
  night.hemiIntensity >= 1.8 && night.envIntensity >= 0.45,
  `hemi=${night.hemiIntensity} env=${night.envIntensity}`);
check("the night ridge haze fades the ridges toward the fog without dissolving them",
  night.ridgeHazeMix >= 0.25 && night.ridgeHazeMix <= 0.35,
  `ridgeHazeMix=${night.ridgeHazeMix}`);
// The pale holes: the terrain under the night grass read pale grey-blue
// between the black blades. The ground tint darkens the terrain albedo
// near the camera so the gaps read dark like the silhouettes; it must be
// darker than white and cool (blue leads or ties red).
check("the night ground tint darkens the terrain under the grass (cool, under half white)",
  typeof night.groundTint === "string" && night.groundTint !== "#ffffff" && (() => {
    const hex = night.groundTint.replace("#", "");
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return b >= r && Math.max(r, g, b) <= 0x80;
  })(),
  `groundTint=${night.groundTint}`);
// The moon path: one airbrushed smear at the reviewed ripple distortion.
// The chop lifts the ripple distortion at night so the existing ripple
// normals break the path into shimmering shards.
check("the night water chop breaks the moon path into shards (>= 1.2)",
  night.waterChop >= 1.2,
  `waterChop=${night.waterChop}`);

if (failed) console.error(`${failed} check(s) failed`);
else console.log("night-light.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;
