// main.js — boots MineWorld into the start screen and, after Play, walks the player.
//
// Three.js is loaded as a pinned UMD script (see index.html); this module imports the
// seeded generator, the physics module and the world-operations module, and draws the
// world as instanced blocks — one draw call per block type. Break/place act on the
// aimed block (raycast through the camera centre); keys 1/2/3 switch the block type;
// the HUD shows a crosshair, the aimed-block outline and a hotbar. No dependencies
// of its own beyond those three modules.
import { generateWorld, GRASS, DIRT, STONE } from "./worldgen.js";
import { createPlayer, step, EYE_HEIGHT } from "./physics.js";
import {
  cameraRay,
  raycastBlock,
  breakBlock,
  placeBlock,
  selectBlockType,
  collectBlockPositions,
} from "./worldops.js";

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
const hotbar = document.getElementById("hotbar");
const currentBlockLabel = document.getElementById("current-block");

let renderer = null;
let scene = null;
let camera = null;
let worldData = null;   // the seeded grid the physics loop and the renderer share
let player = null;      // the first-person player state
let initialized = false;

// The block type the player would place. Keys 1/2/3 switch it; the hotbar mirrors it.
let selectedType = GRASS;

const keys = new Set();
let lastFrame = 0;

// Shared unit box — one geometry for every instanced mesh (nothing per-rebuild).
let unitBox = null;
let outline = null;                 // the aimed-block outline (LineSegments)
const instancedMeshes = [];          // live instanced meshes, disposed on rebuild
let audioCtx = null;                 // lazy AudioContext (never created before a gesture)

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
    updateHotbar();

    const spawn = spawnPoint(worldData);
    player = createPlayer({ x: spawn.x, y: spawn.y, z: spawn.z, yaw: 0, pitch: 0 });

    createOutline();

    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onWindowBlur);
    world.addEventListener("mousedown", onWorldMouseDown);
    world.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("mousemove", onMouseMove);

    lastFrame = performance.now();
    requestAnimationFrame(tick);
  } catch (err) {
    disposePartial();
    throw err;
  }
}

function unitGeometry() {
  if (!unitBox) unitBox = new THREE.BoxGeometry(1, 1, 1);
  return unitBox;
}

function createOutline() {
  // A crisp white wireframe box around the aimed cell — no fill, no textures.
  outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.02, 1.02, 1.02)),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 })
  );
  outline.visible = false;
  scene.add(outline);
}

// Rebuild the instanced meshes from the live world. Called once at boot and once
// after every break/place, so one draw call per block type always reflects the
// current blocks. Null cells (broken blocks) are skipped; neighbouring cells keep
// their world coordinates — only the aimed block changed.
function buildWorld() {
  for (const mesh of instancedMeshes) {
    scene.remove(mesh);
    if (mesh.material && typeof mesh.material.dispose === "function") mesh.material.dispose();
    if (typeof mesh.dispose === "function") mesh.dispose();
  }
  instancedMeshes.length = 0;

  const positions = collectBlockPositions(worldData);
  const unit = unitGeometry();
  const dummy = new THREE.Object3D();

  for (const type of [GRASS, DIRT, STONE]) {
    const list = positions[type] || [];
    if (list.length === 0) continue; // no blocks of this type — no draw call
    const material = new THREE.MeshLambertMaterial({ color: PALETTE[type] });
    const mesh = new THREE.InstancedMesh(unit, material, list.length);
    list.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    scene.add(mesh);
    instancedMeshes.push(mesh);
  }
}

// Clicking the world captures the mouse (Pointer Lock API); the browser never stops
// at the screen edge. If the request is refused (e.g. not allowed in the page) the
// game still runs; mouse-look is simply unavailable. Both capture and the break/place
// action live on mousedown, so the very first click captures AND acts on the aim.
function capturePointerLock() {
  try {
    const request = canvas.requestPointerLock();
    if (request && typeof request.catch === "function") request.catch(() => {});
  } catch { /* pointer lock unavailable — the game still runs */ }
}

// The aimed block right now: the ray through the camera centre, cast against the
// live world. Used by the click handlers (freshly, at click time) and by the outline.
function aimedBlock() {
  if (!worldData || !player) return null;
  const { origin, direction } = cameraRay(player);
  return raycastBlock(worldData, origin, direction);
}

// The outline — a crisp wireframe around the aimed cell, hidden when the ray misses.
function updateOutline(hit) {
  if (!outline) return;
  if (!hit) {
    outline.visible = false;
    return;
  }
  const halfW = worldData.width / 2;
  const halfD = worldData.depth / 2;
  outline.position.set(hit.gx + 0.5 - halfW, hit.level + 0.5, hit.gy + 0.5 - halfD);
  outline.visible = true;
}

function onWorldMouseDown(event) {
  capturePointerLock();
  const hit = aimedBlock();
  if (event.button === 0) {
    if (breakBlock(worldData, hit)) {
      buildWorld();
      playSound("break");
    }
  } else if (event.button === 2) {
    if (placeBlock(worldData, hit, selectedType)) {
      buildWorld();
      playSound("place");
    }
  }
}

function onContextMenu(event) {
  // The browser's context menu eats the right-click that places a block — suppress it.
  event.preventDefault();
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
  const next = selectBlockType(selectedType, event.code);
  if (next !== selectedType) {
    selectedType = next;
    updateHotbar();
  }
}

// Keep the hotbar's selected slot and name in sync with the key-driven selection.
const SLOT_KEYS = { grass: "1", dirt: "2", stone: "3" };
const LABEL_CASE = { grass: "Grass", dirt: "Dirt", stone: "Stone" };

function updateHotbar() {
  if (hotbar) {
    hotbar.querySelectorAll(".slot").forEach((slot) => {
      slot.classList.toggle("is-selected", slot.getAttribute("data-slot") === SLOT_KEYS[selectedType]);
    });
  }
  if (currentBlockLabel) currentBlockLabel.textContent = LABEL_CASE[selectedType] ?? selectedType;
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

  updateOutline(aimedBlock());

  renderer.render(scene, camera);

  requestAnimationFrame(tick);
}

// A break and a place each get a distinct short synthesized sound (no asset
// files — Web Audio synthesis, so there is nothing to license or load). The context
// is created lazily on the first action (a user gesture); any failure is swallowed —
// sound is best-effort, never a blocker.
function ensureAudio() {
  if (audioCtx) {
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  }
  const Ctor = (typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext)) || null;
  if (typeof Ctor !== "function") return null;
  try {
    audioCtx = new Ctor();
  } catch {
    return null;
  }
  return audioCtx;
}

function playSound(kind) {
  try {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    if (kind === "break") {
      osc.type = "square";
      osc.frequency.setValueAtTime(190, t);
      osc.frequency.exponentialRampToValueAtTime(55, t + 0.14);
    } else {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(400, t);
      osc.frequency.exponentialRampToValueAtTime(880, t + 0.09);
    }
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(kind === "break" ? 0.22 : 0.16, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + (kind === "break" ? 0.16 : 0.11));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.2);
  } catch { /* audio unavailable — the game still runs */ }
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
