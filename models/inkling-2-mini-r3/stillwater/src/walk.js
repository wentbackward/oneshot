// Stillwater — walk: the first-person walker.
//
// createWalker(options) — the walker, the single source of truth for the
// position the camera follows. The walker reads the walker defaults, the
// world bounds, the lake and the ground — tokens.walker, tokens.world,
// tokens.lake and stillwater/src/terrain.js heightAt — and holds no
// WebGL, document or clock of its own.
//
// applyMove(direction, dt) — moves the walker along the facing direction
// derived from yaw (horizontal, never pitch): forward, back, strafe left/right
// booleans (assembled by the entry page from the WASD key state), speed
// tokens.walker.speed x dt. Diagonal input is normalised so the walker moves
// at walking speed. The walker stays on the ground and never enters the lake:
// a candidate position whose ground is below the token-file water level is
// rejected and the walker stays at the last land position. A position beyond
// the world edge is clamped to the world bounds.
//
// applyLook(movementX, movementY) — yaw accumulates movementX x sensitivity,
// and pitch accumulates movementY x sensitivity with the ±
// tokens.walker.pitchLimit clamp. Yaw never clamps and never stops; the
// sensitivity defaults to tokens.walker.sensitivity and is editable on the
// instance (the shell's entry-page wiring overwrites it live).
//
// camera() — the position the camera follows: x/z equal the walker's position
// and y equals heightAt(x, z) + tokens.walker.eyeHeight.
import { tokens } from "./tokens.js";
import { heightAt } from "./terrain.js";

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

export function createWalker(options = {}) {
  // The last position whose ground is at or above the water level. The
  // walker never leaves it — the lake clamp restores it on a rejected move.
  let lastLand = { x: options.x ?? 0, z: options.z ?? 60 };

  const walker = {
    x: lastLand.x,
    z: lastLand.z,
    yaw: options.yaw ?? 0,
    pitch: options.pitch ?? 0,
    sensitivity: options.sensitivity ?? tokens.walker.sensitivity,

    applyMove(direction = {}, dt = 0) {
      const forward = direction.forward ? 1 : 0;
      const back = direction.back ? 1 : 0;
      const strafeRight = direction.strafeRight ? 1 : 0;
      const strafeLeft = direction.strafeLeft ? 1 : 0;

      // Horizontal facing (yaw-derived, never pitch): forward = (-sin yaw, -cos yaw),
      // right = (cos yaw, -sin yaw).
      const sin = Math.sin(walker.yaw);
      const cos = Math.cos(walker.yaw);
      let mx = -sin * (forward - back) + cos * (strafeRight - strafeLeft);
      let mz = -cos * (forward - back) - sin * (strafeRight - strafeLeft);

      // Diagonal input stays at walking speed — normalise the diagonal.
      const magnitude = Math.hypot(mx, mz);
      if (magnitude > 1) {
        mx /= magnitude;
        mz /= magnitude;
      }

      const speed = tokens.walker.speed * dt;
      let nx = walker.x + mx * speed;
      let nz = walker.z + mz * speed;

      // The world edge is a hard clamp — never beyond the token-file bounds.
      nx = clamp(nx, tokens.world.minX, tokens.world.maxX);
      nz = clamp(nz, tokens.world.minZ, tokens.world.maxZ);

      // Never walk into the lake — a candidate whose ground is below the
      // water level is rejected and the walker stays at the last land position.
      if (heightAt(nx, nz) < tokens.lake.waterLevel) {
        nx = lastLand.x;
        nz = lastLand.z;
      } else {
        lastLand = { x: nx, z: nz };
      }

      walker.x = nx;
      walker.z = nz;
      return walker;
    },

    applyLook(movementX = 0, movementY = 0) {
      walker.yaw += movementX * walker.sensitivity;
      walker.pitch = clamp(
        walker.pitch + movementY * walker.sensitivity,
        -tokens.walker.pitchLimit,
        tokens.walker.pitchLimit
      );
      return walker;
    },

    camera() {
      return {
        x: walker.x,
        y: heightAt(walker.x, walker.z) + tokens.walker.eyeHeight,
        z: walker.z,
      };
    },
  };

  return walker;
}
