// aim.js — the aim ray: the first block the camera-centre ray meets within
// the named reach (ticket 309).
//
// Amanatides & Woo voxel traversal over the unit block grid: the ray steps
// cell to cell, each step crossing exactly one grid plane, so every cell
// the ray meets is visited once, in order, and the step that found it
// records the face it entered through — the outward normal of that face is
// what face-anchored placement anchors to. Out-of-bounds cells read as air
// (the world store's own contract), so a ray leaving the world finds
// nothing.
//
// The direction must be a unit vector: the boundary distances below are
// then true Euclidean distances, and the reach cuts the walk cleanly.
// camera.getWorldDirection() in three returns one.
//
// Plain ES module on the gate's node-reachable pattern: it imports only
// AIR from the world module, no three and no DOM, so tests/aim.test.mjs
// drives the traversal against a fake world with no browser.
import { AIR } from "./world.js";

// The traversal visits at most |dx| + |dy| + |dz| cells per unit of
// distance; with a unit direction that is at most 3 per block, so a walk
// bounded by the reach needs far fewer steps than this guard allows. The
// guard is the give-up contract for a malformed direction (a zero vector
// or a huge maxDistance), not a limit the product reaches.
const STEP_GUARD = (maxDistance) => 64 + Math.ceil(maxDistance) * 4;

// raycastCells(world, ox, oy, oz, dx, dy, dz, maxDistance)
// -> { x, y, z, nx, ny, nz } | null
//
// world is anything with cell(x, y, z): the product passes its block
// store. The origin cell is checked first (a camera embedded in a block
// reports it with the zero normal — the placement refusal then declines
// it, a placement never lands in a cell it cannot anchor to). Each step
// moves onto the next cell and records that cell's entered face: the
// stepped axis with the sign flipped, the normal pointing back the way the
// ray came. A cell counts as within the reach when the ray ENTERS it at a
// distance at or below maxDistance; the first solid cell met wins.
export function raycastCells(world, ox, oy, oz, dx, dy, dz, maxDistance) {
  let x = Math.floor(ox);
  let y = Math.floor(oy);
  let z = Math.floor(oz);
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
  // The distance to the next grid plane on each axis, and the distance
  // between consecutive planes. A zero component gets Infinity: it never
  // wins the step comparison, and the axis simply does not move.
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;
  let tMaxX = dx > 0 ? (x + 1 - ox) / dx : dx < 0 ? (x - ox) / dx : Infinity;
  let tMaxY = dy > 0 ? (y + 1 - oy) / dy : dy < 0 ? (y - oy) / dy : Infinity;
  let tMaxZ = dz > 0 ? (z + 1 - oz) / dz : dz < 0 ? (z - oz) / dz : Infinity;
  // The entered face of the current cell: the start cell has none.
  let nx = 0;
  let ny = 0;
  let nz = 0;

  const guard = STEP_GUARD(maxDistance);
  for (let step = 0; step < guard; step++) {
    if (world.cell(x, y, z) !== AIR) return { x, y, z, nx, ny, nz };
    // Step onto the cell across the nearest grid plane. Ties (a ray
    // grazing a corner) resolve x, then y, then z — deterministic, and a
    // measure-zero case the proofs avoid.
    if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
      if (tMaxX > maxDistance) return null;
      x += stepX;
      tMaxX += tDeltaX;
      nx = -stepX;
      ny = 0;
      nz = 0;
    } else if (tMaxY <= tMaxZ) {
      if (tMaxY > maxDistance) return null;
      y += stepY;
      tMaxY += tDeltaY;
      nx = 0;
      ny = -stepY;
      nz = 0;
    } else {
      if (tMaxZ > maxDistance) return null;
      z += stepZ;
      tMaxZ += tDeltaZ;
      nx = 0;
      ny = 0;
      nz = -stepZ;
    }
  }
  return null;
}