// main.js — MineWorld entry point (tickets 304 and 305): builds the world,
// starts the frame loop and exposes the window.mineworld hook the tests
// read.
//
// The hook: block get/set, the seed, a ready flag, drawCalls() (the true
// per-frame total of renderer.info.render.calls, scene + shadow + post
// passes together — the scene itself draws single digits; the mandated
// composer chain brings the per-frame total under the 50-call budget,
// review observation 10), frames() (a monotonic count of rendered frames),
// stats() (instance counts per block type), setView() (place the view for
// captures and inspection — ticket 305 moves the player body, writes the
// camera pose synchronously and, with { static: true }, holds the body
// until physics is re-enabled), setAll() (many block writes, one rebuild), respawn()
// (ticket 305: return the player to the spawn column), setPresentation()
// (ticket 305: skip the composer render for simulation-only runs) and the
// first-person state of ticket 305: yaw, pitch, grounded, locked and the
// player position (x, y, z), plus stage (the renderer/scene/camera handles
// for tuning and debugging). The draw-call count deviates from skill §14 on
// purpose: the product ships the §11 composer chain, so the loop keeps
// renderer.info.autoReset off and resets info by hand at the start of each
// frame (recorded in docs/DECISIONS.md).

import * as THREE from "three";
import { loadTokens } from "./tokens.js";
import { createWorld, GRID, ROWS, AIR } from "./world.js";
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
} from "./config.js";
import { createPlayer, applyLook } from "./player.js";
import { buildAtlas } from "./atlas.js";
import { buildBlockMeshes, createBlockMaterials } from "./mesher.js";
import { createStage } from "./scene.js";

async function main() {
  const tokens = await loadTokens();
  const world = createWorld(WORLD_SEED);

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
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.min(4, stage.renderer.capabilities.getMaxAnisotropy());
  const materialByType = createBlockMaterials(texture);

  let blocks = buildBlockMeshes(stage.scene, world, atlas, materialByType);
  function rebuild() {
    blocks.dispose();
    blocks = buildBlockMeshes(stage.scene, world, atlas, materialByType);
  }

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
    if (event.target instanceof Element && event.target.closest("input, textarea, select")) return;
    event.preventDefault(); // no page scroll, no re-triggered buttons
    keys.add(event.code);
  });
  addEventListener("keyup", (event) => keys.delete(event.code));
  // A blurred window releases every key: no stuck movement after a tab
  // switch (the pause menu of ticket 306 owns the pause itself).
  addEventListener("blur", () => keys.clear());

  // Pointer lock (STANDARDS.md §4.3): a click on the canvas captures the
  // mouse; the lock flag follows the browser. Esc releases it natively;
  // the pause menu of ticket 306 reacts to the lock loss.
  let locked = false;
  canvas.addEventListener("click", () => {
    try {
      const request = canvas.requestPointerLock();
      if (request && typeof request.catch === "function") request.catch(() => {});
    } catch {
      // The browser refused the lock: the arrow keys still look around.
    }
  });
  document.addEventListener("pointerlockchange", () => {
    locked = document.pointerLockElement === canvas;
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

  const hook = {
    ready: false,
    seed: WORLD_SEED,
    get: (x, y, z) => world.get(x, y, z),
    set(x, y, z, type) {
      const changed = world.set(x, y, z, type);
      if (changed) rebuild();
      return changed;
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
    // a static pose.
    respawn() {
      staticPose = false;
      player.teleport(
        SPAWN_X + 0.5,
        columnTopFeet(SPAWN_X, SPAWN_Z),
        SPAWN_Z + 0.5,
        (SPAWN_YAW_DEGREES * Math.PI) / 180,
        0,
      );
      syncCameraFromBody();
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
  };
  window.mineworld = hook;

  stage.renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(timer.getDelta(), MAX_FRAME_DT);
    // Clouds drift with the sky's time uniform; reduced motion freezes them.
    if (!reducedMotion.matches) {
      stage.sky.material.uniforms.time.value = timer.getElapsed();
    }
    // Arrow-key look: the fallback for when the pointer lock is inactive
    // (it also works while locked; mouse and keys never fight).
    let turnYaw = 0;
    let turnPitch = 0;
    if (keys.has("ArrowLeft")) turnYaw += ARROW_TURN_SPEED * dt;
    if (keys.has("ArrowRight")) turnYaw -= ARROW_TURN_SPEED * dt;
    if (keys.has("ArrowUp")) turnPitch += ARROW_TURN_SPEED * dt;
    if (keys.has("ArrowDown")) turnPitch -= ARROW_TURN_SPEED * dt;
    if (turnYaw !== 0 || turnPitch !== 0) applyLook(player.state, turnYaw, turnPitch);
    // The body: walk relative to yaw, jump, gravity, collision. A static
    // pose holds the body still — the loop keeps rendering and looking,
    // physics waits for respawn() or a plain setView() (the aerial-pose
    // contract, DECISIONS.md).
    if (!staticPose) {
      input.forward = keys.has("KeyW");
      input.back = keys.has("KeyS");
      input.left = keys.has("KeyA");
      input.right = keys.has("KeyD");
      input.jump = keys.has("Space");
      player.update(dt, input);
    }
    // The camera rides the eye; the field of view follows the settings
    // surface (the default until ticket 308 writes it).
    syncCameraFromBody();
    if (stage.camera.fov !== LOOK_SETTINGS.fieldOfView) {
      stage.camera.fov = LOOK_SETTINGS.fieldOfView;
      stage.camera.updateProjectionMatrix();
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