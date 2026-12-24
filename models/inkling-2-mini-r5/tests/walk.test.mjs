#!/usr/bin/env node
// ================================================================
// Tests — the walker (ticket #284): look, move and ground in one step.
//
// The product module (stillwater/src/walk.js) is pure: no three.js, no DOM.
// stepWalk(state, input, dt) applies the mouse-delta look (yaw unbounded,
// pitch clamped to +-85 deg, sign flipped by state.invertY), moves at
// tokens.walkSpeed along the camera direction and the right vector, refuses
// a move whose target stands in the lake, clamps to terrainBounds, and
// returns the eye height over the ground. This suite pins, hermetically:
//  1. walking from the pinned shore (0, -36) toward the basin stops at the
//     water line: every accepted position has heightAt >= waterLevel and at
//     least one step is refused at the shore;
//  2. a run at the bounds never exits terrainBounds, in all four facings;
//  3. one step's horizontal displacement equals walkSpeed * dt within 1e-6,
//     single-axis and diagonal (the direction normalises);
//  4. pitch saturates at +-85 degrees and stays there under repeated deltas;
//  5. yaw is unbounded: it grows past +-4 pi and never wraps or clamps;
//  6. invertY flips the pitch sign, equal magnitude;
//  7. a step whose target is in the lake is refused: position holds and the
//     returned eye height is the ground under the held position;
//  8. zero dt and empty input leave the walker still, while look still turns;
//  9. the returned eye height tracks heightAt + eyeHeight after real moves;
// 10. createWalkState starts with invertY false (the settings ticket binds
//     persistence later).
//
// Hermetic: pure modules only (height.js, lake.js, tokens.js). No network.
// Run: node tests/walk.test.mjs
// ================================================================
import { createWalkState, stepWalk } from "../stillwater/src/walk.js";
import { heightAt, terrainBounds } from "../stillwater/src/height.js";
import { isInLake } from "../stillwater/src/lake.js";
import { tokens } from "../stillwater/src/design/tokens.js";

const waterLevel = tokens.waterLevel;
const RAD = Math.PI / 180;

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

const idleInput = () => ({
  forward: false, back: false, left: false, right: false, lookX: 0, lookY: 0,
});

// --- 1. the shore stop ------------------------------------------------------
// March from the pinned shore toward the basin (yaw pi faces +z, the LOOK_AT
// direction of the pinned frame) until the walker is refused twice running.
{
  const state = createWalkState(0, -36, Math.PI, 0);
  const input = idleInput();
  input.forward = true;
  let accepted = 0;
  let refused = 0;
  let refusalsInARow = 0;
  let allDry = true;
  let steps = 0;
  for (; steps < 6000 && refusalsInARow < 2; steps++) {
    const px = state.x;
    const pz = state.z;
    stepWalk(state, input, 0.02);
    if (Math.hypot(state.x - px, state.z - pz) > 1e-12) {
      accepted++;
      if (heightAt(state.x, state.z) < waterLevel - 1e-9) allDry = false;
      refusalsInARow = 0;
    } else {
      refused++;
      refusalsInARow++;
    }
  }
  check("walking from the shore toward the basin stops with dry ground only",
    accepted > 100 && allDry,
    `accepted=${accepted} allDry=${allDry} steps=${steps}`);
  check("at least one step is refused at the shore",
    refused > 0,
    `refused=${refused}`);
  check("the march actually reached the water line",
    isInLake(state.x, state.z + 1),
    `stopped at (${state.x.toFixed(2)}, ${state.z.toFixed(2)})`);
}

// --- 2. the bounds hold in every facing -------------------------------------
{
  let inside = true;
  let detail = "";
  for (const yaw of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
    const state = createWalkState(0, -36, yaw, 0);
    const input = idleInput();
    input.forward = true;
    for (let i = 0; i < 3000; i++) stepWalk(state, input, 0.05);
    if (state.x < terrainBounds.minX || state.x > terrainBounds.maxX
      || state.z < terrainBounds.minZ || state.z > terrainBounds.maxZ) {
      inside = false;
      detail = `yaw=${yaw.toFixed(2)} -> (${state.x}, ${state.z})`;
    }
    if (heightAt(state.x, state.z) < waterLevel) {
      inside = false;
      detail = `yaw=${yaw.toFixed(2)} ended in the lake`;
    }
  }
  check("a run at the bounds never exits terrainBounds (four facings)", inside, detail);
}

// --- 3. the step length is the token speed times dt -------------------------
{
  const dt = 0.001;
  const want = tokens.walkSpeed * dt;
  const state = createWalkState(0, -36, Math.PI, 0);
  const input = idleInput();
  input.forward = true;
  let px = state.x;
  let pz = state.z;
  stepWalk(state, input, dt);
  const straight = Math.hypot(state.x - px, state.z - pz);
  input.right = true;
  px = state.x;
  pz = state.z;
  stepWalk(state, input, dt);
  const diagonal = Math.hypot(state.x - px, state.z - pz);
  check("one step's horizontal displacement equals walkSpeed * dt",
    Math.abs(straight - want) < 1e-6,
    `straight=${straight} want=${want}`);
  check("a diagonal step keeps the same displacement (direction normalises)",
    Math.abs(diagonal - want) < 1e-6,
    `diagonal=${diagonal} want=${want}`);
}

// --- 4. pitch saturates at +-85 degrees -------------------------------------
{
  const state = createWalkState(0, -36, 0, 0);
  const input = idleInput();
  input.lookY = 1e6;
  stepWalk(state, input, 0.016);
  const down = state.pitch;
  stepWalk(state, input, 0.016);
  stepWalk(state, input, 0.016);
  const stillDown = state.pitch;
  input.lookY = -1e6;
  for (let i = 0; i < 6; i++) stepWalk(state, input, 0.016);
  const up = state.pitch;
  check("pitch saturates at -85 degrees and stays there",
    Math.abs(down + 85 * RAD) < 1e-12 && stillDown === down,
    `pitch=${down / RAD}`);
  check("pitch saturates at +85 degrees",
    Math.abs(up - 85 * RAD) < 1e-12,
    `pitch=${up / RAD}`);
}

// --- 5. yaw is unbounded ----------------------------------------------------
{
  const state = createWalkState(0, -36, 0, 0);
  const input = idleInput();
  input.lookX = 1000;
  let decreasing = true;
  for (let i = 0; i < 40; i++) {
    const before = state.yaw;
    stepWalk(state, input, 0.016);
    if (!(state.yaw < before)) decreasing = false;
  }
  check("yaw is unbounded: it keeps turning past +-4 pi",
    decreasing && state.yaw < -4 * Math.PI,
    `yaw=${state.yaw}`);
}

// --- 6. invertY flips the pitch sign ----------------------------------------
{
  const plain = createWalkState(0, -36, 0, 0);
  const flipped = createWalkState(0, -36, 0, 0);
  flipped.invertY = true;
  const input = idleInput();
  input.lookY = 500;
  stepWalk(plain, input, 0.016);
  stepWalk(flipped, input, 0.016);
  check("invertY flips the pitch sign at equal magnitude",
    plain.pitch < 0 && flipped.pitch > 0
      && Math.abs(plain.pitch + flipped.pitch) < 1e-12,
    `plain=${plain.pitch} flipped=${flipped.pitch}`);
}

// --- 7. a step into the lake is refused -------------------------------------
{
  const state = createWalkState(0, -36, Math.PI, 0);
  const input = idleInput();
  input.forward = true;
  // March to the first refusal, then probe one more step into the water.
  let guard = 0;
  while (guard++ < 6000) {
    const px = state.x;
    const pz = state.z;
    stepWalk(state, input, 0.02);
    if (Math.hypot(state.x - px, state.z - pz) <= 1e-12) break;
  }
  const heldX = state.x;
  const heldZ = state.z;
  const heldY = stepWalk(state, input, 0.02);
  // yaw pi faces +z: the probe ahead stands in the lake, the held spot stays dry.
  const aheadDry = heightAt(heldX, heldZ + 0.3) >= waterLevel;
  check("the walker stops at the lake edge: held ground dry, water ahead, step refused",
    state.x === heldX && state.z === heldZ
      && heightAt(heldX, heldZ) >= waterLevel
      && !aheadDry,
    `held=(${heldX.toFixed(2)}, ${heldZ.toFixed(2)}) heldDry=${heightAt(heldX, heldZ) >= waterLevel} aheadDry=${aheadDry}`);
  check("a refused step still returns the eye height over the held ground",
    Math.abs(heldY - (heightAt(heldX, heldZ) + tokens.eyeHeight)) < 1e-12,
    `heldY=${heldY}`);
}

// --- 8. stillness: zero dt, empty input --------------------------------------
{
  const state = createWalkState(0, -36, 0.3, 0.1);
  const input = idleInput();
  const eyeY = stepWalk(state, input, 0);
  check("zero dt with empty input leaves the walker where it stood",
    state.x === 0 && state.z === -36
      && Math.abs(eyeY - (heightAt(0, -36) + tokens.eyeHeight)) < 1e-12,
    `(${state.x}, ${state.z}) eyeY=${eyeY}`);
  input.lookX = 120;
  const yawBefore = state.yaw;
  stepWalk(state, input, 0);
  check("look turns the head even when dt is zero",
    state.yaw !== yawBefore && state.x === 0 && state.z === -36,
    `yaw=${state.yaw}`);
}

// --- 9. the eye height tracks the ground after real moves -------------------
{
  const state = createWalkState(0, -36, Math.PI, 0);
  const input = idleInput();
  input.forward = true;
  for (let i = 0; i < 300; i++) stepWalk(state, input, 0.02);
  const eyeY = stepWalk(state, input, 0.02);
  check("the returned eye height is heightAt + eyeHeight at the walked spot",
    Math.abs(eyeY - (heightAt(state.x, state.z) + tokens.eyeHeight)) < 1e-12,
    `eyeY=${eyeY} ground=${heightAt(state.x, state.z)}`);
}

// --- 10. the walk state defaults ---------------------------------------------
{
  const state = createWalkState(1, 2, 0.5, 0);
  check("createWalkState starts with invertY false",
    state.invertY === false && state.x === 1 && state.z === 2,
    JSON.stringify(state));
}

if (failed) console.error(`${failed} check(s) failed`);
else console.log("walk.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;