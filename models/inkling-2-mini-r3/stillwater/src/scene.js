// Stillwater — scene: the importable assembly of the whole valley.
//
// createScene() — builds and owns the Three.js scene: the sky dome, the
// sun light, the hemisphere fill, the stars, the distance fog and the
// terrain mesh (a height/slope-coloured ground built from heightAt(x, z),
// spanning the token-file world bounds, with the lake basin below the
// water level). Plain node-importable — no document, WebGL, matchMedia or
// clock at import time; the renderer is created by the entry page only.
//
// applyTime(t) — re-dresses the scene for the time of day: the fog
// colour/near/far, the sun light position/colour/intensity, the sky
// background and the dome, the hemi fill, the terrain material colour and
// the star visibility, all read from timeOfDay(t). Contract: applyTime
// drives the stage produced by the most recent createScene() call — one
// scene per page (the entry page). The ticket pins applyTime(t) as the
// export signature, so the singleton is kept deliberately (see
// docs/DECISIONS.md, "applyTime() is a module-level singleton").
import * as THREE from "../vendor/three.module.js";
import { tokens } from "./tokens.js";
import { heightAt, slopeAt, relativeShade } from "./terrain.js";
import { timeOfDay, START_TIME } from "./timeOfDay.js";
import { createFog, applyFog } from "./fog.js";
import { buildSkyDome, applySky } from "./sky.js";

const terrainTheme = tokens.terrain;
const STARS = tokens.stars;
const SUN_LIGHT = tokens.sunLight;
const SUN_DISC = tokens.sunDisc;

// sRGB → linear (vertex colours are stored in linear space)
function linearise(s) {
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function hash01(n) {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

function buildTerrain() {
  const { minX, maxX, minZ, maxZ } = tokens.world;
  const geometry = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ, terrainTheme.segmentsX, terrainTheme.segmentsZ);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i += 1) {
    position.setY(i, heightAt(position.getX(i), position.getZ(i)));
  }
  const colours = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const s = relativeShade(y, slopeAt(x, z));
    colours[i * 3] = linearise(s);
    colours[i * 3 + 1] = linearise(s);
    colours[i * 3 + 2] = linearise(s);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    color: new THREE.Color(tokens.palettes.dusk.terrain),
  });
  const terrain = new THREE.Mesh(geometry, material);
  terrain.name = "terrain";
  return terrain;
}

function buildStars() {
  const positions = new Float32Array(STARS.count * 3);
  for (let i = 0; i < STARS.count; i += 1) {
    const theta = hash01(i * 2 + 1) * Math.PI * 2;
    const y = STARS.yMin + hash01(i * 2 + 2) * STARS.yRange; // upper hemisphere, above the horizon line
    const rr = Math.sqrt(Math.max(0, 1 - y * y));
    positions[i * 3] = rr * Math.cos(theta) * STARS.radius;
    positions[i * 3 + 1] = y * STARS.radius;
    positions[i * 3 + 2] = rr * Math.sin(theta) * STARS.radius;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    size: STARS.size,
    sizeAttenuation: false,
    transparent: true,
    opacity: STARS.opacity,
    fog: false,
  });
  const stars = new THREE.Points(geometry, material);
  stars.name = "stars";
  return stars;
}

// Singleton: the module keeps the last-created stage so the one-argument
// applyTime(t) can re-dress it. A second createScene() call replaces this
// handle — applyTime drives the new stage and leaves earlier stages stale.
let moduleStage = null;

export function createScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(tokens.palettes.dusk.skyHorizon);

  const terrain = buildTerrain();
  scene.add(terrain);

  const skyDome = buildSkyDome();
  scene.add(skyDome);

  const sunLight = new THREE.DirectionalLight(
    new THREE.Color(tokens.palettes.dusk.sun),
    SUN_LIGHT.intensityPeak
  );
  scene.add(sunLight);

  const hemiLight = new THREE.HemisphereLight(
    new THREE.Color(tokens.palettes.dusk.skyHorizon),
    new THREE.Color(tokens.palettes.dusk.terrain),
    hemiIntensityFor(tokens.palettes.dusk.terrain)
  );
  scene.add(hemiLight);

  const stars = buildStars();
  stars.visible = false;
  scene.add(stars);

  const sunDisc = buildSunDisc();
  scene.add(sunDisc);

  const fog = createFog(tokens.palettes.dusk.fog, tokens.fog.dusk.near, tokens.fog.dusk.far);
  scene.fog = fog;

  moduleStage = { scene, skyDome, sunLight, hemiLight, sunDisc, stars, terrain, fog };
  applyTime(START_TIME); // the first paint is the dusk scene
  return moduleStage;
}

function paletteBrightness(hex) {
  // Rough perceptual luminance of the palette terrain colour, linear space.
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

// Brighten the hemisphere fill with the palette's terrain luminance so the
// dark dusk palette stays readable — noon palettes run near one, dusk/night
// palettes run up to the token cap.
function hemiIntensityFor(hex) {
  const fill = tokens.hemiFill;
  return Math.max(fill.min, Math.min(fill.max, fill.ratio / Math.max(fill.luminanceFloor, paletteBrightness(hex))));
}

// A canvas-free radial alpha map — a node-importable gradient texture so
// the sun is a billboard disc and a soft glow, no document required.
function radialTexture(size, alpha) {
  const data = new Uint8Array(size * size * 4);
  const half = size / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const d = Math.hypot(x - half, y - half) / half;
      const a = Math.round(alpha(d) * 255);
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = a;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

function buildSunDisc() {
  const discTex = radialTexture(SUN_DISC.textureSize, (d) => (d < SUN_DISC.discInner ? 1 : d < SUN_DISC.discOuter ? (SUN_DISC.discOuter - d) / SUN_DISC.discFalloff : 0));
  // The halo reaches zero at glowFade of the sprite radius — with zero slope
  // there — so it fades to nothing well before the sprite edge and the halo
  // reads as one soft halo, not an arc-edged ring. A stronger exponent keeps
  // the outer half of the halo faint.
  const glowTex = radialTexture(SUN_DISC.textureSize, (d) => d >= SUN_DISC.glowFade ? 0 : Math.pow(1 - d / SUN_DISC.glowFade, SUN_DISC.glowExponent));
  const disc = new THREE.Sprite(new THREE.SpriteMaterial({
    map: discTex,
    color: new THREE.Color(tokens.palettes.dusk.sun),
    transparent: true,
    depthWrite: false,
    fog: false,
  }));
  disc.scale.set(SUN_DISC.radius * 2, SUN_DISC.radius * 2, 1);
  disc.renderOrder = 2;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex,
    color: new THREE.Color(tokens.palettes.dusk.sun),
    transparent: true,
    opacity: SUN_DISC.glowOpacity,
    depthWrite: false,
    fog: false,
  }));
  glow.scale.set(SUN_DISC.glowRadius * 2, SUN_DISC.glowRadius * 2, 1);
  glow.renderOrder = 1;
  const sun = new THREE.Group();
  sun.name = "sunDisc";
  sun.add(glow);
  sun.add(disc);
  sun.disc = disc;
  sun.glow = glow;
  sun.visible = false; // no sun at night — same rule as the stars
  return sun;
}

export function applyTime(t) {
  // Deliberate no-op: called before any createScene() there is nothing
  // to drive. The entry page always creates the stage first.
  if (!moduleStage) return;
  const stage = moduleStage;
  const o = timeOfDay(t);

  applyFog(stage.fog, o.fogColour, o.fogNear, o.fogFar);
  stage.scene.fog = stage.fog;

  stage.scene.background.set(o.skyHorizon);
  applySky(stage.skyDome, o.skyTop, o.skyHorizon);

  stage.hemiLight.color.set(o.skyHorizon);  // warm fill: the horizon haze, not the zenith
  stage.hemiLight.groundColor.set(o.terrainColour);
  stage.hemiLight.intensity = hemiIntensityFor(o.terrainColour);  // dusk stays readable

  const [sx, sy, sz] = o.sunPosition;
  stage.sunLight.position.set(sx * SUN_LIGHT.distance, sy * SUN_LIGHT.distance, sz * SUN_LIGHT.distance);
  stage.sunLight.color.set(o.sunColour);
  // The ladder saturates at the noon elevation — read from the token file by name.
  const noonElevation = tokens.sun.noon.elevation;
  stage.sunLight.intensity = SUN_LIGHT.intensityBase + (SUN_LIGHT.intensityPeak - SUN_LIGHT.intensityBase) * Math.max(0, o.sunElevation / noonElevation);

  // The visible sun: the disc and glow ride the same direction at the
  // token distance, hidden when the blended sun sits below the horizon —
  // the same rule that hides the stars at night.
  stage.sunDisc.position.set(sx * SUN_DISC.distance, sy * SUN_DISC.distance, sz * SUN_DISC.distance);
  stage.sunDisc.visible = !o.starVisible;
  stage.sunDisc.disc.material.color.set(o.sunColour);
  stage.sunDisc.glow.material.color.set(o.sunColour);

  stage.terrain.material.color.set(o.terrainColour);

  stage.stars.visible = o.starVisible;
}
