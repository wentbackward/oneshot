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
//   - tapTarget: the exit chip's minimum tap height, >= 44 px (the
//     accessibility floor of design review round 1) and pinned to 48,
//     on the 4 px scale (ticket #280);
//   - scene ranges (wind, waves, sway, water, walk, bob, fov, transitions);
//   - quality tiers: low < medium < high for grassCount and reflectionSize,
//     every value in its allowed band;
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
  "fov", "timeTransition", "quality", "times",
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
pinnedExact("fov", tokens.fov ?? {}, { default: 60, min: 45, max: 85, refAspect: 1.6 });
if (tokens.border !== 1) fail(`border: ${JSON.stringify(tokens.border)} !== pinned 1`);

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
// Keys the look-review fix round (ticket 280) adds to dusk only: the orange
// core and its halo that replace the white-clamped physical sky disc, the
// two cloud values the re-review sanctioned a move into the tokens, and the
// post-chain knobs the design review moved out of anonymous scene.js literals.
const TIME_OPTIONAL = {
  dusk: ["sunCoreColor", "sunCoreHotColor", "sunCoreDegrees", "sunHaloDegrees",
    "sunHaloIntensity", "sunCoreIntensity", "sunDiscElevation", "cloudCoverage", "cloudDensity",
    "cloudColor", "cloudCeilingDegrees",
    "bloomThreshold", "envIntensity", "horizonGlowColor", "horizonGlowDegrees",
    "horizonGlowIntensity", "horizonGlowStartDegrees", "bloomStrength", "bloomRadius",
    "vignetteStrength", "vignetteSize",
    // Look review 281 round 2 (fix round 3): the waterline mask's shore
    // tone and fade weight, and the teal veil that ramps the upper sky
    // above the gold horizon band (findings a and f).
    "waterShoreTint", "waterShoreFade", "zenithTealColor", "zenithTealStartDegrees",
    "zenithTealDegrees", "zenithTealIntensity", "waterNearColor"],
};
for (const t of TIME_KEYS) {
  const g = times[t];
  if (g === undefined || g === null || typeof g !== "object") {
    fail(`times.${t}: missing palette group`);
    continue;
  }
  for (const k of Object.keys(g)) {
    if (!TIME_REQUIRED.includes(k) && !(TIME_OPTIONAL[t] ?? []).includes(k)) {
      fail(`times.${t}: unexpected key "${k}"`);
    }
  }
  for (const k of TIME_REQUIRED) {
    if (!(k in g)) fail(`times.${t}: missing key "${k}"`);
  }
  for (const k of TIME_OPTIONAL[t] ?? []) {
    if (!(k in g)) continue;
    if (k === "sunCoreColor" || k === "sunCoreHotColor" || k === "horizonGlowColor"
      || k === "cloudColor" || k === "waterShoreTint" || k === "zenithTealColor"
      || k === "waterNearColor") {
      if (!isHex6(g[k])) fail(`times.${t}.${k}: ${JSON.stringify(g[k])} is not a #rrggbb string`);
    } else if (k === "cloudCeilingDegrees") {
      // Look review 281 round 1: the cloud layer hugs the horizon and is gone
      // by the ceiling; below 8 deg it would sit on the ridge, above 40 deg it
      // would repaint the upper sky the target keeps bare.
      inRange(`times.${t}.${k}`, g[k], 8, 40);
    } else if (k === "horizonGlowDegrees") {
      inRange(`times.${t}.${k}`, g[k], 2, 40);
    } else if (k === "horizonGlowStartDegrees") {
      // The plateau start of the horizon band: at or above the top token the
      // fade inverts, below 0 it would sit under the horizon line.
      inRange(`times.${t}.${k}`, g[k], 0, 20);
    } else if (k === "horizonGlowIntensity") {
      inRange(`times.${t}.${k}`, g[k], 0, 2);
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
    } else if (k === "waterShoreFade" || k === "zenithTealIntensity") {
      inRange(`times.${t}.${k}`, g[k], 0, 1);
    } else if (k === "zenithTealStartDegrees") {
      // The altitude in degrees where the teal veil starts to rise. 0 is the
      // horizon, where the veil would fight the gold band; the bound 40 stays
      // near the zenithTealDegrees full-teal altitude — above it the
      // smoothstep(uStart, uTop, alt) ramp inverts and the veil vanishes.
      inRange(`times.${t}.${k}`, g[k], 0, 40);
    } else if (k === "zenithTealDegrees") {
      inRange(`times.${t}.${k}`, g[k], 20, 89);
    } else if (k === "bloomThreshold") {
      // Look review round 4 raised it so glint pixels stay out of the bloom;
      // round 8 puts it ABOVE the core radiance so the disc body stays out
      // too (the glow is the additive halo, not the bloom pass).
      inRange(`times.${t}.${k}`, g[k], 1.5, 8);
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
    // and fade weight, and the teal veil that ramps the upper sky above the
    // gold horizon band, are required for dusk.
    for (const k of ["waterShoreTint", "waterShoreFade", "zenithTealColor",
      "zenithTealStartDegrees", "zenithTealDegrees", "zenithTealIntensity",
      // Look review 281 round 6 finding 2: the tone the gated mirror sample
      // fades to beyond the reflection frustum (the dark near-shore water).
      "waterNearColor"]) {
      if (!(k in g)) fail(`times.dusk: missing key "${k}" (look review 281 round 2)`);
    }
    if (!("bloomThreshold" in g)) fail('times.dusk: missing key "bloomThreshold" (look review round 4)');
    else if (g.bloomThreshold <= g.sunCoreIntensity) {
      // Round 8 (design review): the disc body must stay OUT of the bloom so
      // ACES keeps its orange; a disc that clears the bloom blooms back to
      // milk. The glow comes from the additive halo and the horizon shell, so
      // the threshold now sits ABOVE the core radiance (the inverse of the
      // round-4 relation, when the core had to bloom).
      fail(`times.dusk.bloomThreshold: ${g.bloomThreshold} must stay above sunCoreIntensity ${g.sunCoreIntensity} (round 8)`);
    }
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

// Code review round 6 SHOULD 1: the ramp pairs feed GLSL smoothstep(uStart,
// uTop, alt); with edge0 >= edge1 the ramp is undefined and the band or the
// veil can render arbitrarily. The per-range checks above pass on an inverted
// pair, so the cross-token check pins the order both ramps ship.
for (const t of TIME_KEYS) {
  const g = times[t];
  if (g === undefined || g === null || typeof g !== "object") continue;
  for (const [start, top] of [["horizonGlowStartDegrees", "horizonGlowDegrees"],
    ["zenithTealStartDegrees", "zenithTealDegrees"]]) {
    if (!(start in g) || !(top in g)) continue;
    if (!(g[start] < g[top])) {
      fail(`times.${t}: ${start} (${g[start]}) must stay below ${top} (${g[top]}) — an inverted smoothstep pair renders arbitrarily`);
    }
  }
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