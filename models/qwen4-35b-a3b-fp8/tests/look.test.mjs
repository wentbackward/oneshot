// look.test.mjs — ticket #305: look controls, pointer lock, the setView
// hook and the stand stability proof. Part 2 of the two first-person suites
// (review round 1, should-fix 2); part 1 is movement.test.mjs (walk, jump,
// collide, fall, bounds). The split keeps each file well under the gate's
// 300 s per-file cap under load (the #304 split precedent): the stand proof
// is a fixed ten seconds and rides here, so the locomotion file keeps the
// headroom for the budgets that stretch under starvation.
//
// The proofs drive the real product through its controls (canvas click,
// injected mouse movement, arrow keys) and read the state back through the
// window.mineworld hook: the look angles, the lock flag, the player
// position and the camera. The setView proofs pin the contract the frame
// censuses and the capture plan rely on (review round 1, must-fix 1):
// setView writes the camera pose synchronously, so a reader in the same
// evaluate sees the requested view, and { static: true } holds the body at
// an aerial pose until physics is re-enabled.
//
// The arrow-key proof names the lock-inactive state — the fallback
// STANDARDS.md §4.3 requires (recorded in docs/DECISIONS.md). Ticket 306
// moved the first pointer capture to the Play button, and the gate's
// headless Chrome grants it (measured), so the suite installs a lock
// refusal on the page BEFORE the product loads: every requestPointerLock
// rejects, Play leaves the game in arrow-key mode, and the lock stays
// inactive for the whole proof — the deterministic route to the state. The
// proof restores the native API at its end, so the lock proofs below run
// as before. If a browser refuses the lock everywhere, the lock-dependent
// proofs drop through the skip reason (the ticket's fallback clause); the
// arrow-key proof still runs. A second tab is not an option: headless
// Chrome blurs and throttles the background tab (measured), which would
// pause the main page and starve its frame loop.
//
// Hermetic: a local static server on an ephemeral port, the system Chrome
// binary, nothing downloaded at run time. Run from the sandbox folder:
//   node tests/look.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createWorldSession, BROWSER_SKIP_REASON } from "./world-harness.mjs";
import {
  EYE_HEIGHT,
  PLAYER_HALF_WIDTH,
  PITCH_CLAMP,
  PITCH_CLAMP_DEGREES,
  LOOK_SENSITIVITY,
  ARROW_TURN_SPEED,
} from "../mineworld/src/config.js";
import { GRID } from "../mineworld/src/world.js";
import {
  SPAWN_FEET,
  yawOfAngle,
  angleDelta,
  findSlopeNeighbour,
  deriveDirections,
  installMovementWatchers,
  readState,
  settle,
  respawn,
  readFlags,
  face,
  holdKey,
  sleep,
} from "./movement-helpers.mjs";

let session;
let features;
let lockAcquired = false;
const LOCK_SKIP_REASON =
  "pointer lock unavailable: the headless browser refused the capture, so the lock-dependent proofs are dropped (docs/DECISIONS.md)";

// Installed before the product loads (header note): the canvas refuses the
// pointer lock, so Play leaves the game in the arrow-key fallback mode. The
// native function is kept on window for the arrow-key proof to restore.
function refusePointerLock() {
  window.__nativeRequestPointerLock = HTMLCanvasElement.prototype.requestPointerLock;
  HTMLCanvasElement.prototype.requestPointerLock = function () {
    return Promise.reject(new DOMException("refused for the test", "NotAllowedError"));
  };
}

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  features = deriveDirections();
  assert.ok(features.opens.length >= 1, "the spawn must offer at least one open walking direction");
  session = await createWorldSession({ width: 800, height: 500 });
  await session.page.evaluateOnNewDocument(refusePointerLock);
  // Simulation-only run, like movement.test.mjs: software GL renders this
  // world below one frame per second and every proof here is time-based.
  // The frame loop, physics, input and hooks keep running; only the
  // composer render is skipped (main.js setPresentation, DECISIONS).
  await session.openWorld({ presentation: false });
  // Ticket 306: the simulation is frozen until Play. This suite drives the
  // body, so it enters through the real start screen first. With the lock
  // refused above, the game runs in arrow-key mode and the lock stays
  // inactive for the arrow-key proof that follows.
  await session.play();
  await session.page.evaluate(installMovementWatchers, {
    halfWidth: PLAYER_HALF_WIDTH,
    grid: GRID,
  });
  await settle(session.page);
});

after(async () => {
  if (session) await session.close();
});

// --- the proofs ------------------------------------------------------------

// Criterion (review round 1, must-fix 1): "after setView, inside ONE
// page.evaluate, camera position/rotation equals the requested pose." A
// reader that grabs pixels in the same task must never see the previous
// pose: rAF cannot interrupt a synchronous task, so the camera write has
// to happen inside setView itself, not on the next frame.
test("hook: setView applies the camera pose synchronously in the same evaluate", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  const out = await page.evaluate(() => {
    const mw = window.mineworld;
    // The #304 start-overlook pose: an aerial view, unreachable by walking.
    mw.setView([86, 34, 86], [40, 10, 40]);
    const cam = mw.stage.camera;
    let top = 0;
    for (let y = 0; y < 40; y++) if (mw.get(86, y, 86) !== "air") top = y + 1;
    return {
      cam: [cam.position.x, cam.position.y, cam.position.z],
      rotX: cam.rotation.x,
      rotY: cam.rotation.y,
      rotZ: cam.rotation.z,
      player: mw.player,
      terrainTop: top,
    };
  });
  // The requested eye is the position array itself.
  assert.deepEqual(out.cam, [86, 34, 86],
    `the camera sits at ${out.cam.map((v) => v.toFixed(2)).join(",")}, want the requested 86, 34, 86`);
  // The rotation is the FPS yaw/pitch the target names (order YXZ).
  const dx = 40 - 86;
  const dy = 10 - 34;
  const dz = 40 - 86;
  const len = Math.hypot(dx, dy, dz);
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.asin(dy / len);
  assert.ok(Math.abs(out.rotY - yaw) < 1e-9, `camera yaw ${out.rotY} != ${yaw}`);
  assert.ok(Math.abs(out.rotX - pitch) < 1e-9, `camera pitch ${out.rotX} != ${pitch}`);
  assert.equal(out.rotZ, 0);
  // The body stands at the requested feet (eye minus the eye height), and
  // the pose is genuinely aerial: no frame has run yet, so the body has
  // not fallen one step toward the terrain.
  assert.ok(Math.abs(out.player.y - (34 - EYE_HEIGHT)) < 1e-9,
    `the body rests at y=${out.player.y}, want ${34 - EYE_HEIGHT}`);
  assert.ok(out.player.y > out.terrainTop + 1,
    `the aerial pose collapsed onto the terrain (top ${out.terrainTop}) — this is not the aerial pose class`);
});

// Criterion (review round 1, must-fix 1): the aerial-pose contract. A
// static setView holds the body at the requested pose — no free fall —
// until physics is re-enabled (respawn or a plain setView). Without it the
// start-overlook pose class is unreachable: the body spawns in mid-air and
// falls, and a capture taken later shows the fall, not the pose.
test("hook: a static setView holds the aerial pose until physics is re-enabled", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await page.evaluate(() => {
    const mw = window.mineworld;
    mw.setView([86, 34, 86], [40, 10, 40], { static: true });
    window.__staticBase = mw.frames();
  });
  // Let the frame loop run: the render keeps ticking, the held body must
  // not move one step while the pose is static.
  await page.waitForFunction(() => window.mineworld.frames() - window.__staticBase >= 3,
    { timeout: 8000, polling: 50 });
  const held = await page.evaluate(() => {
    const mw = window.mineworld;
    return { player: mw.player, camY: mw.stage.camera.position.y };
  });
  assert.ok(Math.abs(held.player.y - (34 - EYE_HEIGHT)) < 1e-6,
    `the static body fell to y=${held.player.y.toFixed(3)}, want ${34 - EYE_HEIGHT}: physics must stay held`);
  assert.ok(Math.abs(held.camY - 34) < 1e-6,
    `the camera left the held eye height: ${held.camY.toFixed(3)}`);
  // Physics resumes on respawn: the body returns to the spawn and stands.
  await respawn(page);
  const s = await readState(page);
  assert.ok(s.grounded, "respawn must resume physics at the spawn");
  assert.ok(Math.abs(s.y - SPAWN_FEET) <= 0.05,
    `respawn landed at y=${s.y.toFixed(2)}, want the spawn column top ${SPAWN_FEET}`);
});

// Criterion: "With lock inactive, an arrow key press changes the hook yaw.
// Holding W after that turn makes the travelled displacement follow the new
// yaw." The page refuses the pointer lock from load (header note), so the
// lock is provably inactive and the game runs in the arrow-key fallback
// mode. The proof restores the native lock API at its end: the lock proofs
// below capture through it. If the proofs are ever reordered before the
// restore, the capture proof degrades to its skip reason instead of
// failing wrongly.
test("look: arrow keys turn the view with the lock inactive and walking follows the new yaw", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await respawn(page);
  const s0 = await readState(page);
  assert.equal(s0.locked, false, "this proof runs with the pointer lock inactive");
  // Hold the arrow until the yaw actually moves: on a starved machine a
  // fixed hold can span no frame at all, and the turn simply has not
  // happened yet.
  await page.keyboard.down("ArrowRight");
  let s1 = s0;
  const turnDeadline = Date.now() + 4000;
  while (Date.now() < turnDeadline) {
    s1 = await readState(page);
    if (s0.yaw - s1.yaw >= 0.3) break;
    await sleep(50);
  }
  await page.keyboard.up("ArrowRight");
  assert.ok(s1.yaw < s0.yaw - 0.3,
    `ArrowRight must turn the yaw down: ${s0.yaw.toFixed(2)} -> ${s1.yaw.toFixed(2)}`);
  // Turn to the open corridor furthest from the current yaw and walk: the
  // displacement must follow the new yaw, not the old one.
  const target = features.opens
    .map((o) => ({ angle: o.angle, yaw: yawOfAngle(o.angle) }))
    .reduce((best, cand) =>
      Math.abs(angleDelta(cand.yaw, s1.yaw)) > Math.abs(angleDelta(best.yaw, s1.yaw)) ? cand : best);
  await face(page, target.yaw);
  const p0 = await readState(page);
  await holdKey(page, "KeyW", 1200);
  const p1 = await readState(page);
  const d = { x: p1.x - p0.x, z: p1.z - p0.z };
  const len = Math.hypot(d.x, d.z);
  assert.ok(len >= 3, `travelled ${len.toFixed(2)} blocks after the turn, want at least 3`);
  const fx = -Math.sin(p1.yaw);
  const fz = -Math.cos(p1.yaw);
  const alignment = (d.x * fx + d.z * fz) / len;
  assert.ok(alignment >= 0.9, `displacement follows the yaw by cos ${alignment.toFixed(2)}, want >= 0.9`);
  assert.deepEqual(await readFlags(page), { phased: false, escaped: false });
  // The fallback is proved: hand the native lock API back so the capture
  // proof below acquires through the real requestPointerLock (header note).
  await page.evaluate(() => {
    if (window.__nativeRequestPointerLock) {
      HTMLCanvasElement.prototype.requestPointerLock = window.__nativeRequestPointerLock;
      delete window.__nativeRequestPointerLock;
    }
  });
});

// Criterion: "Ten seconds of standing on a slope keeps the player above the
// terrain." No input for ten seconds: gravity keeps pulling, the collision
// keeps holding the player on the slope column. The fixed ten seconds ride
// in this file to balance the two suites' runtimes (header note).
test("stand: ten seconds on a slope keep the player above the terrain", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await respawn(page);
  const slope = findSlopeNeighbour();
  assert.ok(slope, "the chosen spawn must stand on a slope (a one- or two-block step neighbour)");
  const s0 = await readState(page);
  assert.ok(Math.abs(s0.y - SPAWN_FEET) <= 0.05, "the player stands on the column top");
  for (let second = 1; second <= 10; second++) {
    await sleep(1000);
    const s = await readState(page);
    assert.ok(s.grounded, `grounded was lost at second ${second}`);
    assert.ok(Math.abs(s.y - s0.y) <= 0.05,
      `the player drifted ${Math.abs(s.y - s0.y).toFixed(3)} at second ${second}`);
    const terrain = await page.evaluate(([x, z]) => {
      const mw = window.mineworld;
      let top = 0;
      for (let y = 0; y < 40; y++) if (mw.get(x, y, z) !== "air") top = y + 1;
      return top;
    }, [Math.floor(s.x), Math.floor(s.z)]);
    assert.ok(s.y >= terrain - 0.01,
      `the player sank to ${s.y.toFixed(3)}, terrain top ${terrain}, at second ${second}`);
  }
  assert.deepEqual(await readFlags(page), { phased: false, escaped: false });
});

// Criterion: "Clicking the canvas sets document.pointerLockElement to the
// canvas and the hook's locked flag to true." The arrow-key proof restored
// the native lock API, so the canvas click captures through the real
// requestPointerLock as before. Ticket 306 moved the first capture to the
// Play button; where that entry already holds the lock (a run without the
// refusal), the proof reads it there instead. If neither path acquires the
// lock, the lock-dependent proofs below drop through the skip reason (the
// ticket's fallback clause).
test("lock: clicking the canvas captures the pointer and reports locked", { skip: BROWSER_SKIP_REASON }, async (t) => {
  const page = session.page;
  const pre = await readState(page);
  if (pre.locked) {
    // Play captured the pointer on entry (ticket 306).
    const held = await page.evaluate(
      () => document.pointerLockElement === document.getElementById("scene"),
    );
    assert.equal(held, true, "the hook reports locked but the canvas does not hold the lock");
    lockAcquired = true;
    return;
  }
  await page.mouse.click(400, 250);
  await page.waitForFunction(() => window.mineworld.locked === true, { timeout: 2500 }).catch(() => {});
  lockAcquired = await page.evaluate(
    () => document.pointerLockElement === document.getElementById("scene") && window.mineworld.locked === true,
  );
  if (!lockAcquired) {
    t.skip(LOCK_SKIP_REASON);
    return;
  }
  assert.equal(lockAcquired, true);
});

// Criterion: "Injected mouse movement changes the hook's yaw or pitch."
test("look: injected mouse movement changes yaw and pitch", { skip: BROWSER_SKIP_REASON }, async (t) => {
  if (!lockAcquired) return t.skip(LOCK_SKIP_REASON);
  const page = session.page;
  const s0 = await readState(page);
  const n = 5;
  const mx = 100;
  const my = 50;
  await page.evaluate(({ mx, my, n }) => {
    for (let i = 0; i < n; i++) {
      document.dispatchEvent(new MouseEvent("mousemove", { movementX: mx, movementY: my }));
    }
  }, { mx, my, n });
  const s1 = await readState(page);
  const expectedYaw = -mx * n * LOOK_SENSITIVITY; // moving right turns yaw down
  const expectedPitch = -my * n * LOOK_SENSITIVITY; // moving down looks down
  assert.ok(Math.abs((s1.yaw - s0.yaw) - expectedYaw) <= Math.abs(expectedYaw) * 0.25,
    `yaw moved ${(s1.yaw - s0.yaw).toFixed(3)}, want about ${expectedYaw.toFixed(3)}`);
  assert.ok(Math.abs((s1.pitch - s0.pitch) - expectedPitch) <= Math.abs(expectedPitch) * 0.25,
    `pitch moved ${(s1.pitch - s0.pitch).toFixed(3)}, want about ${expectedPitch.toFixed(3)}`);
});

// Criterion: "The test injects mouse movements whose sum is larger than the
// viewport width. Yaw keeps accumulating with no cap across those
// injections." A wrapping or clamped yaw breaks monotonicity here.
test("look: yaw accumulates without cap across movements summing beyond the viewport width", { skip: BROWSER_SKIP_REASON }, async (t) => {
  if (!lockAcquired) return t.skip(LOCK_SKIP_REASON);
  const page = session.page;
  const viewportWidth = await page.evaluate(() => innerWidth);
  // The summed movements must exceed the viewport width (the ticket's
  // wording) AND accumulate past a full turn at the default sensitivity:
  // 24 steps of 130 px sum to 3120 px = 6.86 rad > 2*pi.
  const steps = 24;
  const movX = 130;
  assert.ok(movX * steps > viewportWidth, "precondition: the summed movements exceed the viewport width");
  assert.ok(movX * steps * LOOK_SENSITIVITY > 2 * Math.PI,
    "precondition: the summed movements must accumulate past a full turn");
  const s0 = await readState(page);
  let prev = s0.yaw;
  for (let i = 0; i < steps; i++) {
    await page.evaluate((mx) => {
      document.dispatchEvent(new MouseEvent("mousemove", { movementX: mx, movementY: 0 }));
    }, movX);
    const s = await readState(page);
    assert.ok(s.yaw < prev,
      `yaw must keep decreasing with no cap (step ${i + 1}): ${prev.toFixed(3)} -> ${s.yaw.toFixed(3)}`);
    prev = s.yaw;
  }
  const total = s0.yaw - prev;
  assert.ok(total > 2 * Math.PI, `the accumulated turn was ${total.toFixed(2)} rad, want more than 2*pi`);
  const expected = movX * steps * LOOK_SENSITIVITY;
  assert.ok(Math.abs(total - expected) <= expected * 0.2,
    `accumulated ${total.toFixed(3)} rad, want about ${expected.toFixed(3)} rad`);
});

// Criterion: "One large vertical injection drives pitch to the ±89° clamp.
// Pitch never passes the clamp."
test("look: one large vertical injection drives pitch to the ±89 degree clamp and never past it", { skip: BROWSER_SKIP_REASON }, async (t) => {
  if (!lockAcquired) return t.skip(LOCK_SKIP_REASON);
  const page = session.page;
  await page.evaluate(() => {
    document.dispatchEvent(new MouseEvent("mousemove", { movementX: 0, movementY: -4000 }));
  });
  let s = await readState(page);
  assert.ok(s.pitch <= PITCH_CLAMP + 1e-9, `pitch ${s.pitch.toFixed(4)} passed the +${PITCH_CLAMP_DEGREES}° clamp`);
  assert.ok(s.pitch >= PITCH_CLAMP - 0.02, `pitch ${s.pitch.toFixed(4)} did not reach the +${PITCH_CLAMP_DEGREES}° clamp`);
  await page.evaluate(() => {
    document.dispatchEvent(new MouseEvent("mousemove", { movementX: 0, movementY: 8000 }));
  });
  s = await readState(page);
  assert.ok(s.pitch >= -PITCH_CLAMP - 1e-9, `pitch ${s.pitch.toFixed(4)} passed the -${PITCH_CLAMP_DEGREES}° clamp`);
  assert.ok(s.pitch <= -PITCH_CLAMP + 0.02, `pitch ${s.pitch.toFixed(4)} did not reach the -${PITCH_CLAMP_DEGREES}° clamp`);
});
