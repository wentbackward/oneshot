// Stillwater scene — boots the valley and the walk: sky, fog, terrain,
// lake, sun, moon, stars, far hills, grass and the walker.
//
// start(window, options) builds the scene from the tokens and the
// shipped assets, applies the default time of day (dusk), poses the
// camera at the walker's eye and draws one frame. The page passes
// { reducedMotion, settings } — the page owns the matchMedia read and
// the settings load; this module only owns the scene and honours the
// answers: the field of view, the mouse sensitivity and invert-Y come
// from the settings, the grass count and the reflection size come
// from the render quality. The walker (assets/walker.js) is on the
// WASD keys, the mouse turns the look, the camera follows the walker
// at the seeded height field plus the token eye height. applyTime(t)
// recolours the whole scene for a time of day t in [0, 1]; applyPalette
// recolours the scene with an explicit palette — the motion system
// passes the interpolated palette each tick while a lerp is in flight.
// advanceMotion(dtMs, reducedMotion) is the motion-system step: the
// lerp, the sway accumulator and the ripple accumulator, then the
// render — tick(dt) layers the walk on top of it, and the scene wires
// it to requestAnimationFrame in start().
//
// The page loads three.js via an import map (see stillwater.html). In
// the browser it comes from the CDN; the tests import the locked local
// copy. Every colour, size and spacing comes from the tokens; the only
// values outside the token file are the named framing constants below.

import * as THREE from "three";
import { tokens } from "./tokens.js";
import { createTerrainMesh, recolorTerrain } from "./terrain.js";
import { paletteForTime } from "./sky.js";
import { createLake, getRipplePhase, advanceRipple, fresnel } from "./water.js";
import { createWalker } from "./walker.js";
import { createGrass, advanceSway } from "./grass.js";
import * as motion from "./motion.js";

// Dusk — the design's reference screen; the scene boots at this time of day.
export const DEFAULT_TIME = 2 / 3;
const STAR_COUNT = 400;                 // stars across the sky dome
const STAR_SIZE = 2.2;                  // points — the star size on screen
const SUN_SPHERE_RADIUS = tokens.worldSize / 16;
const MOON_SPHERE_RADIUS = tokens.worldSize / 28;
const LIGHT_INTENSITY = 2.2;            // the key directional light
const FILL_INTENSITY = 1.1;             // the sky-and-ground fill light
// The spawn: the walker starts on the near ridge of the valley, looking
// into it — the ridge keeps a clear sight line to the mirroring lake in
// the middle of the frame.
const SPAWN_Z = -tokens.worldSize * 0.12;
// The far-hill layer: a ring of low rounded silhouettes around the valley,
// drawn in the fog colour so they read as hazy hills at the edge.
const FAR_HILL_COUNT = 16;              // hills across the ring
const FAR_HILL_RADIUS = tokens.worldSize * 0.58; // beyond the terrain edge
const FAR_HILL_HEIGHT_MIN = 24;         // metres — the shortest hill
const FAR_HILL_HEIGHT_SPAN = 22;        // metres — the height range of a hill
const FAR_HILL_WIDTH = 74;              // metres — the base half-width of a hill

// The lake plane is centred on the world origin at the token water
// level; the Fresnel term is evaluated from the camera at that point.
const LAKE_CENTRE = new THREE.Vector3(0, tokens.waterLevel, 0);

// The cosine between the horizontal surface normal (straight up) and
// the direction from the lake's centre to the camera — the standard
// Schlick convention, close to 1 for a steep (top-down) look and
// near 0 for a grazing one.
function viewCosAngle(camera) {
  const dir = camera.position.clone().sub(LAKE_CENTRE).normalize();
  return Math.max(dir.y, 0.05);
}

// A deterministic integer hash — the far-hill shape derives from it, so
// the ring is identical on every boot.
function hash(i, salt) {
  let h = (Math.imul(i + 1, 374761393) ^ Math.imul(salt, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

function seededStar(i) {
  const a = Math.imul(i + 1, 374761393) >>> 0;
  const b = Math.imul(i + 1, 668265263) >>> 0;
  const c = Math.imul(a + b, 1274126177) >>> 0;
  const longitude = ((c / 4294967296) * 2 * Math.PI) % (2 * Math.PI);
  const w = Math.imul(c ^ 0x5a5a5a5a, 2246822519) >>> 0;
  const elevation = 0.15 + (w / 4294967296) * 1.35; // 8° .. 85°
  return { longitude, elevation };
}

function createStars(palette, radius) {
  const positions = new Float32Array(STAR_COUNT * 3);
  for (let i = 0; i < STAR_COUNT; i++) {
    const { longitude, elevation } = seededStar(i);
    positions[i * 3] = radius * Math.cos(elevation) * Math.cos(longitude);
    positions[i * 3 + 1] = radius * Math.sin(elevation);
    positions[i * 3 + 2] = radius * Math.cos(elevation) * Math.sin(longitude);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: new THREE.Color(palette.light),
    size: STAR_SIZE,
    sizeAttenuation: false,
    depthWrite: false,
    fog: false,
  });
  const stars = new THREE.Points(geometry, material);
  stars.name = "stars";
  return stars;
}

// The far-hill layer: a ring of low squashed domes around the valley.
// Each one is unlit and fog-free, coloured with the palette fog colour,
// so the ring reads as hazy hills at the edge of the world — and the
// lake reflects them. The shape (height and base width) is seeded, so
// the ring is identical on every boot.
function createFarHills(palette) {
  const geometry = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  const hills = [];
  for (let i = 0; i < FAR_HILL_COUNT; i++) {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(palette.fog),
      fog: false,
    });
    const hill = new THREE.Mesh(geometry, material);
    hill.name = "far-hill";
    const angle = (i / FAR_HILL_COUNT) * Math.PI * 2;
    const radius = FAR_HILL_RADIUS + (hash(i, 41) - 0.5) * tokens.worldSize * 0.35;
    const height = FAR_HILL_HEIGHT_MIN + hash(i, 7) * FAR_HILL_HEIGHT_SPAN;
    hill.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
    hill.scale.set(
      FAR_HILL_WIDTH * (0.8 + hash(i, 13) * 0.5),
      height,
      FAR_HILL_WIDTH * (0.8 + hash(i, 17) * 0.5)
    );
    hills.push(hill);
  }
  return hills;
}

export function start(window, options = {}) {
  const settings = options.settings ?? {};
  // The reduced-motion flag is mutable: the shell toggles it live from the
  // settings dialog, and tick() reads the value in force — never a stale boot
  // value.
  let reducedMotion = options.reducedMotion === true;
  const fieldOfView = typeof settings.fieldOfView === "number" && settings.fieldOfView > 0
    ? settings.fieldOfView
    : tokens.defaults.fieldOfView;
  const renderQuality = tokens.renderQualities[settings.renderQuality] ?? tokens.renderQualities.medium;
  const document = window.document;
  const canvas = document.getElementById("scene");
  if (!canvas) throw new Error("scene: <canvas id=\"scene\"> is missing from the page");

  const width = window.innerWidth || 800;
  const height = window.innerHeight || 600;

  // preserveDrawingBuffer keeps the last frame in the buffer so the photo
  // capture (toDataURL) reads it back without re-rendering — the capture
  // is one frame, not a full re-scene.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(window.devicePixelRatio || 1);
  renderer.setSize(width, height, false);

  const scene = new THREE.Scene();
  const initialPalette = paletteForTime(DEFAULT_TIME);
  const background = new THREE.Color(initialPalette.sky);
  scene.background = background;

  const cameraFar = tokens.worldSize * 1.5;
  const camera = new THREE.PerspectiveCamera(fieldOfView, width / height, 0.1, cameraFar);
  camera.rotation.order = "YXZ";

  // Re-fit the renderer and camera to the viewport: the canvas is
  // sized in device pixels at the window's device pixel ratio, and a
  // resize re-applies both so the backing store never outlives the
  // viewport.
  function fit() {
    const w = window.innerWidth || 800;
    const h = window.innerHeight || 600;
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  if (typeof window.addEventListener === "function") window.addEventListener("resize", fit);

  const fog = new THREE.Fog(initialPalette.fog, tokens.fogDistances.near, tokens.fogDistances.far);
  scene.fog = fog;

  const light = new THREE.DirectionalLight(initialPalette.light, LIGHT_INTENSITY);
  light.position.set(0, 1, -1);
  scene.add(light);
  scene.add(light.target);

  // A soft fill from the sky (hemisphere light) so the valley reads
  // even with a low sun. Both colours and the intensity derive from
  // the tokens.
  const fill = new THREE.HemisphereLight(initialPalette.sky, initialPalette.terrain, FILL_INTENSITY);
  scene.add(fill);

  const terrain = createTerrainMesh(initialPalette);
  scene.add(terrain);

  const lake = createLake(initialPalette, { textureSize: renderQuality.reflectionSize });
  scene.add(lake);

  const domeRadius = tokens.worldSize;
  const stars = createStars(initialPalette, domeRadius);
  scene.add(stars);

  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(SUN_SPHERE_RADIUS, 16, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(initialPalette.sun), fog: false })
  );
  sun.name = "sun";
  scene.add(sun);

  // The moon — the cool heavenly body of the night palette — rides the
  // token moonElevation and is hidden by day.
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(MOON_SPHERE_RADIUS, 16, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(initialPalette.sun), fog: false })
  );
  moon.name = "moon";
  moon.visible = false;
  scene.add(moon);

  // The hazy far hills at the edge of the valley — a silhouette layer in
  // the fog colour, re-tinted with the palette on every time change.
  const farHills = createFarHills(initialPalette);
  for (const hill of farHills) scene.add(hill);

  // The walk: the walker stands on the near ridge above the lake,
  // looking into the valley, and the grass field covers the land.
  const walker = createWalker({
    x: 0,
    z: SPAWN_Z,
    yaw: Math.PI,
    sensitivity: typeof settings.mouseSensitivity === "number" && settings.mouseSensitivity > 0
      ? settings.mouseSensitivity
      : tokens.defaults.mouseSensitivity,
    invertY: settings.invertY === true,
  });
  const grass = createGrass({ count: Math.round(tokens.grassCount * renderQuality.grassScale) });
  scene.add(grass.mesh);

  // The reduced-motion preference is applied live: turning it on stops
  // the loop (the scene holds the first frame); turning it off resumes
  // it. The shell calls this from the settings dialog.
  function setReducedMotion(v) {
    const on = v === true;
    reducedMotion = on;
    if (on) stopLoop();
    else startLoop();
    return on;
  }

  // The field of view is the camera feel; the shell applies the stored
  // setting live, from the settings dialog.
  function setFieldOfView(v) {
    camera.fov = Math.min(Math.max(typeof v === "number" && Number.isFinite(v) ? v : tokens.defaults.fieldOfView, 20), 120);
    camera.updateProjectionMatrix();
    return camera.fov;
  }

  // Pausing stops the walk; the scene keeps moving softly (grass sway,
  // ripples) — only the walker holds still.
  let paused = false;
  function setPaused(v) {
    paused = v === true;
    return paused;
  }

  const app = {
    renderer,
    scene,
    camera,
    terrain,
    lake,
    stars,
    sun,
    moon,
    farHills,
    walker,
    grass,
    applyTime,
    applyPalette,
    advanceMotion,
    render,
    update,
    tick,
    setFieldOfView,
    setPaused,
    setReducedMotion,
  };
  // A live read of the pause flag — the shell mirrors it onto
  // window.__stillwater.walkPaused so the test seam can prove the
  // walk is paused without reaching for the scene's internals.
  Object.defineProperty(app, "walkPaused", { enumerable: true, get: () => paused });

  function applyPalette(palette) {
    // The scene recolours from the explicit palette — the motion
    // system passes the interpolated palette mid-lerp and the target
    // palette at rest. Every value below derives from the palette.
    background.set(palette.sky);
    fog.color.set(palette.fog);
    light.color.set(palette.light);
    fill.color.set(palette.sky);
    fill.groundColor.set(palette.terrain);

    const elevation = palette.sunElevation;
    const clampedRad = Math.max(elevation, 0) * (Math.PI / 180);
    // The sun sits in the direction of the view (the camera looks
    // into the valley), so the low dusk sun is in the frame.
    light.position.set(0, Math.sin(clampedRad), Math.cos(clampedRad)).multiplyScalar(tokens.worldSize);
    light.target.position.set(0, 0, 0);
    sun.visible = elevation >= 0;
    sun.material.color.set(palette.sun);
    if (elevation >= 0) {
      const elevationRad = elevation * (Math.PI / 180);
      sun.position.set(0, Math.sin(elevationRad), Math.cos(elevationRad)).multiplyScalar(tokens.worldSize);
    }
    // At night the sun falls below the horizon and the moon rises into
    // its place — the same silhouette direction, the token moon elevation,
    // and the night palette's cool moon colour.
    moon.visible = elevation < 0;
    moon.material.color.set(palette.sun);
    if (elevation < 0) {
      const moonRad = tokens.moonElevation * (Math.PI / 180);
      moon.position.set(0, Math.sin(moonRad), Math.cos(moonRad)).multiplyScalar(tokens.worldSize);
    }

    stars.visible = palette.stars;
    stars.material.color.set(palette.light);

    // The far hills sit at the edge of the world — they re-tint with the
    // fog colour of the hour so they read as haze at dawn, noon, dusk and night.
    for (const hill of farHills) hill.material.color.set(palette.fog);

    recolorTerrain(terrain, palette);
    lake.material.uniforms.color.value.set(palette.water);
    grass.material.uniforms.uColor.value.set(palette.grass);
    // The renderer re-sets the grass fog uniform from the scene fog on
    // every draw, so this line is not what fogs the grass — it only
    // keeps the boot-time snapshot honest for anything that reads the
    // uniform without drawing.
    grass.material.uniforms.fogColor.value.set(palette.fog);
    return palette;
  }

  function applyTime(t) {
    return applyPalette(paletteForTime(t));
  }

  function render() {
    renderer.render(scene, camera);
  }

  // Re-drives the ripple phase from the module-level accumulator
  // and the Fresnel from the view angle — then draws the frame.
  // Called once at boot and from the motion system.
  function update() {
    lake.material.uniforms.uRipplePhase.value = getRipplePhase();
    lake.material.uniforms.uFresnel.value = fresnel(viewCosAngle(camera));
    render();
    return app;
  }

  // The motion-system step: the lerp, the sway accumulator and the
  // ripple accumulator, then the render. reducedMotion is the shell's
  // value in force (the caller passes it — the modules never read it
  // themselves); when it is in force, nothing advances but the render.
  function advanceMotion(dtMs, reducedMotion) {
    const palette = motion.step(dtMs, reducedMotion);
    applyPalette(palette);
    advanceSway(dtMs, reducedMotion);
    grass.sway();
    advanceRipple(dtMs, reducedMotion);
    update();
    return app;
  }

  // The camera and the walker stay together: the eye is the seeded
  // height field plus the token eye height at the walker's position.
  function poseCamera() {
    const eye = walker.eyePosition();
    camera.position.set(eye.x, eye.y, eye.z);
    camera.rotation.y = walker.yaw;
    camera.rotation.x = walker.pitch;
  }

  // WASD drives the walk; the mouse drives the look. The input is
  // held in the scene and applied by tick(dt).
  const input = { forward: false, back: false, left: false, right: false };
  const KEY_MAP = {
    w: "forward",
    arrowup: "forward",
    s: "back",
    arrowdown: "back",
    a: "left",
    arrowleft: "left",
    d: "right",
    arrowright: "right",
  };

  if (typeof window.addEventListener === "function") {
    window.addEventListener("keydown", (event) => {
      const action = KEY_MAP[String(event.key ?? "").toLowerCase()];
      if (action) input[action] = true;
    });
    window.addEventListener("keyup", (event) => {
      const action = KEY_MAP[String(event.key ?? "").toLowerCase()];
      if (action) input[action] = false;
    });
    window.addEventListener("mousemove", (event) => {
      const dx = event.movementX ?? 0;
      const dy = event.movementY ?? 0;
      if (!dx && !dy) return;
      walker.look(dx, dy);
      poseCamera();
    });
  }

  // Walk the walker, pose the camera and take the motion step
  // (lerp, sway accumulator, ripple accumulator, render). The scene's
  // animation loop drives it; the tests call it directly, with a
  // fixed dt.
  function tick(dt) {
    if (!paused) walker.move(dt, input);
    poseCamera();
    advanceMotion(dt * 1000, reducedMotion);
    return app;
  }

  applyTime(DEFAULT_TIME);
  poseCamera();
  update();

  // The scene's one and only animation loop: real elapsed time per
  // frame (capped so a hidden tab can't teleport the walker), ticked
  // by the scene itself. reducedMotion is the page's answer to the
  // prefers-reduced-motion query: when it is set, the loop never
  // starts — the page draws the one frame the scene already rendered
  // and stays still. The loop can be started and stopped again — the
  // settings dialog toggles the preference — so the same loop handle
  // is kept and cancelled on stop.
  let rafHandle = null;
  let rafRunning = false;
  function startLoop() {
    if (rafRunning) return;
    if (typeof window.requestAnimationFrame !== "function") return;
    rafRunning = true;
    let last = null;
    const loop = (time) => {
      if (!rafRunning) return;
      const dt = last === null ? 1 / 60 : Math.min(Math.max((time - last) / 1000, 0), 0.1);
      last = time;
      tick(dt);
      rafHandle = window.requestAnimationFrame(loop);
    };
    rafHandle = window.requestAnimationFrame(loop);
  }
  function stopLoop() {
    if (!rafRunning) return;
    rafRunning = false;
    if (rafHandle !== null && typeof window.cancelAnimationFrame === "function") {
      window.cancelAnimationFrame(rafHandle);
    }
    rafHandle = null;
  }

  if (!reducedMotion) startLoop();

  return app;
}
