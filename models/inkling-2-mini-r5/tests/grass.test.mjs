#!/usr/bin/env node
// ================================================================
// Tests — the meadow grass batch (ticket #282).
//
// The product module (stillwater/src/grass.js) plants ONE InstancedMesh of
// tapered blades. This suite pins, hermetically:
//  1. buildGrass(n) returns exactly one object with isInstancedMesh === true
//     and count === n (n = 1000, seeded rng);
//  2. every instance matrix plants a blade where grassAllowedAt holds, at
//     y >= waterLevel + dryMargin - 0.05 (the token; the ticket's 0.35 was
//     superseded by fix round 2), and the blade sits on heightAt within
//     0.1 m;
//  3. no blade root stands in the lake, and the fringe roots INSIDE the
//     water mask's feather on the bank side — the grass meets the water
//     (fix round 2 finding 3: the fringe may overlap the feather from the
//     bank side, never stand in the water);
//  4. grassAllowedAt(0, 0) is false (basin floor, under water) and
//     grassAllowedAt(0, -36) is true (dry shore);
//  5. grassAllowedAt agrees with the placement rule restated independently
//     on a 2 m grid over the placement disc — the slope ceiling and the
//     dry margin are live clauses, not dead code;
//  6. the blades spread over the whole placement disc (not a ring at its
//     edge) and fill the foreground zone near the player start — the
//     look debt's near-bank blade detail;
//  7. recentre to a point 60 m from the placement centre replants the whole
//     batch: every matrix within the radius of the new centre, grassAllowedAt
//     holding, y on heightAt within 0.1 m, count kept;
//  8. windStrengthFor is 1 in motion and 0 under reduced motion;
//  9. the material caches its program under 'grass-wind', injects uTime and
//     uWind into the vertex stage, sways at tokens.swayPeriod, and injects
//     the token rim light into the fragment stage;
// 10. the rim light's sun uniform rides in VIEW space (fix round 2 MUST 1):
//     viewSpaceSunDirection puts the camera-inverse-transformed sun into
//     the uniform at three yaws, and the uniform is a clone, never the
//     scene's world sun object;
// 11. grassDensityAt reaches zero above the hill fade end, and the fade
//     between its ends is live — coverage fades into the hill with no
//     stripe and no hard top edge (fix round 2 finding 2);
// 12. the built carpet is far denser near the camera than in the middle
//     band, and blade size shrinks up the hill (fix round 2 findings 1-2).
// 13. fix round 3 A/F: distanceFadeAt is 1 near the camera, 0 far and never
//     rises; the fragment injection fades the rim with view distance, blends
//     far blades to the token mat tone and shades root to tip; the vertex
//     injection carries vViewDist and the per-instance curve/shade slots.
// 14. fix round 3 B: flat gentle shore ground keeps at least the clump floor
//     of coverage, so tuft acceptance fills the bare-earth patches.
// 15. fix round 3 C: the batch leans, curves and spreads its colours widely
//     enough that the mat reads wild, not combed.
// 16. fix round 3 E: a real share of the blades roots within 1.5 m of the
//     level set — tufts sit close to the water, no wide bare collar.
// 17. fix round 3 SHOULD H: retry exhaustion fails loudly (console.warn) and
//     a healthy centre places its full count without warning.
// 18. fix round 4 item 1: the production rng is seeded — two default builds
//     plant an identical meadow, the default equals the named meadow seed
//     for its centre, the same
//     injected seed plants twice identically, and a different seed plants a
//     different meadow (the measurement defect: Math.random re-rolled the
//     whole meadow on every page load).
// 19. design advisory (round 4): the shore fringe runs a trimmed share of the
//     height range, so no lone blade rises past the carpet's reach and
//     crosses the open water as a wire line.
// 20. design advisory (round 4, lone blades): blade height couples to the
//     clump tone — the sparse end of the tuft window runs shorter, so lone
//     blades in the dips stop rising past the carpet over the water while
//     tuft cores keep the tall gold.
// 21. fix round 5 (code review SHOULD 1): recentre is idempotent — repeat
//     recentre at one centre yields the same meadow, matrix-wide, and a
//     recentre back to the build centre replants the build centre's meadow.
// 22. fix round 5 (look 1): the blade ramp runs warm gold tips over green
//     roots, a hue step wide enough to read at dusk.
// 23. fix round 5 (look 2): foreground blades carry the wider instance
//     width scale, so the bottom band closes the ground gaps.
// 24. fix round 5 (look 3): every direction round the lake carries blades at
//     the water edge, with real width coverage — no bare ring.
// 25. fix round 6 (look 1): the blade geometry carries a real arch bend, so
//     the canopy reads as overlapping arched blades, not straight spikes.
// 26. fix round 6 (look 1): the near-camera carpet densifies into a canopy —
//     a real share more blades within 8 m of the player start than round 5.
// 27. fix round 6 (look 2): far blades blend toward the haze uniform beyond
//     the mat fade, so the mid band melts into terrain and haze.
// 28. fix round 6 (design 1): the blade BODY stays green below the tip
//     sheen — mid-blade hue sits at the root hue, the tip keeps the gold.
// 29. fix round 6 (design 2): the sway, rim and clump constants moved out of
//     grass.js live in the token file with unchanged values.
// 30. fix round 6 (look 3): the waterline band tints to soil at full weight
//     (pinned in mirror-shader.test.mjs) and the dry margin tightens so the
//     first legal root hugs the level set.
// 31. ticket #284 (banked debt 3, the recentre hitch): recentre is staged —
//     a partial pump leaves the live meadow untouched, the rebuild spreads
//     over pumps, and the completed rebuild equals a direct build at the
//     same centre matrix-wide (the seeded stream, unchanged).
// 32. ticket #284: a recentre while staging is in flight supersedes it —
//     the batch lands on the newest centre.
// 33. ticket #284: pumpStaging(0) and pumping a settled batch are no-ops.
//
// Hermetic: three comes from the locked vendor copy through
// tests/three-loader.mjs (no DOM needed to build meshes); no network, no
// browser, no clock. The rng is seeded, so the placements are reproducible.
// Run: node tests/grass.test.mjs
// ================================================================
import { register } from "node:module";

const sandbox = new URL("..", import.meta.url);
register(new URL("./three-loader.mjs", import.meta.url).href, import.meta.url);

const THREE = await import(new URL("stillwater/vendor/three-0.187.0/build/three.module.js", sandbox).href);
const grassModule = await import(new URL("stillwater/src/grass.js", sandbox).href);
const { buildGrass, grassAllowedAt, windStrengthFor, PLAYER_START } = grassModule;
const { viewSpaceSunDirection, grassDensityAt, meadowSeedFor } = grassModule;
const { makeMeadowRng, MEADOW_SEED } = grassModule;
const { clumpToneAt } = grassModule;
const { heightAt } = await import(new URL("stillwater/src/height.js", sandbox).href);
const { surfaceGradientAt, shoreRadiusAt, SHORE_MASK } = await import(new URL("stillwater/src/lake.js", sandbox).href);
const { tokens } = await import(new URL("stillwater/src/design/tokens.js", sandbox).href);

const g = tokens.grass;
const waterLevel = tokens.waterLevel;

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

// The seeded rng (mulberry32): reproducible placements inside the suite.
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Ticket #284: recentre is staged (the frame-spread rebuild). The tests that
// predate staging drain the rebuild in one call; the staging tests below
// pump in small budgets on purpose.
const pumpAll = (mesh) => {
  let guard = 0;
  while (mesh.pumpStaging(Number.MAX_SAFE_INTEGER) && guard++ < 4) {}
};

const arraysEqual = (a, b) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

// The placement rule, restated here independently of grass.js: the dry
// margin above the water line and the SKILL.md §9 forward-difference slope
// ceiling. The feather is no longer a death line: the fringe may root
// inside it on the bank side (fix round 2 finding 3), the dry margin is
// what keeps a root out of the water.
function expectedAllowed(x, z) {
  const h = heightAt(x, z);
  if (h < waterLevel + g.dryMargin) return false;
  const slope = Math.abs(heightAt(x + 0.5, z) - h) + Math.abs(heightAt(x, z + 0.5) - h);
  return slope <= g.slopeMax;
}

function waterlineDistance(x, z) {
  const [hx, hz] = surfaceGradientAt(x, z);
  return (heightAt(x, z) - waterLevel) / Math.max(Math.hypot(hx, hz), 0.08);
}

// --- 1. one instanced batch, count kept -----------------------------------
const mesh = buildGrass(1000, { centre: PLAYER_START, rng: mulberry32(282) });
check("buildGrass(1000) returns exactly one InstancedMesh with count 1000",
  mesh.isInstancedMesh === true && mesh.count === 1000,
  `isInstancedMesh=${mesh.isInstancedMesh} count=${mesh.count}`);
check("the batch receives shadows but casts none and is never frustum culled",
  mesh.receiveShadow === true && mesh.castShadow === false && mesh.frustumCulled === false);

// --- 2/3. every blade: allowed ground, water margin, on the height field --
const m4 = new THREE.Matrix4();
const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const scl = new THREE.Vector3();
let allAllowed = true;
let allAboveWater = true;
let allOnField = true;
let allDryOfLake = true;
let fringeBlades = 0;
let worstGap = 0;
for (let i = 0; i < mesh.count; i++) {
  mesh.getMatrixAt(i, m4);
  m4.decompose(pos, quat, scl);
  if (!grassAllowedAt(pos.x, pos.z)) allAllowed = false;
  if (pos.y < waterLevel + g.dryMargin - 0.05) allAboveWater = false;
  if (heightAt(pos.x, pos.z) < waterLevel) allDryOfLake = false;
  if (waterlineDistance(pos.x, pos.z) < SHORE_MASK.featherM) fringeBlades++;
  const gap = Math.abs(pos.y - heightAt(pos.x, pos.z));
  worstGap = Math.max(worstGap, gap);
  if (gap > 0.1) allOnField = false;
}
check("every instance matrix plants a blade where grassAllowedAt holds", allAllowed);
check("every blade root clears the water margin (y >= waterLevel + dryMargin - 0.05)", allAboveWater);
check("blades sit on heightAt within 0.1 m", allOnField, `worst gap ${worstGap.toFixed(3)}`);
check("no blade root stands in the lake", allDryOfLake);
check("the grass fringe roots inside the water mask's feather on the bank side",
  fringeBlades >= 0.06 * mesh.count, `${fringeBlades} fringe blades of ${mesh.count}`);

// --- 4. the two pinned boundary points -------------------------------------
check("grassAllowedAt(0, 0) is false — the basin floor sits under water",
  grassAllowedAt(0, 0) === false);
check("grassAllowedAt(0, -36) is true — the dry shore",
  grassAllowedAt(0, -36) === true);

// --- 5. the rule agrees with its independent restatement on a grid ---------
let disagreements = 0;
let steepRejected = 0;
let marginRejected = 0;
for (let x = PLAYER_START.x - g.radius; x <= PLAYER_START.x + g.radius; x += 2) {
  for (let z = PLAYER_START.z - g.radius; z <= PLAYER_START.z + g.radius; z += 2) {
    const dx = x - PLAYER_START.x;
    const dz = z - PLAYER_START.z;
    if (dx * dx + dz * dz > g.radius * g.radius) continue;
    if (grassAllowedAt(x, z) !== expectedAllowed(x, z)) disagreements++;
    const h = heightAt(x, z);
    const slope = Math.abs(heightAt(x + 0.5, z) - h) + Math.abs(heightAt(x, z + 0.5) - h);
    if (slope > g.slopeMax && h >= waterLevel + g.dryMargin) steepRejected++;
    if (h >= waterLevel && h < waterLevel + g.dryMargin) marginRejected++;
  }
}
check("grassAllowedAt agrees with the restated rule on a 2 m grid over the disc",
  disagreements === 0, `${disagreements} disagreement(s)`);
check("the slope ceiling rejects real steep ground (the clause is live)",
  steepRejected > 0, `steep dry samples: ${steepRejected}`);
check("the dry margin rejects the wet shore ring (the clause is live)",
  marginRejected > 0, `wet-margin samples: ${marginRejected}`);

// --- 6. spread: a disc, not a ring; the foreground carries blades ----------
let withinSeventy = 0;
let withinTwelve = 0;
for (let i = 0; i < mesh.count; i++) {
  mesh.getMatrixAt(i, m4);
  m4.decompose(pos, quat, scl);
  const r = Math.hypot(pos.x - PLAYER_START.x, pos.z - PLAYER_START.z);
  if (r <= 0.7 * g.radius) withinSeventy++;
  if (r <= 12) withinTwelve++;
}
check("blades spread over the placement disc, not a ring at its edge",
  withinSeventy >= 0.3 * mesh.count,
  `${withinSeventy}/${mesh.count} within 0.7 radius`);
check("blades fill the foreground zone near the player start",
  withinTwelve >= 5, `${withinTwelve} within 12 m`);

// --- 7. recentre replants the batch around the new centre ------------------
const NEW_CENTRE = Object.freeze({ x: PLAYER_START.x, z: PLAYER_START.z - 60 });
mesh.recentre(NEW_CENTRE.x, NEW_CENTRE.z);
pumpAll(mesh);
let recentredCount = mesh.count === 1000;
let allInside = true;
let allAllowedAgain = true;
let allOnFieldAgain = true;
for (let i = 0; i < mesh.count; i++) {
  mesh.getMatrixAt(i, m4);
  m4.decompose(pos, quat, scl);
  if (Math.hypot(pos.x - NEW_CENTRE.x, pos.z - NEW_CENTRE.z) > g.radius) allInside = false;
  if (!grassAllowedAt(pos.x, pos.z)) allAllowedAgain = false;
  if (Math.abs(pos.y - heightAt(pos.x, pos.z)) > 0.1) allOnFieldAgain = false;
}
check("recentre to a point 60 m away moves the batch within the new radius",
  recentredCount && allInside, `count=${mesh.count}`);
check("after recentre grassAllowedAt holds at every instance position", allAllowedAgain);
check("after recentre every blade still sits on heightAt within 0.1 m", allOnFieldAgain);

// --- 8. the wind strength follows reduced motion ----------------------------
check("windStrengthFor is 1 in motion and 0 under reduced motion",
  windStrengthFor(false) === 1 && windStrengthFor(true) === 0);

// --- 9. the shader seams: cache key, uniforms, period, rim -----------------
check("the grass material caches its program under 'grass-wind'",
  mesh.material.customProgramCacheKey() === "grass-wind");

const fake = {
  uniforms: {},
  vertexShader: "PRE\n#include <begin_vertex>\nPOST",
  fragmentShader: "PRE\n#include <emissivemap_fragment>\nPOST",
};
mesh.material.onBeforeCompile(fake);
const declared = (src, name) => src.includes(`uniform ${name};`);
check("the vertex injection declares uTime and uWind",
  declared(fake.vertexShader, "float uTime") && declared(fake.vertexShader, "float uWind"));
const swayMatch = /sin\(uTime \* ([0-9.eE+-]+) \+ phase\)/.exec(fake.vertexShader);
const swayOmega = swayMatch ? Number(swayMatch[1]) : NaN;
check("the sway period comes from tokens.swayPeriod",
  Number.isFinite(swayOmega) && Math.abs(swayOmega - (2 * Math.PI) / tokens.swayPeriod) < 1e-6,
  `omega ${swayOmega} vs ${(2 * Math.PI) / tokens.swayPeriod}`);
check("the sway amplitude is scaled by uWind (reduced motion freezes upright)",
  /uWind/.test(fake.vertexShader) && /transformed\.x \+=/.test(fake.vertexShader));
check("the fragment injection adds the token rim light",
  declared(fake.fragmentShader, "vec3 uRimColor")
  && declared(fake.fragmentShader, "float uRimStrength")
  && /uRimColor \* uRimStrength/.test(fake.fragmentShader));
check("the rim carries a backlit lobe for the across-lake dusk sun",
  /backFacing = max\(dot\(-normal, uSunDir\), 0\.0\)/.test(fake.fragmentShader)
  && /pow\(backFacing/.test(fake.fragmentShader));
// The browser caught pow(sunFacing, 3): GLSL has no pow(float, int)
// overload, so every numeric literal the injections embed must carry a
// decimal point (the instanceMatrix column index is the one legal integer).
// Pin the rule here so a headless run cannot miss it.
const intLiterals = (src) => (src
  .replace(/instanceMatrix\[\d+\]/g, "IM")
  .replace(/\b(?:u?vec[234]|mat[234]|int|float|bool|void)\b/g, "T")
  .replace(/\d+\.\d+(?:[eE][+-]?\d+)?/g, "F")
  .match(/\d+/g) ?? []);
const badLiterals = [...intLiterals(fake.vertexShader), ...intLiterals(fake.fragmentShader)];
check("every numeric literal in the injected GLSL is a float", badLiterals.length === 0,
  badLiterals.join(", "));
check("the wind uniforms start gated (uWind 0) until the frame loop reads the state, and the sun direction rides the patch",
  fake.uniforms.uTime?.value === 0 && fake.uniforms.uWind?.value === 0
  && fake.uniforms.uSunDir?.value?.isVector3 === true);

// --- 10. fix round 2 MUST 1: the rim sun rides in view space -----------------
// The fragment injection dots a VIEW-space normal (three's `normal` at the
// emissivemap point); the sun must ride in the same space or the rim keys
// to the camera. The uniform is a clone of the build-time sun, and
// viewSpaceSunDirection re-derives it from the camera each frame.
const WORLD_SUN = new THREE.Vector3(0.24, 0.12, 0.96).normalize();
const rimMesh = buildGrass(60, {
  centre: PLAYER_START,
  rng: mulberry32(7),
  sunDirection: WORLD_SUN,
});
const fakeRim = {
  uniforms: {},
  vertexShader: "PRE\n#include <begin_vertex>\nPOST",
  fragmentShader: "PRE\n#include <emissivemap_fragment>\nPOST",
};
rimMesh.material.onBeforeCompile(fakeRim);
check("the rim sun uniform is a clone, never the scene's world sun object",
  fakeRim.uniforms.uSunDir?.value !== WORLD_SUN);
check("the rim sun uniform starts as the world sun direction",
  fakeRim.uniforms.uSunDir?.value?.distanceTo(WORLD_SUN) < 1e-9);
let viewSunOk = typeof viewSpaceSunDirection === "function";
const cam = new THREE.PerspectiveCamera(60, 1.6, 0.1, 100);
cam.position.set(PLAYER_START.x, 2, PLAYER_START.z);
for (const yaw of [0, Math.PI / 3, -Math.PI / 2.5]) {
  cam.rotation.set(0, yaw, 0);
  if (viewSunOk) viewSpaceSunDirection(fakeRim.uniforms.uSunDir.value, WORLD_SUN, cam);
  // Independent path: three's own rotation matrix for the inverse yaw.
  const expect = WORLD_SUN.clone().applyMatrix4(new THREE.Matrix4().makeRotationY(-yaw));
  if (!viewSunOk || fakeRim.uniforms.uSunDir.value.distanceTo(expect) > 1e-6) viewSunOk = false;
}
check("the rim sun uniform equals the camera-inverse-transformed sun at three yaws",
  viewSunOk, "the uniform must track the camera, not stay world-space");

// --- 11. fix round 2 finding 2: coverage fades into the hill ---------------
const densityReady = typeof grassDensityAt === "function"
  && Number.isFinite(g.hillFadeEnd) && Number.isFinite(g.slopeFadeStart);
let zeroAboveHill = true;
let liveFade = false;
if (densityReady) {
  for (let x = -70; x <= 70; x += 2) {
    for (let z = -106; z <= 34; z += 2) {
      const dx = x - PLAYER_START.x;
      const dz = z - PLAYER_START.z;
      if (dx * dx + dz * dz > g.radius * g.radius) continue;
      const d = grassDensityAt(x, z);
      if (heightAt(x, z) >= waterLevel + g.hillFadeEnd && d !== 0) zeroAboveHill = false;
      if (d > 0.02 && d < 0.98) liveFade = true;
    }
  }
}
check("coverage reaches zero above the hill fade end (no stripe, no hard top edge)",
  densityReady && zeroAboveHill);
check("the coverage fade is live between its ends (coverage fades into the hill)",
  densityReady && liveFade);

// --- 12. fix round 2 findings 1-2: a carpet near the camera, shrinking up --
const carpet = buildGrass(20000, { centre: PLAYER_START, rng: mulberry32(2821) });
let nearBlades = 0;
let farBlades = 0;
let lowSum = 0;
let lowN = 0;
let highSum = 0;
let highN = 0;
for (let i = 0; i < carpet.count; i++) {
  carpet.getMatrixAt(i, m4);
  m4.decompose(pos, quat, scl);
  const r = Math.hypot(pos.x - PLAYER_START.x, pos.z - PLAYER_START.z);
  if (r <= 12) nearBlades++;
  if (r >= 30) farBlades++;
  const climb = heightAt(pos.x, pos.z) - waterLevel;
  if (climb < 4) { lowSum += scl.y; lowN++; }
  if (climb > 8) { highSum += scl.y; highN++; }
}
let nearArea = 0;
let farArea = 0;
for (let x = -70; x <= 70; x += 1) {
  for (let z = -106; z <= 34; z += 1) {
    const r = Math.hypot(x - PLAYER_START.x, z - PLAYER_START.z);
    if (r > g.radius || !grassAllowedAt(x, z)) continue;
    if (r <= 12) nearArea++;
    else if (r >= 30) farArea++;
  }
}
check("the carpet is far denser near the camera than in the middle band",
  nearArea > 100 && farArea > 100 && nearBlades / nearArea >= 4 * (farBlades / farArea),
  `near=${(nearBlades / nearArea).toFixed(1)}/m2 far=${(farBlades / farArea).toFixed(1)}/m2`);
check("blade size shrinks up the hill (size varies by height)",
  highN > 20 && lowN > 20 && highSum / highN < 0.9 * (lowSum / lowN),
  `low=${(lowSum / lowN).toFixed(2)} high=${highN ? (highSum / highN).toFixed(2) : "n/a"}`);

// --- 13. fix round 3 A/F: the distance fade ---------------------------------
const fadeReady = typeof grassModule.distanceFadeAt === "function";
let fadeMono = true;
let fadeEnds = false;
let fadeLive = false;
if (fadeReady) {
  let prev = Infinity;
  for (let i = 0; i <= 240; i++) {
    const d = (g.distanceFadeEnd * 1.25 * i) / 240;
    const v = grassModule.distanceFadeAt(d);
    if (v > prev + 1e-12) fadeMono = false;
    prev = v;
  }
  fadeEnds = grassModule.distanceFadeAt(0) === 1
    && grassModule.distanceFadeAt(g.distanceFadeStart) === 1
    && grassModule.distanceFadeAt(g.distanceFadeEnd) === 0
    && grassModule.distanceFadeAt(g.distanceFadeEnd + 10) === 0;
  const mid = grassModule.distanceFadeAt((g.distanceFadeStart + g.distanceFadeEnd) / 2);
  fadeLive = mid > 0 && mid < 1;
}
check("distanceFadeAt is 1 near, 0 far, live between and never rises",
  fadeReady && fadeMono && fadeEnds && fadeLive);

const fake3 = {
  uniforms: {},
  vertexShader: "PRE\n#include <begin_vertex>\nPOST",
  fragmentShader: "PRE\n#include <emissivemap_fragment>\nPOST",
};
mesh.material.onBeforeCompile(fake3);
check("the vertex injection carries vViewDist, aCurve and aShade into the stage",
  fake3.vertexShader.includes("varying float vViewDist;")
  && fake3.vertexShader.includes("attribute float aCurve;")
  && fake3.vertexShader.includes("attribute float aShade;")
  && /cameraPosition/.test(fake3.vertexShader)
  && /aCurve \* bladeH \* bladeH/.test(fake3.vertexShader));
check("the fragment fade kills the rim with distance and blends to the mat tone",
  fake3.fragmentShader.includes("uniform float uFadeStart;")
  && fake3.fragmentShader.includes("uniform float uFadeEnd;")
  && fake3.fragmentShader.includes("uniform vec3 uMatColor;")
  && /distFade = 1\.0 - smoothstep\(uFadeStart, uFadeEnd, vViewDist\)/.test(fake3.fragmentShader)
  && /rimRamp = .*\* distFade;/.test(fake3.fragmentShader)
  && /mix\(diffuseColor\.rgb, uMatColor, 1\.0 - distFade\)/.test(fake3.fragmentShader));
check("the fragment shades the blade root to tip (the mat gains depth)",
  fake3.fragmentShader.includes("uniform float uRootShade;")
  && /diffuseColor\.rgb \*= vShade \* mix\(uRootShade, 1\.0, smoothstep\(0\.0, 1\.0, vBladeH\)\)/.test(fake3.fragmentShader));
check("the fade uniforms start from the token file",
  fake3.uniforms.uFadeStart?.value === g.distanceFadeStart
  && fake3.uniforms.uFadeEnd?.value === g.distanceFadeEnd
  && fake3.uniforms.uRootShade?.value === g.rootShade
  && fake3.uniforms.uMatColor?.value?.isColor === true);

// --- 14. fix round 3 B: clump acceptance fills the bare earth ---------------
let flatSites = 0;
let minFlatDensity = 1;
for (let x = -70; x <= 70; x += 2) {
  for (let z = -106; z <= 34; z += 2) {
    const dx = x - PLAYER_START.x;
    const dz = z - PLAYER_START.z;
    if (dx * dx + dz * dz > g.radius * g.radius) continue;
    if (!grassAllowedAt(x, z)) continue;
    if (heightAt(x, z) - waterLevel >= g.hillFadeStart) continue;
    const slope = Math.abs(heightAt(x + 0.5, z) - heightAt(x, z))
      + Math.abs(heightAt(x, z + 0.5) - heightAt(x, z));
    if (slope > 0.1) continue;
    flatSites++;
    minFlatDensity = Math.min(minFlatDensity, grassDensityAt(x, z));
  }
}
check("flat gentle shore ground keeps at least the clump floor of coverage",
  g.clumpFloor >= 0.6 && flatSites >= 30 && minFlatDensity >= g.clumpFloor - 1e-9,
  `sites=${flatSites} minDensity=${minFlatDensity.toFixed(3)} floor=${g.clumpFloor}`);

// --- 15. fix round 3 C: wildness — lean, curve, colour spread ---------------
const wild = buildGrass(1000, { centre: PLAYER_START, rng: mulberry32(31) });
const curveAttr = wild.geometry.getAttribute("aCurve");
let maxTilt = 0;
let cMin = Infinity;
let cMax = -Infinity;
let lumSum = 0;
let lumSqSum = 0;
const up = new THREE.Vector3();
const colours = wild.instanceColor;
for (let i = 0; i < wild.count; i++) {
  wild.getMatrixAt(i, m4);
  m4.decompose(pos, quat, scl);
  up.set(0, 1, 0).applyQuaternion(quat);
  maxTilt = Math.max(maxTilt, Math.acos(Math.min(1, Math.max(-1, up.y))));
  if (curveAttr) {
    const curve = curveAttr.getX(i);
    cMin = Math.min(cMin, curve);
    cMax = Math.max(cMax, curve);
  }
  const lum = (colours.getX(i) + colours.getY(i) + colours.getZ(i)) / 3;
  lumSum += lum;
  lumSqSum += lum * lum;
}
const lumMean = lumSum / wild.count;
const lumStd = Math.sqrt(Math.max(0, lumSqSum / wild.count - lumMean * lumMean));
check("blades lean: the batch carries a real tilt spread, not vertical straws",
  maxTilt > 0.2, `maxTilt ${maxTilt.toFixed(2)}`);
check("blades carry a per-instance curve attribute inside the token spread",
  curveAttr?.isInstancedBufferAttribute === true
  && (cMax - cMin) > 1.5 * g.curveSpread,
  `range ${(cMax - cMin).toFixed(2)} vs spread ${g.curveSpread}`);
check("instance colours spread widely enough that the mat reads wild",
  lumStd > 0.04, `lumStd ${lumStd.toFixed(3)}`);

// --- 16. fix round 3 E: tufts sit close to the water -------------------------
let nearWater = 0;
for (let i = 0; i < mesh.count; i++) {
  mesh.getMatrixAt(i, m4);
  m4.decompose(pos, quat, scl);
  if (waterlineDistance(pos.x, pos.z) < 1.5) nearWater++;
}
check("a real share of blades roots within 1.5 m of the level set (no bare collar)",
  nearWater >= 0.08 * mesh.count, `${nearWater}/${mesh.count} within 1.5 m`);
check("the shore fringe is a large share starting at the water edge",
  g.shoreFringeShare >= 0.2 && g.shoreFringeMin <= 0.1,
  `share=${g.shoreFringeShare} min=${g.shoreFringeMin}`);

// --- 17. fix round 3 SHOULD H: exhaustion fails loudly ----------------------
const realWarn = console.warn;
const warns = [];
console.warn = (...args) => warns.push(args.join(" "));
let poor;
try {
  poor = buildGrass(2000, { centre: Object.freeze({ x: 0, z: 0 }), rng: mulberry32(5), retryBudget: 1 });
} finally {
  console.warn = realWarn;
}
check("retry exhaustion warns loudly instead of truncating the count silently",
  warns.some((w) => w.includes("grass")) && poor.count < 2000,
  `count=${poor.count} warns=${warns.length}`);
const warns2 = [];
console.warn = (...args) => warns2.push(args.join(" "));
let healthy;
try {
  healthy = buildGrass(2000, { centre: PLAYER_START, rng: mulberry32(6) });
} finally {
  console.warn = realWarn;
}
check("a healthy centre places its full count without warning",
  warns2.length === 0 && healthy.count === 2000, `count=${healthy.count} warns=${warns2.length}`);

// --- 18. fix round 4 item 1: the meadow is seeded ---------------------------
// The orchestrator's pixel check proved the old Math.random fallback planted
// a different meadow on every page load, so every capture judged a fresh
// lottery. The production rng is now mulberry32 behind a named seed; the
// options.rng seam stays so the suites can drive both extremes.
const detReady = typeof makeMeadowRng === "function" && typeof meadowSeedFor === "function"
  && Number.isInteger(MEADOW_SEED);
const detArrays = (a, b) => a.instanceMatrix.array.every((v, i) => v === b.instanceMatrix.array[i])
  && a.instanceColor.array.every((v, i) => v === b.instanceColor.array[i]);
let detDefault = false;
let detNamed = false;
let detSameSeed = false;
let detDiffSeed = false;
if (detReady) {
  const prodA = buildGrass(1000, { centre: PLAYER_START });
  const prodB = buildGrass(1000, { centre: PLAYER_START });
  detDefault = detArrays(prodA, prodB);
  detNamed = detArrays(prodA,
    buildGrass(1000, {
      centre: PLAYER_START,
      rng: makeMeadowRng(meadowSeedFor(PLAYER_START.x, PLAYER_START.z)),
    }));
  const seed7a = buildGrass(1000, { centre: PLAYER_START, rng: makeMeadowRng(7) });
  const seed7b = buildGrass(1000, { centre: PLAYER_START, rng: makeMeadowRng(7) });
  const seed8 = buildGrass(1000, { centre: PLAYER_START, rng: makeMeadowRng(8) });
  detSameSeed = detArrays(seed7a, seed7b);
  detDiffSeed = !detArrays(seed7a, seed8);
}
check("two production builds plant an identical meadow (no per-load lottery)",
  detReady && detDefault, detReady ? "" : "makeMeadowRng/MEADOW_SEED missing");
check("the production default plants the named meadow seed for its centre", detReady && detNamed);
check("the same injected seed plants twice identically (both extremes stay drivable)",
  detReady && detSameSeed);
check("a different seed plants a different meadow", detReady && detDiffSeed);

// --- 21. fix round 5 (code review SHOULD 1): recentre is idempotent --------
// The placement stream derives from the seed AND the centre, so a repeat
// recentre at one centre replants the same meadow and #284's respawn at the
// player start never visibly re-shuffles the grass.
const idem = buildGrass(1000, { centre: PLAYER_START });
const snapMatrices = () => idem.instanceMatrix.array.slice();
const initialMatrices = snapMatrices();
idem.recentre(10, -20);
pumpAll(idem);
const recentreOnce = snapMatrices();
idem.recentre(10, -20);
pumpAll(idem);
const recentreTwice = snapMatrices();
let idemSame = recentreOnce.length === recentreTwice.length;
for (let i = 0; idemSame && i < recentreOnce.length; i++) {
  if (recentreOnce[i] !== recentreTwice[i]) idemSame = false;
}
idem.recentre(PLAYER_START.x, PLAYER_START.z);
pumpAll(idem);
const respawnMatrices = snapMatrices();
let respawnStable = respawnMatrices.length === initialMatrices.length;
for (let i = 0; respawnStable && i < initialMatrices.length; i++) {
  if (respawnMatrices[i] !== initialMatrices[i]) respawnStable = false;
}
check("repeat recentre at one centre yields the same meadow, matrix-wide", idemSame);
check("recentre back to the build centre replants the build centre's meadow (respawn stable)",
  respawnStable);

// --- 22. fix round 5 (look 1): warm gold tips over green roots -------------
// The look critic's seeded capture governs: the tips must read warm gold
// from the low sun while the roots stay green, with the per-blade jitter
// untouched (it rides in the instance colour, not in the vertex ramp).
const rampMesh = buildGrass(10, { centre: PLAYER_START, rng: mulberry32(3) });
const rampPos = rampMesh.geometry.getAttribute("position");
const rampCol = rampMesh.geometry.getAttribute("color");
const toSRGB = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const hsl = { h: 0, s: 0, l: 0 };
const rampColor = new THREE.Color();
let rootHueSum = 0;
let rootN = 0;
let tipHueSum = 0;
let tipN = 0;
for (let i = 0; i < rampPos.count; i++) {
  rampColor.setRGB(toSRGB(rampCol.getX(i)), toSRGB(rampCol.getY(i)), toSRGB(rampCol.getZ(i)));
  rampColor.getHSL(hsl);
  const y = rampPos.getY(i);
  if (y < 1e-6) { rootHueSum += hsl.h; rootN++; }
  if (y > g.bladeLength - 1e-6) { tipHueSum += hsl.h; tipN++; }
}
const rootHue = rootHueSum / rootN;
const tipHue = tipHueSum / tipN;
check("blade roots stay green (the meadow keeps green at the ground)",
  rootHue >= 0.24, `root hue ${rootHue.toFixed(3)}`);
check("blade tips run warm gold, a real hue step above the roots",
  tipHue <= 0.16 && rootHue - tipHue >= 0.1,
  `tip hue ${tipHue.toFixed(3)} vs root ${rootHue.toFixed(3)}`);

// --- 23. fix round 5 (look 2): the foreground carpet closes the ground -----
// Dark ground showed through the foreground gaps. The count stays
// ticket-fixed, so the width knob moves: the mean instance width scale of
// the main-loop blades inside 12 m of the player start carries the raise.
const wide = buildGrass(20000, { centre: PLAYER_START, rng: mulberry32(2821) });
const wideFringeStart = wide.count - Math.round(wide.count * g.shoreFringeShare);
let widthSum = 0;
let widthN = 0;
for (let i = 0; i < wideFringeStart; i++) {
  wide.getMatrixAt(i, m4);
  m4.decompose(pos, quat, scl);
  if (Math.hypot(pos.x - PLAYER_START.x, pos.z - PLAYER_START.z) <= 12) {
    widthSum += scl.x;
    widthN++;
  }
}
check("foreground blades carry the wider instance width scale (ground gaps closed)",
  widthN > 200 && widthSum / widthN >= 1.25,
  `mean width ${(widthSum / widthN).toFixed(3)} over ${widthN}`);

// --- 24. fix round 5 (look 3): grass reaches the water edge all round ------
// A wide bare tan ring circled the lake: uniform draws left bare directions
// at the water line. Every 5-degree direction must carry blades at the edge,
// and the edge band must carry real blade width per metre of shore, so the
// dry ring closes up to a narrow wet edge. The window is 2 m outward: the
// dry margin physically keeps the first legal root about 1-2 m out on the
// gentle shores, and blades rooted there still hide the sand band from the
// pinned eye height. Calibration (4000 blades, seed 77): pre-mechanism the
// window carried 1 bare direction and 0.401 m of blade per m of shore; after
// the sweep and the fringe levers, 0 bare (min 4) and 0.669.
const edgeRadii = [];
for (let b = 0; b < 72; b++) edgeRadii.push(shoreRadiusAt((b / 72) * Math.PI * 2));
let edgePerim = 0;
for (let b = 0; b < 72; b++) {
  const a0 = (b / 72) * Math.PI * 2;
  const a1 = ((b + 1) / 72) * Math.PI * 2;
  const nb = (b + 1) % 72;
  edgePerim += Math.hypot(edgeRadii[nb] * Math.cos(a1) - edgeRadii[b] * Math.cos(a0),
    edgeRadii[nb] * Math.sin(a1) - edgeRadii[b] * Math.sin(a0));
}
const ringMesh = buildGrass(4000, { centre: PLAYER_START, rng: mulberry32(77) });
const edgeHits = new Array(72).fill(0);
let edgeWidth = 0;
for (let i = 0; i < ringMesh.count; i++) {
  ringMesh.getMatrixAt(i, m4);
  m4.decompose(pos, quat, scl);
  const b = Math.floor((((Math.atan2(pos.z, pos.x) / (Math.PI * 2)) + 1) % 1) * 72) % 72;
  if (Math.hypot(pos.x, pos.z) - edgeRadii[b] <= 2.0) {
    edgeHits[b]++;
    edgeWidth += g.bladeWidth * scl.x;
  }
}
const bareDirections = edgeHits.filter((h) => h < 2).length;
check("every 5-degree direction round the lake carries blades at the water edge",
  bareDirections === 0, `${bareDirections} directions under 2 blades`);
check("the water-edge band carries real blade width (the dry ring closes)",
  edgeWidth / edgePerim >= 0.5,
  `${(edgeWidth / edgePerim).toFixed(3)} m of blade per m of shore`);

// --- 19. design advisory (round 4): the trimmed shore fringe ---------------
// Lone tall fringe blades rose above the near carpet and crossed the open
// water as thin wire lines (design review round 4). The fringe now runs a
// token share of the height range, so its tips stay inside the carpet's
// reach. The main loop fills first, so the tail instances are the fringe.
const trimReady = Number.isFinite(g.shoreFringeHeight) && g.shoreFringeHeight > 0
  && g.shoreFringeHeight < 1;
const trimCap = g.heightMax * g.shoreFringeHeight;
const trimmed = buildGrass(1000, { centre: PLAYER_START, rng: mulberry32(41) });
const fringeStart = trimmed.count - Math.round(1000 * g.shoreFringeShare);
let fringeTipMax = 0;
let mainTipMax = 0;
let overCap = false;
for (let i = 0; i < trimmed.count; i++) {
  trimmed.getMatrixAt(i, m4);
  m4.decompose(pos, quat, scl);
  if (i >= fringeStart) {
    fringeTipMax = Math.max(fringeTipMax, scl.y);
    if (scl.y > trimCap + 1e-6) overCap = true;
  } else {
    mainTipMax = Math.max(mainTipMax, scl.y);
  }
}
check("the shore fringe token trims blade heights (0 < share < 1)", trimReady,
  `shoreFringeHeight=${g.shoreFringeHeight}`);
check("no fringe blade rises past the trimmed cap (no lone wire over the water)",
  trimReady && trimmed.count === 1000 && !overCap,
  `fringeTipMax=${fringeTipMax.toFixed(2)} cap=${trimCap.toFixed(2)}`);
check("the fringe trim bites: fringe tips stay under the main carpet's reach",
  trimReady && fringeTipMax < mainTipMax,
  `fringe=${fringeTipMax.toFixed(2)} main=${mainTipMax.toFixed(2)}`);

// --- 20. design advisory (round 4, lone blades): height couples to clumps --
// Lone tall blades rose out of the density dips and crossed the open water as
// wire lines (design review round 4). Blade height now couples to the clump
// tone: the sparse end of the tuft window runs a token share shorter, so the
// dips stay low and the tuft cores keep the tall gold — tufts read as tufts.
const coupleReady = Number.isFinite(g.clumpHeightCoupling) && g.clumpHeightCoupling > 0;
const coupled = buildGrass(4000, { centre: PLAYER_START, rng: mulberry32(53) });
let lowSumC = 0;
let lowNc = 0;
let highSumC = 0;
let highNc = 0;
for (let i = 0; i < coupled.count; i++) {
  coupled.getMatrixAt(i, m4);
  m4.decompose(pos, quat, scl);
  const tone = clumpToneAt(pos.x, pos.z);
  if (tone <= 0.25) { lowSumC += scl.y; lowNc++; }
  if (tone >= 0.75) { highSumC += scl.y; highNc++; }
}
const lowMeanC = lowNc ? lowSumC / lowNc : 0;
const highMeanC = highNc ? highSumC / highNc : 0;
check("the clump-height coupling token is live (0 < share)", coupleReady,
  `clumpHeightCoupling=${g.clumpHeightCoupling}`);
check("blades in the sparse clump window run shorter than tuft cores",
  coupleReady && lowNc > 50 && highNc > 50 && lowMeanC < 0.85 * highMeanC,
  `low=${lowMeanC.toFixed(2)}(${lowNc}) high=${highMeanC.toFixed(2)}(${highNc})`);

// --- 25. fix round 6 (look 1): the arch -------------------------------------
// The target's carpet is a dense mat of overlapping ARCHED blades; the
// round-5 blade bent 0.12 m at the tip and read as a straight spike. The
// geometry bend must carry a real arch inside the 0..0.5 token band.
let archMaxZ = 0;
for (let i = 0; i < rampPos.count; i++) archMaxZ = Math.max(archMaxZ, rampPos.getZ(i));
check("the blade plane carries an arch bend, not a straight spike",
  archMaxZ >= 0.25,
  `tip bend ${archMaxZ.toFixed(3)} of bladeLength ${g.bladeLength}`);

// --- 26. fix round 6 (look 1): the near-camera canopy density ---------------
// The foreground read as scattered spikes with dark ground between them.
// The count stays ticket-fixed, so the density levers (radius bias, clump
// floor, width) must thicken the carpet near the eye. Calibration:
// round-5 head planted 19 304 blades within 8 m of the player start.
const dense = buildGrass(90000);
let near8 = 0;
for (let i = 0; i < dense.count; i++) {
  dense.getMatrixAt(i, m4);
  m4.decompose(pos, quat, scl);
  if (Math.hypot(pos.x - PLAYER_START.x, pos.z - PLAYER_START.z) <= 8) near8++;
}
check("the near-camera carpet densifies into a canopy (round 6 look 1)",
  near8 >= 22000,
  `${near8} blades within 8 m of the player start`);

// --- 27. fix round 6 (look 2): the far blades melt into terrain and haze ----
// The mid band read as tan dashes on a flat green fill, white speckle on the
// phone. Beyond the mat fade the diffuse now blends toward the live fog
// colour, so the band sits back into the haze instead of marking on it.
const fake4 = {
  uniforms: {},
  vertexShader: "PRE\n#include <begin_vertex>\nPOST",
  fragmentShader: "PRE\n#include <emissivemap_fragment>\nPOST",
};
mesh.material.onBeforeCompile(fake4);
check("far blades blend toward the haze uniform beyond the mat fade",
  fake4.fragmentShader.includes("uniform vec3 uHazeColor;")
  && fake4.fragmentShader.includes("uniform float uHazeStart;")
  && fake4.fragmentShader.includes("uniform float uHazeEnd;")
  && /mix\( diffuseColor\.rgb, uHazeColor, uHazeMix \* smoothstep\( uHazeStart, uHazeEnd, vViewDist \) \)/
    .test(fake4.fragmentShader)
  && fake4.uniforms.uHazeStart?.value === g.hazeStart
  && fake4.uniforms.uHazeEnd?.value === g.hazeEnd
  && fake4.uniforms.uHazeMix?.value === g.hazeMix,
  "the haze mix is missing or off-token");

// --- 28. fix round 6 (design 1): green bodies, gold tip sheen ---------------
// Gold covered nearly every blade and read dry straw. The vertex ramp now
// holds the root green through the lower half and runs the gold over the
// top, so the tip is a sheen on the lit face and the body keeps green depth.
let midHue = 0;
let midN = 0;
for (let i = 0; i < rampPos.count; i++) {
  if (Math.abs(rampPos.getY(i) - g.bladeLength * 0.5) > 1e-6) continue;
  rampColor.setRGB(toSRGB(rampCol.getX(i)), toSRGB(rampCol.getY(i)), toSRGB(rampCol.getZ(i)));
  rampColor.getHSL(hsl);
  midHue += hsl.h;
  midN++;
}
midHue /= midN;
check("the blade body stays green below the tip sheen (gold is a tip, not a coat)",
  midN > 0 && Math.abs(midHue - rootHue) <= 0.08,
  `mid hue ${midHue.toFixed(3)} vs root ${rootHue.toFixed(3)}`);

// --- 29. fix round 6 (design 2): the moved constants live in the tokens ----
// PHASE_X, PHASE_Z, SWAY_Z_RATE, RIM_POWER and the clump noise window moved
// out of grass.js into tokens.grass with unchanged values: the move carries
// no behaviour change, so the numbers are pinned as named keys.
check("the moved sway, rim and clump constants live in the token file",
  g.phaseX === 0.35 && g.phaseZ === 0.27 && g.swayZRate === 0.8
  && g.rimPower === 2.5 && g.clumpNoiseLo === 0.3 && g.clumpNoiseHi === 0.85,
  `phaseX=${g.phaseX} phaseZ=${g.phaseZ} swayZRate=${g.swayZRate}`
  + ` rimPower=${g.rimPower} clump=${g.clumpNoiseLo}..${g.clumpNoiseHi}`);

// --- 30. fix round 6 (look 3): the waterline band closes onto soil ----------
// The pale concrete rim was the water's shore fade holding 40 percent of the
// bright grazing mirror at the level set. The mirror-shader pin carries the
// soil weighting; here the dry margin tightens so the first legal root hugs
// the level set on every shore. Calibration: round-5 head measured a 0.45 m
// worst-case first root; the 0.06 m margin brings it under 0.4 m.
let firstRootMax = 0;
for (let b = 0; b < 72; b++) {
  const th = (b / 72) * Math.PI * 2;
  const r0 = shoreRadiusAt(th);
  let d = 99;
  for (let s = 0; s <= 120; s++) {
    const rr = r0 + s * 0.05;
    if (grassAllowedAt(Math.cos(th) * rr, Math.sin(th) * rr)) { d = s * 0.05; break; }
  }
  firstRootMax = Math.max(firstRootMax, d);
}
check("the first legal root hugs the level set on every shore (round 6 look 3)",
  firstRootMax <= 0.4, `worst first root ${firstRootMax.toFixed(2)} m out`);

// --- 31. ticket #284 (banked debt 3): the recentre rebuild spreads over frames
// The far-centre recentre blocked one frame for 543 ms at product scale. The
// rebuild now stages into a second buffer: a partial pump leaves the live
// meadow on screen untouched, and the completed rebuild equals a direct
// build at the same centre — the seeded placement stream is unchanged.
{
  const COUNT = 4000;
  const target = Object.freeze({ x: 40, z: -60 });
  const staged = buildGrass(COUNT, { centre: PLAYER_START });
  const liveBefore = staged.instanceMatrix.array.slice();
  staged.recentre(target.x, target.z);
  const start = staged.recentreProgress();
  staged.pumpStaging(400);
  const mid = staged.recentreProgress();
  const liveMid = staged.instanceMatrix.array;
  let liveUntouched = liveBefore.length === liveMid.length;
  for (let i = 0; liveUntouched && i < liveMid.length; i++) {
    if (liveMid[i] !== liveBefore[i]) liveUntouched = false;
  }
  check("a partial pump leaves the live meadow untouched and reports its phase",
    start.active === true && start.phase === "ring"
    && mid.active === true && mid.phase === "main" && liveUntouched,
    `start=${JSON.stringify(start)} mid=${JSON.stringify(mid)} untouched=${liveUntouched}`);
  check("pumpStaging(0) is a no-op",
    (staged.pumpStaging(0), staged.recentreProgress().placed === mid.placed));
  let guard = 0;
  while (staged.pumpStaging(100000) && guard++ < 4) {}
  const direct = buildGrass(COUNT, { centre: target });
  const done = staged.recentreProgress();
  check("the staged rebuild completes and equals the direct build at the centre",
    done.active === false && done.placed === direct.count
    && arraysEqual(staged.instanceMatrix.array, direct.instanceMatrix.array)
    && arraysEqual(staged.instanceColor.array, direct.instanceColor.array)
    && arraysEqual(staged.geometry.getAttribute("aCurve").array,
      direct.geometry.getAttribute("aCurve").array),
    `done=${JSON.stringify(done)} direct=${direct.count}`);
}

// --- 32. ticket #284: a recentre in flight supersedes ------------------------
// The walker restarts the rebuild when it moves again mid-stage; the batch
// must land on the newest centre, not the abandoned one.
{
  const COUNT = 2000;
  const first = Object.freeze({ x: 40, z: -60 });
  const second = Object.freeze({ x: -40, z: -20 });
  const restart = buildGrass(COUNT, { centre: PLAYER_START });
  restart.recentre(first.x, first.z);
  restart.pumpStaging(100);
  restart.recentre(second.x, second.z);
  pumpAll(restart);
  const direct = buildGrass(COUNT, { centre: second });
  check("a recentre while staging supersedes the in-flight rebuild",
    arraysEqual(restart.instanceMatrix.array, direct.instanceMatrix.array),
    "the batch did not land on the newest centre");
}

// --- 33. ticket #284: pumping a settled batch is a no-op ---------------------
{
  const settled = buildGrass(500, { centre: PLAYER_START });
  const before = settled.instanceMatrix.array.slice();
  const progress = settled.recentreProgress();
  const again = settled.pumpStaging(1000);
  check("pumping a settled batch changes nothing and reports inactive",
    progress.active === false && again === false
    && arraysEqual(settled.instanceMatrix.array, before),
    JSON.stringify(progress));
}

if (failed) console.error(`${failed} check(s) failed`);
else console.log("grass.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;
