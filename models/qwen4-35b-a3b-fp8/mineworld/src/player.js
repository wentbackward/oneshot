// player.js — the first-person body: walk, jump, gravity and collision
// (ticket 305).
//
// The player is an axis-aligned box (PLAYER_HALF_WIDTH wide, PLAYER_HEIGHT
// tall) that collides with the integer block grid. Every integration step
// moves one axis at a time and resolves the box back onto the faces of the
// solid cells it entered, so the box never phases through a block. Vertical
// motion integrates in sub-steps no longer than VERTICAL_SUBSTEP, so even a
// long fall cannot tunnel through a one-block floor.
//
// One-block steps climb without jumping (STEP_HEIGHT): the hilly terrain is
// walkable. A face two or more blocks high stays a wall — walking into a
// hill side stops horizontal motion, the ticket's collision criterion. Hills
// of two or more blocks are still climbed by jumping where the terrain
// allows it, and falling stays falling: there is no step up in mid-air.
//
// The module is plain JavaScript: it imports the named constants from
// config.js and knows the world only through the isSolid(x, y, z)
// predicate the caller supplies, so node can test the physics headlessly.

import {
  WALK_SPEED,
  JUMP_SPEED,
  GRAVITY,
  PLAYER_HALF_WIDTH,
  PLAYER_HEIGHT,
  STEP_HEIGHT,
  MAX_FRAME_DT,
  VERTICAL_SUBSTEP,
  SUPPORT_PROBE,
  PITCH_CLAMP,
} from "./config.js";

// A hair of slack keeps exact boundary touches (standing flush on a block
// top, flush against a wall) from counting as overlap.
const EPS = 1e-6;

export function createPlayer({ isSolid, spawn, bounds }) {
  const state = {
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    vy: 0,
    yaw: spawn.yaw,
    pitch: 0,
    grounded: false,
  };

  const HALF = PLAYER_HALF_WIDTH;
  const HEIGHT = PLAYER_HEIGHT;

  // The first solid cell the box at (x, y, z) overlaps, or null. The box
  // spans [x-HALF, x+HALF) x [y, y+HEIGHT) x [z-HALF, z+HALF).
  function overlap(x, y, z) {
    const x0 = Math.floor(x - HALF + EPS);
    const x1 = Math.floor(x + HALF - EPS);
    const y0 = Math.floor(y + EPS);
    const y1 = Math.floor(y + HEIGHT - EPS);
    const z0 = Math.floor(z - HALF + EPS);
    const z1 = Math.floor(z + HALF - EPS);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cz = z0; cz <= z1; cz++) {
        for (let cx = x0; cx <= x1; cx++) {
          if (isSolid(cx, cy, cz)) return { cx, cy, cz };
        }
      }
    }
    return null;
  }

  // Resolve the box onto the faces of the solid cells it overlaps, after
  // `axis` moved by amount. One snap can leave a second cell embedded (a
  // mixed-height corner), so the loop repeats until the box is clear. The
  // four-iteration guard is the give-up contract: four snaps resolve every
  // placement the product makes (walking, jumping, falling, teleport); a
  // deeper embed would need a placement into solid geometry that leaves the
  // box spanning more than four mixed-height cells, which no path produces.
  // When the guard exhausts, the box stays where it is — the next step's
  // overlap check resolves again — rather than looping without bound.
  // Downward hits mark the player grounded.
  function resolveAxis(axis, amount) {
    for (let guard = 0; guard < 4; guard++) {
      const cell = overlap(state.x, state.y, state.z);
      if (!cell) return;
      if (axis === "y") {
        if (amount < 0) {
          state.y = cell.cy + 1 + EPS;
          state.vy = 0;
          state.grounded = true;
        } else {
          state.y = cell.cy - HEIGHT - EPS;
          state.vy = 0;
        }
      } else if (axis === "x") {
        state.x = amount > 0 ? cell.cx - HALF - EPS : cell.cx + 1 + HALF + EPS;
      } else {
        state.z = amount > 0 ? cell.cz - HALF - EPS : cell.cz + 1 + HALF + EPS;
      }
    }
  }

  // Vertical motion in sub-steps of at most VERTICAL_SUBSTEP, so a fast
  // fall cannot tunnel through a one-block floor. The surface absorbs the
  // rest of a step once contact lands.
  function moveVertical(amount) {
    if (amount === 0) return;
    const steps = Math.max(1, Math.ceil(Math.abs(amount) / VERTICAL_SUBSTEP));
    const piece = amount / steps;
    for (let i = 0; i < steps; i++) {
      state.y += piece;
      if (overlap(state.x, state.y, state.z)) {
        resolveAxis("y", piece);
        break;
      }
    }
  }

  // Horizontal motion on one axis. A wall blocks it — unless the body is
  // grounded and the blocking cell's top sits at most STEP_HEIGHT above the
  // feet and the lifted box fits (headroom checked): one-block steps then
  // climb, and the motion is kept. The snapped face absorbs the rest of the
  // step on this axis; the other axis keeps its own motion, so the box
  // slides along walls.
  function moveHorizontal(axis, amount) {
    if (amount === 0) return;
    state[axis] += amount;
    if (!overlap(state.x, state.y, state.z)) return;
    const blocking = overlap(state.x, state.y, state.z);
    const lift = blocking.cy + 1 - state.y;
    if (state.grounded && lift > EPS && lift <= STEP_HEIGHT) {
      const oldY = state.y;
      state.y = blocking.cy + 1 + EPS;
      if (!overlap(state.x, state.y, state.z)) return;
      state.y = oldY;
    }
    resolveAxis(axis, amount);
  }

  // Any solid cell directly beneath the feet marks the player grounded.
  function supported() {
    const y = Math.floor(state.y - SUPPORT_PROBE);
    const x0 = Math.floor(state.x - HALF + EPS);
    const x1 = Math.floor(state.x + HALF - EPS);
    const z0 = Math.floor(state.z - HALF + EPS);
    const z1 = Math.floor(state.z + HALF - EPS);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        if (isSolid(cx, y, cz)) return true;
      }
    }
    return false;
  }

  // One simulation step. input carries the held movement keys
  // { forward, back, left, right, jump }; look lives in applyLook().
  function update(dt, input) {
    const step = Math.min(dt, MAX_FRAME_DT);

    // Horizontal motion relative to yaw: forward is (-sin yaw, -cos yaw),
    // right is (cos yaw, -sin yaw). Diagonals are normalised so the speed
    // is the named constant in every direction.
    const sin = Math.sin(state.yaw);
    const cos = Math.cos(state.yaw);
    const f = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const r = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let mx = -sin * f + cos * r;
    let mz = -cos * f - sin * r;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    if (mx !== 0 || mz !== 0) {
      moveHorizontal("x", mx * WALK_SPEED * step);
      moveHorizontal("z", mz * WALK_SPEED * step);
    }

    // Jump when grounded; gravity accelerates the fall every frame.
    if (input.jump && state.grounded) {
      state.vy = JUMP_SPEED;
      state.grounded = false;
    }
    state.vy -= GRAVITY * step;

    state.grounded = false;
    moveVertical(state.vy * step);
    if (!state.grounded && state.vy <= 0 && supported()) state.grounded = true;

    // Containment: the player never leaves the world, whatever the path.
    state.x = Math.min(bounds.maxX, Math.max(bounds.minX, state.x));
    state.z = Math.min(bounds.maxZ, Math.max(bounds.minZ, state.z));
    if (state.y < 0) {
      state.y = 0;
      state.vy = 0;
      state.grounded = true;
    }
  }

  // Place the body exactly (respawn, setView): the vertical resolver heals
  // a placement inside a block on the next step.
  function teleport(x, y, z, yaw, pitch) {
    state.x = x;
    state.y = y;
    state.z = z;
    state.vy = 0;
    state.yaw = yaw;
    state.pitch = Math.min(PITCH_CLAMP, Math.max(-PITCH_CLAMP, pitch));
    state.grounded = false;
  }

  // True when the unit cell (x, y, z) overlaps this box — the break/place
  // ticket's refusal (ticket 309): a placement never lands inside the
  // player. The same EPS slack as overlap() keeps exact face contacts
  // (feet flush on a block top, box flush against a wall) from reading as
  // overlap: a cell the box merely touches stays placeable, a cell the
  // box enters is refused.
  function overlapsCell(x, y, z) {
    const x0 = state.x - HALF + EPS;
    const x1 = state.x + HALF - EPS;
    const y0 = state.y + EPS;
    const y1 = state.y + HEIGHT - EPS;
    const z0 = state.z - HALF + EPS;
    const z1 = state.z + HALF - EPS;
    return x0 < x + 1 && x1 > x && y0 < y + 1 && y1 > y && z0 < z + 1 && z1 > z;
  }

  return { state, update, teleport, overlapsCell };
}

// Apply a look delta: yaw accumulates without limit (looking around never
// stops at the screen edge); pitch clamps to ±PITCH_CLAMP.
export function applyLook(state, dYaw, dPitch) {
  state.yaw += dYaw;
  state.pitch = Math.min(PITCH_CLAMP, Math.max(-PITCH_CLAMP, state.pitch + dPitch));
}
