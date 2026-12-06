// main.js — boots MineWorld into the start screen and renders the world after Play.
//
// Three.js is loaded as a pinned UMD script (see index.html); this module
// imports the seeded generator and draws the result as instanced blocks —
// one draw call per block type. No dependencies of its own.
import { generateWorld, GRASS, DIRT, STONE } from "./worldgen.js";

// Fixed seed for the default world: the same seed always produces the same
// world, so the first thing a stranger sees is the same hilly sandbox.
const DEFAULT_SEED = 1234;

// Flat-coloured palette — deliberately code-drawn, no textures (DECISIONS.md).
const PALETTE = {
  grass: 0x4f9d43,
  dirt: 0x9a6238,
  stone: 0x707070,
};
const SKY = 0x79b8d6;
const LIGHT = 0xfff1d6;
const CAM_HEIGHT = 19;
const CAM_DISTANCE = 20;

const startScreen = document.getElementById("start");
const world = document.getElementById("world");
const playButton = document.getElementById("play-btn");
const canvas = document.getElementById("scene");

let renderer = null;
let scene = null;
let camera = null;
let initialized = false;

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

    camera = new THREE.PerspectiveCamera(55, width / height, 0.1, 200);
    camera.position.set(0, CAM_HEIGHT, CAM_DISTANCE);
    camera.lookAt(0, 0, 0);

    scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x4a5a3a, 0.85));
    const sun = new THREE.DirectionalLight(LIGHT, 1.15);
    sun.position.set(18, 30, 8);
    scene.add(sun);

    buildWorld();

    window.addEventListener("resize", onResize);
    render();
  } catch (err) {
    disposePartial();
    throw err;
  }
}

function buildWorld() {
  const data = generateWorld(DEFAULT_SEED);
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

function render() {
  if (renderer) renderer.render(scene, camera);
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
  render();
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
