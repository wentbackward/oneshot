// main.js — boots MineWorld into the start screen and, after Play, walks the player.
//
// Three.js is loaded as a pinned UMD script (see index.html); this module imports the
// seeded generator, the physics module, the world-operations module, the settings
// module and the sound module, and draws the world as instanced blocks — one draw
// call per block type. Break/place act on the aimed block (raycast through the camera
// centre); keys 1/2/3 switch the block type; the HUD shows a crosshair, the
// aimed-block outline and a hotbar. Settings persist across a reload (localStorage,
// with safe fallback) and the Help/Settings screens are reachable from the start
// screen and the pause menu.
import { generateWorld, freshSeed, GRASS, DIRT, STONE } from "./worldgen.js";
import { createPlayer, step, EYE_HEIGHT } from "./physics.js";
import { loadSettings, saveSettings, applyMouseDelta, applyCameraFov } from "./settings.js";
import { playSound as synthSound } from "./sound.js";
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

const MAX_PITCH = Math.PI / 2.4;   // ≈75° — looking straight up/down would break the feel

const startScreen = document.getElementById("start");
const world = document.getElementById("world");
const playButton = document.getElementById("play-btn");
const canvas = document.getElementById("scene");
const hotbar = document.getElementById("hotbar");
const currentBlockLabel = document.getElementById("current-block");
const pauseEl = document.getElementById("pause");
const resumeBtn = document.getElementById("resume-btn");
const newWorldBtn = document.getElementById("new-world-btn");

const helpBtn = document.getElementById("help-btn");
const settingsBtn = document.getElementById("settings-btn");
const pauseHelpBtn = document.getElementById("pause-help-btn");
const pauseSettingsBtn = document.getElementById("pause-settings-btn");
const helpEl = document.getElementById("help");
const helpDoneBtn = document.getElementById("help-done-btn");
const helpCreditLink = document.getElementById("help-credit-link");
const settingsEl = document.getElementById("settings");
const settingsDoneBtn = document.getElementById("settings-done-btn");
const sensInput = document.getElementById("sens-input");
const sensValue = document.getElementById("sens-value");
const invertYInput = document.getElementById("invert-y-input");
const fovInput = document.getElementById("fov-input");
const fovValue = document.getElementById("fov-value");
const soundInput = document.getElementById("sound-input");
const volumeInput = document.getElementById("volume-input");
const volumeValue = document.getElementById("volume-value");

// User settings (sensitivity, invert-Y, field of view, sound, volume) — loaded
// from the injected storage at boot and re-read on every change. localStorage is
// the only storage the product uses; when it is unavailable (private mode, disabled
// storage) the settings still work in memory and simply do not persist.
function getStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}
let settings = loadSettings(getStorage());

// Where Help / Settings screens open from — only the start screen and the
// pause menu; the world never opens them directly.
let activeScreen = null;        // "help" | "settings" | null
let screenReturnEl = null;      // the button that opened the screen
let screenUnderlying = null;    // the screen that sits underneath the dialog
let screenUnderlyingAria = null; // its aria-hidden value before the screen opened (null when absent)

let renderer = null;
let scene = null;
let camera = null;
let worldData = null;   // the seeded grid the physics loop and the renderer share
let player = null;      // the first-person player state
let initialized = false;
let gameActive = false; // the world is live; shell controls (Esc, F, blur) act on it
let paused = false;     // the pause menu is open — the world is frozen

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

    camera = new THREE.PerspectiveCamera(settings.fov, width / height, 0.1, 200);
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
  if (paused) return;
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
  const next = applyMouseDelta(player.yaw, player.pitch, event.movementX, event.movementY, settings);
  player.yaw = next.yaw;
  player.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, next.pitch));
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

// ---- pause menu / shell --------------------------------------------------
// The pause menu is the product's "stop": Esc (or a pointer-lock exit, or a
// focus loss) freezes the world, releases the mouse and opens the menu.
// Resume and New world close the menu and re-capture the mouse; Exit is a
// static link out. F toggles fullscreen from anywhere.

// ---- focus trap -----------------------------------------------------------
// The pause overlay is an aria-modal dialog: Tab must stay inside .pause-menu, so
// keyboard/screen-reader focus can never reach the hidden start screen or the body
// behind the menu. The trap suppresses the browser's default focus move and steps
// focus through the menu items by hand. Focus outside the menu (e.g. a click landed
// elsewhere) is pulled back to the first item — where the menu opens focused anyway.
function pauseFocusables() {
  return Array.from(pauseEl.querySelectorAll(".menu-btn"));
}

function onPauseKeyDown(event) {
  const isTab = event.key === "Tab" || event.code === "Tab";
  if (!isTab) return;
  const focusables = pauseFocusables();
  if (focusables.length === 0) return;
  const current = document.activeElement;
  const idx = focusables.indexOf(current);
  event.preventDefault();
  if (idx === -1) {
    focusables[0].focus();
    return;
  }
  if (event.shiftKey) {
    focusables[idx === 0 ? focusables.length - 1 : idx - 1].focus();
  } else {
    focusables[idx === focusables.length - 1 ? 0 : idx + 1].focus();
  }
}

pauseEl.addEventListener("keydown", onPauseKeyDown);

function openPauseMenu() {
  if (paused) return;
  paused = true;
  keys.clear();
  pauseEl.classList.add("active");
  pauseEl.setAttribute("aria-hidden", "false");
  // Release the mouse so the menu is navigable with the pointer and the keyboard.
  try {
    const r = document.exitPointerLock?.();
    if (r && typeof r.catch === "function") r.catch(() => {});
  } catch { /* already released — the game still runs */ }
  if (resumeBtn && typeof resumeBtn.focus === "function") resumeBtn.focus();
}

function closePauseMenu() {
  if (!paused) return;
  paused = false;
  pauseEl.classList.remove("active");
  pauseEl.setAttribute("aria-hidden", "true");
  const active = document.activeElement;
  if (active && typeof active.blur === "function") active.blur();
}

// Esc inside the world, a browser-lost pointer lock (Esc is consumed by the
// browser on a captured mouse), or a focus loss — all pause the product.
function onPointerLockChange() {
  if (gameActive && !paused && document.pointerLockElement !== canvas) openPauseMenu();
}

function onWindowBlur() {
  if (gameActive && !paused) openPauseMenu();
}

// F toggles fullscreen from anywhere (world or menu).
function toggleFullscreen() {
  const doc = document;
  if (!doc || !doc.documentElement) return;
  try {
    if (doc.fullscreenElement) {
      const r = doc.exitFullscreen?.();
      if (r && typeof r.catch === "function") r.catch(() => {});
    } else {
      const r = doc.documentElement.requestFullscreen?.();
      if (r && typeof r.catch === "function") r.catch(() => {});
    }
  } catch { /* fullscreen unavailable — the game still runs */ }
}

// ---- Help / Settings dialog focus trap ────────────────────────────────────
// Both screens are aria-modal dialogs: Tab must stay inside the dialog so
// keyboard/screen-reader focus can never reach the hidden start screen or the
// body behind it — the same pattern as the pause menu. Focus steps through the
// dialog's focusable controls by hand; focus outside the dialog (e.g. a click
// landed elsewhere) is pulled back to the first control, where the dialog
// opens focused anyway.
function dialogFocusables(el) {
  return Array.from(el.querySelectorAll("a, button, input"));
}

function onDialogKeyDown(el) {
  return (event) => {
    const isTab = event.key === "Tab" || event.code === "Tab";
    if (!isTab) return;
    const focusables = dialogFocusables(el);
    if (focusables.length === 0) return;
    const current = document.activeElement;
    const idx = focusables.indexOf(current);
    event.preventDefault();
    if (idx === -1) {
      focusables[0].focus();
      return;
    }
    if (event.shiftKey) {
      focusables[idx === 0 ? focusables.length - 1 : idx - 1].focus();
    } else {
      focusables[idx === focusables.length - 1 ? 0 : idx + 1].focus();
    }
  };
}

if (helpEl) helpEl.addEventListener("keydown", onDialogKeyDown(helpEl));
if (settingsEl) settingsEl.addEventListener("keydown", onDialogKeyDown(settingsEl));

// ---- Help / Settings screens ─────────────────────────────────────────────
// The two shell screens: Help (controls + block types + credits) and Settings
// (sensitivity / invert-Y / field of view / sound / volume). Opened from the
// start screen or the pause menu only; both are keyboard-navigable and both
// close on Escape. The world frozen under a pause-menu-opened screen keeps
// rendering; the underlying screen is inert so the dialog owns the Tab order.
function syncSettingsUI() {
  if (sensInput) sensInput.value = String(settings.sensitivity);
  if (invertYInput) invertYInput.checked = settings.invertY;
  if (fovInput) fovInput.value = String(settings.fov);
  if (soundInput) soundInput.checked = settings.sound;
  if (volumeInput) volumeInput.value = String(settings.volume);
  updateSettingsReadouts();
}

function updateSettingsReadouts() {
  if (sensValue) sensValue.textContent = `${settings.sensitivity.toFixed(2)}×`;
  if (fovValue) fovValue.textContent = `${Math.round(settings.fov)}°`;
  if (volumeValue) volumeValue.textContent = `${Math.round(settings.volume * 100)}%`;
}

// One place where the UI becomes the live settings: read the inputs, sanitize +
// persist, apply the field of view to the camera and refresh the readouts.
function applySettingsFromUI() {
  if (!sensInput || !invertYInput || !fovInput || !soundInput || !volumeInput) return;
  const raw = {
    sensitivity: Number(sensInput.value),
    invertY: invertYInput.checked === true,
    fov: Number(fovInput.value),
    sound: soundInput.checked === true,
    volume: Number(volumeInput.value),
  };
  settings = saveSettings(getStorage(), raw);
  applyCameraFov(camera, settings);
  updateSettingsReadouts();
}

function openScreen(name, opener, underlying) {
  if (activeScreen) return;
  const el = name === "help" ? helpEl : settingsEl;
  if (!el) return;
  activeScreen = name;
  screenReturnEl = opener ?? null;
  screenUnderlying = underlying ?? null;
  screenUnderlyingAria = screenUnderlying ? (screenUnderlying.getAttribute("aria-hidden") ?? null) : null;
  if (screenUnderlying) {
    screenUnderlying.inert = true;
    screenUnderlying.setAttribute("aria-hidden", "true");
  }
  if (name === "settings") syncSettingsUI();
  el.classList.add("active");
  el.setAttribute("aria-hidden", "false");
  // Focus the first focusable control in the dialog — the credits link for
  // Help, the sensitivity slider for Settings — so the keyboard user never
  // has to hunt for it. (Focusing Back / Done, the last control, is the odd choice.)
  const focusTarget = name === "settings" ? sensInput : helpCreditLink;
  if (focusTarget && typeof focusTarget.focus === "function") focusTarget.focus();
}

function closeScreen() {
  if (!activeScreen) return;
  const el = activeScreen === "help" ? helpEl : settingsEl;
  el.classList.remove("active");
  el.setAttribute("aria-hidden", "true");
  if (screenUnderlying) {
    screenUnderlying.inert = false;
    // Restore the underlying screen to its original markup: if it was opened
    // with no aria-hidden attribute (the start screen), remove the one the
    // open set rather than leaving a cosmetic aria-hidden="false" behind.
    if (screenUnderlyingAria == null) {
      if (typeof screenUnderlying.removeAttribute === "function") screenUnderlying.removeAttribute("aria-hidden");
    } else {
      screenUnderlying.setAttribute("aria-hidden", screenUnderlyingAria);
    }
  }
  const returnEl = screenReturnEl;
  activeScreen = null;
  screenReturnEl = null;
  screenUnderlying = null;
  screenUnderlyingAria = null;
  if (returnEl && typeof returnEl.focus === "function") returnEl.focus();
}

window.addEventListener("keydown", onShellKeyDown);
window.addEventListener("keyup", onKeyUp);
window.addEventListener("blur", onWindowBlur);
document.addEventListener("pointerlockchange", onPointerLockChange);

function onShellKeyDown(event) {
  if (event.code === "Escape") {
    if (activeScreen) closeScreen();
    else if (gameActive && !paused) openPauseMenu();
    return;
  }
  if (event.code === "KeyF") {
    toggleFullscreen();
    return;
  }
  if (activeScreen) return; // the screens own the keyboard — the game never sees keys
  if (!gameActive || paused) return;
  onKeyDown(event);
}

function onKeyUp(event) {
  keys.delete(event.code);
}

function tick() {
  const now = performance.now();
  // Clamp the step so a stalled or suspended frame cannot teleport the player.
  const dt = Math.min(0.033, Math.max(0.0001, (now - lastFrame) / 1000));
  lastFrame = now;

  if (paused) {
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
    return;
  }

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
    synthSound(ensureAudio(), kind, settings);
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

resumeBtn?.addEventListener("click", () => {
  closePauseMenu();
  capturePointerLock();
});

newWorldBtn?.addEventListener("click", () => {
  newWorld();
  closePauseMenu();
  capturePointerLock();
});

// New world: mint a fresh-seeded world and reset the player to its spawn.
// The fixed default seed (1234) is only for the first boot; every New world
// action yields a different world by construction (worldgen.test.mjs locks it).
function newWorld() {
  worldData = generateWorld(freshSeed());
  const spawn = spawnPoint(worldData);
  player = createPlayer({ x: spawn.x, y: spawn.y, z: spawn.z, yaw: 0, pitch: 0 });
  keys.clear();
  buildWorld();
}

// ---- Help / Settings screens ─────────────────────────────────────────────
// Opening from the start screen or the pause menu (never from the world).
helpBtn?.addEventListener("click", () => openScreen("help", helpBtn, startScreen));
settingsBtn?.addEventListener("click", () => openScreen("settings", settingsBtn, startScreen));
pauseHelpBtn?.addEventListener("click", () => openScreen("help", pauseHelpBtn, pauseEl));
pauseSettingsBtn?.addEventListener("click", () => openScreen("settings", pauseSettingsBtn, pauseEl));
helpDoneBtn?.addEventListener("click", closeScreen);
settingsDoneBtn?.addEventListener("click", closeScreen);
// The settings inputs are the one place the UI writes live settings. Input
// fires on every change (drag, toggle, typing) — once per interaction.
for (const el of [sensInput, invertYInput, fovInput, soundInput, volumeInput].filter(Boolean)) {
  el.addEventListener("input", applySettingsFromUI);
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
  gameActive = true;
  startScreen.classList.add("hidden");
  startScreen.setAttribute("aria-hidden", "true");
  world.classList.add("active");
  world.setAttribute("aria-hidden", "false");
});
