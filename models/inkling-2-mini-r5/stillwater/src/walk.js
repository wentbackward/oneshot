// stillwater/src/walk.js — the walker: one step of look, move and ground.
//
// Pure ES module: no three.js, no DOM. The scene wires it (scene.js); the
// tests drive it (tests/walk.test.mjs). Every shared number is imported,
// never restated: heightAt and terrainBounds from height.js, the lake rule
// from lake.js (isInLake — the one statement of heightAt < waterLevel), and
// the walk speed and eye height from the token file.
//
// Conventions (the three.js YXZ camera's own basis, so the scene can hand the
// state to camera.rotation without a conversion):
//  - yaw 0 faces -z; the forward vector on the ground is (-sin yaw, -cos yaw);
//  - the right vector is (cos yaw, -sin yaw);
//  - pitch is positive up, clamped to +-MAX_PITCH_DEG (the ticket's pin);
//  - yaw is unbounded: turning never wraps or stops;
//  - mouse deltas arrive as input.lookX / input.lookY in pixels; the scene
//    zeroes them after each step (stepWalk reads, never writes, the input).
//
// A move whose target stands in the lake is refused whole: the walker holds
// the last dry spot instead of sliding along the shore. Positions clamp to
// terrainBounds. The step returns the eye height, heightAt + eyeHeight, over
// the resulting position — the ground follower of the PRD's Movement row.

import { heightAt, terrainBounds } from "./height.js";
import { isInLake } from "./lake.js";
import { tokens } from "./design/tokens.js";

const RAD = Math.PI / 180;

// The ticket's pitch pin: +-85 degrees, so the look never flips over the pole.
export const MAX_PITCH_DEG = 85;

// Construction tolerance, named here once (lake.js precedent): radians of
// look per pixel of mouse delta. The settings ticket (ticket 288) owns a
// sensitivity knob and persistence later; until then the look is 1:1 at this
// fixed rate, and invertY (state.js) is the only signed lever.
export const LOOK_RAD_PER_PIXEL = 0.0022;

const MAX_PITCH = MAX_PITCH_DEG * RAD;

// The mutable walk state: position on the ground plane plus the look angles,
// and the invert-Y flag the settings ticket will bind. Created by the scene
// from the boot pose; stepWalk mutates it in place (no allocation per frame).
export function createWalkState(x, z, yaw, pitch) {
  return { x, z, yaw, pitch, invertY: false };
}

const clampPitch = (pitch) => Math.min(MAX_PITCH, Math.max(-MAX_PITCH, pitch));

// One step of the walk. `input` carries the held keys (forward/back/left/
// right) and the mouse deltas since the last step (lookX/lookY, pixels).
// Returns the eye height over the resulting position. dt <= 0 or a non-
// finite dt turns the body but never moves it.
export function stepWalk(state, input, dt) {
  // --- look: yaw unbounded, pitch clamped, invertY flips the pitch sign ---
  const flip = state.invertY ? -1 : 1;
  state.yaw -= input.lookX * LOOK_RAD_PER_PIXEL;
  state.pitch = clampPitch(state.pitch - flip * input.lookY * LOOK_RAD_PER_PIXEL);

  // --- move: the token speed along the camera basis, normalised so a
  // diagonal step covers the same ground as a single axis ---
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const forward = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
  const strafe = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (step > 0 && (forward !== 0 || strafe !== 0)) {
    let dx = -Math.sin(state.yaw) * forward + Math.cos(state.yaw) * strafe;
    let dz = -Math.cos(state.yaw) * forward - Math.sin(state.yaw) * strafe;
    const len = Math.hypot(dx, dz);
    dx /= len;
    dz /= len;
    const nx = state.x + dx * tokens.walkSpeed * step;
    const nz = state.z + dz * tokens.walkSpeed * step;
    // The lake-edge predicate: the shared rule, never a restated number. A
    // wet target refuses the whole step; the walker holds the dry spot.
    if (!isInLake(nx, nz)) {
      state.x = Math.min(terrainBounds.maxX, Math.max(terrainBounds.minX, nx));
      state.z = Math.min(terrainBounds.maxZ, Math.max(terrainBounds.minZ, nz));
    }
  }

  return heightAt(state.x, state.z) + tokens.eyeHeight;
}
