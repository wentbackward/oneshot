// stillwater/src/grass.js — the meadow: one InstancedMesh of tapered blades.
//
// The PRD's grass row asks for many blades in one instanced batch swaying in
// the wind; the threejs skill §9 recipe is the shape of the batch: a tapered,
// vertex-coloured blade plane, instance-transformed round the player, wind in
// the vertex shader. Every design value reads the token file (the grass
// group); the construction tolerances named below are the lake.js precedent —
// tolerances, not design values.
//
// The waterline is real (ticket 281): a blade roots only where grassAllowedAt
// holds — dry of the water line by the token margin and gentle enough. The
// fringe may root INSIDE the water mask's feather on the bank side, so the
// grass meets the water like the target (fix round 2 finding 3); the dry
// margin is what keeps a root out of the water plane. heightAt comes from
// height.js, so the batch and the lake can never disagree about the ground.
//
// Density (fix round 2 findings 1-2): the radius samples with a power bias
// so the carpet concentrates near the camera, grassDensityAt fades coverage
// up the hill and onto steep ground, and a clump noise breaks the stripe
// into tufts — a continuous carpet, not scattered spikes or a painted band.
//
// Fix round 3 (review 282) adds four mechanisms, all token-driven:
//  - wildness: each blade leans on a random axis (leanMax) and carries a
//    per-instance tip curve (aCurve), over a wider hue and length spread;
//  - shade: a root-to-tip diffuse shade (rootShade) plus a baked pocket
//    shade (aShade) that darkens tuft edges, so the mat gains a shaded side;
//  - distance fade: vViewDist fades the rim, the colour contrast and the
//    jitter into one soft mat tone (farMatColor) beyond distanceFadeEnd, so
//    the middle ring reads as a continuous lit edge, not yellow speckle;
//  - collar: the shore fringe starts at the water edge (shoreFringeMin 0.05,
//    share 0.24), so tufts sit close to the water all round the lake.
//
// Fix round 4 (review 282) adds two more mechanisms:
//  - the production rng is SEEDED (mulberry32 behind MEADOW_SEED): the old
//    unseeded fallback re-rolled the whole meadow on every page load, so
//    every capture judged a fresh lottery (orchestrator measurement defect);
//  - the shore fringe runs a trimmed share of the height range
//    (shoreFringeHeight), so no lone blade rises past the carpet's reach and
//    crosses the open water as a wire line (design review round 4);
//  - blade height couples to the clump tone (clumpHeightCoupling): the
//    sparse end of the tuft window runs shorter, so the density dips stay
//    low and lone blades stop rising past the carpet over the water.
//
// Fix round 5 (review 282) adds three more mechanisms:
//  - the placement stream derives from the seed AND the centre
//    (meadowSeedFor), so recentre at one centre is idempotent and the
//    walker's respawn replants the same meadow instead of re-shuffling it;
//  - uWind starts gated at 0: the first rendered frame cannot draw
//    wind-displaced blades before the frame loop reads the reduced-motion
//    state (code review nit: the program compiles inside the first render);
//  - the look levers of look round 4 live in the token file: warm gold tips
//    over green roots, wider foreground blades, fringe coverage to the water
//    edge in every direction and a softer mid-band contrast.
//
// Fix round 6 (review 282) adds the canopy, the haze and the soil edge:
//  - the blades ARCH (bladeBend 0.28, curveSpread 0.4) and the carpet
//    thickens near the eye (radiusBias 2.1, clumpFloor 0.8 at its band
//    ceiling, widthScaleMax 2.5), so the foreground reads as one dense
//    canopy of overlapping arched blades, not straight spikes;
//  - the vertex ramp holds the root green below tipSheenStart and runs the
//    gold over the top (design 1): gold is a tip sheen, not a coat;
//  - beyond the mat fade the diffuse melts toward the live fog colour
//    (uHazeColor, copied from scene.fog each frame), so the mid band sits
//    back into terrain and haze instead of marking on it;
//  - the sway, rim and clump constants moved to the token file with their
//    values unchanged (design 2), and the placement loop passes its cached
//    height into siteAt so an accepted trial pays the height field once
//    (code nit: the comment now tells the truth).
//
// The rim light rides in VIEW space (fix round 2 MUST 1): the fragment
// injection dots a view-space normal, so the frame loop re-derives the sun
// uniform from the camera each frame through viewSpaceSunDirection.
//
// Ticket ticket 284 (banked debt 3, the recentre hitch): the replant is staged. The
// walk loop pumps the rebuild through mesh.pumpStaging(steps) against a
// double-buffered set of instance attributes, so a respawn or a resume never
// freezes a frame for the half-second rebuild (fix round 3 G's deferral, now
// with its first caller).
//
// Reduced motion freezes the batch upright: the frame loop feeds uWind =
// 1 - state.reducedMotion (state.js), and the sway terms multiply by it.

import * as THREE from "three";
import { tokens } from "./design/tokens.js";
import { heightAt, patchNoise } from "./height.js";
import { shoreRadiusAt } from "./lake.js";
import { smooth } from "./smooth.js";

const g = tokens.grass;
const { waterLevel } = tokens;

const TAU = Math.PI * 2;

// The pinned shore start: the camera and the grass batch share it, so the
// batch is always planted round the point the walk begins at.
export const PLAYER_START = Object.freeze({ x: 0, z: -36 });

// Construction tolerances, named here once (lake.js precedent): the rejection
// budget, the gust period and the fringe sweep probes. The sway phases, the
// side-sway rate, the rim power and the clump noise window moved to the
// token file in fix round 6 (design 2) with their values unchanged.
const RETRY_BUDGET = 32; // tries per blade before the batch gives up

// The production rng is seeded (fix round 4 item 1): one named meadow plants
// identically on every page load, so captures judge one frame, not a lottery.
// mulberry32 is the suite's own generator promoted to the product; the
// options.rng seam stays for the tests. The seed is a determinism knob, not a
// tunable look value, so it lives here rather than in the token file.
export const MEADOW_SEED = 282;
export function makeMeadowRng(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The placement stream of one centre (fix round 5 code review SHOULD 1):
// the seed mixed with the centre, quantised to millimetres so float dust in
// a walker coordinate cannot re-roll the meadow. Repeat recentre at one
// centre therefore replants the same meadow, and a recentre back to the
// build centre restores exactly what the first build planted. The injected
// options.rng stays one continuous stream — the test seam — because a seam
// that re-seeds itself could not drive consecutive draws of one stream.
export function meadowSeedFor(x, z) {
  let h = MEADOW_SEED | 0;
  h = Math.imul(h ^ Math.round(x * 1000), 0x27d4eb2d) | 0;
  h = (h ^ (h >>> 15)) | 0;
  h = Math.imul(h, 0x85ebca6b) | 0;
  h = (h ^ Math.round(z * 1000)) | 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) | 0;
  return (h ^ (h >>> 16)) | 0;
}

const GUST_PERIOD_MULTIPLE = 3; // the gust envelope runs this many sway periods slow

// The shore-ring fringe (fix round 2 finding 3): a share of the batch hugs
// the lake's level set from the bank side, so the grass meets the water all
// round the lake like the target, not only on the near shore. Fix round 3 E
// biases the offset inward (u^shoreFringeBias): the tufts cross the shallow
// water feather and the bare sand band stops reading as a pale path. Fix
// round 4 trims their height (shoreFringeHeight): lone blades stay inside the
// carpet's reach instead of crossing the open water as wires. The level-set
// radii cache once per degree (shoreRadiusAt scans the height field); every
// fringe blade stays inside the batch disc, so recentre replants the arc the
// new centre sees.
const RING_BUCKETS = 360; // one bucket per degree of theta
let ringRadii = null;
function shoreRingRadii() {
  if (!ringRadii) {
    ringRadii = new Float32Array(RING_BUCKETS);
    for (let i = 0; i < RING_BUCKETS; i++) {
      ringRadii[i] = shoreRadiusAt((i / RING_BUCKETS) * TAU);
    }
  }
  return ringRadii;
}

// The sway period comes from tokens.swayPeriod (the 3-6 s band of the
// direction block); the gust rides a third of it. GLSL float dust is erased
// the way mirror-shader.js erases it.
const SWAY_OMEGA = TAU / tokens.swayPeriod;
const GUST_OMEGA = SWAY_OMEGA / GUST_PERIOD_MULTIPLE;
// GLSL float formatting, the mirror-shader.js rule: integers keep a decimal
// point (pow(float, int) has no overload) and fractions round to a clean
// literal, erasing the binary float dust.
const num = (v) => {
  const r = Number(v.toPrecision(12));
  return Number.isInteger(r) ? `${r}.0` : String(r);
};

// The per-instance jitter is HSL (the ticket's clause). check-tokens.mjs
// requires a word boundary before the colour-function paren form (fix round
// 3 SHOULD I), so the setter is called directly; the hue, saturation and
// lightness all come from the token file.

// The wind strength the frame loop feeds uWind: full in motion, zero under
// reduced motion, so the blades freeze upright.
export function windStrengthFor(reducedMotion) {
  return reducedMotion ? 0 : 1;
}

// The local slope metric of the skill §9 recipe: the two forward height
// differences over half a metre, summed. Steep ground sheds the blades.
function slopeMetricAt(x, z, h) {
  return Math.abs(heightAt(x + 0.5, z) - h) + Math.abs(heightAt(x, z + 0.5) - h);
}

// Pure: true where a blade may root. Dry of the water line by the token
// margin (the root never stands in the water) and no steeper than the token
// ceiling. The feather is no longer a death line: the fringe may root inside
// it on the bank side, so the grass meets the water (fix round 2 finding 3).
// Exported so the tests and the walker read the one rule.
export function grassAllowedAt(x, z) {
  return siteAt(x, z, SITE).allowed;
}

// The acceptance weight of the ground at (x, z), 0..1 (fix round 2 findings
// 1-2): full on the low gentle bank, fading to zero up the hill (the hill
// fade) and onto steep ground (the slope fade, opening under the hard
// slopeMax cap so the old hard top edge softens), broken into tufts by a
// clump noise so the carpet reads as meadow, not a painted stripe.
export function grassDensityAt(x, z) {
  return siteAt(x, z, SITE).density;
}

// The clump tone of the ground at (x, z), 0..1: the tuft window the density
// accepts through and the pocket shade bakes from. Exported so the tests can
// pin the baked shade against the same window. Fix round 283 (look 4): the
// coordinates walk by a slower noise first (the domain warp), so the tuft
// clumps go irregular instead of following the lattice's grid — the mid-band
// tiling the look review listed stops repeating.
export function clumpToneAt(x, z) {
  const w = (patchNoise(x * g.clumpWarpFrequency + 41.3, z * g.clumpWarpFrequency - 17.8) - 0.5) * g.clumpWarp;
  return smooth(g.clumpNoiseLo, g.clumpNoiseHi,
    patchNoise((x + w) * g.clumpFrequency, (z + w) * g.clumpFrequency));
}

// The slow tuft noise (fix round 283 look 4): one 0..1 value per clump-scale
// patch of ground, driving per-clump blade scale, hue shift and yaw drift, so
// far-shore tufts vary in scale, rotation and hue instead of repeating.
export function tuftNoiseAt(x, z) {
  return patchNoise(x * g.tuftFrequency + 53.1, z * g.tuftFrequency - 29.4);
}

// One site evaluation, one height sample: allowed, density and clump tone
// together, written into `out` — the placement loops never pay the height
// field twice (fix round 3 SHOULD G; fix round 6 code nit: the main loop
// passes the height it already sampled through the cheap gate as `cachedH`,
// so an accepted trial pays the field once, not twice). The exported rules
// delegate here, so the tests, the walker and the placement can never drift
// apart.
function siteAt(x, z, out, cachedH) {
  const h = cachedH === undefined ? heightAt(x, z) : cachedH;
  out.h = h;
  if (h < waterLevel + g.dryMargin) {
    out.allowed = false;
    out.density = 0;
    out.clumpT = 0;
    return out;
  }
  const slope = slopeMetricAt(x, z, h);
  if (slope > g.slopeMax) {
    out.allowed = false;
    out.density = 0;
    out.clumpT = 0;
    return out;
  }
  const climb = smooth(g.hillFadeStart, g.hillFadeEnd, h - waterLevel);
  const steep = smooth(g.slopeFadeStart, g.slopeMax, slope);
  const clumpT = clumpToneAt(x, z);
  out.allowed = true;
  out.clumpT = clumpT;
  out.density = (1 - climb) * (1 - steep)
    * (g.clumpFloor + (1 - g.clumpFloor) * clumpT);
  return out;
}

// The construction tolerance of the fringe sweep: how many outward probes
// per bucket decide whether the bucket can hold a fringe blade at all.
const FRINGE_PROBES = Object.freeze([0.12, 0.35, 0.7, 1]);

// The buckets of the shore ring that can hold a fringe blade around (cx, cz):
// one probe per offset from the level set, settled by the same siteAt rule the
// placement reads. A bucket the dry margin, the slope ceiling or the batch
// disc rules out never enters the list, so the sweep cannot stall on ground
// where no blade may root (a recentre 60 m out sees the ring mostly outside
// its disc). The disc radius is the batch's placement radius (ticket 289:
// the quality tiers scale it), passed in rather than read from the tokens.
// Ticket 284 stages this sweep: the ring phase of the staging
// machine probes one bucket per step, so a recentre never blocks a frame on
// the whole sweep (banked debt 3: the 543 ms hitch at product scale).
function probeFringeBucket(cx, cz, b, out, radius) {
  const ring = shoreRingRadii();
  const theta = (b / RING_BUCKETS) * TAU;
  for (const u of FRINGE_PROBES) {
    const rr = ring[b] + g.shoreFringeMin
      + Math.pow(u, g.shoreFringeBias) * (g.shoreFringeMax - g.shoreFringeMin);
    const x = Math.cos(theta) * rr;
    const z = Math.sin(theta) * rr;
    if (Math.hypot(x - cx, z - cz) > radius) continue;
    siteAt(x, z, out);
    if (out.allowed) return true;
  }
  return false;
}

// The placement scratch: one reusable site record, no allocation per trial.
const SITE = { h: 0, allowed: false, density: 0, clumpT: 0 };

// The far-blend weight of the distance fade (fix round 3 A/F): 1 up to
// distanceFadeStart, 0 beyond distanceFadeEnd, smooth between. The fragment
// injection mirrors this statement with the same two uniform names.
export function distanceFadeAt(d) {
  return 1 - smooth(g.distanceFadeStart, g.distanceFadeEnd, d);
}

// The rim light dots a VIEW-space blade normal (three's `normal` at the
// emissivemap point), so the sun must ride in the same space or the rim keys
// to the camera instead of the sun (fix round 2 MUST 1). The frame loop
// calls this each frame: the world sun rotated by the camera's inverse world
// rotation — the transpose of its basis, a direction carries no translation.
// Pure math into `out`; no allocation.
export function viewSpaceSunDirection(out, sunWorld, camera) {
  camera.updateMatrixWorld();
  const e = camera.matrixWorld.elements;
  // Row i of R-transpose is column i of R: e[i*4], e[i*4+1], e[i*4+2].
  return out.set(
    e[0] * sunWorld.x + e[1] * sunWorld.y + e[2] * sunWorld.z,
    e[4] * sunWorld.x + e[5] * sunWorld.y + e[6] * sunWorld.z,
    e[8] * sunWorld.x + e[9] * sunWorld.y + e[10] * sunWorld.z,
  );
}

// The blade: a tapered, bent plane, vertex-coloured root to tip, normals 70 %
// up so the blades light like the ground (real blade normals are black cards
// against a low sun — skill §9 and its mistakes table).
function makeBladeGeometry() {
  const blade = new THREE.PlaneGeometry(g.bladeWidth, g.bladeLength, 1, g.bladeSegments);
  blade.translate(0, g.bladeLength / 2, 0);
  const bp = blade.attributes.position;
  const colors = new Float32Array(bp.count * 3);
  const root = new THREE.Color(g.rootColor);
  const tip = new THREE.Color(g.tipColor);
  const col = new THREE.Color();
  for (let i = 0; i < bp.count; i++) {
    const y = bp.getY(i) / g.bladeLength; // 0 at the root, 1 at the tip
    bp.setX(i, bp.getX(i) * (1 - y)); // taper to a point
    bp.setZ(i, y * y * g.bladeBend); // slight bend
    col.copy(root).lerp(tip, smooth(g.tipSheenStart, 1, y));
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  blade.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const up = new THREE.Vector3(0, 0, 1).lerp(new THREE.Vector3(0, 1, 0), g.normalUp).normalize();
  const bn = blade.attributes.normal;
  for (let i = 0; i < bn.count; i++) bn.setXYZ(i, up.x, up.y, up.z);
  return blade;
}

// The vertex injection: the sway of skill §9 at the token period, under a
// slow gust envelope, scaled by uWind so reduced motion freezes upright, plus
// the per-instance tip curve (aCurve, fix round 3 C) and the two varyings the
// fragment side reads: vShade (the baked pocket shade) and vViewDist (the eye
// distance the far blend keys on). The block allocates nothing — uniforms,
// varyings and locals only.
const WIND_GLSL = `#include <begin_vertex>
	vBladeH = position.y;
	vShade = aShade;
	float phase = instanceMatrix[3].x * ${num(g.phaseX)} + instanceMatrix[3].z * ${num(g.phaseZ)};
	float bladeH = max(position.y, 0.0);
	float gust = sin(uTime * ${num(GUST_OMEGA)} + phase * ${num(g.gustPhaseRate)}) * 0.5 + 0.5;
	float bendAmt = bladeH * bladeH * uWind;
	transformed.x += sin(uTime * ${num(SWAY_OMEGA)} + phase) * (${num(g.ampBase)} + ${num(g.ampGust)} * gust) * bendAmt;
	transformed.z += cos(uTime * ${num(SWAY_OMEGA * g.swayZRate)} + phase) * ${num(g.ampZ)} * bendAmt;
	transformed.z += aCurve * bladeH * bladeH;
	vViewDist = distance((modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz, cameraPosition);`;

// The fragment injection: the golden rim light on the meadow (the look
// review debt of ticket 281, fix round 2 finding 5) plus the fix round 3
// shade and distance fade. Two lobes share one warm colour: the front-facing
// lobe lights blades whose visible face turns to the low sun; the backlit
// lobe lights blades turned away from it — the dusk sun sits across the
// lake, so the camera sees the backlit side of the carpet and that is the
// gold glow the target shows. Both weight by the height along the blade, and
// the whole rim fades with view distance (distFade), so far blades stop
// glittering as speckle. The diffuse carries the pocket shade and the
// root-to-tip shade, then blends toward the soft mat tone with distance
// (fix round 3 A/D/F). The sun uniform rides in view space
// (viewSpaceSunDirection), the same space as `normal`.
const RIM_GLSL = `#include <emissivemap_fragment>
	float sunFacing = max(dot(normal, uSunDir), 0.0);
	float backFacing = max(dot(-normal, uSunDir), 0.0);
	float distFade = 1.0 - smoothstep(uFadeStart, uFadeEnd, vViewDist);
	float rimRamp = (${num(g.rimHeightBase)} + ${num(g.rimHeightGain)} * vBladeH) * distFade;
  diffuseColor.rgb *= uMeadow;
  // The tip-green share (fix round, look five / design four): the top of
  // the blade blends toward the palette meadow light, so the noon carpet
  // reads green under the white key while the dusk share stays zero and the
  // gold tips survive the reviewed look.
  diffuseColor.rgb = mix(diffuseColor.rgb, uMeadow, uTipGreen * smoothstep(uTipSheenStart, 1.0, vBladeH));
	diffuseColor.rgb *= vShade * mix(uRootShade, 1.0, smoothstep(0.0, 1.0, vBladeH));
	diffuseColor.rgb = mix(diffuseColor.rgb, uMatColor, 1.0 - distFade);
	diffuseColor.rgb = mix( diffuseColor.rgb, uHazeColor, uHazeMix * smoothstep( uHazeStart, uHazeEnd, vViewDist ) );
	totalEmissiveRadiance += uRimColor * uRimStrength * (pow(sunFacing, ${num(g.rimPower)}) + ${num(g.backlitStrength)} * pow(backFacing, ${num(g.backlitPower)})) * rimRamp;`;

function makeGrassMaterial(sunDirection) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 1,
    metalness: 0,
    envMapIntensity: g.envMapIntensity,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    // Gated until the frame loop reads the state (fix round 5 code nit): the
    // program compiles inside the first composer.render(), so an initial 1
    // would draw one wind-displaced frame even under reduced motion. The
    // loop writes windStrengthFor(state) before every render.
    shader.uniforms.uWind = { value: 0 };
    // A clone: the frame loop writes the view-space sun into this slot each
    // frame; the scene's world sun must never be mutated through it.
    shader.uniforms.uSunDir = { value: sunDirection.clone() };
    shader.uniforms.uRimColor = { value: new THREE.Color(g.rimColor) };
    shader.uniforms.uRimStrength = { value: g.rimStrength };
    shader.uniforms.uFadeStart = { value: g.distanceFadeStart };
    shader.uniforms.uFadeEnd = { value: g.distanceFadeEnd };
    shader.uniforms.uMatColor = { value: new THREE.Color(g.farMatColor) };
    shader.uniforms.uRootShade = { value: g.rootShade };
    // The haze tone (fix round 6 look 2): starts at the dusk fog colour and
    // scene.js copies the live fog colour into it each frame, so the blend
    // tracks the palette crossfade.
    shader.uniforms.uHazeColor = { value: new THREE.Color(tokens.times.dusk.fogColor) };
    shader.uniforms.uHazeStart = { value: g.hazeStart };
    shader.uniforms.uHazeEnd = { value: g.hazeEnd };
    shader.uniforms.uHazeMix = { value: g.hazeMix };
    // The palette-light lever for the meadow (ticket 283, banked from 282):
    // a per-hour tint multiplied into the blade albedo, so the carpet follows
    // the hour without pushing the capped ticket-282 look tokens past their ceilings.
    shader.uniforms.uMeadow = { value: new THREE.Color(1, 1, 1) };
    // The tip-green share and the sheen window (fix round 283 look 5):
    // the share is the per-stop meadowTipGreen token, the window the shared
    // tipSheenStart the vertex ramp already rides.
    shader.uniforms.uTipGreen = { value: 0 };
    shader.uniforms.uTipSheenStart = { value: g.tipSheenStart };
    material.userData.shader = shader;
    shader.vertexShader =
      "uniform float uTime;\nuniform float uWind;\n"
      + "attribute float aCurve;\nattribute float aShade;\n"
      + "varying float vBladeH;\nvarying float vViewDist;\nvarying float vShade;\n"
      + shader.vertexShader.replace("#include <begin_vertex>", WIND_GLSL);
    shader.fragmentShader =
      "uniform vec3 uRimColor;\nuniform float uRimStrength;\nuniform vec3 uSunDir;\n"
      + "uniform float uFadeStart;\nuniform float uFadeEnd;\nuniform vec3 uMatColor;\nuniform float uRootShade;\n"
      + "uniform vec3 uHazeColor;\nuniform float uHazeStart;\nuniform float uHazeEnd;\nuniform float uHazeMix;\n"
      + "uniform vec3 uMeadow;\n"
      + "uniform float uTipGreen;\nuniform float uTipSheenStart;\n"
      + "varying float vBladeH;\nvarying float vViewDist;\nvarying float vShade;\n"
      + shader.fragmentShader.replace("#include <emissivemap_fragment>", RIM_GLSL);
  };
  material.customProgramCacheKey = () => "grass-wind";
  return material;
}

// Builds the batch: ONE InstancedMesh of `count` blades planted in a disc of
// the token radius round the centre (the player start by default), the radius
// power-biased towards the centre and acceptance through grassAllowedAt and
// grassDensityAt. Each blade carries a random yaw and lean, a token scale
// range shrunk up the hill, an HSL jitter from the token palette, a per-
// instance tip curve and a baked pocket shade. The mesh receives shadows but
// casts none, and is never frustum culled (instances spread wider than the
// blade's own bounds).
//
// Ticket ticket 284 (banked debt 3, the recentre hitch): the replant is STAGED.
// `mesh.recentre(px, pz)` opens a rebuild round the new centre; the rebuild
// runs in the frame loop through `mesh.pumpStaging(steps)`, which advances a
// bounded number of placement steps per call (the ring sweep, the main
// trials, the fringe sweep). The steps write a SECOND buffer (the pending
// instance attributes); the live attributes keep the old meadow on screen
// until the rebuild commits in one copy, so a respawn or a resume never
// freezes a frame and never shows a half-planted meadow. `mesh.count` and the
// commit make the swap atomic. `mesh.recentreProgress()` reports the phase
// for the debug hook. The initial build drains the machine synchronously —
// boot pays once, the walk pays per frame.
// `options.retryBudget` narrows the per-blade trial budget (tests drive the
// exhaustion path through it; the product keeps the token default). When the
// budgets exhaust, the shortfall is reported loudly — a silent truncation
// would hide a token regression (fix round 3 SHOULD H).
export function buildGrass(count, options = {}) {
  const centre = options.centre ?? PLAYER_START;
  const sunDirection = options.sunDirection ?? new THREE.Vector3(0, 1, 0);
  // The placement radius (ticket 289): the token radius by default; the
  // quality tiers scale it by their draw distance over the medium baseline
  // (the scene passes the scaled value). Every disc rule inside the batch
  // — the main trials, the ring probes, the fringe sweep — reads it.
  const radius = options.radius ?? g.radius;
  if (!(radius > 0)) {
    throw new RangeError(`buildGrass: the placement radius must be positive, got ${radius}`);
  }

  const mesh = new THREE.InstancedMesh(makeBladeGeometry(), makeGrassMaterial(sunDirection), count);
  mesh.name = "grass";
  mesh.userData.isGrassBatch = true;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // The colour attribute exists from build: the staged commit copies into it,
  // and a build that plants nothing still owns its slots.
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  mesh.geometry.setAttribute("aCurve", new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
  mesh.geometry.setAttribute("aShade", new THREE.InstancedBufferAttribute(new Float32Array(count), 1));

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const tiltQ = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const col = new THREE.Color();
  const Y = new THREE.Vector3(0, 1, 0);
  const site = { h: 0, allowed: false, density: 0, clumpT: 0 };
  const probe = { h: 0, allowed: false, density: 0, clumpT: 0 };

  // The pending (second) buffer the staged steps write; commit copies it into
  // the live attributes in one pass (fix round 3 G: double-buffer the
  // instance attributes, pump the staging in the frame loop).
  const pend = {
    matrices: new Float32Array(count * 16),
    colors: new Float32Array(count * 3),
    curves: new Float32Array(count),
    shades: new Float32Array(count),
  };

  // The staging machine. One phase per step kind: "ring" probes the shore
  // buckets, "main" draws placement trials, "fringe" sweeps the plantable
  // buckets, "settled" is the idle state after a commit.
  const staging = {
    active: false,
    phase: "settled",
    cx: 0,
    cz: 0,
    rng: null,
    bucketCursor: 0,
    plantable: [],
    placed: 0,
    tries: 0,
    fringePlaced: 0,
    fringeTries: 0,
    fringeStartBucket: 0,
    mainCount: 0,
    fringeCount: 0,
    budget: RETRY_BUDGET,
    // The centre of the LAST COMMITTED batch (ticket 289): placement()
    // measures against it, so an in-flight recentre (pending centre) never
    // pairs a new centre with the old buffer's matrices.
    committedCx: centre.x,
    committedCz: centre.z,
  };

  // One planted blade into the pending buffer at the staging index.
  const plantInto = (x, z, evaluated, fringe) => {
    const rng = staging.rng;
    const y = evaluated.h;
    const climb = smooth(g.hillFadeStart, g.hillFadeEnd, y - waterLevel);
    const size = 1 - g.hillSizeShrink * climb;
    // Fix round 283 (look 4): the slow tuft noise spreads each clump's scale,
    // hue and yaw, so neighbouring tufts stop repeating identical blades.
    const tn = tuftNoiseAt(x, z);
    const tuftScale = 1 + g.tuftSizeSpread * (tn - 0.5);
    // Fix round 3 C: a random yaw, then a lean off vertical on a random
    // horizontal axis, so the mat reads wild instead of combed.
    const tiltDir = rng() * TAU;
    q.setFromAxisAngle(Y, rng() * TAU + (tn - 0.5) * g.tuftYawSpin);
    tiltQ.setFromAxisAngle(
      axis.set(Math.cos(tiltDir), 0, Math.sin(tiltDir)),
      g.leanMax * rng(),
    );
    q.premultiply(tiltQ);
    s.set(
      (g.widthScaleMin + rng() * (g.widthScaleMax - g.widthScaleMin))
        * (fringe ? g.shoreFringeWidth : 1) * size * tuftScale,
      (g.heightMin + rng() * (g.heightMax - g.heightMin)) * size * tuftScale
        * (1 - g.clumpHeightCoupling * (1 - evaluated.clumpT))
        * (fringe ? g.shoreFringeHeight : 1),
      1,
    );
    m4.compose(p.set(x, y - g.rootSink, z), q, s);
    m4.toArray(pend.matrices, staging.placed * 16);
    pend.curves[staging.placed] = (rng() * 2 - 1) * g.curveSpread;
    // The pocket shade: tuft edges sit in their neighbours' shadow, so the
    // sparse end of the clump window carries less albedo (fix round 3 D).
    pend.shades[staging.placed] = 1 - g.pocketShade * (1 - evaluated.clumpT);
    col.setHSL(
      g.hueMin + rng() * g.hueSpan + (tn - 0.5) * g.tuftHueShift,
      g.saturation,
      g.lightnessBase + rng() * g.lightnessSpan,
    );
    pend.colors[staging.placed * 3] = col.r;
    pend.colors[staging.placed * 3 + 1] = col.g;
    pend.colors[staging.placed * 3 + 2] = col.b;
    staging.placed++;
  };

  // The commit: one copy into the live attributes, one needsUpdate per slot,
  // and the count swap — the atomic frame the staged rebuild lands on.
  const commit = () => {
    mesh.instanceMatrix.array.set(pend.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.array.set(pend.colors);
    mesh.instanceColor.needsUpdate = true;
    const curves = mesh.geometry.getAttribute("aCurve");
    curves.array.set(pend.curves);
    curves.needsUpdate = true;
    const shades = mesh.geometry.getAttribute("aShade");
    shades.array.set(pend.shades);
    shades.needsUpdate = true;
    mesh.count = staging.placed;
    staging.committedCx = staging.cx;
    staging.committedCz = staging.cz;
    if (staging.placed < count) {
      console.warn(`[grass] retry budget exhausted: planted ${staging.placed} of ${count} blades`);
    }
  };

  const finish = () => {
    commit();
    staging.active = false;
    staging.phase = "settled";
  };

  // One placement step: one bucket probe, one main trial or one fringe trial.
  const advanceStep = () => {
    if (staging.phase === "ring") {
      const b = staging.bucketCursor++;
      if (probeFringeBucket(staging.cx, staging.cz, b, probe, radius)) staging.plantable.push(b);
      if (staging.bucketCursor >= RING_BUCKETS) {
        staging.phase = "main";
        staging.fringeStartBucket = staging.plantable.length
          ? (staging.rng() * staging.plantable.length) | 0
          : 0;
      }
      return;
    }
    if (staging.phase === "main") {
      if (staging.placed >= staging.mainCount
        || staging.tries >= staging.mainCount * staging.budget) {
        staging.phase = "fringe";
        return;
      }
      // The cheap gate: ONE height sample sheds the wet and the far-uphill
      // samples before the full evaluation (fix round 3 SHOULD G).
      const rng = staging.rng;
      const r = radius * Math.pow(rng(), g.radiusBias);
      const a = rng() * TAU;
      const x = staging.cx + r * Math.cos(a);
      const z = staging.cz + r * Math.sin(a);
      staging.tries++;
      const h0 = heightAt(x, z);
      if (h0 < waterLevel + g.dryMargin || h0 - waterLevel >= g.hillFadeEnd) return;
      siteAt(x, z, site, h0);
      if (!site.allowed || rng() > site.density) return;
      plantInto(x, z, site, false);
      return;
    }
    if (staging.phase === "fringe") {
      if (staging.placed >= count || staging.plantable.length === 0
        || staging.fringeTries >= staging.fringeCount * staging.budget) {
        finish();
        return;
      }
      // The fringe sweeps the ring evenly (fix round 5 look 3): one planted
      // blade per plantable bucket from the randomised start; the theta
      // jitter inside the 1-degree bucket hides the sweep.
      const rng = staging.rng;
      const ring = shoreRingRadii();
      const b = staging.plantable[(staging.fringeStartBucket + staging.fringePlaced) % staging.plantable.length];
      staging.fringeTries++;
      const theta = ((b + rng()) / RING_BUCKETS) * TAU;
      const rr = ring[b] + g.shoreFringeMin
        + Math.pow(rng(), g.shoreFringeBias) * (g.shoreFringeMax - g.shoreFringeMin);
      const x = Math.cos(theta) * rr;
      const z = Math.sin(theta) * rr;
      if (Math.hypot(x - staging.cx, z - staging.cz) > radius) return;
      siteAt(x, z, site);
      if (!site.allowed) return;
      plantInto(x, z, site, true);
      staging.fringePlaced++;
      return;
    }
  };

  // Opens a rebuild round (cx, cz). A recentre while one is in flight
  // supersedes it: the pending buffer is simply restarted.
  const beginRecentre = (cx, cz) => {
    staging.active = true;
    staging.phase = "ring";
    staging.cx = cx;
    staging.cz = cz;
    // The seeded production rng (fix round 4 item 1), re-derived from the
    // seed AND this centre on every call (fix round 5 SHOULD 1): repeat
    // recentre at one centre yields the same meadow. options.rng stays the
    // test seam, one continuous stream across calls.
    staging.rng = options.rng ?? makeMeadowRng(meadowSeedFor(cx, cz));
    staging.bucketCursor = 0;
    staging.plantable.length = 0;
    staging.placed = 0;
    staging.tries = 0;
    staging.fringePlaced = 0;
    staging.fringeTries = 0;
    staging.fringeStartBucket = 0;
    staging.fringeCount = Math.round(count * g.shoreFringeShare);
    staging.mainCount = count - staging.fringeCount;
    staging.budget = options.retryBudget ?? RETRY_BUDGET;
  };

  // The frame-loop pump: advance at most `steps` placement steps. Returns
  // true while a rebuild is still in flight, false when settled.
  mesh.pumpStaging = (steps) => {
    if (!staging.active) return false;
    const n = Number.isFinite(steps) && steps > 0 ? Math.floor(steps) : 0;
    for (let i = 0; i < n && staging.active; i++) advanceStep();
    return staging.active;
  };

  mesh.recentreProgress = () => Object.freeze({
    active: staging.active,
    phase: staging.phase,
    placed: staging.placed,
    total: count,
  });

  // The placement read the debug hook exposes (ticket 289): the committed
  // centre, the configured radius and the furthest committed instance from
  // it — the measured spread the tier ratio proof reads. The scan stays
  // inside the committed count, so the zero-filled slots beyond it (the
  // retry-budget shortfall, if any) never enter the maximum.
  mesh.placement = () => {
    const arr = mesh.instanceMatrix.array;
    let max = 0;
    for (let i = 0; i < mesh.count; i++) {
      const dx = arr[i * 16 + 12] - staging.committedCx;
      const dz = arr[i * 16 + 14] - staging.committedCz;
      const d = Math.hypot(dx, dz);
      if (d > max) max = d;
    }
    return Object.freeze({
      cx: staging.committedCx,
      cz: staging.committedCz,
      radius,
      planted: mesh.count,
      maxInstanceDistance: max,
    });
  };

  beginRecentre(centre.x, centre.z);
  while (staging.active) advanceStep();
  mesh.recentre = (px, pz) => beginRecentre(px, pz);
  return mesh;
}
