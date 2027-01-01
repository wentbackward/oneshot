// main.js — MineWorld entry point (tickets 304, 305, 306, 309 and 319): builds
// the world, starts the frame loop and exposes the window.mineworld hook
// the tests read.
//
// Ticket 306 adds the shell the hook and the tests name: the phase (start,
// playing, paused) owns what runs — the frozen world renders behind the
// start screen, physics, look and input wait for Play, and Esc, pointer-
// lock loss and window blur open the pause menu. The seed follows New
// world inside the session (a reload still rebuilds the fixed WORLD_SEED).
//
// The hook: block get/set, the seed, a ready flag, drawCalls() (the true
// per-frame total of renderer.info.render.calls, scene + shadow + post
// passes together — the scene itself draws single digits; the mandated
// composer chain brings the per-frame total under the 50-call budget,
// review observation 10), frames() (a monotonic count of rendered frames),
// stats() (instance counts per block type), setView() (place the view for
// captures and inspection — ticket 305 moves the player body, writes the
// camera pose synchronously and, with { static: true }, holds the body
// until physics is re-enabled), setAll() (many block writes, one rebuild),
// respawn() (ticket 305: return the player to the spawn column),
// setPresentation() (ticket 305: skip the composer render for
// simulation-only runs), the phase and the first-person state of ticket
// 305: yaw, pitch, grounded, locked and the player position (x, y, z),
// plus stage (the renderer/scene/camera handles for tuning and debugging).
// Ticket 319 adds the controls hook — the product's declared control list
// the start screen renders from and Help (ticket 307) documents — and the
// full-screen and touch-pause furniture of STANDARDS.md §4.3 and §4.1.2.
//
// Ticket 307 adds the Help screen: one panel over the frozen world, opened
// from the start screen's Help button and the pause menu's Help item, its
// lists rendered from the declarations above, and the hook's fullscreen
// flag — the F toggle's state, reconciled by the fullscreenchange event.
//
// Ticket 309 adds the break/place surface: aim() (the first solid cell the
// camera-centre ray meets within REACH, its entered face and the aim token
// colour, or null when nothing is aimed at), counts() (per-type counts of
// the grid cells that earn a draw), renderedCounts() (the same totals read
// back from the rendered meshes — the tie that reddens a stale mesh),
// pose({ x, y, z, yaw, pitch }) (place the player body and camera; physics
// keeps running), and newWorld(seed) (regenerate the terrain from the seed,
// clear every edit, respawn; a missing seed means a fresh random seed).
// Left click breaks the aimed block, right click places the selected type
// on the entered face; both act only during active play and write the grid
// synchronously inside the click handler.
//
// Ticket 308 adds the Settings screen: the start screen's Settings button
// and the pause menu's Settings item open the panel, Esc or Close returns
// to the screen it came from with the focus back on the opener. The five
// controls — mouse sensitivity, invert-Y, field of view, sound and volume
// — apply live and persist through src/settings.js under the one key; a
// corrupt or missing payload loads the config.js defaults without a
// console error. The look trio writes the live object the look code and
// the camera read every frame, and the arrow keys obey the sensitivity
// like the mouse look does. The hook exposes the applied values:
// sensitivity(), invertY(), fov(), sound() and volume().
//
// Ticket 310 adds the world HUD: the DOM crosshair and the three-slot
// hotbar over the canvas (the ticket 319 CSS state coupling hides them
// with every menu, like the corner furniture), the number keys 1-3 as the
// selection's writers into block-state, the slot icons sliced from the
// atlas's own tiles, and the hook's selected flag. The same input pass
// carries the two full screen guards (the review-319 and review-307
// folds): a held F fires the toggle once, and presses inside one
// transition window are swallowed.
//
// Ticket 311 adds the two feedback cues: the dull break thud and the dry
// place click, synthesised in WebAudio by src/audio.js (no audio file is
// loaded). The levels are the four --sound-* tokens read from tokens.css at
// boot; the context is created on the first user gesture; playback obeys the
// stored sound pair live; and the mixer drops any cue that would push the
// summed gain past the master ceiling, so rapid repeated actions never
// distort. The hook exposes the sound engine as audio(): the break and
// place counters, the summed cue gain and the context state.
//
// The draw-call count deviates from skill §14 on purpose: the product
// ships the §11 composer chain, so the loop keeps renderer.info.autoReset
// off and resets info by hand at the start of each frame (recorded in
// docs/DECISIONS.md).

import * as THREE from "three";
import { loadTokens } from "./tokens.js";
import { createWorld, GRID, ROWS, AIR, BLOCK_NAMES } from "./world.js";
import {
  WORLD_SEED,
  SPAWN_X,
  SPAWN_Z,
  SPAWN_YAW_DEGREES,
  EYE_HEIGHT,
  MAX_FRAME_DT,
  ARROW_TURN_SPEED,
  LOOK_SENSITIVITY,
  LOOK_SETTINGS,
  PLAYER_HALF_WIDTH,
  HINT_HOLD_MS,
  HINT_HIDE_MARGIN_MS,
  PAUSE_LOCK_LOSS_GRACE_MS,
  REACH,
  SENSITIVITY_MIN,
  SENSITIVITY_MAX,
  SENSITIVITY_STEP,
  FIELD_OF_VIEW_MIN,
  FIELD_OF_VIEW_MAX,
  FIELD_OF_VIEW_STEP,
  VOLUME_MIN,
  VOLUME_MAX,
  VOLUME_STEP,
  setLookSpeed,
  setInvertY,
  setFieldOfView,
} from "./config.js";
import { createPlayer, applyLook } from "./player.js";
import { CONTROLS } from "./controls.js";
import { createSoundEngine } from "./audio.js";
import { loadSettings, saveSettings, applySettings } from "./settings.js";
import { safeLocalStorage } from "./storage-safe.js";
import { buildAtlas, tilePixelRect } from "./atlas.js";
import { buildBlockMeshes, createBlockMaterials } from "./mesher.js";
import { createStage } from "./scene.js";
import { raycastCells } from "./aim.js";
import {
  edgeFrameGeometry,
  OUTLINE_CORE_WIDTH,
  OUTLINE_BACKING_WIDTH,
  OUTLINE_CORE_OVERHANG,
  OUTLINE_BACKING_OVERHANG,
  OUTLINE_CORE_LIFT,
  OUTLINE_BACKING_LIFT,
} from "./outline.js";
import { selectedBlock, selectBlock } from "./block-state.js";

// Vertices per block in the merged meshes: the mesher stacks one
// BoxGeometry per drawn cell, and a box carries 24 vertices (6 faces x 4).
// renderedCounts() divides the position count by it; the tie proof
// (break-place.test.mjs) reddens loudly if the mesher ever changes the
// layout, so the constant only names the divisor (review 309 nit 5).
const VERTICES_PER_BLOCK = 24;

async function main() {
  const tokens = await loadTokens();
  // The seed the world is built with: the fixed constant until New world
  // (ticket 306) reseeds it inside the session. A reload always rebuilds
  // WORLD_SEED, which the determinism test requires.
  let currentSeed = WORLD_SEED;
  let world = createWorld(currentSeed);

  // The spawn stands on the spawn column top, facing the named direction
  // (config.js). The box is contained inside the grid whatever the path.
  const isSolid = (x, y, z) => world.cell(x, y, z) !== AIR;
  function columnTopFeet(x, z) {
    for (let y = ROWS - 1; y >= 0; y--) if (isSolid(x, y, z)) return y + 1;
    return 0;
  }
  const player = createPlayer({
    isSolid,
    spawn: {
      x: SPAWN_X + 0.5,
      y: columnTopFeet(SPAWN_X, SPAWN_Z),
      z: SPAWN_Z + 0.5,
      yaw: (SPAWN_YAW_DEGREES * Math.PI) / 180,
    },
    bounds: {
      minX: PLAYER_HALF_WIDTH,
      maxX: GRID - PLAYER_HALF_WIDTH,
      minZ: PLAYER_HALF_WIDTH,
      maxZ: GRID - PLAYER_HALF_WIDTH,
    },
  });

  const canvas = document.getElementById("scene");
  const stage = createStage(canvas, tokens);

  // One canvas atlas, one texture, three materials (one per block type).
  const atlas = buildAtlas(tokens, WORLD_SEED);
  const texture = new THREE.CanvasTexture(atlas.canvas);
  texture.colorSpace = THREE.SRGBColorSpace; // colour maps are sRGB (§15)
  texture.magFilter = THREE.NearestFilter; // crisp pixel edges
  // No mipmaps (ticket 312): every block face carries its own tile rect, so
  // the screen-space UV derivative spikes at every block border and the mip
  // chain blended the atlas root into a seam line there — the hairline
  // streaks, the black lip ticks and the lawn grid. Point sampling keeps
  // block-scale speckle at distance; the fog softens the far rim.
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  const materialByType = createBlockMaterials(texture);

  let blocks = buildBlockMeshes(stage.scene, world, atlas, materialByType);
  function rebuild() {
    blocks.dispose();
    blocks = buildBlockMeshes(stage.scene, world, atlas, materialByType);
  }

  // The aim outline (ticket 309; look rounds 1, 3 and 4): round 1 replaced
  // the 1 px pale hairline with twelve edge tubes; round 3 sent the tubes
  // back — stretched and group-scaled, their dark backing spiked outside
  // the block silhouette at the corners. Round 4 sent the fat casing back:
  // a near-black second stroke nested inside the pale line. The outline now
  // lays flat frame ribbons on the six cell faces: a token-colour core
  // stripe (the one crisp line) with a hairline dark halo hugging its
  // face-side margin, tucked inside the core's silhouette overhang so the
  // pale tip stays outermost, a hair's lift above the face so it never
  // z-fights, and a few thousandths of a cell of overhang past the edge
  // line so the two faces' stripes meet without a seam. The spill stays
  // inside the hull tolerance, so the line hugs the block edges from every
  // view. One group: one extra draw pair only while something is aimed at.
  // Frame ribbons of the given width and lift, merged into one geometry by
  // outline.js; the plain arrays become a buffer geometry for the renderer.
  function buildEdgeRibbons(width, overhang, lift) {
    const { positions, indices } = edgeFrameGeometry(width, overhang, lift);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    return geometry;
  }
  const aimOutline = new THREE.Group();
  const aimBacking = new THREE.Mesh(
    buildEdgeRibbons(OUTLINE_BACKING_WIDTH, OUTLINE_BACKING_OVERHANG, OUTLINE_BACKING_LIFT),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(tokens["--color-aim-backing"]) }),
  );
  const aimCore = new THREE.Mesh(
    buildEdgeRibbons(OUTLINE_CORE_WIDTH, OUTLINE_CORE_OVERHANG, OUTLINE_CORE_LIFT),
    // Round 4: at radiance 1.0 the hue-preserving rolloff folded the aim
    // token to lum ~188 and the outline read as part of the shaded face.
    // Above the knee it stays the pale aim line the ticket names.
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(tokens["--color-aim"]).multiplyScalar(2.5),
    }),
  );
  aimBacking.renderOrder = 1;
  aimCore.renderOrder = 2;
  aimOutline.add(aimBacking, aimCore);
  aimOutline.visible = false;
  stage.scene.add(aimOutline);

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const timer = new THREE.Timer();
  let frames = 0;
  let lastCalls = 0;
  // A static pose (setView { static: true }): the body holds its position
  // and the physics pauses until respawn() or a plain setView() clears it
  // (ticket 305 review round 1, must-fix 1; recorded in DECISIONS.md).
  let staticPose = false;

  // --- first-person input (ticket 305) ------------------------------------
  // Held keys drive the body; the arrow keys are the look fallback the
  // ticket names for when the pointer lock is inactive. Text fields keep
  // their own keys, so the settings work of ticket 308 stays keyboard-usable.
  const keys = new Set();
  const GAME_KEYS = new Set([
    "KeyW", "KeyA", "KeyS", "KeyD", "Space",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  ]);
  const input = { forward: false, back: false, left: false, right: false, jump: false };

  addEventListener("keydown", (event) => {
    if (!GAME_KEYS.has(event.code)) return;
    // The frozen world owns no keys: physics, look and movement wait for
    // Play (ticket 306), and the menu buttons keep their own keys.
    if (phase !== "playing") return;
    if (event.target instanceof Element && event.target.closest("input, textarea, select")) return;
    event.preventDefault(); // no page scroll, no re-triggered buttons
    keys.add(event.code);
  });
  addEventListener("keyup", (event) => keys.delete(event.code));

  // Pointer lock (STANDARDS.md §4.3): entering the world captures the
  // mouse — the Play and Resume buttons and a canvas click all request it;
  // the lock flag follows the browser. A refusal is silent: the arrow keys
  // still look around. Losing the lock during play pauses the game and
  // opens the pause menu (ticket 306).
  let locked = false;
  // The moment a lock-loss pause opened (performance.now()). -Infinity
  // means "no lock-loss pause is recent": a 0 stamp read as "paused at
  // time zero", and a lock-less pause (blur, or Escape in the unlocked
  // mode) opening within PAUSE_LOCK_LOSS_GRACE_MS of a fresh page load
  // swallowed the next Escape resume (ticket 319, carried nit from the
  // 306 review round 5; DECISIONS.md). The Escape that released the lock
  // can still reach the page as a keydown right after pointerlockchange
  // (design run 3, finding 1, measured 4 of 4 in the capture
  // environment); the keydown handler reads this stamp to swallow that
  // late resume inside PAUSE_LOCK_LOSS_GRACE_MS.
  let pauseStartedAtLockLossMs = -Infinity;
  function requestLock() {
    try {
      const request = canvas.requestPointerLock();
      if (request && typeof request.catch === "function") request.catch(() => {});
    } catch {
      // The browser refused the lock: the arrow keys still look around.
    }
  }
  canvas.addEventListener("click", () => {
    if (phase === "playing") requestLock();
  });
  document.addEventListener("pointerlockchange", () => {
    locked = document.pointerLockElement === canvas;
    // Lock loss during play is the pause trigger (ticket 306). On Esc the
    // browser releases the lock itself and the same key's keydown can
    // still arrive at the page afterwards (design run 3, finding 1): the
    // stamp times the loss so the keydown handler swallows that late
    // resume. Both paths land on the same menu; the phase guard makes
    // openPause idempotent.
    if (!locked && phase === "playing") {
      pauseStartedAtLockLossMs = performance.now();
      openPause();
    }
  });
  // Mouse-look only while locked; without the lock the arrow keys are the
  // fallback. Yaw accumulates without limit; pitch clamps in applyLook.
  document.addEventListener("mousemove", (event) => {
    if (!locked) return;
    const scale = LOOK_SENSITIVITY * LOOK_SETTINGS.lookSpeed;
    const invert = LOOK_SETTINGS.invertY ? -1 : 1;
    applyLook(player.state, -event.movementX * scale, -event.movementY * scale * invert);
  });

  // The camera rides the player's eye with the FPS rotation order.
  stage.camera.rotation.order = "YXZ";
  stage.camera.rotation.z = 0;

  // The camera pose written from the body. The frame loop writes it every
  // frame; setView and respawn write it synchronously too, so a reader in
  // the same task sees the requested view instead of the previous one
  // (rAF cannot interrupt a synchronous task — ticket 305 review round 1,
  // must-fix 1).
  function syncCameraFromBody() {
    const body = player.state;
    stage.camera.position.set(body.x, body.y + EYE_HEIGHT, body.z);
    stage.camera.rotation.x = body.pitch;
    stage.camera.rotation.y = body.yaw;
  }

  // Return the player to the spawn column top of the current world: the
  // hook's respawn() (ticket 305) and New world (ticket 306) share it.
  // Teleport, resume physics and write the camera pose synchronously.
  function respawnAtSpawn() {
    staticPose = false;
    player.teleport(
      SPAWN_X + 0.5,
      columnTopFeet(SPAWN_X, SPAWN_Z),
      SPAWN_Z + 0.5,
      (SPAWN_YAW_DEGREES * Math.PI) / 180,
      0,
    );
    syncCameraFromBody();
  }

  // --- break and place (ticket 309) --------------------------------------
  //
  // The aim ray: a ray from the camera centre — the literal centre of the
  // view — walks the block grid up to REACH and stops at the first solid
  // cell (aim.js). Only active play aims: the frozen phases and the open
  // menus read as null. The result carries the cell, the face the ray
  // entered and the aim token colour the outline wears. The frame loop,
  // the click handlers and the hook's aim() all read this one raycast; the
  // hook recomputes it on demand, so a same-task reader never sees a stale
  // aim. The returned object is one small allocation per call — the frame
  // loop makes one per frame, never per block.
  const aimDirection = new THREE.Vector3();
  function computeAim() {
    if (phase !== "playing") return null;
    stage.camera.updateMatrixWorld();
    stage.camera.getWorldDirection(aimDirection);
    const p = stage.camera.position;
    const hit = raycastCells(
      world, p.x, p.y, p.z, aimDirection.x, aimDirection.y, aimDirection.z, REACH,
    );
    if (!hit) return null;
    return {
      visible: true,
      x: hit.x,
      y: hit.y,
      z: hit.z,
      nx: hit.nx,
      ny: hit.ny,
      nz: hit.nz,
      color: tokens["--color-aim"],
    };
  }

  // The handlers recompute the ray at click time: gravity has settled
  // before the press, so the ray never acts on a stale cell. The grid
  // write and the mesh rebuild happen synchronously inside the handler,
  // before the next animation frame — the ticket's same-turn proof reads
  // them there.
  function breakAimedBlock() {
    const aim = computeAim();
    if (!aim) return;
    if (world.set(aim.x, aim.y, aim.z, BLOCK_NAMES[AIR])) {
      rebuild();
      sound.playBreak(); // the thud rides the write that landed (ticket 311)
    }
  }

  function placeOnAimedFace() {
    const aim = computeAim();
    if (!aim) return;
    // The face-anchored cell: the aimed cell stepped one along the face
    // normal the ray entered through. A start-cell hit carries the zero
    // normal and reads back as the aimed cell itself — never air, so the
    // emptiness check declines it.
    const px = aim.x + aim.nx;
    const py = aim.y + aim.ny;
    const pz = aim.z + aim.nz;
    // A placement never overwrites a block, and never lands inside the
    // player box (the ticket's refusal).
    if (world.cell(px, py, pz) !== AIR) return;
    if (player.overlapsCell(px, py, pz)) return;
    if (world.set(px, py, pz, selectedBlock())) {
      rebuild();
      sound.playPlace(); // the click rides the write that landed (ticket 311)
    }
  }

  // The gate is the phase, not the pointer lock: the frozen start screen
  // and the open pause menu swallow the click, and the unlocked
  // arrow-key mode plays exactly the same (docs/DECISIONS.md records the
  // limit for a browser that refuses the lock).
  canvas.addEventListener("mousedown", (event) => {
    if (phase !== "playing") return;
    if (event.button === 0) breakAimedBlock();
    else if (event.button === 2) placeOnAimedFace();
  });
  // Right click never opens the browser context menu — always, in every
  // phase (ticket 309).
  canvas.addEventListener("contextmenu", (event) => {
    event.preventDefault();
  });

  // --- the world HUD: crosshair and hotbar (ticket 310) ---------------------
  //
  // The crosshair is pure CSS (mineworld.css). The hotbar slots are static
  // markup (index.html); this section does the two jobs only script can:
  // paint each slot's icon by slicing the atlas's own tile art into the
  // slot canvas — the icons equal the blocks they place, one art source —
  // and keep the selected slot's highlight tied to block-state. The number
  // keys 1-3 are the selection's writers (block-state.js names them);
  // selectBlock refuses anything else, so the highlight can never point at
  // an unplaceable type. The HUD's visibility rides the ticket 319 CSS
  // state coupling: no script tracks the phase for it.
  const hotbar = document.getElementById("hotbar");
  // The tile each slot slices: grass shows its side tile — the cap over
  // the earth is the face the world shows most — dirt and stone their own.
  const HOTBAR_TILE = { grass: "grassSide", dirt: "dirt", stone: "stone" };
  for (const slot of hotbar.querySelectorAll(".slot")) {
    const icon = slot.querySelector("canvas");
    const source = tilePixelRect(HOTBAR_TILE[slot.dataset.block]);
    const ctx = icon.getContext("2d");
    ctx.imageSmoothingEnabled = false; // crisp pixel edges, as the atlas
    ctx.drawImage(atlas.canvas, source.x, source.y, source.size, source.size, 0, 0, icon.width, icon.height);
  }
  function refreshHotbar() {
    const selected = selectedBlock();
    for (const slot of hotbar.querySelectorAll(".slot")) {
      slot.classList.toggle("is-selected", slot.dataset.block === selected);
    }
  }
  refreshHotbar(); // the named default marks its slot at load

  // The number keys and the types they select, in hotbar order (ticket
  // 310). The key is a discrete action, not a held key: the repeat guard
  // fires it once per press, like the full screen toggle's guard.
  const DIGIT_BLOCKS = new Map([["Digit1", "grass"], ["Digit2", "dirt"], ["Digit3", "stone"]]);
  addEventListener("keydown", (event) => {
    const type = DIGIT_BLOCKS.get(event.code);
    if (!type) return; // an unmapped digit keeps the browser's default
    // A modified combo belongs to the browser or the OS — Ctrl/Cmd+digit
    // switches tabs, Alt+digit opens menus, Shift+digit types the layout's
    // symbol — so the page does not handle it: no selection, no
    // preventDefault (ticket 338, the review-307/308 lineage).
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.repeat) return;
    // The frozen world owns no keys (ticket 306): the selection waits for
    // Play, and the menu buttons keep their own keys.
    if (phase !== "playing") return;
    if (event.target instanceof Element && event.target.closest("input, textarea, select")) return;
    // The page owns this press (ticket 338): preventDefault keeps a
    // browser or OS shortcut from stealing the digit before the selection
    // reads it. Unhandled deliveries above keep their default untouched.
    event.preventDefault();
    if (selectBlock(type)) refreshHotbar();
  });

  // --- the shell: start screen, pause menu, hint (ticket 306) ---------------
  //
  // The phase owns what runs: "start" freezes the world behind the start
  // screen (the render loop keeps drawing — the ticket allows it),
  // "playing" runs physics, look and input, "paused" freezes them again
  // with the menu open and the normal cursor back. STANDARDS.md §4.1:
  // nothing runs before Start; Esc, pointer-lock loss and window blur
  // pause; the menu carries Resume, New world, Help, Settings and Exit
  // (dead items are forbidden).
  const startScreen = document.getElementById("start");
  const pauseScreen = document.getElementById("pause");
  const playButton = document.getElementById("play");
  const resumeButton = document.getElementById("resume");
  const newWorldButton = document.getElementById("new-world");
  // The two Help openings (ticket 307): the start screen's button and the
  // pause menu's item. The panel itself and its behaviour ride the help
  // section below.
  const startHelpButton = document.getElementById("start-help");
  const pauseHelpButton = document.getElementById("pause-help");
  // The two Settings openings (ticket 308): the start screen's button and
  // the pause menu's item. The panel and its behaviour ride the settings
  // section below.
  const startSettingsButton = document.getElementById("start-settings");
  const pauseSettingsButton = document.getElementById("pause-settings");
  const hint = document.getElementById("hint");
  let phase = "start";

  // The start screen's control summary renders from the registry
  // (src/controls.js, ticket 319): the product declares its controls
  // once, and the hook hands the same list to Help (ticket 307). The
  // touch-only rows stay out of the desktop summary.
  const controlsList = document.getElementById("controls-list");
  for (const control of CONTROLS) {
    if (control.touch) continue;
    const row = document.createElement("li");
    row.dataset.control = control.id;
    row.textContent = control.label;
    controlsList.appendChild(row);
  }

  function startGame() {
    if (phase !== "start") return;
    phase = "playing";
    keys.clear();
    startScreen.hidden = true;
    showHint();
    requestLock(); // best effort: a refusal leaves the arrow-key mode
  }

  function openPause() {
    if (phase !== "playing") return;
    phase = "paused";
    keys.clear();
    // The menu shows the normal cursor: give the lock back if it is held.
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    pauseScreen.hidden = false;
    resumeButton.focus(); // the menu opens with the focus on Resume
  }

  function resumeGame() {
    if (phase !== "paused") return;
    // The grace window belongs to the press that opened the menu: any
    // resume clears it back to "no recent lock loss", so a later manual
    // Escape closes plainly.
    pauseStartedAtLockLossMs = -Infinity;
    phase = "playing";
    keys.clear();
    pauseScreen.hidden = true;
    requestLock(); // best effort: on refusal the arrow-key mode takes over
  }

  // The hint: shown for HINT_HOLD_MS, then faded over the --duration-slow
  // token. The fade length is read from the computed style at run time, so
  // the code never copies the token value; reduced motion computes 0 and
  // the hint hides right after the hold (the ticket's second run proves it).
  function showHint() {
    hint.hidden = false;
    setTimeout(() => {
      hint.classList.add("hint-fading");
      const seconds = parseFloat(getComputedStyle(hint).transitionDuration) || 0;
      setTimeout(() => {
        hint.hidden = true;
        hint.classList.remove("hint-fading");
      }, seconds * 1000 + HINT_HIDE_MARGIN_MS);
    }, HINT_HOLD_MS);
  }

  // New world (tickets 306 and 309): terrain regeneration with ONE owner.
  // A missing seed means a fresh random seed (different from the current
  // one); the given seed builds that world. Every edit dies with the old
  // grid — createWorld rebuilds from the terrain — and the player
  // respawns. The pause-menu handler calls THIS function directly with no
  // argument and resumes play — not through hook.newWorld(): the menu is the
  // product surface, the hook the test surface, and regenerateWorld is the
  // one owner either way (review-309 r3 nit, wording only). The hook's
  // newWorld(seed) calls the same function and leaves the phase alone.
  // A reload still rebuilds the fixed WORLD_SEED world, so the
  // determinism criterion survives.
  function regenerateWorld(seed) {
    let next = seed;
    if (next === undefined || next === null) {
      do {
        next = Math.floor(Math.random() * 0x7fffffff);
      } while (next === currentSeed);
    }
    currentSeed = next;
    world = createWorld(next);
    rebuild();
    respawnAtSpawn();
  }

  playButton.addEventListener("click", startGame);
  resumeButton.addEventListener("click", resumeGame);
  newWorldButton.addEventListener("click", () => {
    regenerateWorld(); // no argument: a fresh random seed
    resumeGame();
  });

  // Esc pauses and resumes (STANDARDS.md §4.1 item 2). On Esc the browser
  // releases the pointer lock and opens the menu through the handler
  // above; the same key's keydown can then still arrive at the page —
  // the delivery order differs between browsers (design run 3, finding 1,
  // measured: the capture environment delivered pointerlockchange first,
  // this harness keydown first). A pause that began from a lock loss
  // inside the grace window swallows the late keydown: the press already
  // spent itself opening the menu. Elsewhere — the unlocked arrow-key
  // mode and a plain second press — this handler owns the key: Escape
  // opens while playing and resumes while paused.
  addEventListener("keydown", (event) => {
    if (event.code !== "Escape") return;
    // Settings closes first (ticket 308): Esc on the open Settings screen
    // returns to the screen it came from, before the pause/resume rules
    // below — the settings section owns openSettings/closeSettings.
    if (settingsOrigin) {
      closeSettings();
      return;
    }
    // Help closes first (ticket 307): Esc on the open Help screen returns
    // to the screen it came from, before the pause/resume rules below —
    // the help section owns openHelp/closeHelp further down.
    if (helpOrigin) {
      closeHelp();
      return;
    }
    if (phase === "playing") openPause();
    else if (phase === "paused") {
      if (performance.now() - pauseStartedAtLockLossMs < PAUSE_LOCK_LOSS_GRACE_MS) return;
      resumeGame();
    }
  });

  // A blurred window pauses the game (STANDARDS.md §4.3): no stuck keys,
  // the menu opens, the cursor is the normal one.
  addEventListener("blur", () => {
    keys.clear();
    if (phase === "playing") openPause();
  });

  // Full screen (STANDARDS.md §4.3): the F key and the corner HUD button
  // are the two routes the standard names. Ticket 307 widened the keyboard
  // route: F toggles in every phase, the start screen included — the Help
  // screen's criterion presses it there, and full screen is shell furniture,
  // not a game key. The movement keys above still wait for Play, and text
  // fields keep their keys. A refusal is silent, like the pointer lock: the
  // windowed view keeps working, and the caught promise keeps the console
  // clean. The browser fires fullscreenchange on the transition; scene.js
  // resizes the stage on it (ticket 305's handler covers both events).
  //
  // The hook's fullscreen flag (ticket 307) rides the toggle's intent: the
  // toggle flips it, and the fullscreenchange event reconciles it with the
  // browser's truth. A granting browser (measured in this headless Chrome)
  // keeps flag and DOM in step; a refusal leaves the flag on the toggle's
  // word, so the F key still visibly toggles it (DECISIONS.md).
  //
  // Two guards ride this handler (the ticket 310 input carries). A held F
  // delivers auto-repeat keydowns; the repeat guard fires the toggle once
  // per press, not once per repeat (review-319). And two presses inside one
  // transition window both read the stale fullscreenElement, so the end
  // state would follow the press parity instead of the last intent
  // (review-307): the transition guard swallows presses while a request is
  // in flight and clears when the browser reconciles (fullscreenchange) or
  // the request promise settles, whichever comes last.
  let fullscreenActive = false;
  let fullscreenTransition = false;
  function endFullscreenTransition() {
    fullscreenTransition = false;
  }
  function toggleFullScreen() {
    if (fullscreenTransition) return;
    fullscreenTransition = true;
    fullscreenActive = !fullscreenActive;
    try {
      const request = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen();
      if (request && typeof request.catch === "function") {
        request.then(endFullscreenTransition, endFullscreenTransition);
      } else {
        endFullscreenTransition();
      }
    } catch {
      endFullscreenTransition();
    }
  }
  addEventListener("keydown", (event) => {
    if (event.code !== "KeyF") return;
    if (event.repeat) return; // a held F fires the toggle once, not per repeat
    if (event.target instanceof Element && event.target.closest("input, textarea, select")) return;
    toggleFullScreen();
  });
  const fullScreenButton = document.getElementById("fullscreen");
  fullScreenButton.addEventListener("click", toggleFullScreen);
  // The pressed state rides aria-pressed; the label stays put. The event is
  // the browser's truth, so it reconciles the flag with it — and closes the
  // transition window the guard holds open.
  document.addEventListener("fullscreenchange", () => {
    fullscreenActive = Boolean(document.fullscreenElement);
    fullScreenButton.setAttribute("aria-pressed", String(fullscreenActive));
    endFullscreenTransition();
  });

  // The touch pause button (STANDARDS.md §4.1.2): the visible counterpart
  // of Escape on screens without a key. It opens the same menu through the
  // same openPause, so the menu behaves exactly as the keyboard route; the
  // CSS gate shows it only on coarse pointers (mineworld.css).
  document.getElementById("touch-pause").addEventListener("click", openPause);

  // The menus work with the keyboard alone (STANDARDS.md §4.3): Tab walks
  // the items in order and wraps at the ends, so focus never escapes an
  // open menu. Enter and Space activate the focused item natively.
  function trapTab(overlay, items) {
    overlay.addEventListener("keydown", (event) => {
      if (event.key !== "Tab") return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }
  trapTab(startScreen, [playButton, startHelpButton, startSettingsButton, document.getElementById("start-exit")]);
  trapTab(pauseScreen, [resumeButton, newWorldButton, pauseHelpButton, pauseSettingsButton, document.getElementById("exit-menu")]);

  // --- the help screen (ticket 307) ------------------------------------------
  //
  // One Help panel over the frozen world: it opens from the start screen's
  // Help button and from the pause menu's Help item, and Esc or Close
  // returns to the screen it came from with the focus back on the control
  // that opened it. The origin overlay hides while Help stands, so one
  // dialog is up at a time. The control lists render from the registry
  // (src/controls.js — the same declaration the start screen summary and
  // the hook read), the touch rows behind their own coarse-pointer gate;
  // the block lines are static panel copy. The Close button and the static
  // exit link are the only focusable items; the list lines stay plain text.
  const helpScreen = document.getElementById("help");
  const helpCloseButton = document.getElementById("help-close");
  // The overlay Help replaced ("start" | "pause") and the control that
  // opened it; closeHelp restores both. Null while Help is closed, so the
  // Escape handler above can read it as "is Help open".
  let helpOrigin = null;
  let helpOpener = null;

  // The panel's control lists, filled once from the declaration: every
  // registry row lands in Help, touch rows in their gated section.
  {
    const helpControls = document.getElementById("help-controls");
    const helpTouch = document.getElementById("help-touch");
    for (const control of CONTROLS) {
      const row = document.createElement("li");
      row.dataset.control = control.id;
      row.textContent = control.label;
      (control.touch ? helpTouch : helpControls).appendChild(row);
    }
  }

  function openHelp(origin, opener) {
    if (helpOrigin) return; // already open: the first opener keeps it
    helpOrigin = origin;
    helpOpener = opener;
    (origin === "start" ? startScreen : pauseScreen).hidden = true;
    helpScreen.hidden = false;
    helpCloseButton.focus(); // the panel opens with the focus on Close
  }

  function closeHelp() {
    if (!helpOrigin) return;
    const origin = helpOrigin;
    const opener = helpOpener;
    helpOrigin = null;
    helpOpener = null;
    helpScreen.hidden = true;
    if (origin === "start") startScreen.hidden = false;
    else pauseScreen.hidden = false;
    if (opener) opener.focus(); // the focus returns to the control that opened Help
  }

  startHelpButton.addEventListener("click", () => openHelp("start", startHelpButton));
  pauseHelpButton.addEventListener("click", () => openHelp("pause", pauseHelpButton));
  helpCloseButton.addEventListener("click", closeHelp);
  trapTab(helpScreen, [helpCloseButton, document.getElementById("help-exit")]);

  // --- the settings screen (ticket 308) ------------------------------------------
  //
  // One Settings panel over the frozen world: it opens from the start
  // screen's Settings button and from the pause menu's Settings item, and
  // Esc or Close returns to the screen it came from with the focus back on
  // the control that opened it — the Help pattern, one dialog at a time.
  // The five controls apply live and persist through the store
  // (src/settings.js): the look trio writes the live object the look code
  // and the camera read every frame (config.js), and the sound pair rides
  // the stored preferences for the audio work. The slider ranges, steps
  // and starting values come from config.js — the markup carries no
  // numbers of its own — and every control shows its current value in its
  // read-out.
  const settingsScreen = document.getElementById("settings");
  const settingsCloseButton = document.getElementById("settings-close");
  // The overlay Settings replaced ("start" | "pause") and the control that
  // opened it; closeSettings restores both. Null while Settings is closed,
  // so the Escape handler above can read it as "is Settings open".
  let settingsOrigin = null;
  let settingsOpener = null;

  // The stored preferences: loaded through the store's schema check, so a
  // corrupt or missing payload reads as the defaults without a console
  // error. The storage handle rides the safe door (ticket 338): where the
  // localStorage accessor itself throws — a storage-blocked context — the
  // handle is null and the store reads the defaults, so the boot path
  // survives; where storage works the handle IS the page's localStorage.
  // applySettings pushes the look trio into the live object before the
  // first frame reads it.
  const storage = safeLocalStorage();
  const prefs = loadSettings(storage);
  applySettings(prefs);
  // One place the store and the live preferences meet: every handler
  // persists through this, so the storage handle lives once.
  const persistPreferences = () => saveSettings(prefs, storage);

  // The controls and their read-outs.
  const sensitivityInput = document.getElementById("setting-sensitivity");
  const sensitivityValue = document.getElementById("sensitivity-value");
  const invertYInput = document.getElementById("setting-invert-y");
  const invertYValue = document.getElementById("invert-y-value");
  const fovInput = document.getElementById("setting-field-of-view");
  const fovValue = document.getElementById("field-of-view-value");
  const soundInput = document.getElementById("setting-sound");
  const soundValue = document.getElementById("sound-value");
  const volumeInput = document.getElementById("setting-volume");
  const volumeValue = document.getElementById("volume-value");

  // The read-out formatters: the one place the display strings live.
  const formatSensitivity = (v) => `${v.toFixed(1)}\u00d7`;
  const formatDegrees = (v) => `${Math.round(v)}\u00b0`;
  const formatPercent = (v) => `${Math.round(v * 100)}%`;
  const formatOnOff = (on) => (on ? "On" : "Off");

  // Paint the controls and read-outs from the stored preferences, once at
  // boot: the event handlers below write the DOM as the user moves each
  // control.
  function configureInput(input, min, max, step, value) {
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
  }
  configureInput(sensitivityInput, SENSITIVITY_MIN, SENSITIVITY_MAX, SENSITIVITY_STEP, prefs.sensitivity);
  configureInput(fovInput, FIELD_OF_VIEW_MIN, FIELD_OF_VIEW_MAX, FIELD_OF_VIEW_STEP, prefs.fieldOfView);
  configureInput(volumeInput, VOLUME_MIN, VOLUME_MAX, VOLUME_STEP, prefs.volume);
  invertYInput.checked = prefs.invertY;
  soundInput.checked = prefs.sound;
  sensitivityValue.textContent = formatSensitivity(prefs.sensitivity);
  fovValue.textContent = formatDegrees(prefs.fieldOfView);
  volumeValue.textContent = formatPercent(prefs.volume);
  invertYValue.textContent = formatOnOff(prefs.invertY);
  soundValue.textContent = formatOnOff(prefs.sound);

  // One handler per control: apply live through the config setters (the
  // look code and the camera read the live object every frame), refresh
  // the read-out, and store the five preferences under the one key.
  sensitivityInput.addEventListener("input", () => {
    prefs.sensitivity = Number(sensitivityInput.value);
    setLookSpeed(prefs.sensitivity);
    sensitivityValue.textContent = formatSensitivity(prefs.sensitivity);
    persistPreferences();
  });
  invertYInput.addEventListener("change", () => {
    prefs.invertY = invertYInput.checked;
    setInvertY(prefs.invertY);
    invertYValue.textContent = formatOnOff(prefs.invertY);
    persistPreferences();
  });
  fovInput.addEventListener("input", () => {
    prefs.fieldOfView = Number(fovInput.value);
    setFieldOfView(prefs.fieldOfView);
    fovValue.textContent = formatDegrees(prefs.fieldOfView);
    persistPreferences();
  });
  soundInput.addEventListener("change", () => {
    prefs.sound = soundInput.checked;
    soundValue.textContent = formatOnOff(prefs.sound);
    persistPreferences();
  });
  volumeInput.addEventListener("input", () => {
    prefs.volume = Number(volumeInput.value);
    volumeValue.textContent = formatPercent(prefs.volume);
    persistPreferences();
  });

  function openSettings(origin, opener) {
    if (settingsOrigin) return; // already open: the first opener keeps it
    settingsOrigin = origin;
    settingsOpener = opener;
    (origin === "start" ? startScreen : pauseScreen).hidden = true;
    settingsScreen.hidden = false;
    settingsCloseButton.focus(); // the panel opens with the focus on Close
  }

  function closeSettings() {
    if (!settingsOrigin) return;
    const origin = settingsOrigin;
    const opener = settingsOpener;
    settingsOrigin = null;
    settingsOpener = null;
    settingsScreen.hidden = true;
    if (origin === "start") startScreen.hidden = false;
    else pauseScreen.hidden = false;
    if (opener) opener.focus(); // the focus returns to the control that opened Settings
  }

  startSettingsButton.addEventListener("click", () => openSettings("start", startSettingsButton));
  pauseSettingsButton.addEventListener("click", () => openSettings("pause", pauseSettingsButton));
  settingsCloseButton.addEventListener("click", closeSettings);
  trapTab(settingsScreen, [
    sensitivityInput, invertYInput, fovInput, soundInput, volumeInput,
    settingsCloseButton, document.getElementById("settings-exit"),
  ]);

  // --- the break and place cues (ticket 311) ---------------------------------
  //
  // Two short WebAudio cues over the world: the dull thud on a break, the
  // dry click on a place (src/audio.js). Every level is a named token read
  // from tokens.css at boot — the one source, never a copied number — and
  // the mixer obeys the stored sound pair live (prefs above) while holding
  // the summed cue gain under the master ceiling. The break and place
  // handlers call playBreak() and playPlace() only when their write landed.
  //
  // The context is created on the first user gesture, never at load: the
  // pointerdown and keydown listeners below are the boot-time creators, and
  // any cue that finds the context suspended resumes it (the browser's
  // autoplay rule; a cue can only fire from a click handler, so the context
  // always exists by the first cue).
  const rootStyle = getComputedStyle(document.documentElement);
  const readToken = (name) => Number(rootStyle.getPropertyValue(name).trim());
  const sound = createSoundEngine(
    {
      master: readToken("--sound-master"),
      effects: readToken("--sound-effects"),
      breakGain: readToken("--sound-break-gain"),
      placeGain: readToken("--sound-place-gain"),
    },
    { isEnabled: () => prefs.sound, volume: () => prefs.volume },
  );
  addEventListener("pointerdown", () => sound.unlock(), { once: true });
  addEventListener("keydown", () => sound.unlock(), { once: true });

  const hook = {
    ready: false,
    // The seed the world was built with (ticket 306): New world reseeds it
    // inside the session; a reload rebuilds the fixed WORLD_SEED.
    get seed() {
      return currentSeed;
    },
    // The shell phase (ticket 306): "start", "playing" or "paused". The
    // tests and the capture plan read it to know what runs.
    get phase() {
      return phase;
    },
    get: (x, y, z) => world.get(x, y, z),
    set(x, y, z, type) {
      const changed = world.set(x, y, z, type);
      if (changed) rebuild();
      return changed;
    },
    // The aim read-out (ticket 309): the first solid cell the camera-
    // centre ray meets within REACH — the cell, the face the ray entered
    // and the aim token colour the outline wears — or null when nothing
    // is aimed at, including while the world is frozen (no aiming happens
    // outside active play).
    aim() {
      return computeAim();
    },
    // Per-type counts of the block grid: every cell that earns a draw (at
    // least one face open to air, the mesher's own culling rule) counted
    // by type. The recount reads the grid itself, never the meshes, so a
    // stale mesh cannot hide here (ticket 309).
    counts() {
      const counts = { grass: 0, dirt: 0, stone: 0 };
      for (let y = 0; y < ROWS; y++) {
        for (let z = 0; z < GRID; z++) {
          for (let x = 0; x < GRID; x++) {
            const type = world.cell(x, y, z);
            if (type === AIR) continue;
            const open =
              world.cell(x + 1, y, z) === AIR || world.cell(x - 1, y, z) === AIR ||
              world.cell(x, y + 1, z) === AIR || world.cell(x, y - 1, z) === AIR ||
              world.cell(x, y, z + 1) === AIR || world.cell(x, y, z - 1) === AIR;
            if (open) counts[BLOCK_NAMES[type]]++;
          }
        }
      }
      return counts;
    },
    // Per-type totals of the rendered meshes: the instance counts read
    // back from the merged geometry (24 vertices per block). renderedCounts()
    // equal to counts() ties the render to the grid; a mesh left stale by
    // a missing rebuild fails the tie (ticket 309).
    renderedCounts() {
      const counts = { grass: 0, dirt: 0, stone: 0 };
      for (const [type, mesh] of blocks.meshes) {
        counts[BLOCK_NAMES[type]] = mesh.geometry.getAttribute("position").count / VERTICES_PER_BLOCK;
      }
      return counts;
    },
    // Many writes, one rebuild: the capture plan and the tests carve shafts
    // of blocks, and a rebuild per write costs a second each on software GL.
    setAll(changes) {
      let changed = false;
      for (const [x, y, z, type] of changes) changed = world.set(x, y, z, type) || changed;
      if (changed) rebuild();
      return changed;
    },
    drawCalls: () => lastCalls,
    frames: () => frames,
    stats: () => blocks.stats(),
    // First-person state (ticket 305): the look angles, the grounded flag,
    // the pointer-lock flag and the player position the movement proofs
    // read. The position getter allocates one small object per call; only
    // tests and debugging call it, never the frame loop.
    get yaw() {
      return player.state.yaw;
    },
    get pitch() {
      return player.state.pitch;
    },
    get grounded() {
      return player.state.grounded;
    },
    get locked() {
      return locked;
    },
    get player() {
      return { x: player.state.x, y: player.state.y, z: player.state.z };
    },
    // Presentation toggle (ticket 305, debug surface): off skips the
    // composer render and the draw-call census; the frame loop, physics,
    // input and hooks keep running. The movement proofs run with this off:
    // software GL renders this world (2048 shadows, 4x MSAA, bloom) at a
    // fraction of a frame per second, and the proofs are about the
    // simulation, not the pixels. Recorded in docs/DECISIONS.md.
    presentation: true,
    setPresentation(on) {
      hook.presentation = Boolean(on);
    },
    // Return the player to the spawn column (ticket 305): the tests and
    // the capture plan re-position with it. It also resumes physics after
    // a static pose. New world shares the same respawn (ticket 306).
    respawn() {
      respawnAtSpawn();
    },
    // Place the player body and camera (ticket 309): the feet at (x, y, z),
    // the look angles in radians. The camera pose is written synchronously,
    // so a same-task reader sees the requested view; physics keeps running
    // afterwards unless the pose carries hold: true (ticket 312), which
    // parks the body through the capture settle and wait steps. Without it
    // gravity settles on the posed spot before the first click (the
    // break/place proofs wait on grounded).
    pose({ x, y, z, yaw, pitch, hold = false }) {
      if (![x, y, z, yaw, pitch].every(Number.isFinite)) {
        throw new Error("pose needs five finite numbers: x, y, z, yaw, pitch");
      }
      player.teleport(x, y, z, yaw, pitch);
      syncCameraFromBody();
      // The hold guarantee (ticket 312): a held pose parks the body through
      // the capture settle and wait steps, so gravity and the aim ray cannot
      // shift the frame. Without it the body falls and the break/place
      // proofs settle before the first click, as before.
      staticPose = Boolean(hold);
    },
    // Regenerate the terrain from the given seed, clear every edit and
    // respawn the player (ticket 309). A missing seed means a fresh random
    // seed. The phase stays as it is; the pause menu's New world button
    // shares this function (regenerateWorld) and resumes play.
    newWorld(seed) {
      regenerateWorld(seed);
    },
    // Place the view for captures and inspection (the capture plan in
    // docs/design/mineworld.capture.json uses it for the walk view and the
    // close-up, look stage requirement 8). Ticket 305 moves the player
    // body — feet at the position minus the eye height, facing the target —
    // and writes the camera pose before returning, so a same-task reader
    // sees the requested view. With { static: true } the body holds the
    // pose and the physics pauses until respawn() or a plain setView()
    // resumes it: the aerial-pose contract the captures and the overlook
    // censuses use (ticket 305 review round 1, must-fix 1; DECISIONS.md).
    setView(position, target, options) {
      const ok = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
      if (!ok(position) || !ok(target)) throw new Error("setView needs two [x, y, z] arrays");
      const dx = target[0] - position[0];
      const dy = target[1] - position[1];
      const dz = target[2] - position[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      player.teleport(
        position[0],
        position[1] - EYE_HEIGHT,
        position[2],
        Math.atan2(-dx, -dz),
        Math.asin(dy / len),
      );
      staticPose = Boolean(options && options.static);
      syncCameraFromBody();
    },
    // Renderer, scene, camera, sky, lights and composer: the tuning and
    // debugging surface the stage captures and the tests may read.
    stage,
    // The declared controls (ticket 319): one entry per control, the same
    // list the start screen summary renders from. Help (ticket 307) reads
    // it through this hook instead of hardcoding around the product. A
    // copy leaves per call; only tests and Help-building read it.
    get controls() {
      return CONTROLS.map((control) => ({ ...control }));
    },
    // The applied settings (ticket 308): the sensitivity and invert-Y the
    // look code reads right now, the camera's field of view, and the
    // stored sound pair the audio work will consume.
    get sensitivity() {
      return LOOK_SETTINGS.lookSpeed;
    },
    get invertY() {
      return LOOK_SETTINGS.invertY;
    },
    get fov() {
      return stage.camera.fov;
    },
    get sound() {
      return prefs.sound;
    },
    get volume() {
      return prefs.volume;
    },
    // The full screen flag (ticket 307): the F toggle's current state. The
    // fullscreenchange event reconciles it with the browser; a refusal
    // leaves the toggle's word standing (DECISIONS.md).
    get fullscreen() {
      return fullscreenActive;
    },
    // The selected block type (ticket 310): what the next placement writes,
    // after the number keys or the named default. The tests tie the
    // selection to the place path through it.
    get selected() {
      return selectedBlock();
    },
    // The sound engine (ticket 311): the counters of the cues that started,
    // the summed gain of the live cues and the context state — the surface
    // the sound proofs read. A copy leaves per call; only the tests read it.
    get audio() {
      return {
        breaks: sound.breakCount,
        places: sound.placeCount,
        cueGain: sound.cueGain,
        created: sound.hasContext,
        state: sound.contextState,
      };
    },
  };
  window.mineworld = hook;

  // The start screen opens with the focus on Play (STANDARDS.md §4.3):
  // Enter or Space starts the world without the mouse.
  playButton.focus();

  stage.renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(timer.getDelta(), MAX_FRAME_DT);
    // The phase owns what runs (ticket 306): the frozen phases render the
    // scene — the ticket allows it — while physics, look and input wait.
    const playing = phase === "playing";
    // The round-4 sky is an opaque gradient dome plus sprite puffs: there is
    // no time uniform to feed (the Sky add-on's cloud coverage was zero
    // since round 2), and writing uniforms.time threw every frame, freezing
    // the loop. The puffs hold their shelf; reduced motion changes nothing.
    // Arrow-key look: the fallback for when the pointer lock is inactive
    // (it also works while locked; mouse and keys never fight). The keys
    // obey the sensitivity like the mouse look does — one multiplier
    // steers both routes (ticket 308).
    let turnYaw = 0;
    let turnPitch = 0;
    if (playing) {
      const turnScale = ARROW_TURN_SPEED * LOOK_SETTINGS.lookSpeed;
      if (keys.has("ArrowLeft")) turnYaw += turnScale * dt;
      if (keys.has("ArrowRight")) turnYaw -= turnScale * dt;
      if (keys.has("ArrowUp")) turnPitch += turnScale * dt;
      if (keys.has("ArrowDown")) turnPitch -= turnScale * dt;
    }
    if (turnYaw !== 0 || turnPitch !== 0) applyLook(player.state, turnYaw, turnPitch);
    // The body: walk relative to yaw, jump, gravity, collision. A static
    // pose holds the body still — the loop keeps rendering and looking,
    // physics waits for respawn() or a plain setView() (the aerial-pose
    // contract, DECISIONS.md). The frozen phases hold it too.
    if (playing && !staticPose) {
      input.forward = keys.has("KeyW");
      input.back = keys.has("KeyS");
      input.left = keys.has("KeyA");
      input.right = keys.has("KeyD");
      input.jump = keys.has("Space");
      player.update(dt, input);
    }
    // The camera rides the eye; the field of view follows the settings
    // surface (ticket 308 writes it live).
    syncCameraFromBody();
    if (stage.camera.fov !== LOOK_SETTINGS.fieldOfView) {
      stage.camera.fov = LOOK_SETTINGS.fieldOfView;
      stage.camera.updateProjectionMatrix();
    }
    // The aim outline (ticket 309): while the world runs, the aimed cell
    // wears the aim-token outline. The frozen phases hide it — nothing is
    // aimed at before Play or behind a menu.
    if (playing) {
      const aim = computeAim();
      aimOutline.visible = Boolean(aim);
      if (aim) aimOutline.position.set(aim.x + 0.5, aim.y + 0.5, aim.z + 0.5);
    } else {
      aimOutline.visible = false;
    }
    // True per-frame draw-call total: reset by hand, then everything this
    // frame draws (scene, shadow and post passes) accumulates (§14 note).
    // With presentation off the census keeps its last value.
    if (hook.presentation) {
      stage.renderer.info.reset();
      stage.composer.render();
      lastCalls = stage.renderer.info.render.calls;
    }
    frames++;
    hook.ready = true;
  });
}

main().catch((error) => {
  console.error(error);
  const fatal = document.getElementById("fatal");
  if (fatal) {
    fatal.hidden = false;
    fatal.textContent = "MineWorld could not start: " + error.message;
  }
});
