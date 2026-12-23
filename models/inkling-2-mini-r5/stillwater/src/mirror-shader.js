// stillwater/src/mirror-shader.js — the Water add-on's look knobs as named
// multipliers (ticket 281, design review round 1).
//
// The design review measured the dusk water below the sun as one broad pale
// sheen: no narrow bright column ran from the far shore toward the eye under
// the sun core. The add-on's fragment shader answers with three compiled-in
// numbers — the specular exponent (100), the specular gain (2.0) and the
// normal-map tilt gain (1.5) that spreads the sheen. The vendored shader is
// byte-pinned (tests/vendor.test.mjs), so the fix is a guarded string
// substitution applied through the material's onBeforeCompile in water.js:
// a tighter, brighter specular lobe gathers the sun glints into a column,
// and the halved tilt narrows the ripple distortion the sheen spreads over.
//
// Every multiplier is named here once; water.js and the tests read these
// names. The substitution throws when the pinned vendor lines are gone, so
// a vendor update can never rot into a silent no-op.
//
// Look review 281 round 2 (fix round 3) added two more jobs to the patch:
// the ripple size/distortion multipliers moved here from water.js so the
// hermetic suite can pin their world scale, and the waterline mask — the
// feathered level set, the shore fade and the grazing-blurred mirror taps
// that remove the scalloped band and the straight-edged wedge.

import { SHORE_MASK, LAKE_EXTENT_M } from "./lake.js";

// The add-on's compiled-in values (vendor three-0.187.0 Water.js).
export const ADDON_SHINY = 100;
export const ADDON_SPECULAR = 2.0;
export const ADDON_TILT = 1.5;

// Design review round 1: strengthen the specular response to sunDirection
// (a 6x tighter lobe and a 2.5x brighter flash gather the glints under the
// sun) and narrow the ripple distortion (the tilt drops to 0.4, so the
// mirror wobble and the glint spread shrink with it). Still water, per the
// skill: the ripples stay visible, they just stop smearing the sun path.
export const MIRROR_SHINY_MULTIPLIER = 6;
export const MIRROR_SPECULAR_MULTIPLIER = 2.5;
export const MIRROR_TILT_MULTIPLIER = 0.4;

// The ripple uniforms read the waveSize token through these named
// multipliers (SKILL.md §8: still water; a distortion of 3+ looks like a
// rough sea). Look review 281 round 2 finding b measured wide horizontal
// smears at the round-1 values; round 3 measured the round-2 fix as smears
// again, because the cells were still wide and the taps blurred the mirror.
// The size rises again so one ripple cell is sub-half-metre and the mirror
// breaks into small glittering facets, while the distortion stays under
// 0.25 so the reflected ridges keep their outline. tests/mirror-shader.test.mjs
// pins both derived scales.
export const RIPPLE_SIZE_PER_WAVE_METRE = 110;
export const DISTORTION_PER_WAVE_METRE = 0.8;

// The ripple normal map spec: 256 px tiled over 8 cells, 5 octaves — the
// water recipe of SKILL.md §8 fed through the §6 tileable noise. The test
// suite reads period to derive the ripple cell size in metres. Round 4
// finding 1 asked for sharper facets: the strength steps 3 -> 4 so the
// normals carry steeper slopes and the glints read as discrete facets.
// Round 5 finding 2 (third and final word on the ripple axis): the round-4
// facets bit only under the sun path; one more step (4 -> 5) carries the
// fine facets across the WHOLE reflection — the mirror distortion reads
// soft but visible everywhere, glitter over the full surface with the
// mirrored shapes still readable.
export const RIPPLE_NOISE = Object.freeze({ size: 256, period: 8, octaves: 5, seed: 9, strength: 5 });

// The mirror taps of the waterline patch: at grazing angles one mirror
// texel covers metres of water, so the reflected shore silhouette
// quantizes into the scalloped steps and straight segments the review
// measured. Five taps over a radius that grows with grazing soften those
// steps into a smooth gradient. Look review 281 round 4 pulled the grazing
// term back from 10 to 3 texels: at ten texels the cross blur smeared the
// whole mirrored hill line into horizontal streaks (the round-3 finding).
// Three texels still break the single-texel steps without blurring the
// mirror. Texel counts; water.js divides by the reflection size to get uv
// radii.
export const MIRROR_TAP_BASE_TEXELS = 2;
export const MIRROR_TAP_GRAZE_TEXELS = 3;

// The distance growth of the mirror distortion (look review 281 round 4
// finding 2): the mirrored hills cut as one hard dark mass with a crisp
// jagged top edge, because the add-on's distortion term (0.001 + 1/distance)
// shrinks with distance and the far water mirrored without wobble. The
// patched term adds a growth that rises with camera distance and caps, so
// the far hill line blurs and merges into the water while the near water
// keeps its fine glitter. The cap keeps the farthest water from dissolving
// into noise.
export const DIST_GROWTH_PER_METRE = 0.02;
export const DIST_GROWTH_CAP = 1.2;

// The Fresnel floor (look review 281 round 2 finding a: "mirrored shapes
// stay readable"): the add-on's rf0 0.02 mirrors the scene only at grazing
// angles, so at mid viewing angles the water is pure body colour and the
// mirrored hills and sky vanish. A 0.18 floor keeps a readable mirror at
// mid angles over the dark body tone, as target-water.jpg shows its cloud
// reflections sitting in near-black water; above it the grazing ramp is
// unchanged, so the sun path and the horizon still dominate.
export const MIRROR_FRESNEL_FLOOR = 0.18;

// The mirror frustum gate (look review 281 round 6 finding 2): the mirror
// texture only covers the mirror camera's cone. Steep water at the very
// bottom of the frame reflects above that cone, and the sample clamps to the
// rim texel. Beyond the rim the gate fades the sample to the dark near-shore
// tone and cuts the mirror weight.
export const MIRROR_NEAR_FRUSTUM_BLEND = 0.02; // uv margin past the rim over which the gate closes
export const MIRROR_NEAR_MIRROR_CUT = 0.55; // share of the mirror weight the gate removes at full close
// The near-water gate (the same finding, the blotch's real cause): the steep
// near-middle water mirrors the upper sky veil — a lavender-blue blotch that
// matches nothing reflected above it. Inside the gate span the sample fades
// to the dark near-shore tone, the mirror weight cuts and the body mixes
// toward it, so the near water reads dark and clear; beyond the full
// distance the mirror is untouched, so the reflection grows only towards the
// horizon and the mirrored ridges stay readable (ref-target-water.jpg).
export const MIRROR_NEAR_GATE_START_M = 10;
export const MIRROR_NEAR_GATE_FULL_M = 26;
export const MIRROR_NEAR_BODY_MIX = 0.35;

// The far-shore blend (look review 281 round 6 finding 3): at the far shore
// (50 m and beyond) the mirror compresses the bank band to a few texels and
// the grazing sample serrates the water-land line into a jagged aliased edge
// with a hard dark border. Beyond this gate the feather and the warm fade
// widen up to the boost, the ripple distortion calms, the cross blur grows,
// and the fade weight rises, so the far waterline closes in a soft blended
// band. The nearer side lobes stay on the round-5 thin warm transition:
// gating everything here keeps the pale band off them.
export const SHORE_FAR_GATE_START_M = 30;
export const SHORE_FAR_GATE_FULL_M = 50;
export const SHORE_FEATHER_FAR_BOOST = 3;
export const SHORE_BLEND_WIDTH_M = 5; // metres each side of the level set the band reaches
export const SHORE_BLEND_WEIGHT = 0.35; // fade weight at the level set inside the band
export const MIRROR_SHORE_CALM = 0.2; // share of the ripple distortion left inside the band
// The extra cross-blur texels inside the far band: a wider cross blur
// averages the comb away; outside it the taps stay at the sharp grazing
// radius.
export const MIRROR_SHORE_TAP_TEXELS = 6;

// The exact lines the pinned vendored shader carries (leading whitespace
// excluded; the substitution keeps everything else byte-identical).
const SUNLIGHT_PATTERN = "sunLight( surfaceNormal, eyeDirection, 100.0, 2.0, 0.5,";
const TILT_PATTERN = "noise.xzy * vec3( 1.5, 1.0, 1.5 )";
const WATER_COLOR_PATTERN = "uniform vec3 waterColor;";
const SINGLE_SAMPLE_PATTERN =
  "vec3 reflectionSample = vec3( texture2D( mirrorSampler, mirrorCoord.xy / mirrorCoord.w + distortion ) );";
const DISTORTION_PATTERN =
  "vec2 distortion = surfaceNormal.xz * ( 0.001 + 1.0 / distance ) * distortionScale;";
const ALPHA_PATTERN = "gl_FragColor = vec4( outgoingLight, alpha );";
const RF0_PATTERN = "float rf0 = 0.02;";
const REFLECTANCE_PATTERN =
  "float reflectance = rf0 + ( 1.0 - rf0 ) * pow( ( 1.0 - theta ), 5.0 );";

// GLSL float formatting: integers keep a decimal point, fractions round to
// a clean literal (code review round 6 nit: 1.5 * 0.4 printed
// 0.6000000000000001 into the shader; toPrecision(12) erases the binary
// float dust and keeps every intended digit).
export function fmt(v) {
  const r = Number(v.toPrecision(12));
  return Number.isInteger(r) ? `${r}.0` : String(r);
}

function replaceOnce(source, pattern, replacement) {
  const at = source.indexOf(pattern);
  if (at === -1) {
    throw new Error(
      `mirror-shader: the vendored Water shader no longer contains ${JSON.stringify(pattern)} — `
      + "the byte-pin has moved; re-check vendor/three-0.187.0/jsm/objects/Water.js");
  }
  if (source.indexOf(pattern, at + pattern.length) !== -1) {
    throw new Error(`mirror-shader: ${JSON.stringify(pattern)} occurs more than once — refusing to guess`);
  }
  return source.slice(0, at) + replacement + source.slice(at + pattern.length);
}

// Applies the named multipliers and the waterline mask to a Water add-on
// fragment shader source. Returns the patched source; throws when a pinned
// line is missing or ambiguous, so the patch can never fail silently.
export function patchMirrorFragmentGlsl(glsl) {
  const shiny = fmt(ADDON_SHINY * MIRROR_SHINY_MULTIPLIER);
  const spec = fmt(ADDON_SPECULAR * MIRROR_SPECULAR_MULTIPLIER);
  const tilt = fmt(ADDON_TILT * MIRROR_TILT_MULTIPLIER);
  let out = replaceOnce(glsl, SUNLIGHT_PATTERN,
    `sunLight( surfaceNormal, eyeDirection, ${shiny}, ${spec}, 0.5,`);
  out = replaceOnce(out, TILT_PATTERN,
    `noise.xzy * vec3( ${tilt}, 1.0, ${tilt} )`);
  out = replaceOnce(out, RF0_PATTERN, `float rf0 = ${fmt(MIRROR_FRESNEL_FLOOR)};`);
  // Round-6 finding 2: the gate cuts the mirror weight where the sample
  // closed, so the reflection grows only towards the horizon.
  out = replaceOnce(out, REFLECTANCE_PATTERN,
    `${REFLECTANCE_PATTERN}
					reflectance *= ( 1.0 - outFar * ${fmt(MIRROR_NEAR_MIRROR_CUT)} );`);
  // Finding 2 of round 4: the add-on's distortion shrinks with distance, so
  // the far water mirrored the hills without wobble and cut them as one hard
  // dark mass. The growth term rises with camera distance and caps, so the
  // mirrored hill line blurs and merges into the water.
  out = replaceOnce(out, DISTORTION_PATTERN,
    `vec2 distortion = surfaceNormal.xz * ( 0.001 + 1.0 / distance`
    + ` + min( distance * ${fmt(DIST_GROWTH_PER_METRE)}, ${fmt(DIST_GROWTH_CAP)} ) ) * distortionScale;`);
  // The waterline mask's uniforms ride beside the add-on's own.
  out = replaceOnce(out, WATER_COLOR_PATTERN, `${WATER_COLOR_PATTERN}
				uniform sampler2D shoreMaskSampler;
				uniform vec3 uShoreTint;
				uniform float uShoreFade;
				uniform float uTapBase;
				uniform float uTapGraze;
				uniform vec3 uNearColor;`);
  // Finding b/c/d: the single hard sample becomes five grazing-blurred
  // taps. tapG is 1 where the eye grazes the surface (the shore zone) and
  // 0 overhead, so open water keeps a sharp mirror.
  out = replaceOnce(out, SINGLE_SAMPLE_PATTERN,
    `float tapG = clamp( 1.0 - max( dot( eyeDirection, surfaceNormal ), 0.0 ), 0.0, 1.0 );
					// Round-6 finding 3: shoreD drives the far band below, and
					// its gate calms the ripple distortion at the waterline.
					float shoreD = texture2D( shoreMaskSampler, worldPosition.xz / ${fmt(LAKE_EXTENT_M)} + 0.5 ).r;
					float farShore = exp( -( shoreD * shoreD ) / ( ${fmt(SHORE_BLEND_WIDTH_M)} * ${fmt(SHORE_BLEND_WIDTH_M)} ) ) * smoothstep( ${fmt(SHORE_FAR_GATE_START_M)}, ${fmt(SHORE_FAR_GATE_FULL_M)}, distance );
					vec2 tapUV = mirrorCoord.xy / mirrorCoord.w + distortion * mix( 1.0, ${fmt(MIRROR_SHORE_CALM)}, farShore );
					float tapR = uTapBase + uTapGraze * tapG + ${fmt(MIRROR_SHORE_TAP_TEXELS)} * farShore;
					vec3 reflectionSample = texture2D( mirrorSampler, tapUV ).rgb;
					reflectionSample += texture2D( mirrorSampler, tapUV + vec2( tapR, 0.0 ) ).rgb;
					reflectionSample += texture2D( mirrorSampler, tapUV - vec2( tapR, 0.0 ) ).rgb;
					reflectionSample += texture2D( mirrorSampler, tapUV + vec2( 0.0, tapR ) ).rgb;
					reflectionSample += texture2D( mirrorSampler, tapUV - vec2( 0.0, tapR ) ).rgb;
					reflectionSample *= 0.2;
					// Round-6 finding 2: beyond the mirror camera's cone the
					// sample clamps to the rim texel, and the steep near water
					// mirrors the upper sky veil into a lavender-blue blotch.
					// Both gates close the sample onto the dark near-shore tone;
					// inside them the mirror is untouched.
					vec2 tapOut = max( vec2( -tapUV.x, tapUV.x - 1.0 ), vec2( -tapUV.y, tapUV.y - 1.0 ) );
					float outRim = smoothstep( 0.0, ${fmt(MIRROR_NEAR_FRUSTUM_BLEND)}, max( tapOut.x, tapOut.y ) );
					float outNear = 1.0 - smoothstep( ${fmt(MIRROR_NEAR_GATE_START_M)}, ${fmt(MIRROR_NEAR_GATE_FULL_M)}, distance );
					float outFar = max( outRim, outNear );
					reflectionSample = mix( reflectionSample, uNearColor, outFar );`);
  // Findings c/d: the mask feathers the water out over the level set and
  // fades the mirror toward the shore tone inside fadeM, so the waterline
  // reads as one smooth irregular curve and the mirrored shore dirt
  // dissolves instead of seaming. The mask stores signed horizontal metres
  // to the level set (negative inside the lake) in a half-float red channel.
  const { featherM, fadeM } = SHORE_MASK;
  out = replaceOnce(out, ALPHA_PATTERN,
    `float farBoost = mix( 1.0, ${fmt(SHORE_FEATHER_FAR_BOOST)}, smoothstep( ${fmt(SHORE_FAR_GATE_START_M)}, ${fmt(SHORE_FAR_GATE_FULL_M)}, distance ) );
					float feather = ${fmt(featherM)} * farBoost;
					float fadeBand = ${fmt(fadeM)} * farBoost;
					float cover = 1.0 - smoothstep( -feather, feather, shoreD );
					float fade = max( smoothstep( -fadeBand, 0.0, shoreD ) * uShoreFade, ${fmt(SHORE_BLEND_WEIGHT)} * farShore );
					outgoingLight = mix( outgoingLight, uShoreTint, fade );
					// Round-6 finding 2: the near water's body takes the dark
					// shore tone, so the near water reads dark and clear instead
					// of mirroring the upper sky.
					outgoingLight = mix( outgoingLight, uNearColor, outNear * ${fmt(MIRROR_NEAR_BODY_MIX)} );
					gl_FragColor = vec4( outgoingLight, alpha * cover );`);
  return out;
}
