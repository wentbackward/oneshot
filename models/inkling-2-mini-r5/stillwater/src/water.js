// stillwater/src/water.js — the lake: the Water add-on fills the basin.
//
// A real scene mirror with soft moving ripples and the add-on's built-in
// Fresnel term (SKILL.md §8 recipe). Every design value reads the token
// file; the ripple uniforms read the waveSize token through the named
// multipliers in mirror-shader.js, which owns every mirror knob.
// No image file ships: the ripple normals are a
// DataTexture built in code from the tileable value noise and the normal
// builder of detail.js (fix round 4 nit: water.js keeps no second copy).
//
// The reflection is the real scene mirror, so it follows sky and hills;
// sunDirection comes from the one named function both the Sky's sun and
// the water read (sunDirectionFor), so light, sky and reflection can never
// disagree.

import * as THREE from "three";
import { Water } from "three/addons/objects/Water.js";
import { tokens } from "./design/tokens.js";
import { tileableNoise, normalData } from "./detail.js";
import {
  patchMirrorFragmentGlsl,
  RIPPLE_SIZE_PER_WAVE_METRE,
  DISTORTION_PER_WAVE_METRE,
  RIPPLE_NOISE,
  MIRROR_TAP_BASE_TEXELS,
  MIRROR_TAP_GRAZE_TEXELS,
} from "./mirror-shader.js";
import { buildShoreBand, buildShoreMask, SHORE_MASK, LAKE_EXTENT_M } from "./lake.js";

const { waterLevel, waveSize, times, quality } = tokens;
const dusk = times.dusk;

// The ripple clock advances at this rate of scene time (SKILL.md §8: t * 0.4).
export const RIPPLE_TIME_RATE = 0.4;

// The mirror distortion scale for a ripple chop share (fix round 283,
// item 10): the waveSize token through the named multiplier, lifted by the
// sampled stop's waterChop. The night stop lifts it so the existing ripple
// normals break the moon path into shimmering shards; the reviewed stops
// keep the still-water scale at 1.
export function distortionScaleFor(chop) {
  return waveSize * DISTORTION_PER_WAVE_METRE * chop;
}

// The water's ripple normals: a DataTexture built in code, never an image.
// The height field and its tangent-space normals come from detail.js, the
// one home of the tileable noise and the normal builder (SKILL.md §6).
function createRippleNormals() {
  const { size, period, octaves, seed, strength } = RIPPLE_NOISE;
  const data = normalData(tileableNoise(size, period, octaves, seed), size, strength);
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace; // normals are data, not colour
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// The waterline mask texture: the signed metres above the water line from
// lake.js's pure builder, stored as half-float red bytes (linear filtered,
// clamped). The patched water shader reads it to feather the water out over
// the level set and fade the mirror near the shore (look review 281 round 2).
function createShoreMaskTexture() {
  const { size } = SHORE_MASK;
  const field = buildShoreMask();
  const half = new Uint16Array(size * size);
  for (let i = 0; i < field.length; i++) half[i] = THREE.DataUtils.toHalfFloat(field[i]);
  const tex = new THREE.DataTexture(half, size, size, THREE.RedFormat, THREE.HalfFloatType);
  tex.colorSpace = THREE.NoColorSpace; // data, not colour
  tex.unpackAlignment = 1;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

// The one sun-direction function: elevation and azimuth in degrees, the
// Sky add-on's spherical convention. The Sky's sun, the key light and the
// water's sunDirection all read this.
export function sunDirectionFor({ sunElevation, sunAzimuth }) {
  return new THREE.Vector3().setFromSphericalCoords(
    1,
    THREE.MathUtils.degToRad(90 - sunElevation),
    THREE.MathUtils.degToRad(sunAzimuth),
  );
}

// Builds the lake: a 300 x 300 m plane at y = waterLevel, centred (0, 0),
// rotated flat. The reflection texture follows the quality tier (ticket
// 289: the scene rebuilds the whole Water when the tier changes, so each
// instance owns one tier's texture dimensions for its lifetime); the
// ripple uniforms read the waveSize token; the colours are the dusk
// palette's; fog is on so the lake fades with the hills.
export function createWater(qualityName = quality.default) {
  const reflectionSize = quality[qualityName].reflectionSize;
  const water = new Water(new THREE.PlaneGeometry(LAKE_EXTENT_M, LAKE_EXTENT_M), {
    textureWidth: reflectionSize,
    textureHeight: reflectionSize,
    waterNormals: createRippleNormals(),
    sunDirection: sunDirectionFor(dusk),
    sunColor: new THREE.Color(dusk.sunColor),
    waterColor: new THREE.Color(dusk.waterColor),
    distortionScale: distortionScaleFor(dusk.waterChop),
    fog: true,
  });
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, waterLevel, 0);
  water.material.uniforms.size.value = waveSize * RIPPLE_SIZE_PER_WAVE_METRE;
  // The waterline mask (look review 281 round 2): the feathered level set,
  // the shore fade and the grazing-blurred mirror taps. Transparent so the
  // feathered edge blends into the terrain instead of ending on a hard line;
  // inside the lake the alpha is 1 and the look is the opaque mirror.
  const uniforms = water.material.uniforms;
  uniforms.shoreMaskSampler = { value: createShoreMaskTexture() };
  uniforms.uShoreTint = { value: new THREE.Color(dusk.waterShoreTint) };
  uniforms.uShoreFade = { value: dusk.waterShoreFade };
  // The per-palette sky-mirror share (fix round 283 items 2 and 5): the
  // patch multiplies the add-on's Fresnel reflectance by it, clamped at 1.
  uniforms.uMirrorShare = { value: dusk.waterMirrorShare };
  // The per-palette Fresnel floor (fix round 283 cluster 2): the noon lake
  // mirrors the blue sky from mid angles; the dusk keeps its reviewed 0.18.
  uniforms.uFresnelFloor = { value: dusk.waterFresnelFloor };
  // The per-palette water-body fill (fix round 283 cluster 2): the add-on's
  // body has no ambient term, so the fill lifts it toward the token blue.
  uniforms.uBodyFill = { value: dusk.waterBodyFill };
  // Look review 281 round 6 finding 2: the dark near-shore tone the gate
  // fades the mirror sample to beyond the reflection frustum.
  uniforms.uNearColor = { value: new THREE.Color(dusk.waterNearColor) };
  uniforms.uTapBase = { value: MIRROR_TAP_BASE_TEXELS / reflectionSize };
  uniforms.uTapGraze = { value: MIRROR_TAP_GRAZE_TEXELS / reflectionSize };
  water.material.transparent = true;
  // Design review round 1: the add-on's compiled-in shiny/spec/tilt become
  // the named multipliers of mirror-shader.js — a tighter, brighter sun
  // path and a narrower ripple distortion. The vendor file stays byte-pinned;
  // the patch throws if the pinned lines ever move.
  water.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = patchMirrorFragmentGlsl(shader.fragmentShader);
  };
  return water;
}

// The shore band (design review round 1, submerged by look review round 6
// finding 1): the collar that carries the exact level-set waterline for the
// mirror camera, which looks up from below the plane and loses its shore
// edge without it. The direct view never shows the band: the water mask's
// feather over the terrain is the visible waterline. The pure builder lives
// in lake.js (the one statement of the region rule); here the arrays become a
// mesh. Roughness 1 matches the terrain: no specular glints from the raking
// dusk key.
export function createShoreBand() {
  const band = buildShoreBand();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(band.positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(band.normals, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(band.colors, 3));
  geo.setIndex(new THREE.BufferAttribute(band.indices, 1));
  // DoubleSide: the mirror camera looks up from below the water plane, where
  // the band's front faces point away. Culled, the collar vanishes from the
  // mirror and the reflection loses the shore edge the direct view shows.
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true; // the shore keeps the ridge's long shadow
  mesh.castShadow = false; // a thin collar casts no worth-catching shadow
  return mesh;
}
