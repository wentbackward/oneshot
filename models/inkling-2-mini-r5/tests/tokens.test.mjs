#!/usr/bin/env node
// tokens.test.mjs — stillwater/src/design/tokens.js is the ONE token file
// (ticket #279). Hermetic node test, run by the sandbox gate.
//
// The oracle proves shape, ranges and the pinned UI values. It never proves
// spec coverage beyond the one ledger row.
//
// Asserts:
//   - every group (and nested group) is Object.isFrozen;
//   - every leaf is a finite number, a #rrggbb string, or a non-empty string
//     / array of numbers as specified;
//   - the pinned groups carry exactly the pinned keys and values;
//   - the shell group (ticket #286): the start panel and pause menu
//     geometry, pinned exactly;
//   - tapTarget: the exit chip's minimum tap height, >= 44 px (the
//     accessibility floor of design review round 1) and pinned to 48,
//     on the 4 px scale (ticket #280);
//   - scene ranges (wind, waves, sway, water, walk, bob, fov, transitions);
//   - quality tiers: low < medium < high for grassCount and reflectionSize,
//     every value in its allowed band;
//   - the grass group (ticket #282): placement tolerances, blade shape and
//     the blade palette, every value in its band;
//   - the audio group (ticket #285): the sound-synthesis knobs, every
//     value in its band, the chirp decay under the 300 ms ticket cap and
//     the offline-proof subgroup present;
//   - the four `times` palettes carry every required key in its range.
//
// Run: node tests/tokens.test.mjs

const tokensUrl = new URL("../stillwater/src/design/tokens.js", import.meta.url);
let tokens;
try {
  ({ default: tokens } = await import(tokensUrl.href));
} catch (err) {
  console.error(`tokens.test: FAIL — cannot import the token file: ${err.message}`);
  process.exit(1);
}

const problems = [];
const fail = (msg) => problems.push(msg);

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isHex6 = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const isNonEmptyString = (v) => typeof v === "string" && v.length > 0;

function inRange(label, v, lo, hi) {
  if (!isNum(v)) return fail(`${label}: expected a finite number, got ${JSON.stringify(v)}`);
  if (v < lo || v > hi) fail(`${label}: ${v} outside [${lo}, ${hi}]`);
}

// Deep walk: calls fn(leafValue, dottedPath) for every non-object leaf.
function walkLeaves(obj, prefix, fn) {
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object") {
      if (Array.isArray(v)) fn(v, p);
      else walkLeaves(v, p, fn);
    } else {
      fn(v, p);
    }
  }
}

function frozenDeep(obj, prefix) {
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      if (!Object.isFrozen(v)) fail(`${p}: group is not frozen`);
      frozenDeep(v, p);
    }
  }
}

// Exact pinned-group check: same key set, same values.
function pinnedExact(label, obj, expected) {
  const got = Object.keys(obj).sort();
  const want = Object.keys(expected).sort();
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    fail(`${label}: keys ${JSON.stringify(got)} !== pinned ${JSON.stringify(want)}`);
    return;
  }
  for (const k of want) {
    if (obj[k] !== expected[k]) fail(`${label}.${k}: ${JSON.stringify(obj[k])} !== pinned ${JSON.stringify(expected[k])}`);
  }
}

// ---- module shape --------------------------------------------------------
if (tokens === undefined || tokens === null || typeof tokens !== "object") {
  console.error("tokens.test: FAIL — the module has no default object export");
  process.exit(1);
}

const REQUIRED_GROUPS = [
  "colours", "type", "typeFamilies", "spacing", "durations", "easing", "radii",
  "border", "shadow", "soundLevels", "birdScaleHz", "birdBand", "windSpeed",
  "waveSize", "swayPeriod", "waterLevel", "walkSpeed", "eyeHeight", "walkBob",
  "fov", "timeTransition", "quality", "grass", "times", "stars", "timeControl",
  "terrainRim", "terrainHaze", "audio", "shell",
];
for (const g of REQUIRED_GROUPS) {
  if (!(g in tokens)) fail(`missing group: ${g}`);
}

frozenDeep(tokens, "");

// ---- pinned UI values ----------------------------------------------------
pinnedExact("colours", tokens.colours ?? {}, { ink: "#0e1623", paper: "#eef2f7", caption: "#a9b5c6", accent: "#f4c26b" });
pinnedExact("type", tokens.type ?? {}, { display: 48, title: 32, subtitle: 20, body: 16, caption: 14 });
pinnedExact("spacing", tokens.spacing ?? {}, { xs: 4, sm: 8, md: 12, base: 16, lg: 24, xl: 32, "2xl": 48, "3xl": 64 });
pinnedExact("durations", tokens.durations ?? {}, { fast: 100, normal: 200, slow: 400 });
pinnedExact("radii", tokens.radii ?? {}, { panel: 8, control: 4 });
pinnedExact("soundLevels", tokens.soundLevels ?? {}, { master: 0.8, wind: 0.08, birds: 0.1 });
pinnedExact("fov", tokens.fov ?? {}, { default: 60, min: 45, max: 85, refAspect: 1.6, portraitMax: 74, portraitPitch: -4 });
if (tokens.border !== 1) fail(`border: ${JSON.stringify(tokens.border)} !== pinned 1`);

// ---- shell chrome geometry (ticket #286) ------------------------------------
// The start panel and pause menu: the dim layer share between scene and
// panel (design/ui.md), the hint's home seconds before its fade, the
// panel's maximum width and the accent focus-ring width (STANDARDS §4.3).
pinnedExact("shell", tokens.shell ?? {}, { dim: 0.55, hintHold: 6, panelWidth: 384, focusRing: 2 });
if ("shell" in tokens && !(tokens.shell.dim > 0 && tokens.shell.dim < 1)) {
  fail(`shell.dim: ${JSON.stringify(tokens.shell.dim)} must sit inside (0, 1)`);
}

// ---- touch target (design review round 1, ticket #280) --------------------
// The exit chip's minimum tap height. The floor is 44 px; the token grows
// it to the 4 px scale. The page writes it as the --tap-target property.
if (!("tapTarget" in tokens)) fail('missing token: "tapTarget"');
else {
  inRange("tapTarget", tokens.tapTarget, 44, 64);
  if (tokens.tapTarget !== 48) fail(`tapTarget: ${JSON.stringify(tokens.tapTarget)} !== pinned 48`);
}

// ---- strings -------------------------------------------------------------
if (!isNonEmptyString(tokens.easing)) fail("easing: expected a non-empty string");
else if (!tokens.easing.includes("cubic-bezier")) fail(`easing: does not contain cubic-bezier (${tokens.easing})`);
if (!isNonEmptyString(tokens.shadow)) fail("shadow: expected a non-empty string");
for (const fam of ["title", "reading"]) {
  const v = tokens.typeFamilies?.[fam];
  if (!isNonEmptyString(v)) fail(`typeFamilies.${fam}: expected a non-empty system-stack string`);
}

// ---- arrays --------------------------------------------------------------
const scale = tokens.birdScaleHz;
if (!Array.isArray(scale) || scale.length !== 5) fail(`birdScaleHz: expected 5 numbers, got ${JSON.stringify(scale)}`);
else scale.forEach((f, i) => inRange(`birdScaleHz[${i}]`, f, 300, 800));
const band = tokens.birdBand;
if (!Array.isArray(band) || band.length !== 2) fail(`birdBand: expected 2 numbers, got ${JSON.stringify(band)}`);
else band.forEach((t, i) => inRange(`birdBand[${i}]`, t, 0, 4));

// ---- sound synthesis (ticket #285) -------------------------------------------
// The wind bed and the dawn birds read every knob from this group; the
// bands are wide enough for retuning and tight enough to catch a stray
// decimal. The chirp decay ceiling is the ticket's 300 ms pin.
const audioGroup = tokens.audio;
if (!audioGroup || typeof audioGroup !== "object") {
  fail(`audio: expected a group, got ${JSON.stringify(audioGroup)}`);
} else {
  inRange("audio.defaultVolume", audioGroup.defaultVolume, 0, 1);
  inRange("audio.noiseSeconds", audioGroup.noiseSeconds, 1, 4);
  inRange("audio.windLowpassHz", audioGroup.windLowpassHz, 200, 1000);
  inRange("audio.gustRateHz", audioGroup.gustRateHz, 0.01, 0.5);
  inRange("audio.gustDepthHz", audioGroup.gustDepthHz, 10, 400);
  inRange("audio.breathMin", audioGroup.breathMin, 0.3, 0.9);
  inRange("audio.breathMax", audioGroup.breathMax, 0.9, 1);
  if (!(audioGroup.breathMin < audioGroup.breathMax)) {
    fail(`audio: breathMin ${audioGroup.breathMin} must sit under breathMax ${audioGroup.breathMax}`);
  }
  inRange("audio.chirpIntervalMin", audioGroup.chirpIntervalMin, 1, 5);
  inRange("audio.chirpIntervalMax", audioGroup.chirpIntervalMax, 5, 12);
  if (!(audioGroup.chirpIntervalMin < audioGroup.chirpIntervalMax)) {
    fail(`audio: chirpIntervalMin must sit under chirpIntervalMax`);
  }
  if (audioGroup.chirpBlipsMin !== 2) fail(`audio.chirpBlipsMin: ${audioGroup.chirpBlipsMin} !== pinned 2 (ticket #285)`);
  if (audioGroup.chirpBlipsMax !== 3) fail(`audio.chirpBlipsMax: ${audioGroup.chirpBlipsMax} !== pinned 3 (ticket #285)`);
  inRange("audio.chirpAttackMsMin", audioGroup.chirpAttackMsMin, 1, 10);
  inRange("audio.chirpAttackMsMax", audioGroup.chirpAttackMsMax, 10, 30);
  inRange("audio.chirpDecayMsMin", audioGroup.chirpDecayMsMin, 40, 200);
  inRange("audio.chirpDecayMsMax", audioGroup.chirpDecayMsMax, 200, 300);
  if (!(audioGroup.chirpDecayMsMax <= 300)) {
    fail(`audio.chirpDecayMsMax: ${audioGroup.chirpDecayMsMax} over the 300 ms ticket cap`);
  }
  inRange("audio.blipGapMs", audioGroup.blipGapMs, 10, 200);
  if (!isNonEmptyString(audioGroup.chirpWave)) fail("audio.chirpWave: expected a non-empty string");
  const offline = audioGroup.offline;
  if (!offline || typeof offline !== "object") {
    fail(`audio.offline: expected a subgroup, got ${JSON.stringify(offline)}`);
  } else {
    inRange("audio.offline.sampleRate", offline.sampleRate, 8000, 96000);
    inRange("audio.offline.seconds", offline.seconds, 0.5, 5);
    inRange("audio.offline.rampSeconds", offline.rampSeconds, 0.05, 0.3);
    inRange("audio.offline.chirpAtSeconds", offline.chirpAtSeconds, 0.1, Math.max(0.1, offline.seconds - offline.rampSeconds));
  }
}

// ---- scene singletons ----------------------------------------------------
inRange("windSpeed", tokens.windSpeed, 1, 10);
inRange("waveSize", tokens.waveSize, 0.1, 3);
inRange("swayPeriod", tokens.swayPeriod, 2, 8);
inRange("waterLevel", tokens.waterLevel, -5, 0);
inRange("walkSpeed", tokens.walkSpeed, 1, 5);
inRange("eyeHeight", tokens.eyeHeight, 1.4, 2.0);
inRange("timeTransition", tokens.timeTransition, 0.2, 2);
inRange("walkBob.amplitude", tokens.walkBob?.amplitude, 0.01, 0.08);
inRange("walkBob.period", tokens.walkBob?.period, 0.8, 2.5);

// ---- quality tiers -------------------------------------------------------
const q = tokens.quality ?? {};
if (q.default !== "low" && q.default !== "medium" && q.default !== "high") {
  fail(`quality.default: ${JSON.stringify(q.default)} is not one of low/medium/high`);
}
const TIERS = ["low", "medium", "high"];
for (const tier of TIERS) {
  const t = q[tier];
  if (t === undefined || t === null || typeof t !== "object") {
    fail(`quality.${tier}: missing tier group`);
    continue;
  }
  inRange(`quality.${tier}.grassCount`, t.grassCount, 10000, 150000);
  if (![128, 256, 512, 1024, 2048].includes(t.reflectionSize)) {
    fail(`quality.${tier}.reflectionSize: ${JSON.stringify(t.reflectionSize)} not in {128, 256, 512, 1024, 2048}`);
  }
  inRange(`quality.${tier}.drawDistance`, t.drawDistance, 150, 1200);
}
if (isNum(q.low?.grassCount) && isNum(q.medium?.grassCount) && isNum(q.high?.grassCount)) {
  if (!(q.low.grassCount < q.medium.grassCount && q.medium.grassCount < q.high.grassCount)) {
    fail(`quality: grassCount not increasing low < medium < high (${q.low.grassCount}, ${q.medium.grassCount}, ${q.high.grassCount})`);
  }
}
if (isNum(q.low?.reflectionSize) && isNum(q.medium?.reflectionSize) && isNum(q.high?.reflectionSize)) {
  if (!(q.low.reflectionSize < q.medium.reflectionSize && q.medium.reflectionSize < q.high.reflectionSize)) {
    fail(`quality: reflectionSize not increasing low < medium < high (${q.low.reflectionSize}, ${q.medium.reflectionSize}, ${q.high.reflectionSize})`);
  }
}

// ---- grass (ticket #282) ---------------------------------------------------
// The blade batch's design values: placement tolerances, blade shape and the
// blade palette. The ticket pins the numbers; the tokens name them so no
// literal hides in the scene modules.
const gr = tokens.grass ?? {};
inRange("grass.radius", gr.radius, 40, 120);
inRange("grass.dryMargin", gr.dryMargin, 0.05, 1); // floor 0.05 since fix round 3 E
inRange("grass.slopeMax", gr.slopeMax, 0.2, 1.5);
inRange("grass.recentreShare", gr.recentreShare, 0.1, 0.9);
inRange("grass.bladeWidth", gr.bladeWidth, 0.02, 0.2);
inRange("grass.bladeLength", gr.bladeLength, 0.5, 2);
if (!Number.isInteger(gr.bladeSegments) || gr.bladeSegments < 1 || gr.bladeSegments > 8) {
  fail(`grass.bladeSegments: ${JSON.stringify(gr.bladeSegments)} is not an integer in 1..8`);
}
inRange("grass.bladeBend", gr.bladeBend, 0, 0.5);
inRange("grass.rootSink", gr.rootSink, 0, 0.2);
inRange("grass.heightMin", gr.heightMin, 0.2, 1);
inRange("grass.heightMax", gr.heightMax, 0.3, 2.5);
if (isNum(gr.heightMin) && isNum(gr.heightMax) && !(gr.heightMin < gr.heightMax)) {
  fail(`grass: heightMin ${gr.heightMin} must stay under heightMax ${gr.heightMax}`);
}
inRange("grass.widthScaleMin", gr.widthScaleMin, 0.9, 2); // fix round 5 look 2: the width floor closes the foreground ground gaps
inRange("grass.widthScaleMax", gr.widthScaleMax, 0.5, 3);
if (isNum(gr.widthScaleMin) && isNum(gr.widthScaleMax) && !(gr.widthScaleMin <= gr.widthScaleMax)) {
  fail(`grass: widthScaleMin ${gr.widthScaleMin} must stay under widthScaleMax ${gr.widthScaleMax}`);
}
for (const key of ["rootColor", "tipColor", "rimColor"]) {
  if (!isHex6(gr[key])) fail(`grass.${key}: ${JSON.stringify(gr[key])} is not a #rrggbb string`);
}
inRange("grass.hueMin", gr.hueMin, 0, 1);
inRange("grass.hueSpan", gr.hueSpan, 0, 0.2);
inRange("grass.saturation", gr.saturation, 0, 1);
inRange("grass.lightnessBase", gr.lightnessBase, 0, 1);
inRange("grass.lightnessSpan", gr.lightnessSpan, 0, 0.28); // fix round 5 look 4: the per-blade contrast cap keeps mid-band clumps readable
inRange("grass.rimStrength", gr.rimStrength, 0, 2);
inRange("grass.backlitStrength", gr.backlitStrength, 0, 2);
inRange("grass.backlitPower", gr.backlitPower, 0.5, 3);
// Fix round 2 (review 282): the eight look literals that hid in grass.js
// move here by name — the one-place rule — plus the density-fade tokens
// the carpet and the hill fade need.
inRange("grass.normalUp", gr.normalUp, 0, 1);
inRange("grass.envMapIntensity", gr.envMapIntensity, 0, 2);
inRange("grass.rimHeightBase", gr.rimHeightBase, 0, 1);
inRange("grass.rimHeightGain", gr.rimHeightGain, 0, 1);
inRange("grass.gustPhaseRate", gr.gustPhaseRate, 0, 2);
inRange("grass.ampBase", gr.ampBase, 0, 0.2);
inRange("grass.ampGust", gr.ampGust, 0, 0.5);
inRange("grass.ampZ", gr.ampZ, 0, 0.3);
inRange("grass.radiusBias", gr.radiusBias, 0.6, 3);
inRange("grass.clumpFrequency", gr.clumpFrequency, 0.05, 1);
inRange("grass.clumpFloor", gr.clumpFloor, 0.6, 0.8); // the design review's 0.6 fill floor folds into the one band (fix round 5 nit 8)
inRange("grass.hillFadeStart", gr.hillFadeStart, 0.5, 8);
inRange("grass.hillFadeEnd", gr.hillFadeEnd, 4, 25);
inRange("grass.slopeFadeStart", gr.slopeFadeStart, 0.02, 1);
inRange("grass.hillSizeShrink", gr.hillSizeShrink, 0, 0.8);
inRange("grass.shoreFringeShare", gr.shoreFringeShare, 0.05, 0.4);
inRange("grass.shoreFringeMin", gr.shoreFringeMin, 0, 2);
inRange("grass.shoreFringeMax", gr.shoreFringeMax, 2, 8);
inRange("grass.shoreFringeWidth", gr.shoreFringeWidth, 1, 4);
// Fix round 4 (design advisories): the fringe inward-bias exponent leaves the
// grass.js literal for the token file, and the fringe height trim gets its
// name — lone blades must stay inside the carpet's reach over the water.
inRange("grass.shoreFringeBias", gr.shoreFringeBias, 1, 3);
inRange("grass.shoreFringeHeight", gr.shoreFringeHeight, 0.2, 1);
// Fix round 4 (lone blades): blade height couples to the clump tone so the
// density dips stay low; the coupling share stays under 0.8 so tuft edges
// never vanish.
inRange("grass.clumpHeightCoupling", gr.clumpHeightCoupling, 0, 0.8);
// Fix round 3 (review 282): the wildness, shade and distance-fade tokens.
// The design review asks the clump acceptance to fill bare earth: the floor
// never drops under 0.6 again.
inRange("grass.leanMax", gr.leanMax, 0, 1);
inRange("grass.curveSpread", gr.curveSpread, 0, 1);
inRange("grass.rootShade", gr.rootShade, 0, 1);
inRange("grass.pocketShade", gr.pocketShade, 0, 1);
inRange("grass.distanceFadeStart", gr.distanceFadeStart, 10, 20); // fix round 5 look 4: the far blend starts early enough to kill the mid-band sparkle
inRange("grass.distanceFadeEnd", gr.distanceFadeEnd, 40, 400);
if (isNum(gr.distanceFadeStart) && isNum(gr.distanceFadeEnd) && !(gr.distanceFadeStart < gr.distanceFadeEnd)) {
  fail(`grass: distanceFadeStart ${gr.distanceFadeStart} must stay under distanceFadeEnd ${gr.distanceFadeEnd}`);
}
if (!isHex6(gr.farMatColor)) fail(`grass.farMatColor: ${JSON.stringify(gr.farMatColor)} is not a #rrggbb string`);
if (isNum(gr.shoreFringeMin) && isNum(gr.shoreFringeMax) && !(gr.shoreFringeMin < gr.shoreFringeMax)) {
  fail(`grass: shoreFringeMin ${gr.shoreFringeMin} must stay under shoreFringeMax ${gr.shoreFringeMax}`);
}
if (isNum(gr.hillFadeStart) && isNum(gr.hillFadeEnd) && !(gr.hillFadeStart < gr.hillFadeEnd)) {
  fail(`grass: hillFadeStart ${gr.hillFadeStart} must stay under hillFadeEnd ${gr.hillFadeEnd}`);
}
// Fix round 6 (review 282): the sway, rim and clump constants moved out of
// grass.js into the token file with unchanged values, and the round-6 look
// levers (tip sheen, haze blend) join the bands. The moved numbers are
// pinned by equality in grass.test.mjs; the bands guard future retunes.
inRange("grass.phaseX", gr.phaseX, 0, 1);
inRange("grass.phaseZ", gr.phaseZ, 0, 1);
inRange("grass.swayZRate", gr.swayZRate, 0, 1.5);
inRange("grass.rimPower", gr.rimPower, 0.5, 5);
inRange("grass.clumpNoiseLo", gr.clumpNoiseLo, 0, 0.6);
inRange("grass.clumpNoiseHi", gr.clumpNoiseHi, 0.4, 1);
if (isNum(gr.clumpNoiseLo) && isNum(gr.clumpNoiseHi) && !(gr.clumpNoiseLo < gr.clumpNoiseHi)) {
  fail(`grass: clumpNoiseLo ${gr.clumpNoiseLo} must stay under clumpNoiseHi ${gr.clumpNoiseHi}`);
}
inRange("grass.tipSheenStart", gr.tipSheenStart, 0.2, 0.9);
// Fix round 283 (look 6, the night rim): the moon rim share of the grass rim
// at night — the cool edge light the target's silhouettes carry. 0 kills the
// moon rim, 1 coats the night carpet; the band keeps it a whisper.
inRange("grass.nightRimShare", gr.nightRimShare, 0, 1);
// Fix round 283 (look 4, the mid-band tuft tiling): the clump noise gains a
// domain warp so the tuft clumps go irregular, and a slow tuft noise drives
// per-clump scale, hue and yaw spread, so far-shore tufts stop repeating.
inRange("grass.clumpWarp", gr.clumpWarp, 0, 20);
inRange("grass.clumpWarpFrequency", gr.clumpWarpFrequency, 0.02, 0.6);
inRange("grass.tuftFrequency", gr.tuftFrequency, 0.02, 0.6);
inRange("grass.tuftSizeSpread", gr.tuftSizeSpread, 0, 0.6);
inRange("grass.tuftHueShift", gr.tuftHueShift, 0, 0.2);
inRange("grass.tuftYawSpin", gr.tuftYawSpin, 0, 3.2);
inRange("grass.hazeStart", gr.hazeStart, 20, 150);
inRange("grass.hazeEnd", gr.hazeEnd, 80, 400);
if (isNum(gr.hazeStart) && isNum(gr.hazeEnd) && !(gr.hazeStart < gr.hazeEnd)) {
  fail(`grass: hazeStart ${gr.hazeStart} must stay under hazeEnd ${gr.hazeEnd}`);
}
inRange("grass.hazeMix", gr.hazeMix, 0, 1);
if (isNum(gr.slopeFadeStart) && isNum(gr.slopeMax) && !(gr.slopeFadeStart < gr.slopeMax)) {
  fail(`grass: slopeFadeStart ${gr.slopeFadeStart} must stay under slopeMax ${gr.slopeMax}`);
}

// ---- times of day ----------------------------------------------------------
const TIME_KEYS = ["dawn", "noon", "dusk", "night"];
const times = tokens.times ?? {};
for (const key of Object.keys(times)) {
  if (!TIME_KEYS.includes(key)) fail(`times: unexpected palette "${key}"`);
}
const TIME_REQUIRED = [
  "sunElevation", "sunAzimuth", "skyTurbidity", "skyRayleigh", "skyMie", "skyG",
  "exposure", "sunColor", "hemiSkyColor", "hemiGroundColor", "fogColor", "waterColor",
  "sunIntensity", "hemiIntensity", "fogDistance", "moonElevation", "moonAzimuth",
];
// Ticket #283: the four palettes carry ONE unified key set. sampleTimes
// interpolates every number and colour between the adjacent stops, so a key
// missing from one stop would break the sampler: the shared keys below are
// required in EVERY stop (the design advisory that named envIntensity and
// the vignette per time of day folds into this set).
const TIME_SHARED = [
  "sunDiscElevation", "cloudCoverage", "cloudDensity", "cloudColor", "cloudCeilingDegrees",
  "skyHorizonColor", "skyMidColor", "skyZenithColor",
  "skyMidDegrees", "skyZenithStartDegrees", "skyZenithDegrees",
  "sunCoreColor", "sunCoreHotColor", "sunCoreDegrees", "sunHaloDegrees", "sunHaloIntensity",
  "sunCoreIntensity", "sunGlowDegrees", "sunGlowIntensity", "sunSeedIntensity",
  "waterShoreTint", "waterShoreFade", "waterNearColor",
  "meadowLightColor",
  "envIntensity", "bloomStrength", "bloomRadius", "vignetteStrength", "vignetteSize",
  // Fix round 283 (the bundled look/design round): the per-palette water
  // mirror share and ripple chop (the noon and dawn lakes must mirror, and
  // the night moon path must break into shards), the per-palette ridge haze
  // mix (the milk-mint noon cards came from one global mix), and the per-
  // palette ground tint (the night terrain under the grass read pale).
  "waterMirrorShare", "waterChop", "ridgeHazeMix", "groundTint",
  // Fix round 283 (the bundled eight-cluster round): the per-stop mist
  // strength (the dawn low mist band over the water), the per-stop water
  // Fresnel floor (the noon lake mirrors as a blue mirror, the dusk keeps
  // its reviewed 0.18) and the per-stop tip-green share (the grass palette
  // lever: the tip blends toward the palette meadow light at the green
  // stops, stays gold at dusk).
  "mistStrength", "waterFresnelFloor", "meadowTipGreen", "waterBodyFill", "groundTintReach",
];
for (const t of TIME_KEYS) {
  const g = times[t];
  if (g === undefined || g === null || typeof g !== "object") {
    fail(`times.${t}: missing palette group`);
    continue;
  }
  const want = [...TIME_REQUIRED, ...TIME_SHARED].sort();
  const got = Object.keys(g).sort();
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    fail(`times.${t}: key set differs from the unified set (missing ${want.filter((k) => !got.includes(k)).join(",") || "-"}, extra ${got.filter((k) => !want.includes(k)).join(",") || "-"})`);
  }
  for (const k of Object.keys(g)) {
    if (!want.includes(k)) fail(`times.${t}: unexpected key "${k}"`);
  }
  for (const k of TIME_REQUIRED) {
    if (!(k in g)) fail(`times.${t}: missing key "${k}"`);
  }
  for (const k of TIME_SHARED) {
    if (k === "sunCoreColor" || k === "sunCoreHotColor" || k === "skyHorizonColor"
      || k === "skyMidColor" || k === "skyZenithColor"
      || k === "cloudColor" || k === "waterShoreTint"
      || k === "waterNearColor" || k === "meadowLightColor" || k === "groundTint") {
      if (!isHex6(g[k])) fail(`times.${t}.${k}: ${JSON.stringify(g[k])} is not a #rrggbb string`);
    } else if (k === "cloudCeilingDegrees") {
      // Look review 281 round 1: the cloud layer hugs the horizon and is gone
      // by the ceiling; below 8 deg it would sit on the ridge, above 40 deg it
      // would repaint the upper sky the target keeps bare.
      inRange(`times.${t}.${k}`, g[k], 8, 40);
    } else if (k === "skyMidDegrees") {
      // The altitude the mid (gold at dusk) stop completes its rise to: below
      // 4 deg the gold band would swallow the horizon line, above 40 deg the
      // upper sky would never reach its zenith colour.
      inRange(`times.${t}.${k}`, g[k], 4, 40);
    } else if (k === "skyZenithStartDegrees") {
      // Where the zenith ramp starts: it must begin BELOW skyMidDegrees so
      // the two smoothstep ranges overlap and the tones melt (fix round 283:
      // disjoint ranges step).
      inRange(`times.${t}.${k}`, g[k], 0, 50);
    } else if (k === "skyZenithDegrees") {
      inRange(`times.${t}.${k}`, g[k], 20, 89);
    } else if (k === "sunSeedIntensity") {
      // The additive bloom seed: zero keeps a stop out of the bloom pass
      // (night must not bloom); the ceiling stays under the ACES white of the
      // smallest exposure so the seed reads as a glow, not a floodlight.
      inRange(`times.${t}.${k}`, g[k], 0, 40);
    } else if (k === "sunCoreDegrees") {
      inRange(`times.${t}.${k}`, g[k], 0.5, 5);
    } else if (k === "sunHaloDegrees") {
      inRange(`times.${t}.${k}`, g[k], 2, 30);
    } else if (k === "sunHaloIntensity") {
      inRange(`times.${t}.${k}`, g[k], 0.2, 3);
    } else if (k === "sunCoreIntensity") {
      // Round 8: the core radiance sits BELOW the bloom threshold so the disc
      // body does not bloom back to milk; the range stays wide.
      inRange(`times.${t}.${k}`, g[k], 0, 60);
    } else if (k === "cloudCoverage" || k === "cloudDensity") {
      inRange(`times.${t}.${k}`, g[k], 0, 1);
    } else if (k === "waterShoreFade") {
      inRange(`times.${t}.${k}`, g[k], 0, 1);
    } else if (k === "waterMirrorShare" || k === "waterChop") {
      // The mirror share lifts the Fresnel mix towards the sky mirror; the
      // chop lifts the ripple distortion. Both sit at 1 on the reviewed
      // dusk stop and rise on the stops the fix round asks to carry more.
      inRange(`times.${t}.${k}`, g[k], 0.5, 2.5);
    } else if (k === "ridgeHazeMix") {
      // The per-palette share of the live fog tint the far slopes mix to:
      // 0 keeps every ridge its own albedo, 1 dissolves them into the haze.
      inRange(`times.${t}.${k}`, g[k], 0, 1);
    } else if (k === "sunDiscElevation") {
      // The visible disc elevation: the same band as the key elevation; at
      // night the disc rests under the horizon.
      inRange(`times.${t}.${k}`, g[k], -5, 60);
    } else if (k === "sunGlowDegrees") {
      // Ticket #283 banked debt: the wide warm wash around the disc; below
      // 8 deg it would hug the disc, above 60 deg it would dome the sky.
      inRange(`times.${t}.${k}`, g[k], 8, 60);
    } else if (k === "sunGlowIntensity") {
      inRange(`times.${t}.${k}`, g[k], 0, 1);
    } else if (k === "bloomStrength" || k === "vignetteStrength") {
      // Post-chain knobs (design review round 1): a strength is a 0-1 mix.
      inRange(`times.${t}.${k}`, g[k], 0, 1);
    } else if (k === "bloomRadius") {
      inRange(`times.${t}.${k}`, g[k], 0, 1);
    } else if (k === "vignetteSize") {
      // The vignette fades from uSize towards uSize - 0.45; the size must
      // stay above the fade width or the corner darkening vanishes.
      inRange(`times.${t}.${k}`, g[k], 0.5, 1.5);
    } else if (k === "envIntensity") {
      // Round 5: the environment bake moved into the dusk tokens as a named
      // fill — a fill, never a second sun.
      inRange(`times.${t}.${k}`, g[k], 0.3, 0.8);
    } else if (k === "mistStrength" || k === "waterFresnelFloor" || k === "meadowTipGreen") {
      // The three fix-round levers are 0..1 mixes: mist share over the
      // water, the Fresnel floor the mirror sample rides, and the share of
      // the blade tip that blends toward the palette meadow light.
      inRange(`times.${t}.${k}`, g[k], 0, 1);
    } else if (k === "groundTintReach") {
      // The ground-tint reach in view metres (fix round 283 clusters 3/5):
      // dawn carries the rose across the visible land; night keeps the
      // reviewed short reach so the lifted fill carries the hills.
      inRange(`times.${t}.${k}`, g[k], 1, 1000);
    } else if (k === "waterBodyFill") {
      // The water-body fill (fix round 283 cluster 2): the add-on's body
      // carries no ambient term, so the per-stop share lifts the body
      // toward the token blue; above ~2 the lake would paint flat token.
      inRange(`times.${t}.${k}`, g[k], 0, 2);
    } else {
      inRange(`times.${t}.${k}`, g[k], 0, 20);
    }
  }
  // Ticket #280 tick round (review S3): the cloud values moved out of
  // scene.js into the dusk tokens. They are required for dusk and pinned to
  // the sanctioned values — the move carries no behaviour change.
  if (t === "dusk") {
    if (!("cloudCoverage" in g)) fail('times.dusk: missing key "cloudCoverage"');
    else if (g.cloudCoverage !== 0.16) fail(`times.dusk.cloudCoverage: ${JSON.stringify(g.cloudCoverage)} !== pinned 0.16`);
    if (!("cloudDensity" in g)) fail('times.dusk: missing key "cloudDensity"');
    else if (g.cloudDensity !== 0.35) fail(`times.dusk.cloudDensity: ${JSON.stringify(g.cloudDensity)} !== pinned 0.35`);
    // Look review 281 round 2 (fix round 3): the waterline mask's shore tone
    // and fade weight join the unified set; ticket 283 fix round replaced the
    // stacked sky shells with the one gradient dome, whose three stops and
    // two ramp altitudes are required for dusk too.
    for (const k of ["waterShoreTint", "waterShoreFade",
      "skyHorizonColor", "skyMidColor", "skyZenithColor",
      "skyMidDegrees", "skyZenithStartDegrees", "skyZenithDegrees",
      // Look review 281 round 6 finding 2: the tone the gated mirror sample
      // fades to beyond the reflection frustum (the dark near-shore water).
      "waterNearColor"]) {
      if (!(k in g)) fail(`times.dusk: missing key "${k}" (look review 281 round 2)`);
    }
    // Ticket #283: bloomThreshold is gone — the ticket pins the bloom
    // threshold to the sampled exposure (2.5 / exposure, SKILL.md §11) on
    // every frame the time changes; tests/dusk-light.test.mjs carries the
    // disc-stays-out-of-the-bloom pin against that formula.
    // Design review round 1 (ticket 280): the post-chain knobs left the
    // anonymous literals of scene.js for the dusk tokens. The move carries
    // the reviewed values unchanged — no behaviour change.
    if (!("bloomStrength" in g)) fail('times.dusk: missing key "bloomStrength"');
    else if (g.bloomStrength !== 0.25) fail(`times.dusk.bloomStrength: ${JSON.stringify(g.bloomStrength)} !== pinned 0.25`);
    if (!("bloomRadius" in g)) fail('times.dusk: missing key "bloomRadius"');
    // Look review 281 round 1 tightened the radius from the pinned 0.12:
    // the wide ring smeared the bright horizon into a pale wash over the
    // sky. The pin follows the sanctioned value.
    else if (g.bloomRadius !== 0.05) fail(`times.dusk.bloomRadius: ${JSON.stringify(g.bloomRadius)} !== pinned 0.05`);
    if (!("vignetteStrength" in g)) fail('times.dusk: missing key "vignetteStrength"');
    else if (g.vignetteStrength !== 0.22) fail(`times.dusk.vignetteStrength: ${JSON.stringify(g.vignetteStrength)} !== pinned 0.22`);
    if (!("vignetteSize" in g)) fail('times.dusk: missing key "vignetteSize"');
    else if (g.vignetteSize !== 0.8) fail(`times.dusk.vignetteSize: ${JSON.stringify(g.vignetteSize)} !== pinned 0.8`);
  }
  inRange(`times.${t}.sunElevation`, g.sunElevation, -5, 60);
  inRange(`times.${t}.sunAzimuth`, g.sunAzimuth, 0, 360);
  inRange(`times.${t}.skyTurbidity`, g.skyTurbidity, 1, 10);
  inRange(`times.${t}.skyRayleigh`, g.skyRayleigh, 0.5, 4);
  // Look review round 4: at the saddle-resting sun elevation the sky's own
  // Mie glow clipped to white at 0.001; the clean value sits near 0.0003, so
  // the floor opens to 0.0002.
  inRange(`times.${t}.skyMie`, g.skyMie, 0.0002, 0.02);
  inRange(`times.${t}.skyG`, g.skyG, 0.7, 0.9);
  inRange(`times.${t}.exposure`, g.exposure, 0.2, 1.2);
  inRange(`times.${t}.sunIntensity`, g.sunIntensity, 0, 8);
  inRange(`times.${t}.hemiIntensity`, g.hemiIntensity, 0, 2.5);
  inRange(`times.${t}.fogDistance`, g.fogDistance, 100, 2000);
  inRange(`times.${t}.moonElevation`, g.moonElevation, 0, 60);
  inRange(`times.${t}.moonAzimuth`, g.moonAzimuth, 0, 360);
  for (const c of ["sunColor", "hemiSkyColor", "hemiGroundColor", "fogColor", "waterColor"]) {
    if (!isHex6(g[c])) fail(`times.${t}.${c}: ${JSON.stringify(g[c])} is not a #rrggbb string`);
  }
}

// ---- the eight-cluster round's cross-stop relations -------------------------
// The look review measured the levers per stop; the relations below are the
// regression pins: the dawn carries mist and a rose ground, the noon lifts
// its water mirror floor above the reviewed dusk, and the dusk grass tip
// stays gold (zero tip-green share) while the noon tip leans green.
{
  const dawn = times.dawn, noon = times.noon, dusk = times.dusk, night = times.night;
  if (dawn.mistStrength < 0.3) fail(`times.dawn.mistStrength: ${dawn.mistStrength} < 0.3 — the dawn mist band over the water must carry`);
  if (night.mistStrength > dawn.mistStrength) fail(`times.night.mistStrength: ${night.mistStrength} must stay under the dawn mist`);
  if (!(noon.waterFresnelFloor > dusk.waterFresnelFloor)) {
    fail(`times.noon.waterFresnelFloor: ${noon.waterFresnelFloor} must lift above the dusk ${dusk.waterFresnelFloor} — the noon lake is a blue mirror`);
  }
  if (dusk.meadowTipGreen !== 0) fail(`times.dusk.meadowTipGreen: ${dusk.meadowTipGreen} !== 0 — the dusk gold tips stay`);
  if (!(noon.meadowTipGreen >= 0.6)) fail(`times.noon.meadowTipGreen: ${noon.meadowTipGreen} < 0.6 — the noon carpet reads green`);
  const dh = dawn.hemiSkyColor.replace("#", "");
  if (!(parseInt(dh.slice(0, 2), 16) > parseInt(dh.slice(2, 4), 16) && parseInt(dh.slice(0, 2), 16) > parseInt(dh.slice(4, 6), 16))) {
    fail(`times.dawn.hemiSkyColor: ${dawn.hemiSkyColor} — the dawn fill must carry the rose light`);
  }
  if (dawn.groundTint === "#ffffff") fail(`times.dawn.groundTint: the dawn ground tint must carry the palette rose, not white`);
}

// Code review round 6 SHOULD 1: the ramp pairs feed GLSL smoothstep(edge0,
// edge1, alt); with edge0 >= edge1 the ramp is undefined and the band can
// render arbitrarily. The gradient dome's two ramps must stay ordered AND
// overlapping (fix round 283: disjoint ranges step instead of melting).
for (const t of TIME_KEYS) {
  const g = times[t];
  if (g === undefined || g === null || typeof g !== "object") continue;
  for (const [start, top] of [["skyZenithStartDegrees", "skyMidDegrees"],
    ["skyMidDegrees", "skyZenithDegrees"]]) {
    if (!(start in g) || !(top in g)) continue;
    if (!(g[start] < g[top])) {
      fail(`times.${t}: ${start} (${g[start]}) must stay below ${top} (${g[top]}) — an inverted or disjoint smoothstep pair renders arbitrarily`);
    }
  }
}

// ---- stars, time control and terrain rim (ticket #283) ----------------------
const st = tokens.stars ?? {};
if (!Number.isInteger(st.count) || st.count < 1000 || st.count > 20000) {
  fail(`stars.count: ${JSON.stringify(st.count)} is not an integer in 1000..20000`);
}
inRange("stars.size", st.size, 0.5, 4);
// Fix round 283 (look 5): the field varies in size and magnitude, correlated
// and dim-biased; the bands keep the variation inside a readable star field.
inRange("stars.magnitudeFloor", st.magnitudeFloor, 0, 1);
inRange("stars.magnitudeSpan", st.magnitudeSpan, 0, 1);
if (isNum(st.magnitudeFloor) && isNum(st.magnitudeSpan)
  && !(st.magnitudeFloor + st.magnitudeSpan <= 1.0001)) {
  fail(`stars: magnitudeFloor ${st.magnitudeFloor} + magnitudeSpan ${st.magnitudeSpan} must stay at or under 1`);
}
inRange("stars.sizeSpread", st.sizeSpread, 0, 3);
if (!isHex6(st.color)) fail(`stars.color: ${JSON.stringify(st.color)} is not a #rrggbb string`);
if (!Number.isInteger(st.seed)) fail(`stars.seed: ${JSON.stringify(st.seed)} is not an integer`);
const tc = tokens.timeControl ?? {};
if (tc.min !== 0) fail(`timeControl.min: ${JSON.stringify(tc.min)} !== pinned 0`);
if (tc.max !== 4) fail(`timeControl.max: ${JSON.stringify(tc.max)} !== pinned 4`);
if (tc.step !== 0.001) fail(`timeControl.step: ${JSON.stringify(tc.step)} !== pinned 0.001`);
inRange("timeControl.keyStep", tc.keyStep, 0.01, 0.5);
// Fix round 283 (design 5): the HUD slider's track width leaves the CSS
// literal for a named token; the page writes it as --time-track-width.
inRange("timeControl.trackWidth", tc.trackWidth, 120, 480);
const tr = tokens.terrainRim ?? {};
inRange("terrainRim.strength", tr.strength, 0, 2);
inRange("terrainRim.power", tr.power, 0.5, 6);
// Fix round 283 (look 6 hill half): the squared sun-facing slope wash.
// Above ~1 the wash coats the whole mat; below ~0.2 the dusk sun-facing
// slopes lose the warm gradient the review asks for.
inRange("terrainRim.sunSideGain", tr.sunSideGain, 0.2, 1.5);
// Fix round 283 (look 4): the ridge haze mix moved into the per-palette set
// (ridgeHazeMix) — the one global mix milked the noon hills to mint cards.
// The group keeps the distance window only.
const th = tokens.terrainHaze ?? {};
inRange("terrainHaze.start", th.start, 40, 300);
inRange("terrainHaze.end", th.end, 150, 800);
if (isNum(th.start) && isNum(th.end) && !(th.start < th.end)) {
  fail(`terrainHaze: start ${th.start} must stay under end ${th.end}`);
}
if ("mix" in th) fail(`terrainHaze.mix: ${JSON.stringify(th.mix)} — the mix is per-palette now (ridgeHazeMix)`);
// The palette-light lever (ticket 283): dusk keeps the reviewed look, so its
// meadow tint must stay the neutral white the #282 captures were reviewed with.
if (times.dusk.meadowLightColor !== "#ffffff") {
  fail(`times.dusk.meadowLightColor: ${times.dusk.meadowLightColor} must stay #ffffff`);
}

// ---- leaf sweep: every leaf is a finite number, #rrggbb, or non-empty string
walkLeaves(tokens, "", (v, p) => {
  if (isNum(v) || isHex6(v) || isNonEmptyString(v)) return;
  if (Array.isArray(v)) {
    for (const item of v) {
      if (!isNum(item)) fail(`leaf ${p}: array item ${JSON.stringify(item)} is not a finite number`);
    }
    return;
  }
  fail(`leaf ${p}: ${JSON.stringify(v)} is not a finite number, #rrggbb string or non-empty string`);
});

// ---- verdict ---------------------------------------------------------------
if (problems.length > 0) {
  console.error(`tokens.test: FAIL (${problems.length} problem(s))`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("tokens.test: ok");