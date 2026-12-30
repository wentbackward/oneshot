// main.js — MineWorld entry point (tickets 304, 305 and 306): builds the
// world, starts the frame loop and exposes the window.mineworld hook the
// tests read.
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
// The draw-call count deviates from skill §14 on purpose: the product
// ships the §11 composer chain, so the loop keeps renderer.info.autoReset
// off and resets info by hand at the start of each frame (recorded in
// docs/DECISIONS.md).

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
  HINT_HOLD_MS,
  HINT_HIDE_MARGIN_MS,
  PAUSE_LOCK_LOSS_GRACE_MS,
} from "./config.js";
import { createPlayer, applyLook } from "./player.js";
import { CONTROLS } from "./controls.js";
import { buildAtlas } from "./atlas.js";
import { buildBlockMeshes, createBlockMaterials } from "./mesher.js";
import { createStage } from "./scene.js";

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

  // --- the shell: start screen, pause menu, hint (ticket 306) ---------------
  //
  // The phase owns what runs: "start" freezes the world behind the start
  // screen (the render loop keeps drawing — the ticket allows it),
  // "playing" runs physics, look and input, "paused" freezes them again
  // with the menu open and the normal cursor back. STANDARDS.md §4.1:
  // nothing runs before Start; Esc, pointer-lock loss and window blur
  // pause; the menu carries Resume, New world and Exit (Help and Settings
  // arrive with their own tickets, and dead items are forbidden).
  const startScreen = document.getElementById("start");
  const pauseScreen = document.getElementById("pause");
  const playButton = document.getElementById("play");
  const resumeButton = document.getElementById("resume");
  const newWorldButton = document.getElementById("new-world");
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

  // New world (ticket 306): a fresh random seed rebuilds the terrain and
  // respawns the player, with no page reload. The seed the hook reports
  // follows; a reload still rebuilds the fixed WORLD_SEED world, so the
  // determinism criterion survives. The menu closes and play resumes —
  // the ticket's proof order (Escape opens the menu again, then Resume,
  // then W moves) reads that way.
  function newWorld() {
    let seed;
    do {
      seed = Math.floor(Math.random() * 0x7fffffff);
    } while (seed === currentSeed);
    currentSeed = seed;
    world = createWorld(seed);
    rebuild();
    respawnAtSpawn();
    resumeGame();
  }

  playButton.addEventListener("click", startGame);
  resumeButton.addEventListener("click", resumeGame);
  newWorldButton.addEventListener("click", newWorld);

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
  // are the two routes the standard names. Like every game key the F
  // handler waits for Play and stays out of text fields. A refusal is
  // silent, like the pointer lock: the windowed view keeps working. The
  // browser fires fullscreenchange on the transition; scene.js resizes
  // the stage on it (ticket 305's handler covers both events).
  function toggleFullScreen() {
    try {
      const request = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen();
      if (request && typeof request.catch === "function") request.catch(() => {});
    } catch {
      // The browser refused the full screen: nothing breaks.
    }
  }
  addEventListener("keydown", (event) => {
    if (event.code !== "KeyF") return;
    if (phase !== "playing") return;
    if (event.target instanceof Element && event.target.closest("input, textarea, select")) return;
    toggleFullScreen();
  });
  const fullScreenButton = document.getElementById("fullscreen");
  fullScreenButton.addEventListener("click", toggleFullScreen);
  // The pressed state rides aria-pressed; the label stays put.
  document.addEventListener("fullscreenchange", () => {
    fullScreenButton.setAttribute("aria-pressed", String(Boolean(document.fullscreenElement)));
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
  trapTab(startScreen, [playButton, document.getElementById("start-exit")]);
  trapTab(pauseScreen, [resumeButton, newWorldButton, document.getElementById("exit-menu")]);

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
  };
  window.mineworld = hook;

  // The start screen opens with the focus on Play (STANDARDS.md §4.3):
  // Enter or Space starts the world without the mouse.
  playButton.focus();

  // The sky's clock: it advances only while the world runs, so the clouds
  // freeze with the pause and resume smoothly (timer.getElapsed() would
  // jump across the paused time).
  let skyTime = 0;

  stage.renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(timer.getDelta(), MAX_FRAME_DT);
    // The phase owns what runs (ticket 306): the frozen phases render the
    // scene — the ticket allows it — while physics, look and input wait.
    const playing = phase === "playing";
    // Clouds drift with the sky's time uniform; reduced motion freezes them.
    if (playing && !reducedMotion.matches) {
      skyTime += dt;
      stage.sky.material.uniforms.time.value = skyTime;
    }
    // Arrow-key look: the fallback for when the pointer lock is inactive
    // (it also works while locked; mouse and keys never fight).
    let turnYaw = 0;
    let turnPitch = 0;
    if (playing) {
      if (keys.has("ArrowLeft")) turnYaw += ARROW_TURN_SPEED * dt;
      if (keys.has("ArrowRight")) turnYaw -= ARROW_TURN_SPEED * dt;
      if (keys.has("ArrowUp")) turnPitch += ARROW_TURN_SPEED * dt;
      if (keys.has("ArrowDown")) turnPitch -= ARROW_TURN_SPEED * dt;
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