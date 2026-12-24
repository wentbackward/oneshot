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
import { createWater, createShoreBand, sunDirectionFor, RIPPLE_TIME_RATE } from './water.js';
import { createCloudDome } from './clouds.js';
import { createProductState } from './state.js';
import { buildGrass, windStrengthFor, viewSpaceSunDirection, PLAYER_START } from './grass.js';
import { createWalkState, stepWalk, MAX_PITCH_DEG } from './walk.js';
import { createWalkControls } from './controls.js';
import { verticalFovFor } from './fov.js';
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
const coreMat = new THREE.ShaderMaterial({
  uniforms: {
    uHot: { value: new THREE.Color(dusk.sunCoreHotColor) },
    uIntensity: { value: dusk.sunCoreIntensity },
    uCoreFrac: { value: dusk.sunCoreDegrees / dusk.sunHaloDegrees },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec3 uHot; uniform float uIntensity; uniform float uCoreFrac; varying vec2 vUv;
    void main(){ float d = length(vUv - 0.5) * 2.0;
      float a = 1.0 - smoothstep(uCoreFrac * 0.75, uCoreFrac, d);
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
      float halo = uHalo * exp(-d * 2.2) * (1.0 - smoothstep(0.6, 1.0, d));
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

// Horizon glow shell (look review round 5): the target's wide gold-to-teal
// sky is not something the physical Preetham sky art-directs — raising Mie
// domed the whole horizon white. This full-around alpha-composited band supplies
// the warm horizon: strongest at the horizon line, fading out by
// horizonGlowDegrees of altitude. Inside the sky shell, outside the terrain.
const glowMat = new THREE.ShaderMaterial({
  uniforms: {
    uColor: { value: new THREE.Color(dusk.horizonGlowColor) },
    uStart: { value: Math.sin(THREE.MathUtils.degToRad(dusk.horizonGlowStartDegrees)) },
    uTop: { value: Math.sin(THREE.MathUtils.degToRad(dusk.horizonGlowDegrees)) },
    uIntensity: { value: dusk.horizonGlowIntensity },
  },
  vertexShader: 'varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec3 uColor; uniform float uStart; uniform float uTop; uniform float uIntensity; varying vec3 vPos;
    void main(){ float alt = clamp(vPos.y / length(vPos), 0.0, 1.0);
      // Plateau then sharp fade (look review 281 round 1): full gold from the
      // horizon up to the start token, gone by the top token. The squared
      // curve collapsed to 0.2 by 15 degrees, above the sky's own pale wash,
      // and a fade that starts at the horizon tints the zenith mauve.
      float band = 1.0 - smoothstep(uStart, uTop, alt);
      gl_FragColor = vec4(uColor, band * uIntensity); }`,
  blending: THREE.NormalBlending,
  transparent: true,
  depthWrite: false,
  side: THREE.BackSide,
});
// Round 8: the shell's top rim must sit ABOVE the band's fade altitude, or
// the rim draws an arc seam across the upper sky (the fade rose to 30 degrees
// and the old 6000 m rim ended at 17.7 degrees, inside the fade).
const GLOW_RADIUS = 9400; // m, inside the sky shell at 10000
const GLOW_MARGIN_DEG = 4; // headroom above the fade so the rim fades to zero
const horizonGlow = new THREE.Mesh(
  new THREE.CylinderGeometry(
    GLOW_RADIUS, GLOW_RADIUS,
    2 * GLOW_RADIUS * Math.tan(THREE.MathUtils.degToRad(dusk.horizonGlowDegrees + GLOW_MARGIN_DEG)),
    64, 1, true),
  glowMat,
);
horizonGlow.renderOrder = 0; // painted first in the transparent pass
scene.add(horizonGlow);

// Zenith teal veil (look review 281 round 2 finding f): the target's sky
// ramps gold to teal above the horizon band; the physical sky alone ramps
// gold to plain blue. A full-around alpha veil ramps in from
// zenithTealStartDegrees and is full by zenithTealDegrees; below the start
// it is transparent, so the gold band keeps its own fade. A sphere, not a
// cylinder: a cylinder rim would draw an arc seam at full alpha.
const tealMat = new THREE.ShaderMaterial({
  uniforms: {
    uColor: { value: new THREE.Color(dusk.zenithTealColor) },
    uStart: { value: Math.sin(THREE.MathUtils.degToRad(dusk.zenithTealStartDegrees)) },
    uTop: { value: Math.sin(THREE.MathUtils.degToRad(dusk.zenithTealDegrees)) },
    uIntensity: { value: dusk.zenithTealIntensity },
  },
  vertexShader: 'varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec3 uColor; uniform float uStart; uniform float uTop; uniform float uIntensity; varying vec3 vPos;
    void main(){ float alt = clamp(vPos.y / length(vPos), 0.0, 1.0);
      gl_FragColor = vec4(uColor, smoothstep(uStart, uTop, alt) * uIntensity); }`,
  blending: THREE.NormalBlending,
  transparent: true,
  depthWrite: false,
  side: THREE.BackSide,
});
const TEAL_RADIUS_M = 9500; // between the glow shell (9400) and the clouds (9600)
const zenithTeal = new THREE.Mesh(new THREE.SphereGeometry(TEAL_RADIUS_M, 48, 24), tealMat);
zenithTeal.renderOrder = 0; // with the glow shell; the depth sort paints the farther first
scene.add(zenithTeal);

// The cloud layer (look review 281 round 1): sparse rose-gold bodies near
// the horizon, honours the cloudCoverage / cloudDensity tokens; the dome
// module owns the shader and its tolerances.
const clouds = createCloudDome();
scene.add(clouds);

// Environment light: a copy of the sky without the sun disc, baked once.
// Round 5: the bake intensity is a dusk token — a fill, never a second sun.
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
const envSky = new Sky();
envSky.scale.setScalar(10000);
envSky.material.uniforms = THREE.UniformsUtils.clone(sky.material.uniforms);
envSky.material.uniforms.showSunDisc.value = 0;
envScene.add(envSky);
scene.environment = pmrem.fromScene(envScene).texture;
// The ticket bakes the environment as a fill, not a second sun; round 5
// moved the value into the dusk tokens.
scene.environmentIntensity = dusk.envIntensity;
pmrem.dispose();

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
const keyDir = sunDir.clone();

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
mat.onBeforeCompile = (shader) => {
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <map_fragment>', mapFragmentGlsl(DETAIL_SPEC))
    .replace('#include <normal_fragment_maps>', normalFragmentGlsl());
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

// --- water (SKILL.md §8): the real scene mirror fills the basin, and the
// shore band carries the exact level-set waterline, so the lake edge reads
// as one smooth curve instead of the 2 m terrain grid's stairs (design
// review 281). Both build from the tokens; no water-level number here.
const water = createWater();
scene.add(water);
scene.add(createShoreBand());

// --- grass (ticket 282): one instanced batch of blades round the player ---
// The count is the quality tier's; the batch plants through grassAllowedAt,
// so no blade grows in water or on cliffs, and none plants inside the water
// mask's feather. The sway runs in the vertex shader; the frame loop below
// feeds uTime and the reduced-motion wind strength.
const grass = buildGrass(tokens.quality[tokens.quality.default].grassCount, {
  centre: PLAYER_START,
  sunDirection: sunDir,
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
  dusk.bloomStrength, dusk.bloomRadius, dusk.bloomThreshold / dusk.exposure);
composer.addPass(bloom);
composer.addPass(new OutputPass());
composer.addPass(new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uStrength: { value: dusk.vignetteStrength }, uSize: { value: dusk.vignetteSize } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uStrength, uSize; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); float d = distance(vUv, vec2(0.5));
      c.rgb *= mix(1.0, smoothstep(uSize, uSize - 0.45, d), uStrength); gl_FragColor = c; }`,
}));

addEventListener('resize', () => {
  camera.aspect = viewportAspect();
  camera.fov = verticalFovFor(camera.aspect, fov);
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

// --- frame loop (SKILL.md §13): THREE.Timer, dt clamped, no allocation ---
const timer = new THREE.Timer();
// Reduced motion lives in the shared state module (code review 281 MUST 1):
// the flag follows the OS media query live, and the frame loop reads it each
// frame. The listener only updates the flag.
const state = createProductState();
let elapsed = 0;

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

renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.1);
  if (!state.reducedMotion) elapsed += dt;
  su.time.value = elapsed;
  clouds.material.uniforms.uTime.value = elapsed;
  // --- walk (ticket ticket 284): look, move, ground, bob, meadow follow ----------
  walk.invertY = state.invertY;
  const prevWalkX = walk.x;
  const prevWalkZ = walk.z;
  const eyeY = stepWalk(walk, input, dt);
  input.lookX = 0;
  input.lookY = 0;
  const walked = Math.hypot(walk.x - prevWalkX, walk.z - prevWalkZ);
  const moving = walked > 0 && !state.reducedMotion;
  if (moving) bobPhase += (walked * TAU) / (tokens.walkBob.period * tokens.walkSpeed);
  const bob = moving ? Math.sin(bobPhase) * tokens.walkBob.amplitude : 0;
  camera.position.set(walk.x, eyeY + bob, walk.z);
  camera.rotation.set(walk.pitch, walk.yaw, 0);
  // The meadow follows the walker: past the token share of the placement
  // radius a staged recentre opens at the walker, and the pump below carries
  // the rebuild across frames (no half-second freeze on respawn or resume).
  if (Math.hypot(walk.x - grassCentreX, walk.z - grassCentreZ)
    > tokens.grass.radius * tokens.grass.recentreShare) {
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
    viewSpaceSunDirection(grassShader.uniforms.uSunDir.value, sunDir, camera);
    // The haze tone tracks the live fog colour (fix round 6 look 2): the
    // far blades melt into the same haze the hills sit in, through the
    // palette crossfade.
    grassShader.uniforms.uHazeColor.value.copy(scene.fog.color);
  }
  core.quaternion.copy(camera.quaternion);
  halo.quaternion.copy(camera.quaternion);
  key.position.copy(camera.position).addScaledVector(keyDir, KEY_STANDOFF);
  key.target.position.copy(camera.position);
  composer.render();
});

// Debug hook for later tests (camera position, time, exposure) and for the
// motion proof: the shoreline rows of the pinned frame (code review 281
// MUST 2 — the hook the recorded water-band evidence was measured with).
window.__stillwaterDebug = Object.freeze({
  getState: () => ({
    camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
    time: elapsed,
    exposure: renderer.toneMappingExposure,
    // The walk proof (ticket ticket 284): the walker state, the lock and fallback
    // flags, the pause-event count and the meadow rebuild phase.
    walk: { x: walk.x, z: walk.z, yaw: walk.yaw, pitch: walk.pitch },
    locked: controls.locked,
    dragLook: controls.dragLook,
    dragging: controls.dragging,
    pauseEvents: controls.pauseEvents,
    recentring: grass.recentreProgress(),
  }),
  // The eye height the idle camera must hold (the walk proof): heightAt at
  // the walker's spot plus the token eye height.
  expectedEyeY: () => heightAt(walk.x, walk.z) + eyeHeight,
  // Drive the look from a proof (degrees): yaw unbounded, pitch clamped to
  // the walk's +-85 pin. The seam capture and the look-up advisory use it.
  setLook: (yawDeg, pitchDeg) => {
    walk.yaw = THREE.MathUtils.degToRad(yawDeg);
    walk.pitch = THREE.MathUtils.degToRad(
      THREE.MathUtils.clamp(pitchDeg, -MAX_PITCH_DEG, MAX_PITCH_DEG),
    );
  },
  // The respawn of the orchestrator brief: back to the pinned boot pose. The
  // recentre policy replants the meadow round it on the next frame — the
  // respawn goes through recentre, staged.
  respawn: () => {
    walk.x = PLAYER_START.x;
    walk.z = PLAYER_START.z;
    walk.yaw = BOOT_YAW;
    walk.pitch = bootPitch();
    bobPhase = 0;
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
  grassBudget: () => {
    let grassMeshes = 0;
    scene.traverse((object) => {
      if (object.isInstancedMesh && object.userData.isGrassBatch) grassMeshes++;
    });
    renderer.render(scene, camera);
    return Object.freeze({ grassMeshes, drawCalls: renderer.info.render.calls });
  },
});
