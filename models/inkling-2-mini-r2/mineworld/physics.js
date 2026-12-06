// physics.js — first-person physics for MineWorld. Plain ESM, no browser or node APIs.
//
// A world is a grid of square columns (see worldgen.js). Column (gx, gy) spans world
// x, z in [gx - width/2, gx - width/2 + 1) and blocks y from 0 up to `height`; the
// column's top-block surface is at world y = height. The world edges are a void:
// outside the grid there is no ground and the player falls.
//
// The player is a box of half-extent PLAYER_RADIUS around (x, z) whose feet are at
// height y, and it carries a vertical velocity vy. The physics contract
// (locked by tests/physics.test.mjs):
//   - gravity is applied every tick;
//   - a player resting on a column rests exactly on the column's top-block surface
//     and never goes below it in any step;
//   - Space while grounded launches the player (grounded only — no mid-air double jump);
//   - horizontal motion stops at a solid block and never penetrates it; a step up to
//     STEP_TOLERANCE blocks can be walked through (stepping onto a 1-block ledge),
//     anything higher blocks the way and the player must jump over it. While airborne
//     any column whose top is above the feet blocks too — a jump passing the jump
//     apex does not un-block a wall, so the player can never phase through it.
//
// The module is deliberately small and allocation-free in the hot path: the browser
// renderer (main.js) and the tests both use this exact code.

export const GRAVITY = 22;          // blocks/s^2
export const JUMP_VELOCITY = 7.5;   // blocks/s — clears a 1-block step, reaches ≈1.28 blocks
export const MOVE_SPEED = 4;        // blocks/s
export const PLAYER_RADIUS = 0.25;  // half-extent of the player's footprint
export const STEP_TOLERANCE = 1.0;  // blocks — how tall a step the player can walk up
export const EYE_HEIGHT = 1.6;      // eye height above the feet

export const NO_INPUT = Object.freeze({
  forward: false, back: false, left: false, right: false, jump: false,
});

export function createPlayer({ x = 0, y = 0, z = 0, yaw = 0, pitch = 0 } = {}) {
  return { x, y, z, yaw, pitch, vy: 0, grounded: false };
}

// Height of the column at grid (gx, gy), or null outside the grid. The world shape is
// documented as columns in row-major order (y outer, x inner), each carrying its own
// (x, y) grid coordinates, so the lookup is bounds-, coordinates- and order-safe.
export function columnHeightAt(world, gx, gy) {
  if (gx < 0 || gy < 0 || gx >= world.width || gy >= world.depth) return null;
  const col = world.columns[gy * world.width + gx];
  if (!col || col.x !== gx || col.y !== gy) return null;
  return col.height;
}

// The highest solid surface under the player's footprint: the maximum column height
// whose cell overlaps [x - r, x + r) x [z - r, z + r). -Infinity over the void.
export function groundSurfaceAt(world, x, z, r = PLAYER_RADIUS) {
  const halfW = world.width / 2;
  const halfD = world.depth / 2;
  const minGx = Math.floor(x - r + halfW);
  const maxGx = Math.floor(x + r + halfW);
  const minGz = Math.floor(z - r + halfD);
  const maxGz = Math.floor(z + r + halfD);
  let best = -Infinity;
  for (let gx = minGx; gx <= maxGx; gx++) {
    const cx0 = gx - halfW;
    const cx1 = cx0 + 1;
    if (cx1 <= x - r || cx0 >= x + r) continue;
    for (let gz = minGz; gz <= maxGz; gz++) {
      const cz0 = gz - halfD;
      const cz1 = cz0 + 1;
      if (cz1 <= z - r || cz0 >= z + r) continue;
      const h = columnHeightAt(world, gx, gz);
      if (h !== null && h > best) best = h;
    }
  }
  return best;
}

// Clamp the player's position along `axis` so the footprint never overlaps a column
// that blocks the way. Grounded, a ledge at most STEP_TOLERANCE above the feet is
// walkable (stepping up) and only a taller face blocks; airborne, ANY column whose
// top is above the feet blocks — the jump must not phase through a wall just because
// the apex rose above the tolerance margin. `feetY` is the pre-move (rest) height, so a
// 1-block ledge is read against the standing surface, never a value dipped by gravity.
// Axis-separated like the movement: x is resolved, then z, using the resolved x for
// the z pass.
function resolveAxis(player, world, axis, move, feetY, airborne) {
  if (move === 0) return;
  const r = PLAYER_RADIUS;
  const movedHalf = (axis === "x" ? world.width : world.depth) / 2;
  const otherHalf = (axis === "x" ? world.depth : world.width) / 2;
  const pos = axis === "x" ? player.x : player.z;
  const otherPos = axis === "x" ? player.z : player.x;
  const newPos = pos + move;

  const i0 = Math.floor(newPos - r + movedHalf);
  const i1 = Math.floor(newPos + r + movedHalf);
  const j0 = Math.floor(otherPos - r + otherHalf);
  const j1 = Math.floor(otherPos + r + otherHalf);

  let clamped = null;  // resolved position; null means the move is free
  for (let i = i0; i <= i1; i++) {
    const cx0 = i - movedHalf;
    const cx1 = cx0 + 1;
    if (cx1 <= newPos - r || cx0 >= newPos + r) continue;   // does not overlap the new footprint
    const curOverX = cx1 > pos - r && cx0 < pos + r;
    for (let j = j0; j <= j1; j++) {
      const cz0 = j - otherHalf;
      const cz1 = cz0 + 1;
      if (cz1 <= otherPos - r || cz0 >= otherPos + r) continue;   // does not overlap the footprint in the other axis
      const curOverZ = cz1 > otherPos - r && cz0 < otherPos + r;
      if (curOverX && curOverZ) continue;   // the player's current footprint overlaps this column: never resolve it out
      // i is the axis-cell index, j the other-axis cell index: in the z-axis pass i
      // is the depth (z) cell and j is the width (x) cell, so the lookup is transposed.
      const h = axis === "x" ? columnHeightAt(world, i, j) : columnHeightAt(world, j, i);
      if (h === null) continue;
      const blocked = airborne ? feetY < h : h > feetY + STEP_TOLERANCE;
      if (blocked) {
        // blocked ahead: hold the footprint clear of the face
        // move > 0: the player approaches from the left; keep it at the column's left face
        if (move > 0) {
          const limit = cx0 - r;
          clamped = clamped === null ? limit : Math.min(clamped, limit);
        } else {
          const limit = cx1 + r;
          clamped = clamped === null ? limit : Math.max(clamped, limit);
        }
      }
    }
  }
  if (clamped !== null) {
    if (axis === "x") player.x = clamped;
    else player.z = clamped;
  } else {
    if (axis === "x") player.x = newPos;
    else player.z = newPos;
  }
}

// Advance the player one tick by `dt` seconds. `input` is
// { forward, back, left, right, jump } — booleans. Returns the player (mutated).
export function step(player, input, world, dt) {
  if (dt <= 0) return player;

  // 1. Desired horizontal direction from the yaw-facing heading and the right vector.
  const fx = -Math.sin(player.yaw);
  const fz = -Math.cos(player.yaw);
  const rx = Math.cos(player.yaw);
  const rz = -Math.sin(player.yaw);
  let mx = 0;
  let mz = 0;
  if (input.forward) { mx += fx; mz += fz; }
  if (input.back)    { mx -= fx; mz -= fz; }
  if (input.right)   { mx += rx; mz += rz; }
  if (input.left)    { mx -= rx; mz -= rz; }
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  const move = MOVE_SPEED * dt;
  const dx = mx * move;
  const dz = mz * move;

  // 2. Jump — only when grounded (no double jump).
  if (input.jump && player.grounded) {
    player.vy = JUMP_VELOCITY;
    player.grounded = false;
  }

  // 3. Horizontal motion — axis separated, clamped against solid blocks, resolved
  //    against the pre-move (standing) feet so a 1-block step is read against the
  //    rest surface and a jump does not un-block a wall at mid-air.
  const feetY = player.y;
  const airborne = !player.grounded;
  resolveAxis(player, world, "x", dx, feetY, airborne);
  resolveAxis(player, world, "z", dz, feetY, airborne);

  // 4. Gravity is applied every tick.
  player.vy -= GRAVITY * dt;
  player.y += player.vy * dt;

  // 5. Ground: never below the highest surface under the footprint.
  const surface = groundSurfaceAt(world, player.x, player.z, PLAYER_RADIUS);
  if (player.y < surface) {
    player.y = surface;
    player.vy = 0;
    player.grounded = true;
  } else {
    player.grounded = Math.abs(player.y - surface) < 1e-4 && player.vy <= 0;
  }
  return player;
}
