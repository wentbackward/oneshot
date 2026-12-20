---
name: threejs-oneshot
description: The one way to build a good-looking three.js scene on three@0.187.0 - setup, colour pipeline, lights, materials, post-processing, frame loop and budget for any scene, plus ready modules for outdoor worlds (sky, fog, terrain, water, grass, stars, times of day). Use whenever a ticket renders 3D with three.js. Every recipe here was rendered and checked in a real browser.
---

# three.js scenes — the oneshot recipes

This skill gives ONE way to do each thing. Do not mix in other ways from
memory or from other docs. Every recipe below was rendered on
three@0.187.0 and checked by eye. If you change a number, capture the
screen and look at it before you keep the change.

Read `design/3d.md` for the art direction. This skill is the code for it.
The PRD sets what the scene shows and names its reference images. This
skill does not know the product: it gives the means, the PRD gives the
picture.

## Which sections you need

| Your scene | Sections |
|---|---|
| Any three.js scene | 0, 1, 2, 5, 11, 13, 14, 15, 16 |
| Outdoors, with a sky | also 3, 4, 12 |
| Ground you walk or look across | also 6, 7 |
| Water | also 6, 8 |
| Grass or other plants in large numbers | also 9 |
| Night sky | also 10 |

The numbers in the examples (sizes, colours, heights) are starting
values that were checked together. Change them to fit the PRD, one at a
time, and capture the screen after each change.

## 0. Rules

1. Use three@0.187.0 exactly. Many APIs changed between versions. Code
   from memory is often for an older version.
2. Copy the three files into the sandbox (step 1). Do this even when the
   PRD says a CDN is fine: a local copy needs no SRI hash, works
   offline, and the tests use the same files.
3. Build in this order, and skip the parts your scene does not have.
   Capture after each step. Fix it before you go on:
   renderer → sky → fog → lights → ground → water → plants → post.
4. Put every tuning number in one place (one object, or one object per
   time of day as in section 12). Do not scatter numbers through the code.
5. Never use `MeshBasicMaterial` or `MeshLambertMaterial` for the world.
   Use `MeshStandardMaterial`. Basic and Lambert give the flat, cut-out
   look.

## 1. Get three into the sandbox

Run in the sandbox (`models/<slug>/`):

```bash
npm install --save-dev --save-exact three@0.187.0
V=vendor/three-0.187.0
mkdir -p $V/build $V/jsm/objects $V/jsm/math $V/jsm/postprocessing $V/jsm/shaders
N=node_modules/three
cp $N/LICENSE $V/
cp $N/build/three.module.js $N/build/three.core.js $V/build/
for f in objects/Sky.js objects/Water.js math/ImprovedNoise.js \
  postprocessing/EffectComposer.js postprocessing/RenderPass.js \
  postprocessing/UnrealBloomPass.js postprocessing/OutputPass.js \
  postprocessing/ShaderPass.js postprocessing/Pass.js postprocessing/MaskPass.js \
  shaders/CopyShader.js shaders/LuminosityHighPassShader.js shaders/OutputShader.js; do
  cp $N/examples/jsm/$f $V/jsm/$f
done
```

- Commit `package.json`, `package-lock.json` and `vendor/`.
- Add `"vendor"` to the `"ship"` list in `model.json`, or the packaged
  product has no three.
- Record three (MIT) in `docs/DECISIONS.md`.

In the HTML page, before your own module:

```html
<script type="importmap">
{ "imports": {
  "three": "./vendor/three-0.187.0/build/three.module.js",
  "three/addons/": "./vendor/three-0.187.0/jsm/"
} }
</script>
```

## 2. Renderer

```js
import * as THREE from 'three';

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = T.exposure;     // section 12: 0.30–0.9
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;  // NOT PCFSoftShadowMap (deprecated)
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 20000);
```

- `antialias: false` because the post chain (section 11) does the
  anti-aliasing with `samples: 4`.
- The exposure is low (about 0.3) because the Sky add-on is very bright.
  This is correct. Do not raise it to 1.

## 3. Sky and environment light

Use the `Sky` add-on. It gives a physical sky, a sun disc and clouds. Do
not paint a sky with a gradient or a CSS background.

```js
import { Sky } from 'three/addons/objects/Sky.js';

const sky = new Sky();
sky.scale.setScalar(10000);
const su = sky.material.uniforms;
su.turbidity.value = T.turbidity;
su.rayleigh.value = T.rayleigh;
su.mieCoefficient.value = T.mie;
su.mieDirectionalG.value = T.g;
su.cloudCoverage.value = 0.35;
su.cloudDensity.value = 0.45;
const sunDir = new THREE.Vector3().setFromSphericalCoords(
  1, THREE.MathUtils.degToRad(90 - T.elev), THREE.MathUtils.degToRad(T.azim));
su.sunPosition.value.copy(sunDir);
scene.add(sky);

// Environment light: a copy of the sky, without the sun disc, baked once.
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
const envSky = new Sky();
envSky.scale.setScalar(10000);
envSky.material.uniforms = THREE.UniformsUtils.clone(sky.material.uniforms);
envSky.material.uniforms.showSunDisc.value = 0;
envScene.add(envSky);
scene.environment = pmrem.fromScene(envScene).texture;
scene.environmentIntensity = 0.6;
```

- Animate the clouds with `su.time.value = t` each frame.
- If the sun moves, bake the environment again. Do this at most once a
  second, never every frame.

## 4. Fog

```js
scene.fog = new THREE.FogExp2(T.fog, T.fogD);  // density 0.003–0.0045
```

- The fog colour is the sky colour at the horizon for that time of day.
- Fog hides the far edge of the terrain. Keep the terrain large (600 m)
  so the edge is always in fog.

## 5. Lights

One key light (the sun or the moon) with shadows. One hemisphere fill.
Nothing more.

```js
const key = new THREE.DirectionalLight(T.sun, T.sunI);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -60; key.shadow.camera.right = 60;
key.shadow.camera.top = 60;   key.shadow.camera.bottom = -60;
key.shadow.camera.near = 1;   key.shadow.camera.far = 400;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.03;
scene.add(key, key.target);

const hemi = new THREE.HemisphereLight(T.hemiSky, T.hemiGround, T.hemiI);
scene.add(hemi);
```

Keep the shadow box on the player. Do this each frame:

```js
key.target.position.copy(camera.position);
key.position.copy(camera.position).addScaledVector(keyDir, 200);
```

`keyDir` is `sunDir` by day, and the moon direction at night.

## 6. Noise

Use `ImprovedNoise` for the terrain. Use fBm (several octaves of noise
added together, each at double the frequency and half the strength).

```js
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';

const perlin = new ImprovedNoise();
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function fbm(x, z, octaves, freq, seed) {
  let sum = 0, amp = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * perlin.noise(x * freq, z * freq, seed + i * 17.1);
    norm += amp; amp *= 0.5; freq *= 2.0;
  }
  return sum / norm;            // about -1..1
}
```

For textures that repeat, use this tileable noise. Plain Perlin noise
shows a seam at the edge of each tile.

```js
function tileableNoise(size, period, octaves, seed) {
  const hash = (ix, iy) => {
    const s = Math.sin((((ix % period) + period) % period) * 127.1
      + (((iy % period) + period) % period) * 311.7 + seed * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const value = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let sum = 0, amp = 1, norm = 0, f = period / size;
    for (let o = 0; o < octaves; o++) { sum += amp * value(x * f, y * f); norm += amp; amp *= 0.5; f *= 2; }
    out[y * size + x] = sum / norm;
  }
  return out;
}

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

// Height field -> normal map (data, so NoColorSpace).
function heightToNormalTexture(h, size, strength) {
  const data = new Uint8Array(size * size * 4);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * strength;
    const ny = (at(x, y - 1) - at(x, y + 1)) * strength;
    const len = Math.hypot(nx, ny, 1), i = (y * size + x) * 4;
    data[i] = (nx / len * 0.5 + 0.5) * 255;
    data[i + 1] = (ny / len * 0.5 + 0.5) * 255;
    data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
    data[i + 3] = 255;
  }
  return dataTexture(data, size, THREE.NoColorSpace);
}

// Height field -> grey detail map (a colour, so SRGBColorSpace).
function heightToGreyTexture(h, size, lo, hi) {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = (lo + (hi - lo) * h[i]) * 255;
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
  }
  return dataTexture(data, size, THREE.SRGBColorSpace);
}
```

## 7. Terrain

One `heightAt(x, z)` function. The terrain mesh, the plants, the player
and any water edge all use it. Never compute height a second way.

Height = large shapes + small ripple + the features the PRD asks for.
The example feature is a basin that holds water, with the hills rising
away from it. Replace or add features (a ridge, a path, a flat clearing)
with the same pattern: a distance `d` to the feature, shaped by `smooth`.

```js
const WATER_LEVEL = -1.2;                    // only if the scene has water
const BASIN = { x: 0, z: -10, r: 36 };       // example feature

function heightAt(x, z) {
  const d = Math.hypot(x - BASIN.x, z - BASIN.z);
  const hills = (fbm(x, z, 5, 0.008, 1.3) * 0.5 + 0.5) * (3 + 38 * smooth(45, 220, d));
  const ripple = fbm(x, z, 3, 0.06, 7.7) * 0.6;
  const basin = -6.5 * (1 - smooth(BASIN.r * 0.5, BASIN.r * 1.25, d));
  return hills + ripple + basin;
}

const geo = new THREE.PlaneGeometry(600, 600, 300, 300);
geo.rotateX(-Math.PI / 2);
const pos = geo.attributes.position;
for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
geo.computeVertexNormals();

// Colour by noise, height and slope. Hex colours are sRGB; THREE.Color converts them.
const nrm = geo.attributes.normal, colors = new Float32Array(pos.count * 3), c = new THREE.Color();
const grassA = new THREE.Color(0x3f5f22), grassB = new THREE.Color(0x6b8a35), dry = new THREE.Color(0x8c8450);
const dirt = new THREE.Color(0x5e4c36), rock = new THREE.Color(0x6f6a60), sand = new THREE.Color(0x9a8a68);
for (let i = 0; i < pos.count; i++) {
  const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), slope = 1 - nrm.getY(i);
  c.copy(grassA).lerp(grassB, fbm(x, z, 3, 0.05, 3.3) * 0.5 + 0.5);
  c.lerp(dry, smooth(10, 30, y) * 0.6);
  c.lerp(dirt, smooth(0.08, 0.2, slope));
  c.lerp(rock, smooth(0.25, 0.45, slope));
  c.lerp(sand, 1 - smooth(WATER_LEVEL + 0.2, WATER_LEVEL + 0.9, y));
  colors.set([c.r, c.g, c.b], i * 3);
}
geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

const detail = tileableNoise(256, 16, 5, 2);
const mat = new THREE.MeshStandardMaterial({
  vertexColors: true, roughness: 0.95, metalness: 0,
  map: heightToGreyTexture(detail, 256, 0.72, 1.0),
  normalMap: heightToNormalTexture(detail, 256, 6),
  normalScale: new THREE.Vector2(0.8, 0.8),
});
mat.map.repeat.set(80, 80);
mat.normalMap.repeat.set(80, 80);
const terrain = new THREE.Mesh(geo, mat);
terrain.receiveShadow = true;
scene.add(terrain);
```

## 8. Water

Use the `Water` add-on. It reflects the real scene. Give it a tileable
normal map made in code.

```js
import { Water } from 'three/addons/objects/Water.js';

const waterH = tileableNoise(256, 8, 5, 9);
const water = new Water(new THREE.PlaneGeometry(400, 400), {
  textureWidth: 512, textureHeight: 512,
  waterNormals: heightToNormalTexture(waterH, 256, 3),
  sunDirection: keyDir.clone(),
  sunColor: T.sun,
  waterColor: 0x0b2a30,
  distortionScale: 0.8,     // still water. 3+ looks like a rough sea.
  fog: true,
});
water.rotation.x = -Math.PI / 2;
water.position.y = WATER_LEVEL;
water.material.uniforms.size.value = 6;
scene.add(water);
// each frame:
water.material.uniforms.time.value = t * 0.4;
```

## 9. Grass

One `InstancedMesh` of tapered blades. Wind moves the blades in the
vertex shader. Never make one `Mesh` per blade.

```js
const blade = new THREE.PlaneGeometry(0.06, 1, 1, 4);
blade.translate(0, 0.5, 0);
const bp = blade.attributes.position, bc = new Float32Array(bp.count * 3);
const root = new THREE.Color(0x1e3314), tip = new THREE.Color(0x8aa64a), col = new THREE.Color();
for (let i = 0; i < bp.count; i++) {
  const y = bp.getY(i);
  bp.setX(i, bp.getX(i) * (1 - y));      // taper to a point
  bp.setZ(i, y * y * 0.12);               // slight bend
  col.copy(root).lerp(tip, y);
  bc.set([col.r, col.g, col.b], i * 3);
}
blade.setAttribute('color', new THREE.BufferAttribute(bc, 3));
// Normals point mostly UP, so blades light like the ground. Real blade
// normals make black cards against a low sun.
const up = new THREE.Vector3(0, 0, 1).lerp(new THREE.Vector3(0, 1, 0), 0.7).normalize();
const bn = blade.attributes.normal;
for (let i = 0; i < bn.count; i++) bn.setXYZ(i, up.x, up.y, up.z);

const grassMat = new THREE.MeshStandardMaterial({
  vertexColors: true, side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.5,
});
grassMat.onBeforeCompile = (shader) => {
  shader.uniforms.uTime = { value: 0 };
  grassMat.userData.shader = shader;
  shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
    '#include <begin_vertex>',
    `#include <begin_vertex>
     float phase = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.27;
     float h = max(position.y, 0.0);
     float gust = sin(uTime * 0.6 + phase * 0.2) * 0.5 + 0.5;
     transformed.x += sin(uTime * 1.7 + phase) * (0.05 + 0.10 * gust) * h * h;
     transformed.z += cos(uTime * 1.3 + phase) * 0.04 * h * h;`);
};
grassMat.customProgramCacheKey = () => 'grass-wind';

const GRASS = 90000, RADIUS = 70;
const centre = new THREE.Vector3().copy(camera.position);  // place the grass round the player
const grass = new THREE.InstancedMesh(blade, grassMat, GRASS);
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
let placed = 0;
for (let tries = 0; placed < GRASS && tries < GRASS * 4; tries++) {
  const r = RADIUS * Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
  const x = centre.x + r * Math.cos(a), z = centre.z + r * Math.sin(a), y = heightAt(x, z);
  if (y < WATER_LEVEL + 0.35) continue;                           // not in the water
  const slope = Math.abs(heightAt(x + 0.5, z) - y) + Math.abs(heightAt(x, z + 0.5) - y);
  if (slope > 0.6) continue;                                       // not on steep ground
  q.setFromAxisAngle(Y, Math.random() * Math.PI * 2);
  s.set(1 + Math.random() * 0.6, 0.35 + Math.random() * 0.55, 1);
  grass.setMatrixAt(placed, m4.compose(p.set(x, y - 0.03, z), q, s));
  grass.setColorAt(placed, col.setHSL(0.22 + Math.random() * 0.05, 0.35, 0.45 + Math.random() * 0.2));
  placed++;
}
grass.count = placed;
grass.receiveShadow = true;   // receive only. Casting costs too much.
grass.frustumCulled = false;  // instances spread wider than the blade's own bounds
scene.add(grass);
// each frame:
if (grassMat.userData.shader) grassMat.userData.shader.uniforms.uTime.value = t;
```

If the player walks far, place the grass around the player again when
they move more than `RADIUS / 2` from `centre`.

## 10. Stars (night only)

```js
const N = 4000, sp = new Float32Array(N * 3), sv = new THREE.Vector3();
for (let i = 0; i < N; i++) {
  sv.setFromSphericalCoords(900, Math.acos(Math.random() * 0.95), Math.random() * Math.PI * 2);
  sp.set([sv.x, sv.y, sv.z], i * 3);
}
const sg = new THREE.BufferGeometry();
sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
const stars = new THREE.Points(sg, new THREE.PointsMaterial({
  color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }));
scene.add(stars);
```

Keep the stars centred on the camera: `stars.position.copy(camera.position)`.

## 11. Post-processing

The order is fixed: render → bloom → output → vignette.

```js
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const target = new THREE.WebGLRenderTarget(innerWidth, innerHeight,
  { type: THREE.HalfFloatType, samples: 4 });    // HDR + anti-aliasing
const composer = new EffectComposer(renderer, target);
composer.setPixelRatio(Math.min(devicePixelRatio, 2));
composer.addPass(new RenderPass(scene, camera));
// Bloom sees the scene BEFORE exposure. Divide the threshold by the exposure.
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight),
  0.25, 0.3, 2.5 / T.exposure);
composer.addPass(bloom);
composer.addPass(new OutputPass());              // tone mapping + sRGB happen here
composer.addPass(new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uStrength: { value: 0.35 }, uSize: { value: 0.8 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uStrength, uSize; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); float d = distance(vUv, vec2(0.5));
      c.rgb *= mix(1.0, smoothstep(uSize, uSize - 0.45, d), uStrength); gl_FragColor = c; }`,
}));

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});
```

Render with `composer.render()`, never `renderer.render()`, once the
composer exists.

## 12. Times of day (checked values)

```js
const TIMES = {
  dawn:  { elev: 4,    azim: 200, turbidity: 3, rayleigh: 2.0, mie: 0.004, g: 0.8, exposure: 0.32,
           sun: 0xffc4a0, sunI: 1.6, hemiSky: 0xc4b0d0, hemiGround: 0x3a3428, hemiI: 0.5,  fog: 0xc8b4c2, fogD: 0.0045 },
  noon:  { elev: 55,   azim: 200, turbidity: 2, rayleigh: 1.0, mie: 0.004, g: 0.8, exposure: 0.38,
           sun: 0xfff3e0, sunI: 3.2, hemiSky: 0xbcd6ff, hemiGround: 0x4a5a2c, hemiI: 0.8,  fog: 0xbcd0e2, fogD: 0.0030 },
  dusk:  { elev: 3,    azim: 180, turbidity: 4, rayleigh: 2.5, mie: 0.005, g: 0.8, exposure: 0.30,
           sun: 0xffa060, sunI: 2.0, hemiSky: 0xd8a088, hemiGround: 0x3a2a20, hemiI: 0.45, fog: 0xd89a72, fogD: 0.0040 },
  night: { elev: -1.5, azim: 180, turbidity: 2, rayleigh: 1.0, mie: 0.005, g: 0.8, exposure: 0.9,
           sun: 0xa8bcff, sunI: 0.6, hemiSky: 0x3a5288, hemiGround: 0x101218, hemiI: 0.5,  fog: 0x0e1830, fogD: 0.0035,
           moonElev: 35 },
};
```

- `elev` and `azim` are the sun angles in degrees. At night the sun stays
  just under the horizon (-1.5°). That keeps a dark blue glow. At -8° the
  sky is pure black.
- At night the key light is the moon: elevation `moonElev`, its own
  azimuth.
- To blend between two times, interpolate every number and colour
  (`THREE.Color.lerpColors`), then bake the environment again (section 3).

## 13. The frame loop

```js
const timer = new THREE.Timer();   // NOT THREE.Clock (deprecated in 0.187)
renderer.setAnimationLoop(() => {
  timer.update();
  const t = timer.getElapsed();
  const dt = Math.min(timer.getDelta(), 0.1);   // clamp: a tab switch gives a huge delta
  // update player, key light, water time, grass time, sky time
  composer.render();
});
```

Never allocate (`new Vector3`, `new Color`, arrays) inside the loop.
Create them once, outside, and reuse them.

## 14. Budget

- Draw calls: under 50. Check `renderer.info.render.calls` with
  `composer` off for one frame.
- One shadow-casting light. Shadow map 2048.
- Grass: one `InstancedMesh`, up to 100 000 blades.
- Terrain: 300 × 300 segments.
- Pixel ratio at most 2.

## 15. Mistakes that ruin the picture (all seen in tests)

| You see | Cause | Fix |
|---|---|---|
| Milky white picture, no contrast | Bloom threshold too low for the HDR sky | Threshold `2.5 / exposure` (section 11) |
| Huge white disc round the sun | `mieDirectionalG` 0.9 or `mieCoefficient` 0.01 | g 0.8, mie 0.004–0.005 |
| Black sky at night | Sun far under the horizon | Sun elevation -1.5° |
| Grass blades are black cards | Real blade normals against a low sun | Normals 70 % up (section 9) |
| Grass looks grey and shiny | Low roughness picks up the sky | `roughness: 1`, `envMapIntensity: 0.5` |
| Flat colours, cut-out hills | `MeshBasicMaterial` or `MeshLambertMaterial`, no env map | `MeshStandardMaterial` + `scene.environment` |
| Washed-out, wrong colours | Texture colour space wrong | Colour maps `SRGBColorSpace`; normal maps `NoColorSpace` |
| Hard line at the world edge | Terrain too small or no fog | 600 m terrain + `FogExp2` |
| Seams in a repeated texture | Plain noise | `tileableNoise` (section 6) |
| Shader compiles again and again | `onBeforeCompile` without a cache key | `customProgramCacheKey` |
| Warning about `Clock` | Deprecated in 0.187 | `THREE.Timer` |
| `PCFSoftShadowMap` warning | Deprecated | `PCFShadowMap` |

## 16. Check your own work

After each step in rule 3:

1. Capture the screen with `node scripts/capture-screens.mjs --out <dir>`.
2. Look at the browser console. Zero errors. Zero three.js warnings.
3. Open the reference images the PRD names (in `design/references/`;
   read the folder's `README.md`). Compare your capture with the image
   for the same view. For the parts your scene has, ask:
   - Is there one clear light direction, with soft shadows?
   - Does every surface vary in colour and roughness, or is any of it
     one flat colour?
   - Do far things fade into haze in the sky colour?
   - Does the sky change colour from the horizon to the top?
   - Does water reflect the sky and the far shore?
   - Are plants dense near the camera and thinner far away?
   - Is the contrast right: no milky white, no crushed black?
4. If any answer is no, fix it before the next step. Write what you
   changed and why in `docs/DECISIONS.md`.

## Credits

The bloom-chain order, the `onBeforeCompile` wind recipe and the list
of mistakes draw on two MIT-licensed skill sets. The full licence texts
are in `LICENSE-THIRD-PARTY.md` next to this file.

