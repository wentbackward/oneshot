// worldops.js — break, place and switch blocks for MineWorld. Plain ESM, no
// browser or node APIs — the same code the browser renderer (main.js) and the
// tests (tests/worldops.test.mjs) share.
//
// The world is a grid of square columns (see worldgen.js). Column (gx, gy) spans
// world x, z in [gx - width/2, gx - width/2 + 1) and y in [0, height); its `blocks`
// array is top-first (index 0 = highest level), with one entry per cell, exact
// height long, cells whose block was broken are `null` (air). The renderer draws
// every non-null entry at world y = level + 0.5.
//
// Contract:
//   - cameraRay(player) — the ray through the camera centre (origin at eye height,
//     direction from yaw/pitch);
//   - raycastBlock(world, origin, direction) — the Amanatides & Woo grid DDA;
//     returns { gx, gy, level, normal } — the first solid cell the ray enters,
//     with the outward normal of the face it entered through (a tied-axis
//     edge/corner entry records the per-axis normals, e.g. (-1, 0, -1)), or null;
//   - breakBlock(world, hit) — removes exactly the aimed block (top cells above a
//     gap are trimmed; the column's height and its remaining blocks keep their
//     levels); returns the broken block descriptor, or null if the cell is not a
//     solid cell;
//   - placeBlock(world, hit, type) — places `type` in the cell adjacent along the
//     hit-face normal (the top face lands directly above the hit block); leaves
//     an occupied cell untouched; returns the placed block descriptor, or null;
//   - selectBlockType(current, code) — 1/2/3 (and Numpad1/2/3) select grass/dirt/
//     stone; any other code leaves the selection unchanged;
//   - collectBlockPositions(world) — the per-type list of world-space cell
//     centres (the exact input the renderer turns into instanced meshes).

import { GRASS, DIRT, STONE } from "./worldgen.js";
import { EYE_HEIGHT } from "./physics.js";

// Keys 1/2/3 select grass/dirt/stone. The keypad has the same mapping.
export const KEY_TO_TYPE = Object.freeze({
  Digit1: GRASS,
  Digit2: DIRT,
  Digit3: STONE,
  Numpad1: GRASS,
  Numpad2: DIRT,
  Numpad3: STONE,
});

const BLOCK_TYPES = Object.freeze(new Set([GRASS, DIRT, STONE]));

// A ray can cross at most the current highest level plus every column below it;
// the cap exists as a safety net for degenerate inputs.
const MAX_STEPS = 2048;

// The ray through the camera centre: origin at the eye height, direction from the
// player's yaw/pitch. Returns plain world-space { origin, direction }.
export function cameraRay(player) {
  const cosPitch = Math.cos(player.pitch);
  return {
    origin: { x: player.x, y: player.y + EYE_HEIGHT, z: player.z },
    direction: {
      x: -cosPitch * Math.sin(player.yaw),
      y: Math.sin(player.pitch),
      z: -cosPitch * Math.cos(player.yaw),
    },
  };
}

// The solid type in the cell (gx, gy, level), or null for air / out of bounds.
function solidCell(world, gx, gy, level) {
  if (gx < 0 || gy < 0 || gx >= world.width || gy >= world.depth || level < 0) return null;
  const col = world.columns[gy * world.width + gx];
  if (!col || col.x !== gx || col.y !== gy) return null;
  if (level >= col.height) return null;
  return col.blocks[col.height - 1 - level] ?? null;
}

// The world's highest solid level (every solid cell lies below it), or -1 when
// the world is empty — a ray heading up never needs to go above this.
function maxSolidLevel(world) {
  let max = -1;
  for (const col of world.columns) {
    if (col.height > max) max = col.height - 1;
  }
  return max;
}

// Amanatides & Woo grid traversal. `direction` is NOT required to be unit length —
// `t` is measured in units of that direction, so the comparisons stay valid.
// Returns { gx, gy, level, normal } or null. Grid spaces: gx/gy are column indices
// (x/z), level is the block row from the bottom, normal is in grid space
// (x/y/z → column-x / level / column-y).
export function raycastBlock(world, origin, direction) {
  if (!world || !origin || !direction) return null;
  const dx = direction.x;
  const dy = direction.y;
  const dz = direction.z;
  if (dx === 0 && dy === 0 && dz === 0) return null;

  const halfW = world.width / 2;
  const halfD = world.depth / 2;
  const halfLevel = 0; // blocks span [level, level + 1) exactly

  // Axis initials — tMax is in t-units (position = origin + t * direction).
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
  const tDeltaX = dx !== 0 ? 1 / Math.abs(dx) : Infinity;
  const tDeltaY = dy !== 0 ? 1 / Math.abs(dy) : Infinity;
  const tDeltaZ = dz !== 0 ? 1 / Math.abs(dz) : Infinity;

  let gx = Math.floor(origin.x + halfW);
  let gy = Math.floor(origin.z + halfD);
  let level = Math.floor(origin.y + halfLevel);

  let tMaxX = Infinity;
  if (dx > 0) tMaxX = (Math.floor(origin.x + halfW) + 1 - (origin.x + halfW)) / dx;
  else if (dx < 0) tMaxX = ((origin.x + halfW) - Math.floor(origin.x + halfW)) / (-dx);

  let tMaxY = Infinity;
  if (dy > 0) tMaxY = (Math.floor(origin.y + halfLevel) + 1 - (origin.y + halfLevel)) / dy;
  else if (dy < 0) tMaxY = ((origin.y + halfLevel) - Math.floor(origin.y + halfLevel)) / (-dy);

  let tMaxZ = Infinity;
  if (dz > 0) tMaxZ = (Math.floor(origin.z + halfD) + 1 - (origin.z + halfD)) / dz;
  else if (dz < 0) tMaxZ = ((origin.z + halfD) - Math.floor(origin.z + halfD)) / (-dz);

  // The camera must not be inside a solid block — that is a state the physics
  // module cannot prevent (a break while standing on the block being removed
  // happens before the ray is re-cast) — so the game shows no outline and
  // refuses actions instead of guessing at a face.
  if (solidCell(world, gx, gy, level)) return null;

  const highest = maxSolidLevel(world);
  for (let iter = 0; iter < MAX_STEPS; iter++) {
    const min = Math.min(tMaxX, tMaxY, tMaxZ);
    // A tie between tMax values (the ray crosses a grid edge or corner exactly)
    // steps ALL tied axes at once and enters the corner cell — the ray passes
    // through the corner point and never enters the intermediate cells a
    // single-axis step would land in, so those cells are never hit.
    const normal = { x: 0, y: 0, z: 0 };
    let stepped = false;
    if (stepX !== 0 && min === tMaxX) {
      gx += stepX; tMaxX += tDeltaX; normal.x = -stepX; stepped = true;
    }
    if (stepY !== 0 && min === tMaxY) {
      level += stepY; tMaxY += tDeltaY; normal.y = -stepY; stepped = true;
    }
    if (stepZ !== 0 && min === tMaxZ) {
      gy += stepZ; tMaxZ += tDeltaZ; normal.z = -stepZ; stepped = true;
    }
    if (!stepped) return null; // zero direction on every axis
    if (gx < 0 || gx >= world.width || gy < 0 || gy >= world.depth) continue; // out of the grid is air — keep walking the ray
    if (dy > 0 && level > highest) return null;   // above the tallest block, raying up
    if (dy < 0 && level < 0) return null;          // below the world, raying down
    const type = solidCell(world, gx, gy, level);
    if (type) return { gx, gy, level, normal };
  }
  return null;
}

// Remove exactly the aimed block. Returns the broken block { gx, gy, level, type }
// or null if the cell is not a solid cell (already air).
export function breakBlock(world, hit) {
  if (!world || !hit) return null;
  const { gx, gy, level } = hit;
  if (gx < 0 || gy < 0 || gx >= world.width || gy >= world.depth || level < 0) return null;
  const col = world.columns[gy * world.width + gx];
  if (!col || col.x !== gx || col.y !== gy) return null;
  if (level >= col.height) return null;
  const idx = col.height - 1 - level;
  const type = col.blocks[idx];
  if (type === null || type === undefined) return null;
  col.blocks[idx] = null;
  // Trim the top cells so the column always stays exact-height and its
  // blocks keep their levels (a gap survives only BELOW the top surface).
  while (col.blocks.length > 0 && col.blocks[0] === null) {
    col.blocks.shift();
    col.height -= 1;
  }
  return { gx, gy, level, type };
}

// Place `type` in the cell adjacent along the hit-face normal. Returns the placed
// block { gx, gy, level, type } or null if the cell is occupied, invalid or the
// normal is not a single unit axis (a DDA-style face).
export function placeBlock(world, hit, type) {
  if (!world || !hit || !BLOCK_TYPES.has(type)) return null;
  const { gx, gy, level } = hit;
  const n = hit.normal;
  if (!n) return null;
  const components = [n.x ?? 0, n.y ?? 0, n.z ?? 0];
  const nonZero = components.filter((c) => c !== 0);
  // A face normal is exactly one unit axis, with its sign pointing OUT of the hit block.
  if (nonZero.length !== 1 || Math.abs(nonZero[0]) !== 1) return null;
  const normalX = n.x ?? 0, normalY = n.y ?? 0, normalZ = n.z ?? 0;

  const targetGx = gx + normalX;
  const targetGy = gy + normalZ;
  const targetLevel = level + normalY;
  if (targetLevel < 0) return null;
  if (targetGx < 0 || targetGy < 0 || targetGx >= world.width || targetGy >= world.depth) return null;

  const col = world.columns[targetGy * world.width + targetGx];
  if (!col || col.x !== targetGx || col.y !== targetGy) return null;

  if (targetLevel < col.height) {
    // A gap inside the stack — fill it; a solid cell is left untouched.
    const idx = col.height - 1 - targetLevel;
    if (col.blocks[idx]) return null;
    col.blocks[idx] = type;
  } else {
    // Above the current top — grow the column directly above the top. A target
    // further up would leave air cells under the new block (physics surface =
    // targetLevel + 1 while nothing sits there), so the place is refused.
    if (targetLevel > col.height) return null;
    col.blocks.unshift(type);
    col.height += 1;
  }
  return { gx: targetGx, gy: targetGy, level: targetLevel, type };
}

// Keys 1/2/3 select grass/dirt/stone (and the keypad equivalents). Any other code
// leaves the selection unchanged — switch nothing.
export function selectBlockType(current, code) {
  const next = keyToType(code);
  if (!next) return current;
  return next;
}

function keyToType(code) {
  if (typeof code !== "string" || code.length === 0) return null;
  return KEY_TO_TYPE[code] ?? null;
}

// The renderer's exact input: world-space cell centres per block type.
export function collectBlockPositions(world) {
  const halfW = world.width / 2;
  const halfD = world.depth / 2;
  const positions = { grass: [], dirt: [], stone: [] };
  for (const col of world.columns) {
    for (let level = 0; level < col.height; level++) {
      const type = col.blocks[col.height - 1 - level];
      if (type === null || type === undefined) continue;
      (positions[type] = positions[type] || []).push({
        x: col.x + 0.5 - halfW,
        y: level + 0.5,
        z: col.y + 0.5 - halfD,
      });
    }
  }
  return positions;
}
