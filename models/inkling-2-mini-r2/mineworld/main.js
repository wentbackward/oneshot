// main.js — boots MineWorld into the start screen and, after Play, walks the player.
//
// Three.js is loaded as a pinned UMD script (see index.html); this module imports the
// seeded generator and the physics module, and draws the world as instanced blocks —
// one draw call per block type. No dependencies of its own.
import { generateWorld, GRASS, DIRT, STONE } from "./worldgen.js";
import { createPlayer, step, EYE_HEIGHT } from "./physics.js";

// Fixed seed for the default world: the same seed always produces the same world, so
// the first thing a stranger sees is the same hilly sandbox.
const DEFAULT_SEED = 1234;

// Flat-coloured palette — deliberately code-drawn, no textures (DECISIONS.md).
const PALETTE = {
  grass: 0x4f9d43,
  dirt: 0x9a6238,
  stone: 0x707070,
};
const SKY = 0x79b8d6;
const LIGHT = 0xfff1d6;

const MOUSE_SENSITIVITY = 0.0022;  // radians per mouse pixel
const MAX_PITCH = Math.PI / 2.4;   // ≈75° — looking straight up/down would break the feel

const startScreen = document.getElementById("start");
const world = document.getElementById("world");
const playButton = document.getElementById("play-btn");
const canvas = document.getElementById("scene");

let renderer = null;
let scene = null;
let camera = null;
let worldData = null;   // the seeded grid the physics loop and the renderer share
let player = null;      // the first-person player state
let initialized = false;

const keys = new Set();
let lastFrame = 0;

// Where the player starts: the center column of the grid — roughly the flat area,
// so the first thing seen is a walkable plateau.
function spawnPoint(worldData) {
  const halfW = worldData.width / 2;
  const halfD = worldData.depth / 2;
  const gx = Math.floor(worldData.width / 2);
  const gz = Math.floor(worldData.depth / 2);
  const col = worldData.columns.find((c) => c.x === gx && c.y === gz);
  return { x: gx + 0.5 - halfW, z: gz + 0.5 - halfD, y: col ? col.height : 0 };
}

// Dispose the partially-created renderer on the failure path so a retry
// starts clean: a renderer that was built (but not fully booted) must not
// leak its WebGL context into the next attempt. Best effort — a failure
// inside dispose must never mask the original boot error.
function disposePartial() {
  if (renderer) {
    try {
      renderer.dispose();
      if (typeof renderer.forceContextLoss === "function") renderer.forceContextLoss();
    } catch {
      // best effort — never mask the original error
    }
    renderer = null;
  }
  scene = null;
  camera = null;
}

function init() {
  if (initialized) return;
  initialized = true;

  try {
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);

    scene = new THREE.Scene();
    scene.background = new THREE.Color(SKY);
    scene.fog = new THREE.Fog(SKY, 26, 80);

    camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 200);
    camera.rotation.order = "YXZ";

    scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x4a5a3a, 0.85));
    const sun = new THREE.DirectionalLight(LIGHT, 1.15);
    sun.position.set(18, 30, 8);
    scene.add(sun);

    worldData = generateWorld(DEFAULT_SEED);
    buildWorld();

    const spawn = spawnPoint(worldData);
    player = createPlayer({ x: spawn.x, y: spawn.y, z: spawn.z, yaw: 0, pitch: 0 });

    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onWindowBlur);
    world.addEventListener("click", onWorldClick);
    document.addEventListener("mousemove", onMouseMove);

    lastFrame = performance.now();
    requestAnimationFrame(tick);
  } catch (err) {
    disposePartial();
    throw err;
  }
}

function buildWorld() {
  const data = worldData;
  const half = data.width / 2;

  // One instanced mesh per block type — one draw call each.
  const meshes = { grass: [], dirt: [], stone: [] };
  for (const column of data.columns) {
    column.blocks.forEach((type, i) => {
      const level = column.height - (i + 1);
      meshes[type].push({
        x: column.x + 0.5 - half,
        y: level + 0.5,
        z: column.y + 0.5 - half,
      });
    });
  }

  const unit = new THREE.BoxGeometry(1, 1, 1);
  const dummy = new THREE.Object3D();

  for (const type of [GRASS, DIRT, STONE]) {
    const positions = meshes[type];
    const material = new THREE.MeshLambertMaterial({ color: PALETTE[type] });
    const mesh = new THREE.InstancedMesh(unit, material, positions.length);
    positions.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    scene.add(mesh);
  }
}

function onWorldClick() {
  // Clicking the world captures the mouse (Pointer Lock API); the browser never stops
  // at the screen edge. If the request is refused (e.g. not allowed in the page) the
  // game still runs; mouse-look is simply unavailable.
  try {
    const request = canvas.requestPointerLock();
    if (request && typeof request.catch === "function") request.catch(() => {});
  } catch { /* pointer lock unavailable — the game still runs */ }
}

function onMouseMove(event) {
  if (document.pointerLockElement !== canvas) return;
  player.yaw -= event.movementX * MOUSE_SENSITIVITY;
  player.pitch -= event.movementY * MOUSE_SENSITIVITY;
  player.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, player.pitch));
}

function onKeyDown(event) {
  if (event.code === "Space") event.preventDefault();
  keys.add(event.code);
}

function onKeyUp(event) {
  keys.delete(event.code);
}

function onWindowBlur() {
  keys.clear();
}

function tick() {
  const now = performance.now();
  // Clamp the step so a stalled or suspended frame cannot teleport the player.
  const dt = Math.min(0.033, Math.max(0.0001, (now - lastFrame) / 1000));
  lastFrame = now;

  const input = {
    forward: keys.has("KeyW"),
    back: keys.has("KeyS"),
    left: keys.has("KeyA"),
    right: keys.has("KeyD"),
    jump: keys.has("Space"),
  };
  step(player, input, worldData, dt);

  camera.position.set(player.x, player.y + EYE_HEIGHT, player.z);
  camera.rotation.y = player.yaw;
  camera.rotation.x = player.pitch;
  camera.rotation.z = 0;

  renderer.render(scene, camera);

  requestAnimationFrame(tick);
}

// Short failure message on the start screen (WebGL unavailable etc.). The
// start screen stays visible, so the exit link and Play keep working.
function showUnavailable() {
  clearUnavailable();
  const msg = document.createElement("p");
  msg.className = "unavailable";
  msg.setAttribute("role", "alert");
  msg.textContent = "3D world unavailable — this browser may not support WebGL.";
  startScreen.appendChild(msg);
}

function clearUnavailable() {
  startScreen.querySelectorAll(".unavailable").forEach((el) => el.remove());
}

function onResize() {
  if (!renderer) return;
  const width = canvas.clientWidth || window.innerWidth;
  const height = canvas.clientHeight || window.innerHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}

playButton.addEventListener("click", () => {
  try {
    init();
  } catch {
    // init() threw — e.g. WebGL unavailable. Leave the start screen
    // visible (exit link + retry) with a short message, never a blank page.
    initialized = false;
    showUnavailable();
    return;
  }
  clearUnavailable();
  startScreen.classList.add("hidden");
  startScreen.setAttribute("aria-hidden", "true");
  world.classList.add("active");
  world.setAttribute("aria-hidden", "false");
});
