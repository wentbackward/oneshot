// Stillwater walker — the walk model.
//
// The walker is the avatar of the walk: a position, a heading and a
// look. WASD drives the position, the mouse drives the look. The speed
// and the eye height come from the token file (walkSpeed and
// eyeHeight); the position is clamped to the world bound of the token
// worldSize; and no step is taken inside the lake basin below the token
// waterLevel. The camera eye is the seeded height field heightAt(x, z)
// of assets/terrain.js plus the eye height.
//
// The model is DOM-free and deterministic: the scene feeds it dt and
// the held keys, and reads the state the camera needs.

import { tokens } from "./tokens.js";
import { heightAt } from "./terrain.js";

// Pitch clamp (radians) — the camera never flips over the top. The yaw
// is deliberately unbounded: the mouse may turn the view past the ±180°
// line, and only the pitch is clamped to the comfortable token range.
const MAX_PITCH = tokens.maxPitchDegrees * (Math.PI / 180);

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

// The heading direction of the walker in world (x, z) — forward, with
// yaw 0 facing north (−z, the direction the camera looks at yaw 0).
function heading(yaw) {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

// The right direction of the walker in world (x, z): the heading
// rotated a quarter turn clockwise (viewed from above), which is the
// camera's local +x when the camera faces the heading.
function right(yaw) {
  const h = heading(yaw);
  return { x: -h.z, z: h.x };
}

export function createWalker(start = {}) {
  const half = tokens.worldSize / 2;
  const state = {
    x: clamp(start.x ?? 0, -half, half),
    z: clamp(start.z ?? 0, -half, half),
    yaw: start.yaw ?? 0,
    pitch: clamp(start.pitch ?? 0, -MAX_PITCH, MAX_PITCH),
    // The settings the shell stores — the sensitivity is the camera
    // feel (radians per pixel), invertY flips the pitch direction.
    sensitivity: typeof start.sensitivity === "number" && start.sensitivity > 0
      ? start.sensitivity
      : tokens.defaults.mouseSensitivity,
    invertY: start.invertY === true,
  };

  // The camera eye in world space: the walker's position on the seeded
  // height field, plus the token eye height.
  function eyePosition() {
    return {
      x: state.x,
      y: heightAt(state.x, state.z) + tokens.eyeHeight,
      z: state.z,
    };
  }

  // Apply the mouse deltas (pixels) to the look. The mouse turns the
  // yaw and pitch; the deltas are clamped so the camera cannot flip.
  // With invertY the pitch direction is flipped — the setting is the
  // shell's stored preference.
  function look(yawDeltaPx, pitchDeltaPx) {
    state.yaw -= yawDeltaPx * state.sensitivity;
    const pitchDirection = state.invertY ? 1 : -1;
    state.pitch = clamp(state.pitch + pitchDirection * pitchDeltaPx * state.sensitivity, -MAX_PITCH, MAX_PITCH);
    return { yaw: state.yaw, pitch: state.pitch };
  }

  // Change the sensitivity (radians per pixel) and the invert-Y
  // preference in place — the shell applies the stored settings when
  // the user changes them.
  function setSensitivity(v) {
    state.sensitivity = typeof v === "number" && Number.isFinite(v) && v > 0 ? v : tokens.defaults.mouseSensitivity;
    return state.sensitivity;
  }

  function setInvertY(v) {
    state.invertY = v === true;
    return state.invertY;
  }

  // Advance the walk by dt seconds. input is { forward, back, left, right }
  // (booleans). A step moves the walker at the token walkSpeed along the
  // held direction; the position is clamped to the world bound and no
  // step is taken inside the lake basin below the token waterLevel.
  // Returns true if the position changed.
  function move(dt, input = {}) {
    const forward = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const stride = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (!forward && !stride) return false;
    const h = heading(state.yaw);
    const r = right(state.yaw);
    const mag = Math.hypot(forward, stride);
    const vx = ((forward * h.x + stride * r.x) / mag) * tokens.walkSpeed;
    const vz = ((forward * h.z + stride * r.z) / mag) * tokens.walkSpeed;
    const nx = clamp(state.x + vx * dt, -half, half);
    const nz = clamp(state.z + vz * dt, -half, half);
    if (heightAt(nx, nz) < tokens.waterLevel) return false;
    state.x = nx;
    state.z = nz;
    return true;
  }

  return {
    get x() { return state.x; },
    get z() { return state.z; },
    get yaw() { return state.yaw; },
    get pitch() { return state.pitch; },
    get sensitivity() { return state.sensitivity; },
    get invertY() { return state.invertY; },
    eyePosition,
    look,
    move,
    setSensitivity,
    setInvertY,
  };
}

export default createWalker;
