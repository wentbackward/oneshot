// stillwater/src/scene.js — the valley at dusk: terrain, sky, fog, lights, post.
//
// Builds the world from the design tokens (stillwater/src/design/tokens.js)
// and the two pure modules (height.js, colour.js). Recipes follow
// .pi/skills/threejs-oneshot/SKILL.md §2, §3, §4, §5, §6-7, §11, §13.
// Colours, fog and sun values are read only from the tokens and the named
// ramp constants in colour.js — never written here as literals.

import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { heightAt } from './height.js';
import { isInLake } from './lake.js';
import { colourFor } from './colour.js';
import { DETAIL_SPEC, greyData, mapFragmentGlsl, normalData, normalFragmentGlsl, tileableNoise } from './detail.js';
import { createWater, createShoreBand, sunDirectionFor, RIPPLE_TIME_RATE, distortionScaleFor } from './water.js';
import { createCloudDome, createMistBand } from './clouds.js';
import { createStars } from './stars.js';
import { createProductState } from './state.js';
import { buildGrass, windStrengthFor, viewSpaceSunDirection, PLAYER_START } from './grass.js';
import { createWalkState, stepWalk, MAX_PITCH_DEG } from './walk.js';
import { createWalkControls, PAUSE_EVENT, RESUME_EVENT } from './controls.js';
import { createAudio, renderOfflineProof } from './audio.js';
import { createShell } from './shell.js';
import { createSettingsStore, defaultSettings } from './settings.js';
import { verticalFovFor } from './fov.js';
import { DAY_STOPS, daylightGate, easeTowards, keyPairFor, lowSunGate, rebakeDue, sampleTimes, wrapTime } from './time.js';
import { GLSL_HASH, SKY_DOME, SUN_SIDE_GAIN, skyGradientFragmentGlsl } from './sky-gradient.js';
import { terrainRimPatchFragment } from './terrain-shade.js';
import { tokens } from './design/tokens.js';

const { times, eyeHeight, fov, waterLevel } = tokens;
const dusk = times.dusk;

// A zero-sized viewport (display:none, pre-layout) makes the aspect infinite
// or NaN, and verticalFovFor rightly rejects that with a RangeError. Fall back
// to the tokenised reference aspect so boot and resize never throw.
const viewportAspect = () =>
  innerWidth > 0 && innerHeight > 0 ? innerWidth / innerHeight : fov.refAspect;

// The pinned first frame looks across the basin toward (0, 0) and the far
// ridge: aim a little above the basin floor so the horizon sits mid-frame.
const LOOK_AT = Object.freeze({ x: 0, y: 1.5, z: 40 });

// --- renderer (SKILL.md §2) ---
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = dusk.exposure;
renderer.shadowMap.enabled = true;
// Round 8 deviation (DECISIONS): the ticket pins PCFShadowMap, but three r187
// dithers PCF with per-fragment noise; against the stretched self-shadow map
// a 6.8 degree sun writes, that dither reads as a stipple grid on the shore.
// VSM is the only filtered type without the screen-space dither.
renderer.shadowMap.type = THREE.VSMShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
// Design review round 2: a pinned vertical FOV crops the sun on tall frames.
// The horizontal coverage of the reference aspect is held; the vertical FOV
// adapts between the fov tokens' min/max, at boot and on every resize.
const bootAspect = viewportAspect();
const camera = new THREE.PerspectiveCamera(verticalFovFor(bootAspect, fov), bootAspect, 0.1, 20000);
// The boot pose stays pinned (the capture and the later e2e judge it): the
// yaw and pitch of the pinned LOOK_AT direction are derived once, and every
// frame — boot included — drives camera.rotation with the YXZ order the
// walker speaks in.
const BOOT_EYE_Y = heightAt(PLAYER_START.x, PLAYER_START.z) + eyeHeight;
camera.position.set(PLAYER_START.x, BOOT_EYE_Y, PLAYER_START.z);
const bootDir = new THREE.Vector3(
  LOOK_AT.x - PLAYER_START.x,
  LOOK_AT.y - BOOT_EYE_Y,
  LOOK_AT.z - PLAYER_START.z,
).normalize();
const BOOT_YAW = Math.atan2(-bootDir.x, -bootDir.z);
const BOOT_PITCH = Math.asin(THREE.MathUtils.clamp(bootDir.y, -1, 1));
camera.rotation.order = 'YXZ';

// The walker (ticket ticket 284). On portrait aspects the boot look tilts down by
// the fov tokens' portraitPitch (banked debt 1: the tall frame seated its
// lower third on readable blades instead of the near bank at the edge).
const isPortraitAspect = () => viewportAspect() < 1;
const portraitPitchRad = THREE.MathUtils.degToRad(fov.portraitPitch);
let portraitNow = isPortraitAspect();
const bootPitch = () => BOOT_PITCH + (portraitNow ? portraitPitchRad : 0);
const walk = createWalkState(PLAYER_START.x, PLAYER_START.z, BOOT_YAW, bootPitch());
camera.rotation.set(bootPitch(), BOOT_YAW, 0);

// --- sky and environment (SKILL.md §3) ---
const sky = new Sky();
sky.scale.setScalar(10000);
const su = sky.material.uniforms;
su.turbidity.value = dusk.skyTurbidity;
su.rayleigh.value = dusk.skyRayleigh;
su.mieCoefficient.value = dusk.skyMie;
su.mieDirectionalG.value = dusk.skyG;
// The one sun-direction function (water.js): the Sky's sun, the key light
// and the water's sunDirection all read it, so light, sky and reflection
// can never disagree.
const sunDir = sunDirectionFor(dusk);
su.sunPosition.value.copy(sunDir);
// The visible disc rests on the ridge while the key light stays higher
// (tokens.js: two elevations, one sun). The disc and its halo billboard at
// the disc elevation; the sky glow and the key read the light elevation.
const discDir = new THREE.Vector3().setFromSphericalCoords(
  1,
  THREE.MathUtils.degToRad(90 - dusk.sunDiscElevation),
  THREE.MathUtils.degToRad(dusk.sunAzimuth),
);
// The physical disc clamps to white at this exposure; the ticket and the
// look review ask for an orange glow core on the ridge, so the visible sky
// shows the glow without the disc (the environment copy drops it too).
su.showSunDisc.value = 0;
// Code review round 11 nit: the vendor is byte-pinned at three 0.187.0 and
// its Sky shader declares cloudCoverage, cloudDensity, showSunDisc and time,
// so the presence guards around these assignments were dead branches.
// Look review 281 round 1: the vendored cloud branch stays INERT — its field
// scale cannot carve bodies and the glow shell paints over its band (the
// provenance rides in docs/DECISIONS.md). clouds.js is the cloud layer and
// honours the same two tokens.
su.cloudCoverage.value = 0;
su.cloudDensity.value = 0;
scene.add(sky);

// --- sun core (look review round 2, rebuilt round 8): the physical sky disc
// clamps to white at this exposure, so the visible sky shows its own sun: an
// OPAQUE orange disc body (normal-blended, so the disc keeps its saturated
// hue over any sky behind it) inside an additive warm halo whisper. A purely
// additive core cannot work at this exposure: it sums over the bright horizon
// band and clips back to cream no matter how low its radiance drops (bisected
// in captures). The far ridge occludes the lower part through the depth test.
// ShaderMaterial, not Basic/Lambert (ticket rule).
// The core edge's inner smoothstep share: the disc's rim stays crisp (fix
// round 283 look 3 — a soft rim read as a blob); 0.88 leaves a two-percent
// feather so the edge antialiases without smearing. Declared above the
// material: the fragment template reads it at construction.
const CORE_EDGE_INNER = 0.88;
const coreMat = new THREE.ShaderMaterial({
  uniforms: {
    uHot: { value: new THREE.Color(dusk.sunCoreHotColor) },
    uIntensity: { value: dusk.sunCoreIntensity },
    uCoreFrac: { value: dusk.sunCoreDegrees / dusk.sunHaloDegrees },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec3 uHot; uniform float uIntensity; uniform float uCoreFrac; varying vec2 vUv;
    void main(){ float d = length(vUv - 0.5) * 2.0;
      float a = 1.0 - smoothstep(uCoreFrac * ${CORE_EDGE_INNER}, uCoreFrac, d);
      gl_FragColor = vec4(uHot * uIntensity, a); }`,
  blending: THREE.NormalBlending,
  transparent: true,
  depthWrite: false,
});
const CORE_DIST = 9000; // inside the sky shell at 10000
const core = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), coreMat);
core.renderOrder = 3; // over the halo, the clouds and the horizon glow band
core.position.copy(discDir).multiplyScalar(CORE_DIST);
const coreSize = 2 * CORE_DIST * Math.tan(THREE.MathUtils.degToRad(dusk.sunHaloDegrees / 2));
core.scale.set(coreSize, coreSize, 1);
scene.add(core);

// The halo: a separate additive whisper around the disc body, so the sun
// reads as a light source and not a sticker (look review round 2).
const haloMat = new THREE.ShaderMaterial({
  uniforms: {
    uColor: { value: new THREE.Color(dusk.sunCoreColor) },
    uHalo: { value: dusk.sunHaloIntensity },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec3 uColor; uniform float uHalo; varying vec2 vUv;
    void main(){ float d = length(vUv - 0.5) * 2.0;
      // Fix round 283 (look 3): the halo peaks at the disc centre, so its
      // additive wash sat over the core and clipped the seated disc back to
      // cream. The peak now rides just OUTSIDE the core edge — a ring, not a
      // centre wash — so the disc keeps a crisp warm rim with a tight glow
      // around it, as the target's sun does.
      float halo = uHalo * exp(-pow((d - 0.55) * 2.8, 2.0)) * (1.0 - smoothstep(0.6, 1.0, d));
      gl_FragColor = vec4(uColor * halo, 1.0); }`,
  blending: THREE.AdditiveBlending,
  transparent: true,
  depthWrite: false,
});
const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat);
halo.renderOrder = 2; // under the disc body, over the clouds
halo.position.copy(discDir).multiplyScalar(CORE_DIST);
halo.scale.set(coreSize, coreSize, 1);
scene.add(halo);

// The ridge glow (ticket 283 banked debt): a wide additive warm wash around
// the disc, the subtle glow the target shows spilling onto the nearby ridge.
// The ridge occludes its lower part through the depth test, as the target's
// sun does; the disc body stays out of the bloom pass (dusk-light.test).
const sunGlowMat = new THREE.ShaderMaterial({
  uniforms: {
    uColor: { value: new THREE.Color(dusk.sunCoreColor) },
    uIntensity: { value: dusk.sunGlowIntensity },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec3 uColor; uniform float uIntensity; varying vec2 vUv;
    void main(){ float d = length(vUv - 0.5) * 2.0;
      float g = uIntensity * exp(-d * 2.4) * (1.0 - smoothstep(0.5, 1.0, d));
      gl_FragColor = vec4(uColor * g, 1.0); }`,
  blending: THREE.AdditiveBlending,
  transparent: true,
  depthWrite: false,
});
const sunGlowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sunGlowMat);
sunGlowMesh.renderOrder = 1; // over the clouds, under the halo and the disc
sunGlowMesh.position.copy(discDir).multiplyScalar(CORE_DIST);
const sunGlowSize = 2 * CORE_DIST * Math.tan(THREE.MathUtils.degToRad(dusk.sunGlowDegrees / 2));
sunGlowMesh.scale.set(sunGlowSize, sunGlowSize, 1);
scene.add(sunGlowMesh);

// The bloom seed (ticket 283 fix round, banked debt (b), the dull disc): a
// tight additive core whose radiance CLEARS the bloom threshold (2.5 /
// exposure), so the UnrealBloomPass kernel wraps the seated disc in the soft
// radial bloom the references show. The disc BODY stays under the threshold
// (tests/dusk-light.test.mjs pins it); the seed is a separate mesh, and the
// night stop's intensity token is zero so the moon never blooms.
const seedMat = new THREE.ShaderMaterial({
  uniforms: {
    uColor: { value: new THREE.Color(dusk.sunCoreColor) },
    uIntensity: { value: dusk.sunSeedIntensity },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec3 uColor; uniform float uIntensity; varying vec2 vUv;
    void main(){ float d = length(vUv - 0.5) * 2.0;
      // The taper to zero at the quad edge is load-bearing: an untapered
      // additive square dumps a sheet over the sky and feeds the bloom
      // pass's mip chain blocky rectangles (bisected in the fix-round
      // capture). exp alone leaves 6% of the peak in the corners.
      float g = uIntensity * exp(-d * 2.2) * (1.0 - smoothstep(0.75, 1.0, d));
      gl_FragColor = vec4(uColor * g, 1.0); }`,
  blending: THREE.AdditiveBlending,
  transparent: true,
  depthWrite: false,
});
// The seed spans this share of the halo diameter: wide enough for the bloom
// kernel to grab, tight enough that the disc body keeps its orange read. Fix
// round 283 (look 3): 1.2 read as a diffuse white blob at the frame scale and
// 0.8 still washed the core rim; 0.45 keeps the bloom halo tight around the
// seated disc while the seed clears the threshold for the kernel.
const SEED_DEG_FACTOR = 0.45;
const seed = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), seedMat);
seed.renderOrder = 4; // over the disc body: the hot centre of the glow
seed.position.copy(discDir).multiplyScalar(CORE_DIST);
const seedSize = 2 * CORE_DIST * Math.tan(THREE.MathUtils.degToRad((dusk.sunHaloDegrees * SEED_DEG_FACTOR) / 2));
seed.scale.set(seedSize, seedSize, 1);
scene.add(seed);

// The one sky gradient (ticket 283 fix round, banked debts (a) and (d)): a
// single OPAQUE dome painting one three-stop vertical gradient — horizon
// through mid to zenith — plus the warm horizon haze and the sun-side warmth
// of stillwater/src/sky-gradient.js. The old stack (physical sky + horizon
// glow shell + zenith teal veil) banded: stacked alpha ramps step, the gold
// plateau met a hard teal line, and wherever the hill silhouette dipped the
// pale stack read as a notch at the horizon edge. An opaque backdrop
// retires the whole seam class — no shell rim, seam or plateau edge can draw
// a line across the sky any more. The cloud sphere sits in front of this
// dome at every altitude (clouds.js: the constant-radius fix for the comb
// crossing the old cylinder drew); the sky shell stays alive for the
// environment bake.
const skyDomeMat = new THREE.ShaderMaterial({
  uniforms: {
    uHorizon: { value: new THREE.Color(dusk.skyHorizonColor) },
    uMid: { value: new THREE.Color(dusk.skyMidColor) },
    uZenith: { value: new THREE.Color(dusk.skyZenithColor) },
    uH1: { value: Math.sin(THREE.MathUtils.degToRad(dusk.skyMidDegrees)) },
    uZ0: { value: Math.sin(THREE.MathUtils.degToRad(dusk.skyZenithStartDegrees)) },
    uZ1: { value: Math.sin(THREE.MathUtils.degToRad(dusk.skyZenithDegrees)) },
    uSunDir: { value: sunDir.clone() },
    uSunTint: { value: new THREE.Color(dusk.sunCoreColor) },
    uSunSideGain: { value: SUN_SIDE_GAIN },
  },
  vertexShader: 'varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: skyGradientFragmentGlsl(),
  transparent: SKY_DOME.transparent,
  depthWrite: SKY_DOME.depthWrite,
  side: THREE.BackSide,
});
const SKY_DOME_RADIUS_M = 9800; // behind the cloud sphere (9400), in front of the sky shell (10000)
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(SKY_DOME_RADIUS_M, 48, 24), skyDomeMat);
scene.add(skyDome);

// The output dither amplitude (the shells and the dome carry their own): one
// 8-bit step, a numeric technique, not a look.
const FINAL_DITHER = 0.00392;

// The bloom threshold numerator (SKILL.md §11): the threshold is this number
// over the SAMPLED exposure, on every frame the time changes. Named once here
// (fix round 283 design 7: the literal sat unnamed at two sites); the two
// readers below — the pass construction and the per-frame write — read the
// name.
const BLOOM_THRESHOLD_NUMERATOR = 2.5;

// The cloud layer (look review 281 round 1): sparse rose-gold bodies near
// the horizon, honours the cloudCoverage / cloudDensity tokens; the dome
// module owns the shader and its tolerances.
const clouds = createCloudDome();
scene.add(clouds);
// The dawn mist band (fix round 283 cluster 3, look 2): the low shell over
// the water the target's dawn lays on the glass lake; the strength token is
// per palette and the frame loop writes the sampled stop's value.
const mist = createMistBand();
scene.add(mist);

// The star dome (ticket 283, SKILL.md §10): 4000 seeded points, centred
// on the camera by the frame loop; the opacity reads the sampled star ramp.
const stars = createStars();
scene.add(stars);

// Environment light: a copy of the sky without the sun disc, baked once and
// re-baked at most once a second while the time changes (ticket 283,
// SKILL.md §3). The generator stays alive for the re-bakes; each new target
// disposes the previous one.
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
const envSky = new Sky();
envSky.scale.setScalar(10000);
envSky.material.uniforms = THREE.UniformsUtils.clone(sky.material.uniforms);
envSky.material.uniforms.showSunDisc.value = 0;
envScene.add(envSky);
let envTarget = pmrem.fromScene(envScene);
scene.environment = envTarget.texture;
// The ticket bakes the environment as a fill, not a second sun; round 5
// moved the value into the dusk tokens, and time.js samples it per hour.
scene.environmentIntensity = dusk.envIntensity;

// --- fog (SKILL.md §4): the sky colour at the horizon for dusk ---
scene.fog = new THREE.FogExp2(new THREE.Color(dusk.fogColor), 1 / dusk.fogDistance);

// --- lights (SKILL.md §5): one shadow-casting key, one hemisphere fill ---
const key = new THREE.DirectionalLight(new THREE.Color(dusk.sunColor), dusk.sunIntensity);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.blurSamples = 12;
// Look review round 6: the long shadows must fall ACROSS the basin, so the
// shadow box covers the whole bowl and the middle hills (round 5's +-60 m box
// stopped at the near shore and the hills ran shadowless). The light stands
// KEY_STANDOFF metres out along the sun ray so the box reaches the far ridge
// (code review round 11 nit: the standoff was an unnamed literal).
const KEY_STANDOFF = 400; // m along the sun ray, camera to key light
key.shadow.camera.left = -160;
key.shadow.camera.right = 160;
key.shadow.camera.top = 120;
key.shadow.camera.bottom = -120;
key.shadow.camera.near = 1;
key.shadow.camera.far = 800;
// Anti-acne (design review round 2, widened round 6): the dusk sun rakes the
// far slopes almost parallel and the wider box costs texel size, so the
// normalBias offsets the shadow lookup further along the surface normal; the
// depth bias stays a small negative so nothing leaks.
// Look review round 8: three r187 filters PCF with a per-fragment noise
// rotation (interleaved gradient noise over a five-tap Vogel disk); against
// the stretched self-shadow map a 6.8 degree sun writes, that dither lattice
// reads as a stipple grid over the shore. VSM's Chebyshev filter carries no
// screen-space dither, and radius 10 keeps the penumbra soft.
key.shadow.bias = -0.0015;
key.shadow.normalBias = 0.5;
key.shadow.radius = 10;
scene.add(key, key.target);
const hemi = new THREE.HemisphereLight(
  new THREE.Color(dusk.hemiSkyColor),
  new THREE.Color(dusk.hemiGroundColor),
  dusk.hemiIntensity,
);
scene.add(hemi);

// --- terrain (SKILL.md §6-7): one height field, vertex colours, detail maps ---
// The detail-map bytes and their tuning live in the pure detail.js module;
// only the DataTexture wrapping happens here.
function dataTexture(data, size, colorSpace) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.colorSpace = colorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  t.needsUpdate = true;
  return t;
}

const geo = new THREE.PlaneGeometry(600, 600, 300, 300);
geo.rotateX(-Math.PI / 2);
const pos = geo.attributes.position;
for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));

// Shading normals from a box-averaged height field (look review round 6: the
// far ridge ran thin bright seams). The 2 m lattice's own micro noise — ripple
// crests — made the raking dusk key fire dashed bright facets along the mid
// slopes. Averaging five cells (10 m) lets the LANDFORM shape the light; the
// detail maps still carry the grain at texture scale. Shadow casting reads the
// real geometry, so the long shadows stay honest.
const GRID = 300; // segments per side; 301 x 301 vertices
const BOX = 2; // half-width of the averaging box in cells
const shaded = new Float32Array(pos.count);
for (let iz = 0; iz <= GRID; iz++) {
  for (let ix = 0; ix <= GRID; ix++) {
    let sum = 0;
    let n = 0;
    for (let dz = -BOX; dz <= BOX; dz++) {
      for (let dx = -BOX; dx <= BOX; dx++) {
        const zx = Math.min(GRID, Math.max(0, ix + dx));
        const zz = Math.min(GRID, Math.max(0, iz + dz));
        sum += pos.getY(zz * (GRID + 1) + zx);
        n++;
      }
    }
    shaded[iz * (GRID + 1) + ix] = sum / n;
  }
}
{
  const cell = 600 / GRID; // metres per cell
  const nrmAttr = new Float32Array(pos.count * 3);
  const at = (ix, iz) => shaded[Math.min(GRID, Math.max(0, iz)) * (GRID + 1) + Math.min(GRID, Math.max(0, ix))];
  for (let iz = 0; iz <= GRID; iz++) {
    for (let ix = 0; ix <= GRID; ix++) {
      const nx = (at(ix - 1, iz) - at(ix + 1, iz)) / (2 * cell);
      const nz = (at(ix, iz - 1) - at(ix, iz + 1)) / (2 * cell);
      const len = Math.hypot(nx, 1, nz);
      const i = (iz * (GRID + 1) + ix) * 3;
      nrmAttr[i] = nx / len;
      nrmAttr[i + 1] = 1 / len;
      nrmAttr[i + 2] = nz / len;
    }
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(nrmAttr, 3));
}

const nrm = geo.attributes.normal;
const colors = new Float32Array(pos.count * 3);
for (let i = 0; i < pos.count; i++) {
  const c = colourFor(pos.getX(i), pos.getZ(i), pos.getY(i), 1 - nrm.getY(i));
  colors[i * 3] = c.r;
  colors[i * 3 + 1] = c.g;
  colors[i * 3 + 2] = c.b;
}
geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

const detail = tileableNoise(DETAIL_SPEC.size, DETAIL_SPEC.period, DETAIL_SPEC.octaves, DETAIL_SPEC.seed);
// Roughness 1 clamps the specular lobe to flat: with a normal map and a
// grazing key, any sharper lobe fires isolated bright glints on the sunlit
// ridge (look review round 4: bloom fireflies). The grain now reads through
// the albedo map and the normal relief, not through glints.
const mat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 1,
  metalness: 0,
  map: dataTexture(greyData(DETAIL_SPEC), DETAIL_SPEC.size, THREE.SRGBColorSpace),
  normalMap: dataTexture(normalData(detail, DETAIL_SPEC.size, DETAIL_SPEC.normalStrength), DETAIL_SPEC.size, THREE.NoColorSpace),
  normalScale: new THREE.Vector2(DETAIL_SPEC.normalScale, DETAIL_SPEC.normalScale),
});
// Round 8: the detail maps fade with view distance (the spec owns the radii).
// A repeated tile reads as a regular grid at mid distance even at low
// contrast — the periodicity shows, not the contrast. Round 12: the fade
// neutralises ONLY the map sample and relaxes the normal to flat beyond
// fadeFar; the vertex colours of colour.js survive to the fog. Mixing the
// whole albedo to white (the round-8 injection) washed the middle ground
// pale and left the far ridges single-tone cutouts.
// The sun-side rim on the hills (ticket 283 banked debt): a view-grazing
// emission weighted by how much the normal faces the key light, so the
// sun-facing ridges catch a rim and the hill base stops merging with the
// meadow ring into one tonal mass; plus the ridge haze that stacks the far
// slopes back into the fog. The source lives in stillwater/src/terrain-
// shade.js (pure): the declarations and the block compose there, and
// tests/terrain-rim.test.mjs pins the composer's output — an undeclared
// uniform fails the whole program and three skips the mesh in silence, which
// is how the hills vanished from every capture until the declaration shipped.
mat.onBeforeCompile = (shader) => {
  shader.fragmentShader = terrainRimPatchFragment(
    shader.fragmentShader.replace('#include <map_fragment>', mapFragmentGlsl(DETAIL_SPEC)),
    normalFragmentGlsl(),
  );
  shader.uniforms.uRimColor = { value: new THREE.Color(1, 1, 1) };
  shader.uniforms.uRimStrength = { value: tokens.terrainRim.strength };
  shader.uniforms.uRimPower = { value: tokens.terrainRim.power };
  shader.uniforms.uRimSunDir = { value: new THREE.Vector3(0, 1, 0) };
  shader.uniforms.uSunSideGain = { value: tokens.terrainRim.sunSideGain };
  // The ridge haze knobs are tokens; the tint is the live fog colour, copied
  // in the frame loop below (the palette's warm sky hue at the hour).
  shader.uniforms.uRidgeTint = { value: new THREE.Color(1, 1, 1) };
  shader.uniforms.uRidgeStart = { value: tokens.terrainHaze.start };
  shader.uniforms.uRidgeEnd = { value: tokens.terrainHaze.end };
  // The ridge haze mix is per-palette now (fix round 283 item 6): the frame
  // loop writes the sampled stop's ridgeHazeMix every frame; the dusk token
  // seeds the uniform until the first write.
  shader.uniforms.uRidgeMix = { value: dusk.ridgeHazeMix };
  // The ground shade tint (fix round 283 item 8): the per-stop groundTint,
  // written per frame from the sampled stop; white at the day stops.
  shader.uniforms.uGroundTint = { value: new THREE.Color(dusk.groundTint) };
  // The tint's reach (fix round 283 clusters 3/5): the per-stop groundTintReach.
  shader.uniforms.uTintReach = { value: dusk.groundTintReach };
  mat.userData.shader = shader;
};
mat.map.repeat.set(DETAIL_SPEC.repeat, DETAIL_SPEC.repeat);
mat.normalMap.repeat.set(DETAIL_SPEC.repeat, DETAIL_SPEC.repeat);
// Look review round 6: the tile ran axis-aligned with the lattice, so the
// grazing smear read as axis-aligned hair. The rotation breaks the alignment.
mat.map.rotation = DETAIL_SPEC.rotation;
mat.normalMap.rotation = DETAIL_SPEC.rotation;
const terrain = new THREE.Mesh(geo, mat);
terrain.castShadow = true;
terrain.receiveShadow = true;
scene.add(terrain);

// --- the shared state and the settings store (ticket 288, built early for
// ticket 289) -----------------------------------------------------------------
// Reduced motion lives in the shared state module (code review 281 MUST 1):
// the flag follows the OS media query live, and the frame loop reads it each
// frame. The listener only updates the flag.
const state = createProductState();
// The seven persisted settings: one validation/merge module (settings.js)
// and one localStorage adapter under the pinned key. Every control in the
// Settings panel writes its field through the store; the store validates,
// persists and calls applySettings, which pushes the values into the live
// systems — the walker's invert-Y, the reduced-motion flag, the camera's
// reference field of view, the look sensitivity, the sound bed's volume and
// (ticket 289) the quality tier's scene rebuild. A throwing or missing
// storage backend degrades to the defaults (the module never throws), so a
// privacy-mode page still boots. The store is created BEFORE the scene
// builds its water and grass, so the boot tier is the stored one from the
// first build: a returning user on "low" never plants a medium meadow.
const safeStorage = (() => {
  try {
    const store = globalThis.localStorage;
    store.getItem(tokens.settings.key); // the access itself can throw
    return store;
  } catch {
    return null;
  }
})();
let lookSensitivity = tokens.settings.sensitivityDefault;

function applySettings(s) {
  state.invertY = s.invertY;
  state.reducedMotion = s.reducedMotion;
  lookSensitivity = s.mouseSensitivity;
  // The stored field of view replaces fov.default as the REFERENCE degrees
  // of the aspect-adaptive formula (fov.js): at the reference aspect the
  // camera reads the stored value exactly, and every other aspect keeps the
  // ticket 280/284 adaptation (the held horizontal coverage, the portrait
  // cap), so no pinned frame moves.
  camera.fov = verticalFovFor(camera.aspect, { ...fov, default: s.fov });
  camera.updateProjectionMatrix();
  // Sound off mutes through the same setVolume seam the slider drives;
  // switching it back on restores the stored volume (the ticket's pairing).
  audio.setVolume(s.soundOn ? s.volume : 0);
  // The quality tier (ticket 289): the one field that rebuilds scene
  // geometry — the grass batch, the water mirror and the fog scale — so it
  // rides the same live seam as the other six, applied only when the tier
  // actually changes.
  if (s.quality !== qualityTier) applyQualityTier(s.quality);
}

// The tier rebuild (ticket 289): dispose the old grass batch and the old
// water mirror, and rebuild both at the new tier's tokens. The new batch
// plants round the walker's current spot through the grass ticket's staged
// recentre machinery at that centre, so a player who walked away keeps grass
// around them; the scene holds the new water as its handle and the live time
// sample is reapplied in the same tick, so a later time change writes the
// new object's uniforms — never the disposed one's.
function disposeGrass(mesh) {
  mesh.geometry.dispose();
  mesh.material.dispose();
  // The renderer releases the instance attribute buffers on the mesh's
  // dispose event (its onInstancedMeshDispose listener, attached while the
  // batch renders).
  mesh.dispatchEvent({ type: "dispose" });
}
function disposeWater(mesh) {
  const u = mesh.material.uniforms;
  u.normalSampler?.value?.dispose?.();
  u.shoreMaskSampler?.value?.dispose?.();
  // The reflection target lives in the add-on's closure; its texture keeps
  // a renderTarget back-reference, which is the disposal handle.
  u.mirrorSampler?.value?.renderTarget?.dispose?.();
  mesh.geometry.dispose();
  mesh.material.dispose();
}
function applyQualityTier(tier) {
  const q = tokens.quality[tier];
  qualityTier = tier;
  fogScale = tokens.quality.medium.drawDistance / q.drawDistance;
  grassRadius = placementRadiusFor(tier);
  const oldGrass = grass;
  grass = buildGrass(q.grassCount, {
    centre: { x: walk.x, z: walk.z },
    sunDirection: sunDir,
    radius: grassRadius,
  });
  scene.remove(oldGrass);
  disposeGrass(oldGrass);
  scene.add(grass);
  grassCentreX = walk.x;
  grassCentreZ = walk.z;
  const oldWater = water;
  water = createWater(tier);
  scene.remove(oldWater);
  disposeWater(oldWater);
  scene.add(water);
  // The new water starts on the dusk palette its constructor seeds; the
  // live sample reapplies it in the same tick, so the first frame after the
  // switch already shows the hour's colours.
  applyTimeSample(lastSample);
}

const settings = createSettingsStore({
  storage: safeStorage,
  // The reduced-motion default is the matchMedia preference at first run:
  // the shared state already queried it (state.js).
  fallbacks: defaultSettings(state.reducedMotion),
  onChange: applySettings,
});

// --- the quality tiers (ticket 289) -------------------------------------------
// The tier the scene is built on and the two ratios it drives. The
// placement radius scales the token radius by the tier draw distance over
// the medium baseline; the fog scale multiplies the time system's baseline
// density by the inverse ratio, so the low tier raises density and lowers
// draw distance — the direction the PRD's Performance row asks for. Both
// follow the tier through every time rewrite: applyTimeSample reads
// fogScale each frame the time changes.
const placementRadiusFor = (tier) =>
  tokens.grass.radius * (tokens.quality[tier].drawDistance / tokens.quality.medium.drawDistance);
let qualityTier = settings.get().quality;
let fogScale = tokens.quality.medium.drawDistance / tokens.quality[qualityTier].drawDistance;
let grassRadius = placementRadiusFor(qualityTier);

// --- water (SKILL.md §8): the real scene mirror fills the basin, and the
// shore band carries the exact level-set waterline, so the lake edge reads
// as one smooth curve instead of the 2 m terrain grid's stairs (design
// review 281). Both build from the tokens; no water-level number here.
// The mirror's texture dimensions are the quality tier's (ticket 289).
let water = createWater(qualityTier);
scene.add(water);
scene.add(createShoreBand());

// --- grass (ticket 282): one instanced batch of blades round the player ---
// The count and the placement radius are the quality tier's (ticket 289);
// the batch plants through grassAllowedAt, so no blade grows in water or on
// cliffs, and none plants inside the water mask's feather. The sway runs in
// the vertex shader; the frame loop below feeds uTime and the reduced-motion
// wind strength.
let grass = buildGrass(tokens.quality[qualityTier].grassCount, {
  centre: PLAYER_START,
  sunDirection: sunDir,
  radius: grassRadius,
});
scene.add(grass);

// --- post chain (SKILL.md §11): render, bloom, output, vignette ---
const target = new THREE.WebGLRenderTarget(innerWidth, innerHeight,
  { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, target);
composer.setPixelRatio(Math.min(devicePixelRatio, 2));
composer.addPass(new RenderPass(scene, camera));
// Bloom sees the scene BEFORE exposure: divide the threshold by the exposure.
// The radius stays wide (round 2) for the sun halo; the threshold is a token
// raised in round 4 so glint pixels on the lit ridge stay out of the bloom.
// Design review round 1: the strength and radius are dusk tokens too — the
// post chain carries no anonymous literals.
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight),
  dusk.bloomStrength, dusk.bloomRadius, BLOOM_THRESHOLD_NUMERATOR / dusk.exposure);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const vignettePass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uStrength: { value: dusk.vignetteStrength }, uSize: { value: dusk.vignetteSize } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uStrength, uSize; varying vec2 vUv;
    ${GLSL_HASH}
    void main(){ vec4 c = texture2D(tDiffuse, vUv); float d = distance(vUv, vec2(0.5));
      c.rgb *= mix(1.0, smoothstep(uSize, uSize - 0.45, d), uStrength);
      // Ticket 283 banked debt: one 8-bit step of screen-space dither on the
      // output, so the sky's smooth gradients never stripe again.
      c.rgb += (hash12(gl_FragCoord.xy) - 0.5) * ${FINAL_DITHER.toFixed(5)};
      gl_FragColor = c; }`,
});
composer.addPass(vignettePass);

addEventListener('resize', () => {
  camera.aspect = viewportAspect();
  // The stored settings field of view stays the reference degrees across
  // resizes (ticket 288); at the default it reproduces the old formula
  // exactly.
  camera.fov = verticalFovFor(camera.aspect, { ...fov, default: settings.get().fov });
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  // Crossing the portrait boundary moves the boot tilt with it (ticket ticket 284).
  const portrait = viewportAspect() < 1;
  if (portrait !== portraitNow) {
    walk.pitch += portrait ? portraitPitchRad : -portraitPitchRad;
    portraitNow = portrait;
  }
});

// --- input (ticket ticket 284): WASD, pointer lock and the drag-look fallback ------
// The whole session is controls.js (fix round): a pure module bound to the
// real DOM surfaces, carrying the corrected semantics — pointer-lock
// denials are counted and retried by the next click instead of latching the
// fallback, the pause episode closes on resume transitions instead of only
// on a lock, and blur releases the held keys. tests/controls.test.mjs
// drives it with doubles; the scene only wires the surfaces and drains the
// bag each frame.
const controls = createWalkControls({ canvas: renderer.domElement, document, window });
// One mutable input bag the frame loop drains: no allocation per frame. The
// look deltas accumulate between frames (mousemove fires per event); the
// walk step consumes them and the loop zeroes them after.
const input = controls.input;

// --- sound bed (ticket 285): wind and dawn birds, made in code --------------
// One lazily-built AudioContext: audio.js binds the first pointerdown or
// keydown itself, so no sound starts before the user's first action. The
// pause episode (Esc, lock loss, blur) and the shell's resume seam carry
// the suspend/resume; the frame loop below feeds the bird scheduler.
const audio = createAudio({ window, document });
window.addEventListener(PAUSE_EVENT, () => audio.pause());
// The resume seam lifts the bed only while the walk continues (ticket 288,
// the banked 286 restart deviation): Restart dispatches the same event to
// close the pause episode — pinned by shell.test — but with the phase back
// at "start" the bed stays suspended, and a restarted start screen is as
// silent as a cold one. Walk and Resume carry the phase to "walking"
// before the event, so they still lift it; the 285 audio proof's
// resume-seam claim runs during a walk, where the episode lives.
window.addEventListener(RESUME_EVENT, () => {
  if (shell.phase === "walking") audio.resume();
});

// --- frame loop (SKILL.md §13): THREE.Timer, dt clamped, no allocation ---
const timer = new THREE.Timer();
let elapsed = 0;

// The boot applySettings (ticket 288): the stored settings push into the
// live systems once the audio bed exists — the volume line of applySettings
// needs it. The store itself was created before the scene built its water
// and grass, so the boot tier is already the stored one (ticket 289); this
// call finds the tier unchanged and rebuilds nothing.
applySettings(settings.get());

// The Settings panel controls: every control reads and writes its field
// through the store on the live event (input for the ranges, change for the
// checkbox and the select). The boot values come from the store — a
// returning user sees their settings, a first run the defaults — and the
// range geometry comes from the tokens: the markup carries no min/max/step,
// the time slider's rule.
const settingEls = {
  mouseSensitivity: document.getElementById("stillwater-setting-sensitivity"),
  invertY: document.getElementById("stillwater-inverty"),
  fov: document.getElementById("stillwater-setting-fov"),
  quality: document.getElementById("stillwater-setting-quality"),
  volume: document.getElementById("stillwater-setting-volume"),
  soundOn: document.getElementById("stillwater-setting-sound"),
  reducedMotion: document.getElementById("stillwater-setting-reducedmotion"),
};
const settingGeometry = {
  mouseSensitivity: { min: tokens.settings.sensitivityMin, max: tokens.settings.sensitivityMax, step: tokens.settings.sensitivityStep },
  fov: { min: tokens.fov.min, max: tokens.fov.max, step: tokens.settings.fovStep },
  volume: { min: tokens.settings.volumeMin, max: tokens.settings.volumeMax, step: tokens.settings.volumeStep },
};
for (const [field, geo] of Object.entries(settingGeometry)) {
  const el = settingEls[field];
  if (!el) continue;
  el.min = String(geo.min);
  el.max = String(geo.max);
  el.step = String(geo.step);
}
// The numeric readouts beside the three ranges (STANDARDS §4.1.6: the state
// the user needs is visible).
const settingReadouts = {
  mouseSensitivity: document.getElementById("stillwater-setting-sensitivity-value"),
  fov: document.getElementById("stillwater-setting-fov-value"),
  volume: document.getElementById("stillwater-setting-volume-value"),
};
const settingEvent = {
  mouseSensitivity: "input", invertY: "change", fov: "input",
  quality: "change", volume: "input", soundOn: "change", reducedMotion: "change",
};
const readSetting = (field, el) => {
  if (el.type === "checkbox") return el.checked;
  if (field === "quality") return el.value;
  return Number(el.value);
};
const syncSettingsUi = () => {
  const s = settings.get();
  for (const [field, el] of Object.entries(settingEls)) {
    if (!el) continue;
    if (el.type === "checkbox") el.checked = Boolean(s[field]);
    else el.value = String(s[field]);
  }
  for (const [field, out] of Object.entries(settingReadouts)) {
    if (out) out.value = String(s[field]);
  }
};
for (const [field, el] of Object.entries(settingEls)) {
  if (!el) continue;
  el.addEventListener(settingEvent[field], () => {
    settings.set(field, readSetting(field, el));
    syncSettingsUi();
  });
}
syncSettingsUi();

// The walk bob (ticket ticket 284): a sine on a phase advanced by the distance
// walked — one cycle per walkBob.period seconds at the walkSpeed — riding the
// camera y only while the walker moves. The staging pump (fix round 3 G,
// first caller) spreads a recentre rebuild over frames: this many placement
// steps per frame keeps every pump inside the frame budget.
const TAU = Math.PI * 2;
const STAGE_STEPS_PER_FRAME = 1500;
let bobPhase = 0;
let grassCentreX = PLAYER_START.x;
let grassCentreZ = PLAYER_START.z;

// --- the time engine (ticket 283) -----------------------------------------
// Current and target both start at the dusk stop: the pinned first frame
// stays unchanged, and Restart (the shell ticket) restores the same value.
// The normaliser is the engine's one wrapTime (fix round 283 item 12: the
// scene's private copy is retired).
let currentTime = DAY_STOPS.indexOf("dusk");
let targetTime = currentTime;
let appliedTime = Number.NaN;
let pendingRebake = false;
let lastRebake = performance.now() / 1000;
// The environment bakes since boot: the boot bake plus every re-bake.
let pmremRebakes = 1;
// The blended key-light pair the water and the terrain rim read: sRGB float
// channels, written by applyTimeSample through keyPairFor (time.js — the one
// statement the hermetic cross-fade bounds pin shares). The night stop's
// sunColor and sunIntensity carry the moonlight (SKILL.md §12); the swap
// cross-fades through the band from sampled sun elevation 0 down to -1 in
// BOTH directions, colour, intensity and direction each blending inside it.
const lastKey = { intensity: dusk.sunIntensity, color: [1, 1, 1] };
let lastSample = sampleTimes(currentTime);
// Scratch vectors: the loop and the applier allocate nothing (SKILL.md §13).
const sunVec = new THREE.Vector3();
const moonVec = new THREE.Vector3();
const keyVec = new THREE.Vector3();
const discVec = new THREE.Vector3();
const setSunVec = (out, elevation, azimuth) =>
  out.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elevation), THREE.MathUtils.degToRad(azimuth));

// Writes the sampled parameter set onto sky, fog, lights, water, discs,
// shells, clouds, stars and post. Called on every frame the time changes
// and by setTime, so the sampled values and the rendered frame can never
// disagree.
function applyTimeSample(s) {
  lastSample = s;
  su.turbidity.value = s.skyTurbidity;
  su.rayleigh.value = s.skyRayleigh;
  su.mieCoefficient.value = s.skyMie;
  su.mieDirectionalG.value = s.skyG;
  setSunVec(sunVec, s.sunElevation, s.sunAzimuth);
  su.sunPosition.value.copy(sunVec);
  renderer.toneMappingExposure = s.exposure;
  // SKILL.md §11: the bloom threshold tracks the sampled exposure.
  bloom.threshold = BLOOM_THRESHOLD_NUMERATOR / s.exposure;
  scene.fog.color.setRGB(s.fogColor.r, s.fogColor.g, s.fogColor.b, THREE.SRGBColorSpace);
  // The quality tier's fog scale (ticket 289): the time system's baseline
  // density times medium drawDistance over the tier's, so the low tier
  // raises density and lowers draw distance — and the scale survives every
  // time rewrite, because it is applied here, on the one statement that
  // writes the density.
  scene.fog.density = fogScale / s.fogDistance;
  const moonMix = Math.min(1, Math.max(0, -s.sunElevation));
  setSunVec(moonVec, s.moonElevation, s.moonAzimuth);
  keyVec.copy(sunVec).lerp(moonVec, moonMix).normalize();
  const kp = keyPairFor(s);
  lastKey.intensity = kp.intensity;
  lastKey.color[0] = kp.rgb[0];
  lastKey.color[1] = kp.rgb[1];
  lastKey.color[2] = kp.rgb[2];
  const [kr, kg, kb] = kp.rgb;
  key.color.setRGB(kr, kg, kb, THREE.SRGBColorSpace);
  key.intensity = lastKey.intensity;
  hemi.color.setRGB(s.hemiSkyColor.r, s.hemiSkyColor.g, s.hemiSkyColor.b, THREE.SRGBColorSpace);
  hemi.groundColor.setRGB(s.hemiGroundColor.r, s.hemiGroundColor.g, s.hemiGroundColor.b, THREE.SRGBColorSpace);
  hemi.intensity = s.hemiIntensity;
  scene.environmentIntensity = s.envIntensity;
  // The water follows the same blended pair: at night the moon path reads.
  water.material.uniforms.sunDirection.value.copy(keyVec);
  water.material.uniforms.sunColor.value.setRGB(kr, kg, kb, THREE.SRGBColorSpace);
  water.material.uniforms.waterColor.value.setRGB(s.waterColor.r, s.waterColor.g, s.waterColor.b, THREE.SRGBColorSpace);
  // The mirror share and the ripple chop follow the hour too (fix round 283
  // items 2, 5 and 10): the dawn and noon lakes carry more sky mirror, and
  // the night chop breaks the moon path into shards.
  water.material.uniforms.uMirrorShare.value = s.waterMirrorShare;
  water.material.uniforms.uFresnelFloor.value = s.waterFresnelFloor;
  water.material.uniforms.uBodyFill.value = s.waterBodyFill;
  water.material.uniforms.distortionScale.value = distortionScaleFor(s.waterChop);
  // The shore collar and the near tone follow the hour too: they used to stay
  // on the dusk row for every time, which left a copper ring round the lake
  // at night (banked debt 6, resolved here).
  water.material.uniforms.uShoreTint.value.setRGB(s.waterShoreTint.r, s.waterShoreTint.g, s.waterShoreTint.b, THREE.SRGBColorSpace);
  water.material.uniforms.uShoreFade.value = s.waterShoreFade;
  water.material.uniforms.uNearColor.value.setRGB(s.waterNearColor.r, s.waterNearColor.g, s.waterNearColor.b, THREE.SRGBColorSpace);
  // The disc billboards follow the disc elevation; their sizes read the
  // sampled halo and glow degrees.
  setSunVec(discVec, s.sunDiscElevation, s.sunAzimuth);
  core.position.copy(discVec).multiplyScalar(CORE_DIST);
  halo.position.copy(discVec).multiplyScalar(CORE_DIST);
  sunGlowMesh.position.copy(discVec).multiplyScalar(CORE_DIST);
  seed.position.copy(discVec).multiplyScalar(CORE_DIST);
  const haloSize = 2 * CORE_DIST * Math.tan(THREE.MathUtils.degToRad(s.sunHaloDegrees / 2));
  core.scale.set(haloSize, haloSize, 1);
  halo.scale.set(haloSize, haloSize, 1);
  const glowSize = 2 * CORE_DIST * Math.tan(THREE.MathUtils.degToRad(s.sunGlowDegrees / 2));
  sunGlowMesh.scale.set(glowSize, glowSize, 1);
  const seedSpan = 2 * CORE_DIST * Math.tan(THREE.MathUtils.degToRad((s.sunHaloDegrees * SEED_DEG_FACTOR) / 2));
  seed.scale.set(seedSpan, seedSpan, 1);
  seedMat.uniforms.uColor.value.setRGB(s.sunCoreColor.r, s.sunCoreColor.g, s.sunCoreColor.b, THREE.SRGBColorSpace);
  seedMat.uniforms.uIntensity.value = s.sunSeedIntensity;
  coreMat.uniforms.uHot.value.setRGB(s.sunCoreHotColor.r, s.sunCoreHotColor.g, s.sunCoreHotColor.b, THREE.SRGBColorSpace);
  coreMat.uniforms.uIntensity.value = s.sunCoreIntensity;
  coreMat.uniforms.uCoreFrac.value = s.sunCoreDegrees / s.sunHaloDegrees;
  haloMat.uniforms.uColor.value.setRGB(s.sunCoreColor.r, s.sunCoreColor.g, s.sunCoreColor.b, THREE.SRGBColorSpace);
  haloMat.uniforms.uHalo.value = s.sunHaloIntensity;
  sunGlowMat.uniforms.uColor.value.setRGB(s.sunCoreColor.r, s.sunCoreColor.g, s.sunCoreColor.b, THREE.SRGBColorSpace);
  sunGlowMat.uniforms.uIntensity.value = s.sunGlowIntensity;
  // The one gradient dome carries the palette's sky bands (fix round 283):
  // horizon -> mid -> zenith with the two ramp altitudes, plus the live sun
  // direction and tint for the sun-side warmth.
  skyDomeMat.uniforms.uHorizon.value.setRGB(s.skyHorizonColor.r, s.skyHorizonColor.g, s.skyHorizonColor.b, THREE.SRGBColorSpace);
  skyDomeMat.uniforms.uMid.value.setRGB(s.skyMidColor.r, s.skyMidColor.g, s.skyMidColor.b, THREE.SRGBColorSpace);
  skyDomeMat.uniforms.uZenith.value.setRGB(s.skyZenithColor.r, s.skyZenithColor.g, s.skyZenithColor.b, THREE.SRGBColorSpace);
  skyDomeMat.uniforms.uH1.value = Math.sin(THREE.MathUtils.degToRad(s.skyMidDegrees));
  skyDomeMat.uniforms.uZ0.value = Math.sin(THREE.MathUtils.degToRad(s.skyZenithStartDegrees));
  skyDomeMat.uniforms.uZ1.value = Math.sin(THREE.MathUtils.degToRad(s.skyZenithDegrees));
  skyDomeMat.uniforms.uSunDir.value.copy(sunVec);
  skyDomeMat.uniforms.uSunTint.value.setRGB(s.sunCoreColor.r, s.sunCoreColor.g, s.sunCoreColor.b, THREE.SRGBColorSpace);
  // The dome's sun-side warmth is a day term (fix round 283 item 1): gated by
  // the sampled sun elevation, it dies with the sun instead of lifting the
  // night sky beside a moon that reads dark.
  skyDomeMat.uniforms.uSunSideGain.value = SUN_SIDE_GAIN * daylightGate(s.sunElevation);
  // The cloud layer honours its tokens at every hour.
  clouds.material.uniforms.uTint.value.setRGB(s.cloudColor.r, s.cloudColor.g, s.cloudColor.b, THREE.SRGBColorSpace);
  clouds.material.uniforms.uCoverage.value = s.cloudCoverage;
  clouds.material.uniforms.uDensity.value = s.cloudDensity;
  clouds.material.uniforms.uCeiling.value = Math.sin(THREE.MathUtils.degToRad(s.cloudCeilingDegrees));
  // The low bodies melt into the haze band: the melt tone is the live fog
  // colour, the same warm haze the hills sit in (fix round 283 debt (e)).
  clouds.material.uniforms.uHazeColor.value.setRGB(s.fogColor.r, s.fogColor.g, s.fogColor.b, THREE.SRGBColorSpace);
  // The cloud layer's warm core light is a day term too (fix round 283
  // item 1): at night the bodies stay the moonlit grey-blue the palette
  // carries, never the warm dusk core.
  clouds.material.uniforms.uDaylight.value = daylightGate(s.sunElevation);
  // The mist band follows the palette's mist token and the live fog colour
  // (the pink dawn tone the target's mist carries).
  mist.material.uniforms.uMist.value = s.mistStrength;
  mist.material.uniforms.uMistColor.value.setRGB(s.fogColor.r, s.fogColor.g, s.fogColor.b, THREE.SRGBColorSpace);
  // The post chain follows the palette.
  bloom.strength = s.bloomStrength;
  bloom.radius = s.bloomRadius;
  vignettePass.material.uniforms.uStrength.value = s.vignetteStrength;
  vignettePass.material.uniforms.uSize.value = s.vignetteSize;
  // The stars read the sampled ramp; nothing is drawn at full daylight.
  stars.material.uniforms.uOpacity.value = s.starOpacity;
  stars.visible = s.starOpacity > 0.004;
}

// The environment re-bake (SKILL.md §3): sync the copy with the live sky,
// then bake; the caller throttles to once a second while the time changes.
function rebakeEnvironment() {
  const eu = envSky.material.uniforms;
  eu.turbidity.value = su.turbidity.value;
  eu.rayleigh.value = su.rayleigh.value;
  eu.mieCoefficient.value = su.mieCoefficient.value;
  eu.mieDirectionalG.value = su.mieDirectionalG.value;
  eu.sunPosition.value.copy(su.sunPosition.value);
  const next = pmrem.fromScene(envScene);
  envTarget.dispose();
  envTarget = next;
  scene.environment = next.texture;
  pmremRebakes += 1;
}

// The time slider (ticket 283): the HUD strip in the page carries the
// label; the engine owns the target. The geometry reads the token file.
const slider = document.getElementById("time-of-day");
if (slider) {
  slider.min = String(tokens.timeControl.min);
  slider.max = String(tokens.timeControl.max);
  slider.step = String(tokens.timeControl.step);
  slider.value = String(currentTime);
  slider.addEventListener("input", () => {
    targetTime = wrapTime(Number(slider.value));
  });
}
// Global keys: [ and ] step the target by the keyStep token, wrapped into
// [0, 4); the easing follows the same short arc from there.
addEventListener("keydown", (event) => {
  if (event.key !== "[" && event.key !== "]") return;
  // The banked 286 nit: on the start screen the time keys must not drift
  // the palette behind the panel — the walk owns them (the menu's slider
  // keeps working while paused; openPause re-syncs it).
  if (shell.phase === "start") return;
  const dir = event.key === "[" ? -1 : 1;
  targetTime = wrapTime(targetTime + dir * tokens.timeControl.keyStep);
  if (slider) slider.value = String(targetTime);
});

// --- the boot pose and the boot time, as one named reset (ticket 286) -------
// Restart rides both: the walker back to the pinned shore pose, the time
// back to the dusk stop, no page reload (STANDARDS §4.1.2). The camera is
// written here so the reset frame shows the pose at once — the frame loop
// below drives the camera only while the walk is active.
function resetWalkPose() {
  walk.x = PLAYER_START.x;
  walk.z = PLAYER_START.z;
  walk.yaw = BOOT_YAW;
  walk.pitch = bootPitch();
  bobPhase = 0;
  camera.position.set(walk.x, heightAt(walk.x, walk.z) + eyeHeight, walk.z);
  camera.rotation.set(walk.pitch, walk.yaw, 0);
}

function resetTimeToBoot() {
  currentTime = DAY_STOPS.indexOf("dusk");
  targetTime = currentTime;
  applyTimeSample(sampleTimes(currentTime));
  appliedTime = currentTime;
  pendingRebake = true;
  if (slider) slider.value = String(currentTime);
}

// --- the audio port (ticket 285, the sound ticket) ----------------------------
// The shell routes every sound call through this port. The sound module
// (stillwater/src/audio.js) landed with ticket 285, so the port boots on
// the real module: resume and pause drive it, and status reports its
// intent-based mode — the module's own "silent" word covers the pre-gesture
// state, so the shell's vocabulary is unchanged. The attachAudio seam below
// remains for tests that swap in a fake port; the contract rides in
// docs/DECISIONS.md.
let audioPort = {
  resume: () => audio.resume(),
  pause: () => audio.pause(),
  status: () => audio.mode,
};
const audioBridge = {
  resume: () => audioPort.resume(),
  pause: () => audioPort.pause(),
  status: () => audioPort.status(),
};

// --- the shell (ticket 286): start screen, pause menu, hint, full screen -----
// Created AFTER the walk controls: their keydown listeners must run before
// the shell's Esc-close on the same key press (the ordering the composite
// tests in tests/shell.test.mjs pin).
const shell = createShell({
  document, window,
  canvas: renderer.domElement,
  startPanel: document.getElementById("stillwater-start"),
  pausePanel: document.getElementById("stillwater-pause"),
  hint: document.getElementById("stillwater-hint"),
  pauseButton: document.getElementById("stillwater-pause-button"),
  walkButton: document.getElementById("stillwater-walk"),
  resumeButton: document.getElementById("stillwater-resume"),
  restartButton: document.getElementById("stillwater-restart"),
  // The sub-panels (ticket 288): the pause-menu entries carry the pinned
  // ids; the panels themselves are the -panel elements (one id per element:
  // the entry and the panel must not share one).
  helpPanel: document.getElementById("stillwater-help-panel"),
  settingsPanel: document.getElementById("stillwater-settings-panel"),
  helpEntry: document.getElementById("stillwater-help"),
  settingsEntry: document.getElementById("stillwater-settings"),
  helpStartEntry: document.getElementById("stillwater-help-start"),
  settingsStartEntry: document.getElementById("stillwater-settings-start"),
  helpClose: document.getElementById("stillwater-help-close"),
  settingsClose: document.getElementById("stillwater-settings-close"),
  slider,
  getTime: () => targetTime,
  audio: audioBridge,
  // The photo-save render port (ticket 287): the shell calls this in the
  // keydown's own task so canvas.toBlob captures the composer's frame.
  renderFrame: () => composer.render(),
  onRestart: () => {
    resetWalkPose();
    resetTimeToBoot();
  },
});

// The boot sample: the dusk palette applied once before the first frame.
applyTimeSample(sampleTimes(currentTime));
appliedTime = currentTime;

// The render pause (ticket 290): the gate suite idles the loop between
// its measurement windows so every CLI call lands on an idle main thread
// instead of queueing behind a software-rendered frame (measured ~3-5 s
// of tax per call at tenant load). The loop keeps ticking; the callback
// returns before update and render. The product flow never touches it;
// the dt clamp makes the resume gap stepless.
let renderPaused = false;
renderer.setAnimationLoop(() => {
  if (renderPaused) return;
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.1);
  if (!state.reducedMotion) elapsed += dt;
  // The time of day eases toward the target along the circle's short arc;
  // under reduced motion easeTowards snaps in one step (the PRD's "the time
  // of day changes without animation").
  const wall = performance.now() / 1000;
  currentTime = easeTowards(currentTime, targetTime, dt, tokens.timeTransition, state.reducedMotion);
  if (currentTime !== appliedTime) {
    applyTimeSample(sampleTimes(currentTime));
    appliedTime = currentTime;
    pendingRebake = true;
  }
  if (pendingRebake && rebakeDue(lastRebake, wall)) {
    rebakeEnvironment();
    lastRebake = wall;
    pendingRebake = false;
  }
  // The sound bed (ticket 285): the bird scheduler reads the simulated
  // seconds and the sampled time of day; the wind bed runs on the
  // context clock under its LFOs, not on the frame loop.
  audio.update(dt, currentTime);
  // The Sky's cloud-time stands still under reduced motion (ticket 283):
  // drifting clouds would move the reflection inside the water band and
  // break the still diff.
  if (!state.reducedMotion) su.time.value = elapsed;
  clouds.material.uniforms.uTime.value = elapsed;
  // --- walk (ticket 284, gated by the shell ticket 286): look, move, ground,
  // bob, meadow follow --------------------------------------------------------
  // The walker steps and the camera follows it only while the phase is
  // "walking". On the start screen and behind the pause menu the walk input
  // stays frozen (the ticket's pause rule) while the scene keeps its soft
  // motion above; the look deltas drain either way, so no stale delta
  // survives a pause.
  walk.invertY = state.invertY;
  if (shell.phase === "walking") {
    const prevWalkX = walk.x;
    const prevWalkZ = walk.z;
    // The look sensitivity (ticket 288) scales the raw deltas before the
    // step; at the default 1 the look stays 1:1 (walk.js).
    input.lookX *= lookSensitivity;
    input.lookY *= lookSensitivity;
    const eyeY = stepWalk(walk, input, dt);
    input.lookX = 0;
    input.lookY = 0;
    const walked = Math.hypot(walk.x - prevWalkX, walk.z - prevWalkZ);
    const moving = walked > 0 && !state.reducedMotion;
    if (moving) bobPhase += (walked * TAU) / (tokens.walkBob.period * tokens.walkSpeed);
    const bob = moving ? Math.sin(bobPhase) * tokens.walkBob.amplitude : 0;
    camera.position.set(walk.x, eyeY + bob, walk.z);
    camera.rotation.set(walk.pitch, walk.yaw, 0);
  } else {
    input.lookX = 0;
    input.lookY = 0;
  }
  // The meadow follows the walker: past the token share of the placement
  // radius a staged recentre opens at the walker, and the pump below carries
  // the rebuild across frames (no half-second freeze on respawn or resume).
  // The radius is the tier's (ticket 289), so the trigger scales with it.
  if (Math.hypot(walk.x - grassCentreX, walk.z - grassCentreZ)
    > grassRadius * tokens.grass.recentreShare) {
    grass.recentre(walk.x, walk.z);
    grassCentreX = walk.x;
    grassCentreZ = walk.z;
  }
  grass.pumpStaging(STAGE_STEPS_PER_FRAME);
  // The mirror follows the eye. Under reduced motion the scene clock stops
  // advancing above, so the ripple phase FREEZES AT ITS CURRENT PHASE (code
  // review 281 SHOULD 2: assigning 0 snapped the phase to zero mid-session);
  // otherwise it advances at RIPPLE_TIME_RATE (SKILL.md §8).
  water.material.uniforms.eye.value.copy(camera.position);
  water.material.uniforms.time.value = elapsed * RIPPLE_TIME_RATE;
  // The grass wind (ticket 282): uTime rides the scene clock and uWind is
  // 1 - state.reducedMotion, so reduced motion freezes the blades upright.
  // The rim sun (fix round 2 MUST 1): the fragment injection dots a
  // view-space normal, so the world sun is re-derived into the uniform
  // through the camera's inverse rotation every frame.
  // All three assignments write numbers or vectors into existing uniform
  // slots: no allocation.
  const grassShader = grass.material.userData.shader;
  if (grassShader) {
    grassShader.uniforms.uTime.value = elapsed;
    grassShader.uniforms.uWind.value = windStrengthFor(state.reducedMotion);
    viewSpaceSunDirection(grassShader.uniforms.uSunDir.value, keyVec, camera);
    // The haze tone tracks the live fog colour (fix round 6 look 2): the
    // far blades melt into the same haze the hills sit in, through the
    // palette crossfade.
    grassShader.uniforms.uHazeColor.value.copy(scene.fog.color);
    // The palette-light lever (ticket 283): the sampled hour tints the blade
    // albedo, so the meadow follows the sky instead of staying one bronze.
    grassShader.uniforms.uMeadow.value.setRGB(
      lastSample.meadowLightColor.r,
      lastSample.meadowLightColor.g,
      lastSample.meadowLightColor.b,
      THREE.SRGBColorSpace,
    );
    // The tip-green share (fix round 283 look 5 / design 4): the blade tip
    // blends toward the palette meadow light at the green stops, stays gold
    // at dusk (share 0).
    grassShader.uniforms.uTipGreen.value = lastSample.meadowTipGreen;
    // The meadow's rim is the live key's colour (the blended sun-or-moon
    // pair), so dusk rims gold, dawn rims warm and night rims cool moonlight
    // — the rim-lit silhouettes the night target carries.
    grassShader.uniforms.uRimColor.value.setRGB(
      lastKey.color[0], lastKey.color[1], lastKey.color[2], THREE.SRGBColorSpace,
    );
    // The meadow's warm rim is a DAY-AND-LOW-SUN term with a night whisper:
    // under a horizon-crossed sun the day lobes die (the bronze carpet died
    // with them), the high noon sun closes the lobes (the mint cards died
    // with them), and the night keeps a moon-lit edge at the nightRimShare
    // token (fix round 283 look 6).
    grassShader.uniforms.uRimStrength.value =
      tokens.grass.rimStrength
      * (daylightGate(lastSample.sunElevation) * lowSunGate(lastSample.sunElevation)
        + tokens.grass.nightRimShare * (1 - daylightGate(lastSample.sunElevation)));
  }
  // The terrain rim reads the same blended key, in view space.
  const terrainShader = mat.userData.shader;
  if (terrainShader) {
    terrainShader.uniforms.uRimColor.value.setRGB(lastKey.color[0], lastKey.color[1], lastKey.color[2], THREE.SRGBColorSpace);
    viewSpaceSunDirection(terrainShader.uniforms.uRimSunDir.value, keyVec, camera);
    // The crest rim is an emissive DAY-AND-LOW-SUN term (fix round 283,
    // items 7 and 8): the night gate killed the slope wash and the grass rim
    // but left this one, and with the moon in front every facet turned away
    // from the camera scored rimSun high while rimFacing sat at 0 — the full
    // moon colour at strength, the pale grey-blue field between the night
    // blades. Under a high noon sun the same facets added a flat emissive
    // wash — the pale mint cards the hill shapes lost their colour to. The
    // daylight gate kills it with the sun and the low-sun gate past forty
    // degrees; at dawn and dusk it rides the crests as banked.
    terrainShader.uniforms.uRimStrength.value =
      tokens.terrainRim.strength
      * daylightGate(lastSample.sunElevation)
      * lowSunGate(lastSample.sunElevation);
    // The ridge haze tints toward the live fog colour (the palette's warm
    // sky hue at the hour), the same tone the grass melts into.
    terrainShader.uniforms.uRidgeTint.value.copy(scene.fog.color);
    // The ridge haze mix and the ground shade tint are per-palette tokens
    // (fix round 283 items 6 and 8): written from the sampled stop every
    // frame the time changes.
    terrainShader.uniforms.uRidgeMix.value = lastSample.ridgeHazeMix;
    terrainShader.uniforms.uGroundTint.value.setRGB(
      lastSample.groundTint.r,
      lastSample.groundTint.g,
      lastSample.groundTint.b,
      THREE.SRGBColorSpace,
    );
    terrainShader.uniforms.uTintReach.value = lastSample.groundTintReach;
    // The slope wash is a day term on two axes (fix round 283 item 1):
    // the daylight gate kills it under a horizon-crossed sun — the night
    // meadow must stay below the night sky, not carry a bright band — and
    // the climb fade keeps a high sun from bleaching every up-facing slope.
    terrainShader.uniforms.uSunSideGain.value =
      tokens.terrainRim.sunSideGain
      * daylightGate(lastSample.sunElevation)
      * (1 - THREE.MathUtils.clamp(lastSample.sunElevation, 0, 60) / 60);
  }
  core.quaternion.copy(camera.quaternion);
  halo.quaternion.copy(camera.quaternion);
  sunGlowMesh.quaternion.copy(camera.quaternion);
  seed.quaternion.copy(camera.quaternion);
  stars.position.copy(camera.position);
  key.position.copy(camera.position).addScaledVector(keyVec, KEY_STANDOFF);
  key.target.position.copy(camera.position);
  composer.render();
});

// Debug hook for later tests (camera position, time, exposure) and for the
// motion proof: the shoreline rows of the pinned frame (code review 281
// MUST 2 — the hook the recorded water-band evidence was measured with).
window.__stillwaterDebug = Object.freeze({
  // The extended read the tests and captures drive (ticket 283): the
  // sampled sky/fog/light/star parameters, the starOpacity included, plus
  // the blended key pair the water and the rim follow.
  getState: () => ({
    camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
    time: currentTime,
    target: targetTime,
    exposure: renderer.toneMappingExposure,
    pmremRebakes,
    starOpacity: lastSample.starOpacity,
    sunIntensity: lastSample.sunIntensity,
    fogColor: [lastSample.fogColor.r, lastSample.fogColor.g, lastSample.fogColor.b],
    key: { intensity: lastKey.intensity, color: [lastKey.color[0], lastKey.color[1], lastKey.color[2]] },
    sample: lastSample,
    // The walk proof (ticket 284): the walker state, the lock and fallback
    // flags, the pause-event count and the meadow rebuild phase. The
    // invertY flag rides along (ticket 290): the frame loop syncs it from
    // the shared state every frame, so a proof reads the applied value of
    // the restored setting off the walker.
    walk: { x: walk.x, z: walk.z, yaw: walk.yaw, pitch: walk.pitch, invertY: walk.invertY },
    locked: controls.locked,
    dragLook: controls.dragLook,
    dragging: controls.dragging,
    pauseEvents: controls.pauseEvents,
    recentring: grass.recentreProgress(),
    // The sound bed (ticket 285): the wind gain's base level and the
    // chirps scheduled so far. The playback mode itself rides on the
    // shell's audio bridge below — status() is the module's own mode.
    audioWind: audio.windLevel(),
    birdChirps: audio.chirpCount,
    // The shell proof (ticket 286): the phase, the audio port status, the
    // live camera aspect and the canvas backing-store size — the resize
    // proof reads the last two against the window, the pause and audio
    // proofs read the first two.
    phase: shell.phase,
    // The photo mode (ticket 287): the shell's flag — true while P hides
    // the [data-chrome] elements.
    photoMode: shell.photoMode,
    audio: audioBridge.status(),
    aspect: camera.aspect,
    canvasWidth: renderer.domElement.width,
    canvasHeight: renderer.domElement.height,
    // The settings proof (ticket 288): the live vertical fov, the reduced-
    // motion flag the checkbox drives, the master gain the volume setting
    // scales (0 before the bed graph exists), the seven stored fields and
    // the open sub-panel.
    fov: camera.fov,
    reducedMotion: state.reducedMotion,
    audioMaster: audio.masterLevel(),
    settings: { ...settings.get() },
    panel: shell.subPanel,
  }),
  // The photo-mode proof (ticket 287): the last save's metadata — type,
  // size and the download file name — and the retained blob itself, whose
  // bytes a proof reads through arrayBuffer(). No file is stored anywhere
  // else: the PRD saves nothing but settings.
  lastPhoto: () => shell.lastPhoto(),
  lastPhotoBlob: () => shell.lastPhotoBlob(),
  // The capture seam (ticket 290): the shell's phase machine without
  // arming — no pointer-lock request, no hint timer, no audio call. The
  // capture plan's pause screen rides it; the product flow never calls it.
  setPhase: (next) => shell.setPhase(next),
  // The render pause (ticket 290): idle the loop between measurement
  // windows; see the loop head for why the gate suite rides it.
  setRenderPaused: (on) => { renderPaused = !!on; return renderPaused; },
  // The test and capture hook: snaps BOTH the current time and the target
  // to t with no easing, so the agent-browser reads need no easing wait.
  setTime: (t) => {
    const x = wrapTime(t);
    targetTime = x;
    currentTime = x;
    applyTimeSample(sampleTimes(x));
    appliedTime = x;
    pendingRebake = true;
    if (slider) slider.value = String(x);
  },
  // The bird-scheduler fast-forward (ticket 285 proof): feed simulated
  // seconds into the scheduler at the current sampled time, so the proof
  // needs no wall-clock wait. update handles a large dt in one call.
  audioAdvance: (seconds) => audio.update(seconds, currentTime),
  // The offline render proof (ticket 285): one chirp plus the wind bed
  // rendered in an OfflineAudioContext; the driver awaits the promise.
  audioProof: () => renderOfflineProof(),
  // The eye height the idle camera must hold (the walk proof): heightAt at
  // the walker's spot plus the token eye height.
  expectedEyeY: () => heightAt(walk.x, walk.z) + eyeHeight,
  // The terrain shader's live injection uniforms (fix round 283 look debug):
  // whether the rim/haze/ground-shade program compiled and what the frame
  // loop last wrote into the per-palette knobs. The silent-failure class the
  // terrain-rim suite guards, read off the running page.
  terrainInjection: () => {
    const shader = mat.userData.shader;
    if (!shader) return { compiled: false };
    const tint = shader.uniforms.uGroundTint.value;
    return {
      compiled: true,
      ridgeMix: shader.uniforms.uRidgeMix.value,
      groundTint: [tint.r, tint.g, tint.b],
      sunSideGain: shader.uniforms.uSunSideGain.value,
    };
  },
  // Drive the look from a proof (degrees): yaw unbounded, pitch clamped to
  // the walk's +-85 pin. The seam capture and the look-up advisory use it.
  setLook: (yawDeg, pitchDeg) => {
    walk.yaw = THREE.MathUtils.degToRad(yawDeg);
    walk.pitch = THREE.MathUtils.degToRad(
      THREE.MathUtils.clamp(pitchDeg, -MAX_PITCH_DEG, MAX_PITCH_DEG),
    );
  },
  // The respawn of the orchestrator brief: back to the pinned boot pose —
  // the same reset Restart rides (ticket 286), camera snap included. The
  // recentre policy replants the meadow round it on the next frame — the
  // respawn goes through recentre, staged.
  respawn: () => {
    resetWalkPose();
  },
  // The sound seam (ticket 285): swap the silent port for the sound
  // module's. The port contract is resume(), pause() and status() — the
  // shape the shell drives and the fake-port tests pin. A malformed port
  // is refused here, at the seam, with a typed error.
  attachAudio: (port) => {
    if (!port || typeof port.resume !== "function" || typeof port.pause !== "function"
      || typeof port.status !== "function") {
      throw new TypeError("attachAudio: the port needs resume, pause and status");
    }
    audioPort = port;
  },
  // The two shore points along x = 0 — the level set heightAt(0, z) ==
  // waterLevel of the shared isInLake rule — projected through the live
  // camera to canvas pixel rows. The water band lies between them.
  // Order contract (code review round 6 nit): canvas rows grow downward, so
  // `near` is the LARGER row and `far` the smaller; a caller that needs the
  // rows ascending sorts them itself.
  projectShorelineRows: () => {
    const step = 0.5;
    const crossings = [];
    let prevZ = -100;
    let prevIn = isInLake(0, prevZ);
    for (let z = prevZ + step; z <= 100; z += step) {
      const nowIn = isInLake(0, z);
      if (nowIn !== prevIn) {
        let a = prevZ;
        let b = z;
        for (let i = 0; i < 60 && b - a > 1e-4; i++) {
          const m = (a + b) / 2;
          if (isInLake(0, m) === nowIn) b = m;
          else a = m;
        }
        crossings.push((a + b) / 2);
      }
      prevIn = nowIn;
      prevZ = z;
    }
    if (crossings.length < 2) {
      return Object.freeze({ near: null, far: null, crossings: Object.freeze(crossings) });
    }
    const v = new THREE.Vector3();
    const toRow = (z) => {
      v.set(0, waterLevel, z).project(camera);
      return ((1 - v.y) / 2) * renderer.domElement.height;
    };
    return Object.freeze({
      near: toRow(crossings[0]),
      far: toRow(crossings[crossings.length - 1]),
      crossings: Object.freeze(crossings),
    });
  },
  // The foreground grass band (ticket 282 motion proof): canvas pixel rows
  // covering the near-bank blades of the pinned frame, from eight to twenty-
  // eight metres ahead of the player start at mid-blade height. Canvas rows
  // grow downward, so `near` is the LARGER row and `far` the smaller — the
  // order contract of projectShorelineRows above.
  grassBandRows: () => {
    const v = new THREE.Vector3();
    const rows = [];
    for (let ahead = 8; ahead <= 28; ahead += 4) {
      const z = PLAYER_START.z + ahead;
      v.set(0, heightAt(0, z) + 0.45, z).project(camera);
      const row = ((1 - v.y) / 2) * renderer.domElement.height;
      rows.push(Math.max(0, Math.min(renderer.domElement.height - 1, row)));
    }
    return Object.freeze({
      near: Math.max(...rows),
      far: Math.min(...rows),
      rows: Object.freeze(rows),
    });
  },
  // Forces the reduced-motion flag for the motion proof (the OS query keeps
  // authority in normal use; the proof drives the freeze through this hook).
  setReducedMotion: (on) => {
    state.reducedMotion = Boolean(on);
  },
  // The grass budget (ticket 282, skill §14): how many grass batches the
  // scene holds, and the draw calls of one frame rendered with the composer
  // bypassed. The extra render is a measurement frame; the loop resumes.
  // The tier budget items (ticket 289) ride along: the shadow-casting light
  // count, its map size and the pixel ratio the renderer holds.
  grassBudget: () => {
    let grassMeshes = 0;
    let shadowCasters = 0;
    let shadowMapSize = null;
    scene.traverse((object) => {
      if (object.isInstancedMesh && object.userData.isGrassBatch) grassMeshes++;
      if (object.isLight && object.castShadow) {
        shadowCasters++;
        shadowMapSize = [object.shadow.mapSize.x, object.shadow.mapSize.y];
      }
    });
    renderer.render(scene, camera);
    return Object.freeze({
      grassMeshes,
      drawCalls: renderer.info.render.calls,
      shadowCasters,
      shadowMapSize: shadowMapSize ? Object.freeze(shadowMapSize) : null,
      pixelRatio: renderer.getPixelRatio(),
    });
  },
  // The quality snapshot (ticket 289): the three tier levers and the two
  // placement reads in one call — the tier proof reads them through here.
  // The water colour comes back in sRGB floats (the uniform stores the
  // working-space linear channels), so a proof compares it against
  // sampleTimes's colours directly.
  qualitySnapshot: () => {
    const mirror = water.material.uniforms.mirrorSampler.value;
    const wc = water.material.uniforms.waterColor.value.clone().convertLinearToSRGB();
    // The water count proves the disposed lake left the scene: the add-on
    // marks itself with isWater, and a stale duplicate would double the
    // count even while the handle stays live.
    let waterMeshes = 0;
    scene.traverse((object) => { if (object.isWater) waterMeshes++; });
    return Object.freeze({
      tier: qualityTier,
      blades: Object.freeze({ planted: grass.count, allocated: grass.instanceMatrix.count }),
      placement: grass.placement(),
      reflection: Object.freeze({ width: mirror.image.width, height: mirror.image.height }),
      fogDensity: scene.fog.density,
      waterColor: Object.freeze([wc.r, wc.g, wc.b]),
      waterMeshes,
    });
  },
  // The WebGL renderer string (ticket 289): the frame probe's software
  // guard reads it — SwiftShader and llvmpipe name themselves here.
  webglRenderer: () => {
    const gl = renderer.getContext();
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  },
});