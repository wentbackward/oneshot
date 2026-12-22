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
pinnedExact("fov", tokens.fov ?? {}, { default: 60, min: 45, max: 85 });
if (tokens.border !== 1) fail(`border: ${JSON.stringify(tokens.border)} !== pinned 1`);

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
  if (![128, 256, 512, 1024].includes(t.reflectionSize)) {
    fail(`quality.${tier}.reflectionSize: ${JSON.stringify(t.reflectionSize)} not in {128, 256, 512, 1024}`);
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
for (const t of TIME_KEYS) {
  const g = times[t];
  if (g === undefined || g === null || typeof g !== "object") {
    fail(`times.${t}: missing palette group`);
    continue;
  }
  for (const k of Object.keys(g)) {
    if (!TIME_REQUIRED.includes(k)) fail(`times.${t}: unexpected key "${k}"`);
  }
  for (const k of TIME_REQUIRED) {
    if (!(k in g)) fail(`times.${t}: missing key "${k}"`);
  }
  inRange(`times.${t}.sunElevation`, g.sunElevation, -5, 60);
  inRange(`times.${t}.sunAzimuth`, g.sunAzimuth, 0, 360);
  inRange(`times.${t}.skyTurbidity`, g.skyTurbidity, 1, 10);
  inRange(`times.${t}.skyRayleigh`, g.skyRayleigh, 0.5, 4);
  inRange(`times.${t}.skyMie`, g.skyMie, 0.001, 0.02);
  inRange(`times.${t}.skyG`, g.skyG, 0.7, 0.9);
  inRange(`times.${t}.exposure`, g.exposure, 0.2, 1.2);
  inRange(`times.${t}.sunIntensity`, g.sunIntensity, 0, 5);
  inRange(`times.${t}.hemiIntensity`, g.hemiIntensity, 0, 2);
  inRange(`times.${t}.fogDistance`, g.fogDistance, 100, 2000);
  inRange(`times.${t}.moonElevation`, g.moonElevation, 0, 60);
  inRange(`times.${t}.moonAzimuth`, g.moonAzimuth, 0, 360);
  for (const c of ["sunColor", "hemiSkyColor", "hemiGroundColor", "fogColor", "waterColor"]) {
    if (!isHex6(g[c])) fail(`times.${t}.${c}: ${JSON.stringify(g[c])} is not a #rrggbb string`);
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