#!/usr/bin/env node
// ================================================================
// Tests — the mirror shader patch (ticket #281, design review round 1).
//
// The design review measured the dusk water below the sun as one broad
// pale sheen instead of the direction's bright sun path: no narrow
// bright column ran from the far shore toward the eye under the sun
// core. The review's fix: strengthen the water's specular response to
// sunDirection and narrow the ripple distortion — both kept as named
// values, and the vendored shader is byte-pinned, so the patch lives in
// stillwater/src/mirror-shader.js as a guarded substitution.
//
// This suite pins:
//  1. the patch applies to the REAL vendored fragment shader and
//     replaces the add-on's compiled-in shiny/spec/tilt values;
//  2. the multipliers are named exports pointing the right way —
//     specular response strengthened (> 1), ripple tilt narrowed (< 1);
//  3. the patched values equal the add-on base times the multiplier;
//  4. a shader source without the add-on lines is rejected loudly —
//     the vendor pin cannot rot into a silent no-op;
//  5. the ripple multipliers keep the ripple cells sub-metre and the
//     mirror wobble under 0.3 (look review 281 round 2 finding b: wide
//     smears and stretched ridges came back with the old values);
//  6. the patch swaps the add-on's single mirror sample for the masked,
//     grazing-blurred waterline version (look review 281 round 2
//     findings c/d: the scalloped band and the straight-edged wedge were
//     the plane's hard edge and the mirror aliasing at it);
//  7. the ripple cells stay fine and the normal map sharp (look review
//     281 round 4 finding 1: wide horizontal smears read as blur over the
//     mirror; fine cells and steep normals break it into glitter; round 5
//     finding 2 lifted the strength one step more so the facets bite
//     across the WHOLE reflection, not only under the sun path);
//  8. the grazing mirror taps stay sharp (the round-2 blur overshot into
//     the round-3 smear; the taps may only break single-texel steps);
//  9. the mirror distortion grows with camera distance (look review 281
//     round 4 finding 2: the mirrored hills cut as one hard dark mass; the
//     far hill line must blur and merge into the water);
// 10. GLSL floats print as clean literals (code review round 6 nit:
//     1.5 * 0.4 printed 0.6000000000000001 into the shader);
// 11. the mirror sample is gated at the near water (look review round 6
//     finding 2: the lavender-blue blotch on the near-middle water matched
//     nothing reflected above it — the steep near water mirrors the upper
//     sky veil; near water must stay dark and clear and the reflection must
//     grow only towards the horizon, with the frustum rim gate keeping the
//     clamped edge out);
// 12. the shore feather widens with camera distance and a blended warm band
//     closes the far waterline (look review round 6 finding 3: the far
//     shoreline is a jagged aliased line with a hard dark border; the band
//     replaces the mirrored dirt there and the ripple distortion calms).
//
// The two growth constants arrive with this suite; before the patch wires
// them the namespace reads return undefined and the pins fail loudly. They
// are read off the namespace so one missing export cannot kill the other
// eight checks of this file at link time.
//
// The water.js uniform derivations (waveSize through named multipliers) are
// a code-read criterion, not a behaviour: per loop convention they are
// verified once by eye and parked as a ticket comment, never pinned here —
// a source-text check false-fails on benign refactors (code review 281
// SHOULD 4).
//
// Hermetic: the vendored shader is read from the committed tree; no
// network, no browser, no three.js import.
// Run: node tests/mirror-shader.test.mjs
// ================================================================
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ADDON_SHINY,
  ADDON_SPECULAR,
  ADDON_TILT,
  MIRROR_SHINY_MULTIPLIER,
  MIRROR_SPECULAR_MULTIPLIER,
  MIRROR_TILT_MULTIPLIER,
  RIPPLE_SIZE_PER_WAVE_METRE,
  DISTORTION_PER_WAVE_METRE,
  RIPPLE_NOISE,
  MIRROR_TAP_BASE_TEXELS,
  MIRROR_TAP_GRAZE_TEXELS,
  fmt,
  patchMirrorFragmentGlsl,
} from "../stillwater/src/mirror-shader.js";
import * as mirrorShaderModule from "../stillwater/src/mirror-shader.js";
import { SHORE_MASK } from "../stillwater/src/lake.js";
import { tokens } from "../stillwater/src/design/tokens.js";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const vendorWater = path.join(sandbox, "stillwater/vendor/three-0.187.0/jsm/objects/Water.js");

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

// GLSL float formatting shared with the module: integers keep a decimal
// point, fractions round to a clean literal (module export, one statement).

// --- the real vendored fragment shader --------------------------------------
const vendor = readFileSync(vendorWater, "utf8");
const shaderMatch = vendor.match(/fragmentShader: \/\* glsl \*\/`([\s\S]*?)`/);
check("the vendored Water add-on carries the fragment shader the patch reads",
  shaderMatch !== null);
if (!shaderMatch) {
  console.error("mirror-shader.test.mjs: cannot continue without the vendored shader");
  process.exit(1);
}
const original = shaderMatch[1];
check("the vendored shader carries the compiled-in values the patch replaces",
  original.includes("sunLight( surfaceNormal, eyeDirection, 100.0, 2.0, 0.5,")
    && original.includes("noise.xzy * vec3( 1.5, 1.0, 1.5 )"));

// --- 1-3. the patch applies and the named multipliers point the right way ---
check("the specular response multiplier strengthens the sun response",
  MIRROR_SHINY_MULTIPLIER > 1 && MIRROR_SPECULAR_MULTIPLIER > 1,
  `shiny x${MIRROR_SHINY_MULTIPLIER}, spec x${MIRROR_SPECULAR_MULTIPLIER}`);
check("the ripple tilt multiplier narrows the distortion",
  MIRROR_TILT_MULTIPLIER > 0 && MIRROR_TILT_MULTIPLIER < 1,
  `tilt x${MIRROR_TILT_MULTIPLIER}`);

const patched = patchMirrorFragmentGlsl(original);
const shiny = ADDON_SHINY * MIRROR_SHINY_MULTIPLIER;
const spec = ADDON_SPECULAR * MIRROR_SPECULAR_MULTIPLIER;
const tilt = ADDON_TILT * MIRROR_TILT_MULTIPLIER;
check("the patched shader replaces the add-on's shiny and spec values",
  patched !== original
    && !patched.includes("100.0, 2.0, 0.5,")
    && patched.includes(`sunLight( surfaceNormal, eyeDirection, ${fmt(shiny)}, ${fmt(spec)}, 0.5,`),
  `expected shiny ${fmt(shiny)}, spec ${fmt(spec)}`);
check("the patched shader narrows the normal tilt the sheen spreads over",
  !patched.includes("vec3( 1.5, 1.0, 1.5 )")
    && patched.includes(`noise.xzy * vec3( ${fmt(tilt)}, 1.0, ${fmt(tilt)} )`),
  `expected tilt ${fmt(tilt)}`);
check("the patched shader reads the Fresnel floor from the per-stop uniform",
  !patched.includes("float rf0 = 0.02;")
    && patched.includes("float rf0 = uFresnelFloor;")
    && patched.includes("uniform float uFresnelFloor;"),
  "the floor is the per-stop waterFresnelFloor token now (fix round 283: the noon lake mirrors)");
check("the patch leaves the rest of the shader intact",
  patched.includes("#include <tonemapping_fragment>")
    && patched.includes("#include <fog_fragment>")
    && patched.includes("mirrorSampler"));

// --- 5. the ripple multipliers keep the surface fine and the wobble small --
// The add-on samples the ripple normals at worldXZ * size and the fastest
// visible tap divides by 103 (vendored shader, byte-pinned): one noise
// cell therefore spans 103 / (size * period) metres. Look review 281 round
// 2 measured wide horizontal smears at the old values; the cell must stay
// sub-metre and the distortion scale under 0.3 or the mirror wobble smears
// the reflected ridges again.
const waveSize = tokens.waveSize;
const rippleSize = waveSize * RIPPLE_SIZE_PER_WAVE_METRE;
const cellM = 103 / (rippleSize * RIPPLE_NOISE.period);
const distortionScale = waveSize * DISTORTION_PER_WAVE_METRE;
check("the ripple multipliers keep ripple cells sub-metre",
  cellM <= 1.2, `cell ${cellM.toFixed(2)} m at size ${rippleSize}`);
check("the ripple distortion scale stays under 0.3",
  distortionScale <= 0.3, `distortionScale ${distortionScale.toFixed(2)}`);

// --- 7. fine glittering ripples, no wide smears (look review round 4) -------
// Round 3 measured the ripples as wide horizontal smears, like blur over the
// mirror. The cell halves again (the size multiplier rises) and the normal
// map steepens (the strength rises), so the mirror breaks into small
// glittering facets while the lake stays glossy. Round 2's outline stays:
// the distortion cap above keeps the mirror wobble small. Look review 281
// round 5 finding 2: the round-4 facets bit only under the sun path; one
// more strength step carries the fine facets across the whole reflection,
// soft but visible everywhere (third and final word on the ripple axis).
check("the ripple cells are fine enough to glitter instead of smearing",
  cellM <= 0.5, `cell ${cellM.toFixed(2)} m at size ${rippleSize}`);
check("the ripple normal map carries steep facets, not a soft blur",
  RIPPLE_NOISE.strength >= 5, `strength ${RIPPLE_NOISE.strength}`);

// --- 8. the grazing mirror taps stay sharp ----------------------------------
// The round-2 five-tap blur grew to ten texels at grazing and overshot into
// the round-3 smear. The taps may only break single-texel steps: the grazing
// radius stays a few texels over the base.
check("the grazing mirror taps stay sharp",
  MIRROR_TAP_BASE_TEXELS <= 2 && MIRROR_TAP_GRAZE_TEXELS <= 4,
  `base ${MIRROR_TAP_BASE_TEXELS}, graze ${MIRROR_TAP_GRAZE_TEXELS} texels`);

// --- 9. the distortion grows with distance (look review round 4 finding 2) ---
// The mirrored hills cut as one hard dark mass with a crisp jagged top edge.
// The patched distortion term grows with camera distance so the far hill
// line blurs and merges into the water, capped so the far water cannot
// dissolve into noise. The constants ride the namespace (see header).
const { DIST_GROWTH_PER_METRE: distPerMetre, DIST_GROWTH_CAP: distCap } = mirrorShaderModule;
const distFactor = (d) => 0.001 + 1 / d + Math.min(d * (distPerMetre ?? 0), distCap ?? 0);
check("the patched distortion grows with distance and stays capped",
  Number.isFinite(distPerMetre) && distPerMetre > 0
    && Number.isFinite(distCap) && distCap > 0 && distCap < 2
    && distFactor(100) >= 3 * distFactor(10)
    && Math.min(1e4 * distPerMetre, distCap) === distCap
    && patched.includes("min( distance *"),
  `per-metre ${distPerMetre}, cap ${distCap}, far/near ${(distFactor(100) / distFactor(10)).toFixed(1)}x`);

// --- 10-12. the round-6 look pins (look review round 6, fix round 6) --------
// The constants arrive with this suite; before the patch wires them the
// namespace reads return undefined and the pins fail loudly (header note).
const { fmt: fmtGlsl, MIRROR_NEAR_FRUSTUM_BLEND: frustBlend,
  MIRROR_NEAR_MIRROR_CUT: nearCut, MIRROR_NEAR_GATE_START_M: nearStart,
  MIRROR_NEAR_GATE_FULL_M: nearFull, MIRROR_NEAR_BODY_MIX: nearBody,
  SHORE_FAR_GATE_START_M: farStart, SHORE_FAR_GATE_FULL_M: farFull,
  SHORE_FEATHER_FAR_BOOST: farBoost,
  SHORE_BLEND_WIDTH_M: blendWidth, SHORE_BLEND_WEIGHT: blendWeight,
  SHORE_INNER_WEIGHT: innerWeight, SHORE_INNER_BAND_M: innerBand,
  MIRROR_SHORE_CALM: shoreCalm } = mirrorShaderModule;
const ef = typeof fmtGlsl === "function" ? fmtGlsl : (v) => String(v);
check("GLSL floats print as clean literals",
  typeof fmtGlsl === "function"
    && ef(ADDON_TILT * MIRROR_TILT_MULTIPLIER) === "0.6"
    && patched.includes("vec3( 0.6, 1.0, 0.6 )")
    && !patched.includes("0.6000000000000001"),
  `tilt literal ${typeof fmtGlsl === "function" ? ef(ADDON_TILT * MIRROR_TILT_MULTIPLIER) : "fmt missing"}`);
check("the patch gates the mirror sample at the near water and at the frustum rim",
  Number.isFinite(frustBlend) && frustBlend > 0 && frustBlend <= 0.2
    && Number.isFinite(nearCut) && nearCut >= 0 && nearCut <= 1
    && Number.isFinite(nearStart) && Number.isFinite(nearFull)
    && nearStart > 0 && nearFull > nearStart
    && Number.isFinite(nearBody) && nearBody > 0 && nearBody <= 1
    && patched.includes("uniform vec3 uNearColor;")
    && patched.includes("float outRim = smoothstep( 0.0,")
    && patched.includes(`float outNear = 1.0 - smoothstep( ${ef(nearStart ?? 0)}, ${ef(nearFull ?? 0)}, distance );`)
    && patched.includes("float outFar = max( outRim, outNear );")
    && patched.includes("reflectionSample = mix( reflectionSample, uNearColor, outFar );")
    && patched.includes(`reflectance *= ( 1.0 - outFar * ${ef(nearCut ?? 0)} );`)
    && patched.includes(`outgoingLight = mix( outgoingLight, uNearColor, outNear * ${ef(nearBody ?? 0)} );`),
  `rim ${frustBlend}, cut ${nearCut}, near ${nearStart}-${nearFull}, body ${nearBody}`);
check("the shore feather widens with distance and a warm band closes the far waterline",
  Number.isFinite(farStart) && Number.isFinite(farFull)
    && farStart > 0 && farFull > farStart
    && Number.isFinite(farBoost) && farBoost >= 1 && farBoost <= 6
    && patched.includes(`mix( 1.0, ${ef(farBoost ?? 0)}, smoothstep( ${ef(farStart ?? 0)}, ${ef(farFull ?? 0)}, distance ) )`)
    && (patched.match(/\* farBoost;/g) ?? []).length >= 2
    && Number.isFinite(blendWidth) && blendWidth > 0 && blendWidth <= 8
    && Number.isFinite(blendWeight) && blendWeight > 0 && blendWeight <= 1
    && Number.isFinite(shoreCalm) && shoreCalm > 0 && shoreCalm < 1
    && patched.includes(`float farShore = exp( -( shoreD * shoreD ) / ( ${ef(blendWidth ?? 0)} * ${ef(blendWidth ?? 0)} ) ) * smoothstep( ${ef(farStart ?? 0)}, ${ef(farFull ?? 0)}, distance );`)
    && patched.includes(`distortion * mix( 1.0, ${ef(shoreCalm ?? 0)}, farShore )`)
    && patched.includes(`max( ${ef(blendWeight ?? 0)} * farShore, ${ef(innerWeight ?? 0)} * ( 1.0 - smoothstep( 0.0, ${ef(innerBand ?? 0)}, abs( shoreD ) ) ) )`)
    && Number.isFinite(mirrorShaderModule.MIRROR_SHORE_TAP_TEXELS)
    && mirrorShaderModule.MIRROR_SHORE_TAP_TEXELS > 0
    && patched.includes(`uTapGraze * tapG + ${ef(mirrorShaderModule.MIRROR_SHORE_TAP_TEXELS ?? 0)} * farShore;`),
  `feather ${farStart}-${farFull} x${farBoost}, band ${blendWidth} m @ ${blendWeight}, calm ${shoreCalm}`);
// 13. fix round 2 finding 4 (ticket 282): the mirror began reflecting the
//     grass band and the dark olive blades smeared the water near the far
//     shore. Inside the far shore band the reflection now softens toward
//     the warm shore tint, so the lit far shore reflects as a smooth warm
//     mirror with the grass contribution tinted warm.
const soften = mirrorShaderModule.MIRROR_GRASS_SOFTEN;
check("the far shore band softens the mirrored grass toward the warm shore tint",
  Number.isFinite(soften) && soften > 0 && soften <= 1
    && patched.includes(`reflectionSample = mix( reflectionSample, uShoreTint, ${ef(soften ?? 0)} * farShore );`),
  `soften=${soften}`);

// 13b. fix round 3 E (ticket 282 collar): the shallow waterline ring mirrored
//      the bright horizon glow at grazing incidence and read as a pale collar
//      round the whole lake. The distance-gated far soften left the near arcs
//      untouched, so the grazing SAMPLE now softens toward the shore tint
//      across the whole shore fade band (smoothstep over -fadeM..0 of the
//      mask distance), not only inside the far gate.
// 13c. fix round 6 (look 3, eighth listing): the pale rim survived the
//      sample soften because the OUTGOING light still kept 40 percent of the
//      bright grazing mirror at the level set (fade weight 0.6). The inner
//      term now tints the outgoing light to the soil tone at full weight over
//      a band centred on the level set reaching the feather on both sides, so
//      the waterline closes onto soil; the 0.6 ceiling outside it keeps the
//      mirror readable (water-mask pin).
const shoreInner = mirrorShaderModule.SHORE_INNER_WEIGHT;
const shoreInnerBand = mirrorShaderModule.SHORE_INNER_BAND_M;
check("the waterline band tints to soil at full weight (round 6 look 3)",
  Number.isFinite(shoreInner) && shoreInner >= 0.85 && shoreInner <= 1
    && Number.isFinite(shoreInnerBand) && shoreInnerBand > 0 && shoreInnerBand <= 3
    && patched.includes(`max( ${ef(blendWeight ?? 0)} * farShore, ${ef(shoreInner ?? 0)} * ( 1.0 - smoothstep( 0.0, ${ef(shoreInnerBand ?? 0)}, abs( shoreD ) ) ) )`),
  `inner weight ${shoreInner} over ${shoreInnerBand} m`);
const reflectSoften = mirrorShaderModule.SHORE_REFLECT_SOFTEN;
const { fadeM: pinFadeM } = SHORE_MASK;
check("the whole shore band softens the grazing mirror sample, not only the far gate",
  Number.isFinite(reflectSoften) && reflectSoften > 0 && reflectSoften <= 1
    && patched.includes(`reflectionSample = mix( reflectionSample, uShoreTint, ${ef(reflectSoften ?? 0)} * smoothstep( ${ef(-pinFadeM)}, 0.0, shoreD ) );`),
  `reflectSoften=${reflectSoften}`);

// 14. fix round 283 (look 2, 5 and 12): the per-palette sky-mirror share.
//     The dawn and noon lakes read as body colour only (brown mud, dark
//     charcoal) because the add-on's Fresnel floor mirrors little at mid
//     angles. The patch multiplies the reflectance by a uMirrorShare uniform
//     (clamped at 1 so the mix cannot overshoot); the scene writes the
//     sampled stop's token into it every frame.
const mirrorShareLine = "reflectance = min( reflectance * uMirrorShare, 1.0 );";
check("the patch carries the per-palette mirror share uniform and clamps the mix",
  patched.includes("uniform float uMirrorShare;")
    && patched.includes(mirrorShareLine)
    && patched.indexOf(mirrorShareLine) > patched.indexOf("reflectance *= ( 1.0 - outFar"),
  "the share must sit after the near-water cut and clamp at 1");

// --- 6. the masked waterline patch lands on the real vendor source --------
const SINGLE_SAMPLE =
  "vec3 reflectionSample = vec3( texture2D( mirrorSampler, mirrorCoord.xy / mirrorCoord.w + distortion ) );";
check("the patched source carries the masked waterline sampler",
  patched.includes("shoreMaskSampler")
    && patched.includes("uShoreTint")
    && !patched.includes(SINGLE_SAMPLE)
    && patched.includes("alpha * cover"),
  "the single hard-edge mirror sample must not survive the patch");

// --- 4. a foreign source is rejected loudly ----------------------------------
let threw = false;
try {
  patchMirrorFragmentGlsl("// a shader without the add-on's lines\nvoid main() {}");
} catch {
  threw = true;
}
check("patching a source without the add-on lines throws", threw,
  "a silent no-op would reinstate the broad sheen without a test failing");

if (failed) console.error(`${failed} check(s) failed`);
else console.log("mirror-shader.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;