#!/usr/bin/env node
// ================================================================
// Unit tests — the design token file (stillwater/src/tokens.js)
//
// Proves the exported token module:
//  1. is frozen (the whole tree, not just the top level);
//  2. exports every value class the product uses, with the exact
//     key shape the rest of the plan consumes;
//  3. pins every spec-pinned value exactly (UI hex colours, type
//     scale, spacing steps, radius, time stops, dawn band, walker
//     speed/eyeHeight/sensitivity/pitchLimit, durations, sound
//     peaks, border width);
//  4. checks the chosen entries loosely (presence + consistency,
//     never invented values): palettes, world/lake bounds, sun
//     angles, fog distances, windSpeed, waveSize, tiers, border
//     colour and shadow.
//
// Hermetic: no network, no wall clock. Run: node tests/tokens.test.mjs
// ================================================================
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let tokens = null;
let loadError = null;
try {
  tokens = (await import(path.join(root, "stillwater/src/tokens.js"))).tokens;
} catch (err) {
  loadError = err;
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok   - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}

function requireTokens() {
  if (loadError) throw new Error(`tokens module did not load: ${loadError.message}`);
  assert.ok(tokens && typeof tokens === "object", "tokens export must be an object");
}

function isHexColour(value) {
  return typeof value === "string" && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value);
}

function assertFrozenTree(node, where) {
  assert.ok(Object.isFrozen(node), `${where} must be frozen`);
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) assertFrozenTree(node[i], `${where}[${i}]`);
  } else if (node !== null && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) assertFrozenTree(v, `${where}.${k}`);
  }
}

function assertExactKeys(obj, keys, where) {
  assert.ok(obj && typeof obj === "object", `${where} must be an object`);
  assert.deepEqual(Object.keys(obj).sort(), [...keys].sort(), `${where} keys must be exactly ${keys.join(", ")}`);
}

// 1. The export exists and is one frozen object ------------------------------
check("the tokens module exports one frozen module-level object", () => {
  requireTokens();
  assert.ok(tokens, "tokens export is falsy");
  assertFrozenTree(tokens, "tokens");
});

// 2. Every class is present with the exact shape the plan consumes -----------
check("the token file exports every value class the product uses", () => {
  requireTokens();
  assertExactKeys(tokens, ["ui", "palettes", "time", "world", "lake", "sun", "fog", "windSpeed", "waveSize", "walker", "tiers", "durations", "sound", "terrain", "hemiFill", "sunDisc", "sky", "stars", "sunLight", "renderer", "camera", "timeEasing"], "tokens");
  assertExactKeys(tokens.ui, ["ink", "quiet", "gold", "slate", "fonts", "weights", "lineHeights", "typeScale", "spacing", "radius", "border", "shadow", "zIndex"], "ui");
  assertExactKeys(tokens.ui.fonts, ["serif", "sans"], "ui.fonts");
  assertExactKeys(tokens.ui.weights, ["emphasis", "body"], "ui.weights");
  assertExactKeys(tokens.ui.lineHeights, ["title", "summary", "body"], "ui.lineHeights");
  assertExactKeys(tokens.time, ["dawn", "noon", "dusk", "night", "dawnBandMax"], "time");
  assertExactKeys(tokens.world, ["minX", "maxX", "minZ", "maxZ"], "world");
  assertExactKeys(tokens.lake, ["minX", "maxX", "minZ", "maxZ", "waterLevel", "floorDrop"], "lake");
  assertExactKeys(tokens.walker, ["speed", "eyeHeight", "sensitivity", "pitchLimit"], "walker");
  assertExactKeys(tokens.durations, ["fast", "normal", "slow", "grassSway"], "durations");
  assertExactKeys(tokens.sound, ["ambiencePeak", "birdPeak", "effectCeiling"], "sound");
  assertExactKeys(tokens.tiers, ["low", "medium", "high"], "tiers");
  assertExactKeys(tokens.palettes, ["dawn", "noon", "dusk", "night"], "palettes");
  assertExactKeys(tokens.sun, ["dawn", "noon", "dusk", "night"], "sun");
  assertExactKeys(tokens.fog, ["dawn", "noon", "dusk", "night"], "fog");
  assertExactKeys(tokens.ui.border, ["width", "color"], "ui.border");
});

check("each palette stop names skyTop, skyHorizon, fog, sun, water, terrain and grass", () => {
  requireTokens();
  for (const stop of ["dawn", "noon", "dusk", "night"]) {
    assertExactKeys(tokens.palettes[stop], ["skyTop", "skyHorizon", "fog", "sun", "water", "terrain", "grass"], `palettes.${stop}`);
    for (const [key, colour] of Object.entries(tokens.palettes[stop])) {
      assert.ok(isHexColour(colour), `palettes.${stop}.${key} must be a hex colour, got ${colour}`);
    }
  }
});

check("each sun stop names azimuth and elevation in radians", () => {
  requireTokens();
  for (const stop of ["dawn", "noon", "dusk", "night"]) {
    assertExactKeys(tokens.sun[stop], ["azimuth", "elevation"], `sun.${stop}`);
    assert.equal(typeof tokens.sun[stop].azimuth, "number", `sun.${stop}.azimuth must be a number`);
    assert.equal(typeof tokens.sun[stop].elevation, "number", `sun.${stop}.elevation must be a number`);
    assert.ok(Number.isFinite(tokens.sun[stop].azimuth), `sun.${stop}.azimuth must be finite`);
    assert.ok(Number.isFinite(tokens.sun[stop].elevation), `sun.${stop}.elevation must be finite`);
  }
});

check("each fog stop names near and far in metres with near before far", () => {
  requireTokens();
  for (const stop of ["dawn", "noon", "dusk", "night"]) {
    assertExactKeys(tokens.fog[stop], ["near", "far"], `fog.${stop}`);
    assert.ok(tokens.fog[stop].near > 0, `fog.${stop}.near must be positive`);
    assert.ok(tokens.fog[stop].near < tokens.fog[stop].far, `fog.${stop}.near must be under far`);
  }
});

check("the terrain ramp carries the colours and shade factors the mesh reads", () => {
  requireTokens();
  const t = tokens.terrain;
  assertExactKeys(t, ["hillA", "hillB", "hillC", "baseHeight", "segmentsX", "segmentsZ", "rampLow", "rampHigh", "rock", "slopeFull", "slopeDarken", "altitudeBase", "altitudeGain", "shadeFloor", "bandScale", "dipSigma", "dipDepth", "slopeSample", "bandOrigin", "waves", "shoreBand", "shoreLift", "basinFloorShade", "floorBlendOffset", "floorBlendWidth"], "terrain");
  assert.ok(t.hillA > 0 && t.hillB > 0 && t.hillC > 0, "terrain hill amplitudes must be positive");
  assert.ok(t.baseHeight > 0, "terrain.baseHeight must be positive");
  assert.ok(t.segmentsX >= 2 && t.segmentsZ >= 2, "terrain segments must give a mesh to build (>= 2 each)");
  for (const key of ["rampLow", "rampHigh", "rock"]) {
    assert.equal(t[key].length, 3, `terrain.${key} must carry three components`);
    for (const v of t[key]) assert.ok(Number.isFinite(v) && v >= 0 && v <= 1, `terrain.${key} must stay in [0, 1], got ${v}`);
  }
  assert.ok(t.slopeFull > 0, "terrain.slopeFull must be positive");
  assert.ok(t.slopeDarken >= 0 && t.slopeDarken < 1, "terrain.slopeDarken must be in [0, 1)");
  assert.ok(t.altitudeBase >= 0 && t.altitudeBase <= 1, "terrain.altitudeBase must be in [0, 1]");
  assert.ok(t.altitudeGain > 0 && t.altitudeBase + t.altitudeGain === 1, "terrain.altitudeBase + altitudeGain must equal 1 (the band brightens the floor to 1.0)");
  assert.ok(t.shadeFloor > 0 && t.shadeFloor < 1, "terrain.shadeFloor must be in (0, 1)");
  assert.ok(t.bandScale > 0, "terrain.bandScale must be positive");
  assert.ok(typeof t.bandOrigin === "number" && Number.isFinite(t.bandOrigin), "terrain.bandOrigin must be a finite number (the altitude band low-end anchor, in metres)");
  assertExactKeys(t.waves, ["wavelengths", "phases"], "terrain.waves");
  assert.equal(t.waves.wavelengths.length, 5, "terrain.waves.wavelengths must carry the 5 hill octaves");
  assert.equal(t.waves.phases.length, 5, "terrain.waves.phases must carry the 5 hill octaves");
  for (const [i, w] of t.waves.wavelengths.entries()) assert.ok(Number.isFinite(w) && w > 0, `terrain.waves.wavelengths[${i}] must be positive, got ${w}`);
  for (const [i, p] of t.waves.phases.entries()) assert.ok(Number.isFinite(p), `terrain.waves.phases[${i}] must be finite, got ${p}`);
  assert.ok(t.dipSigma > 0, "terrain.dipSigma must be positive (the basin hollow width)");
  assert.ok(t.dipDepth > 0, "terrain.dipDepth must be positive (the basin dip depth)");
  assert.ok(t.slopeSample > 0, "terrain.slopeSample must be positive (the finite-difference slope width)");
  assert.ok(t.shoreBand > 0, "terrain.shoreBand must be positive (the height band above the water level that gets the tone lift)");
  assert.ok(t.shoreLift > 1 && t.shoreLift < 3, "terrain.shoreLift must be a real lift (> 1, < 3)");
  assert.ok(t.basinFloorShade > 0 && t.basinFloorShade < 1, "terrain.basinFloorShade must dim the floor, not erase it (in (0, 1))");
  assert.ok(t.floorBlendOffset > 0, "terrain.floorBlendOffset must be positive (the water-level offset below which the floor tone holds)");
  assert.ok(t.floorBlendWidth > 0, "terrain.floorBlendWidth must be positive (the range across which the floor blends in)");
});

check("the hemi fill names a positive ratio with a sane floor and cap", () => {
  requireTokens();
  const h = tokens.hemiFill;
  assertExactKeys(h, ["ratio", "min", "max", "luminanceFloor"], "hemiFill");
  assert.ok(h.ratio > 0, "hemiFill.ratio must be positive");
  assert.ok(h.min > 0, "hemiFill.min must be positive");
  assert.ok(h.min <= h.max, "hemiFill.min must be <= max");
  assert.ok(h.luminanceFloor > 0, "hemiFill.luminanceFloor must be positive (the guard that stops the ratio divide-by-zero on near-black palettes)");
});

check("the visible sun disc names a distance, a radius and a glow", () => {
  requireTokens();
  const d = tokens.sunDisc;
  assertExactKeys(d, ["distance", "radius", "glowRadius", "glowOpacity", "textureSize", "discInner", "discOuter", "discFalloff", "glowExponent", "glowFade"], "sunDisc");
  assert.ok(d.textureSize >= 2, "sunDisc.textureSize must give a texture to draw (>= 2)");
  assert.ok(d.distance > 0, "sunDisc.distance must be positive");
  assert.ok(d.radius > 0, "sunDisc.radius must be positive");
  assert.ok(d.glowRadius >= d.radius, "sunDisc.glowRadius must be >= radius");
  assert.ok(d.glowOpacity > 0 && d.glowOpacity < 1, "sunDisc.glowOpacity must be in (0, 1)");
  assert.ok(d.glowFade > 0 && d.glowFade < 1, "sunDisc.glowFade must be in (0, 1) (the halo reaches zero well before the sprite edge)");
});

check("the sky gradient names a zenith scale under the dome radius", () => {
  requireTokens();
  assertExactKeys(tokens.sky, ["zenithScale", "radius", "segmentsX", "segmentsY"], "sky");
  assert.ok(tokens.sky.zenithScale > 0 && tokens.sky.zenithScale < 1, "sky.zenithScale must be in (0, 1)");
  assert.ok(tokens.sky.radius > 0, "sky.radius must be positive");
  assert.ok(tokens.sky.segmentsX >= 2 && tokens.sky.segmentsY >= 2, "sky segments must give a dome to build (>= 2 each)");
});

check("the stars, sun light, camera and time easing name a shape the scene reads", () => {
  requireTokens();
  assertExactKeys(tokens.stars, ["count", "radius", "size", "opacity", "yMin", "yRange"], "stars");
  assert.ok(tokens.stars.count >= 1, "stars.count must be at least one");
  assert.ok(tokens.stars.radius > 0, "stars.radius must be positive");
  assert.ok(tokens.stars.size > 0, "stars.size must be positive");
  assert.ok(tokens.stars.opacity > 0 && tokens.stars.opacity <= 1, "stars.opacity must be in (0, 1]");
  assert.ok(tokens.stars.yMin > 0 && tokens.stars.yMin < 1, "stars.yMin must sit in (0, 1) (the horizon line is y = 0)");
  assert.ok(tokens.stars.yRange > 0 && tokens.stars.yMin + tokens.stars.yRange <= 1, "stars.yRange must keep the spread inside the upper hemisphere");
  assertExactKeys(tokens.sunLight, ["distance", "intensityBase", "intensityPeak"], "sunLight");
  assert.ok(tokens.sunLight.distance > 0, "sunLight.distance must be positive");
  assert.ok(tokens.sunLight.intensityBase >= 0, "sunLight.intensityBase must be non-negative");
  assert.ok(tokens.sunLight.intensityBase <= tokens.sunLight.intensityPeak, "sunLight.intensityBase must be <= intensityPeak");
  assertExactKeys(tokens.renderer, ["pixelRatioCap", "frameTimeClamp"], "renderer");
  assert.ok(tokens.renderer.pixelRatioCap >= 1, "renderer.pixelRatioCap must be at least 1");
  assert.ok(tokens.renderer.frameTimeClamp > 0 && tokens.renderer.frameTimeClamp <= 1, "renderer.frameTimeClamp must be in (0, 1] (the frame-time step cap, in seconds)");
  assertExactKeys(tokens.camera, ["fov", "near", "far", "positionX", "positionZ", "heightOffset", "lookAtX", "lookAtY", "lookAtZ"], "camera");
  assert.ok(tokens.camera.fov > 0 && tokens.camera.fov < 180, "camera.fov must be in (0, 180)");
  assert.ok(tokens.camera.near > 0 && tokens.camera.near < tokens.camera.far, "camera.near must sit under far");
  assert.ok(Number.isFinite(tokens.camera.heightOffset) && tokens.camera.heightOffset > 0, "camera.heightOffset must be a positive number (the establishing shot sits above the ground)");
  assertExactKeys(tokens.timeEasing, ["timeConstant"], "timeEasing");
  assert.ok(tokens.timeEasing.timeConstant > 0, "timeEasing.timeConstant must be positive");
});

check("the border and the shadow are present and shaped", () => {
  requireTokens();
  assert.equal(typeof tokens.ui.border.color, "string", "ui.border.color must be a string");
  assert.ok(isHexColour(tokens.ui.border.color) || /^rgba\(/i.test(tokens.ui.border.color), "ui.border.color must be a colour");
  assert.equal(typeof tokens.ui.shadow, "string", "ui.shadow must be a string");
  assert.ok(tokens.ui.shadow.length > 0, "ui.shadow must not be empty");
});

// 3. Spec-pinned values, exact ----------------------------------------------
check("the ui tokens carry the spec-pinned colours and steps", () => {
  requireTokens();
  assert.equal(tokens.ui.ink, "#f2ecdd", "ink must be #f2ecdd");
  assert.equal(tokens.ui.quiet, "#b8bfae", "quiet must be #b8bfae");
  assert.equal(tokens.ui.gold, "#e6c07b", "gold must be #e6c07b");
  assert.equal(tokens.ui.slate, "#202937", "slate must be #202937");
  assert.deepEqual(tokens.ui.typeScale, [14, 16, 20, 25, 31, 39], "typeScale must be 14/16/20/25/31/39");
  assert.deepEqual(tokens.ui.spacing, [4, 8, 12, 16, 24, 32, 48, 64], "spacing must be 4/8/12/16/24/32/48/64");
  assert.equal(tokens.ui.radius, 10, "radius must be 10");
  assert.equal(tokens.ui.border.width, 1, "border width must be 1");
});

check("the type families are the spec-pinned Georgia serif and system-ui sans", () => {
  requireTokens();
  assert.equal(tokens.ui.fonts.serif, "Georgia, serif", "serif titles must be Georgia");
  assert.equal(tokens.ui.fonts.sans, "system-ui, sans-serif", "sans body must be system-ui");
});

check("the typography weights and line-heights are pinned to the chosen values", () => {
  requireTokens();
  assert.equal(tokens.ui.weights.emphasis, 600, "emphasis weight must be 600");
  assert.equal(tokens.ui.weights.body, 400, "body weight must be 400");
  assert.equal(tokens.ui.lineHeights.title, 1.2, "title line-height must be 1.2");
  assert.equal(tokens.ui.lineHeights.summary, 1.5, "summary line-height must be 1.5");
  assert.equal(tokens.ui.lineHeights.body, 1.4, "body line-height must be 1.4");
});

check("the time stops and the dawn band are pinned", () => {
  requireTokens();
  assert.equal(tokens.time.dawn, 0, "dawn must be t=0");
  assert.equal(tokens.time.noon, 0.5, "noon must be t=0.5");
  assert.equal(tokens.time.dusk, 0.75, "dusk must be t=0.75");
  assert.equal(tokens.time.night, 1, "night must be t=1");
  assert.equal(tokens.time.dawnBandMax, 0.25, "dawn band ends at t=0.25");
  assert.ok(tokens.time.dawn < tokens.time.noon && tokens.time.noon < tokens.time.dusk && tokens.time.dusk < tokens.time.night, "time stops must be ordered");
  assert.ok(tokens.time.dawnBandMax < tokens.time.noon, "dawn band must sit inside the [dawn, noon) window");
});

check("the walker speed, eye height, sensitivity and pitch limit are pinned", () => {
  requireTokens();
  assert.equal(tokens.walker.speed, 2.5, "walker speed must be 2.5 m/s");
  assert.equal(tokens.walker.eyeHeight, 1.6, "walker eye height must be 1.6 m");
  assert.equal(tokens.walker.sensitivity, 0.0025, "sensitivity default must be 0.0025 rad/px");
  assert.equal(tokens.walker.pitchLimit, 1.4, "pitch limit default must be 1.4 rad");
});

check("the durations are pinned to 100/200/400/3000 ms", () => {
  requireTokens();
  assert.equal(tokens.durations.fast, 100, "fast must be 100 ms");
  assert.equal(tokens.durations.normal, 200, "normal must be 200 ms");
  assert.equal(tokens.durations.slow, 400, "slow must be 400 ms");
  assert.equal(tokens.durations.grassSway, 3000, "grass sway period must be 3000 ms");
});

check("the sound peaks are pinned to 0.1/0.1/0.2", () => {
  requireTokens();
  assert.equal(tokens.sound.ambiencePeak, 0.1, "ambience peak must be 0.1");
  assert.equal(tokens.sound.birdPeak, 0.1, "bird peak must be 0.1");
  assert.equal(tokens.sound.effectCeiling, 0.2, "effect ceiling must be 0.2");
});

// 4. Chosen entries, loose presence + consistency ---------------------------
const COLOURS_PER_STOP = 7;
const STOPS = ["dawn", "noon", "dusk", "night"];

check("the four palette stops carry distinct colours (no colour is shared across, or within, stops)", () => {
  requireTokens();
  const seen = new Set();
  for (const stop of STOPS) {
    const perStop = new Set();
    for (const colour of Object.values(tokens.palettes[stop])) {
      const key = colour.toLowerCase();
      assert.ok(!perStop.has(key), `palettes.${stop} reuses ${colour} within the stop`);
      assert.ok(!seen.has(key), `palettes.${stop} reuses ${colour} from another stop`);
      perStop.add(key);
      seen.add(key);
    }
  }
  assert.equal(seen.size, STOPS.length * COLOURS_PER_STOP, `the four stops must carry ${STOPS.length * COLOURS_PER_STOP} distinct colours, got ${seen.size}`);
});

check("the world bounds are sane and strictly contain the lake", () => {
  requireTokens();
  const w = tokens.world;
  const l = tokens.lake;
  assert.ok(w.minX < w.maxX, "world minX must be under maxX");
  assert.ok(w.minZ < w.maxZ, "world minZ must be under maxZ");
  assert.ok(l.minX < l.maxX, "lake minX must be under maxX");
  assert.ok(l.minZ < l.maxZ, "lake minZ must be under maxZ");
  assert.ok(l.minX > w.minX, "lake must sit strictly inside the world on x-min");
  assert.ok(l.maxX < w.maxX, "lake must sit strictly inside the world on x-max");
  assert.ok(l.minZ > w.minZ, "lake must sit strictly inside the world on z-min");
  assert.ok(l.maxZ < w.maxZ, "lake must sit strictly inside the world on z-max");
  assert.ok(Number.isFinite(l.waterLevel), "lake waterLevel must be a finite number");
  assert.ok(l.floorDrop > 0 && l.floorDrop < l.waterLevel, "lake floorDrop must sit under the water level");
});

check("the sun elevation is negative at night and positive at the other stops", () => {
  requireTokens();
  assert.ok(tokens.sun.night.elevation < 0, "sun elevation at night must be negative");
  for (const stop of ["dawn", "noon", "dusk"]) {
    assert.ok(tokens.sun[stop].elevation > 0, `sun elevation at ${stop} must be positive`);
  }
});

check("wind speed and wave size are positive design values", () => {
  requireTokens();
  assert.equal(typeof tokens.windSpeed, "number", "windSpeed must be a number");
  assert.ok(Number.isFinite(tokens.windSpeed) && tokens.windSpeed > 0, "windSpeed must be positive");
  assert.equal(typeof tokens.waveSize, "number", "waveSize must be a number");
  assert.ok(Number.isFinite(tokens.waveSize) && tokens.waveSize > 0, "waveSize must be positive");
});

check("the quality tiers strictly increase low < medium < high", () => {
  requireTokens();
  const { low, medium, high } = tokens.tiers;
  for (const tier of ["low", "medium", "high"]) {
    assertExactKeys(tokens.tiers[tier], ["grassCount", "reflectionSize", "drawDistance"], `tiers.${tier}`);
    assert.equal(typeof tokens.tiers[tier].grassCount, "number", `tiers.${tier}.grassCount must be a number`);
    assert.equal(typeof tokens.tiers[tier].reflectionSize, "number", `tiers.${tier}.reflectionSize must be a number`);
    assert.equal(typeof tokens.tiers[tier].drawDistance, "number", `tiers.${tier}.drawDistance must be a number`);
  }
  for (const field of ["grassCount", "reflectionSize", "drawDistance"]) {
    assert.ok(low[field] < medium[field], `low.${field} must be under medium.${field}`);
    assert.ok(medium[field] < high[field], `medium.${field} must be under high.${field}`);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
