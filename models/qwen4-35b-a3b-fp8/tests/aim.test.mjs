// aim.test.mjs — ticket #309: the aim raycast, the pure heart of the
// break/place ticket. A ray from the camera centre walks the unit block
// grid cell by cell and stops at the first solid cell within the named
// reach; the cell it stops at, and the face it entered through, are what
// breaking and face-anchored placement consume. These unit tests pin the
// traversal itself — first-hit order, entered-face normals, the reach cut,
// zero direction components — against a fake world, so the maths is proven
// without a browser and without three. The on-screen half (the outline,
// the clicks, the hooks) is proven by break-place.test.mjs.
//
// Hermetic: pure node, nothing downloaded. Run from the sandbox folder:
//   node tests/aim.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { raycastCells } from "../mineworld/src/aim.js";
import { REACH } from "../mineworld/src/config.js";

// The named reach the product passes, imported from config.js so the suite
// and the product read one value and can never drift apart. The reach-cut
// clause brackets the shipped reach (a cell entry past it returns null, an
// entry inside it hits), so a reach change outside that bracket reddens the
// suite instead of shipping unnoticed.

// A fake world: the listed cells are solid, everything else air.
// raycastCells reads the grid only through cell(x, y, z), and out-of-range
// coordinates read as air, exactly like the product's store.
function worldWith(cells) {
  const solid = new Set(cells.map(([x, y, z]) => `${x},${y},${z}`));
  return { cell: (x, y, z) => (solid.has(`${x},${y},${z}`) ? 1 : 0) };
}

// Criterion: the ray selects the FIRST block within the reach. A +x ray
// from the middle of an empty row stops at the single solid cell and
// reports it with the face normal it entered through (the -x face).
test("aim: a ray along +x hits the first solid cell through its -x face", () => {
  const hit = raycastCells(worldWith([[3, 0, 0]]), 0.5, 0.5, 0.5, 1, 0, 0, REACH);
  assert.deepEqual(hit, { x: 3, y: 0, z: 0, nx: -1, ny: 0, nz: 0 });
});

// The mirrored direction enters through the +x face: the normal always
// points back the way the ray came, which is the face a placement anchors
// to.
test("aim: a ray along -x enters the hit cell through its +x face", () => {
  const hit = raycastCells(worldWith([[3, 0, 0]]), 5.5, 0.5, 0.5, -1, 0, 0, REACH);
  assert.deepEqual(hit, { x: 3, y: 0, z: 0, nx: 1, ny: 0, nz: 0 });
});

// Vertical rays enter through the bottom or top face.
test("aim: a ray along +y from below enters the hit cell through its -y face", () => {
  const hit = raycastCells(worldWith([[0, 0, 0]]), 0.5, -2.5, 0.5, 0, 1, 0, REACH);
  assert.deepEqual(hit, { x: 0, y: 0, z: 0, nx: 0, ny: -1, nz: 0 });
});

test("aim: a ray along -y from above enters the hit cell through its +y face", () => {
  const hit = raycastCells(worldWith([[0, 0, 0]]), 0.5, 2.5, 0.5, 0, -1, 0, REACH);
  assert.deepEqual(hit, { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0 });
});

// Criterion: the FIRST block wins — a nearer cell stops the ray before a
// farther one is ever read.
test("aim: the first solid cell along the ray wins over a farther one", () => {
  const hit = raycastCells(worldWith([[2, 0, 0], [4, 0, 0]]), 0.5, 0.5, 0.5, 1, 0, 0, REACH);
  assert.deepEqual(hit, { x: 2, y: 0, z: 0, nx: -1, ny: 0, nz: 0 });
});

// A parallel ray never meets the block: aiming past everything selects
// nothing, and the click then does nothing (break-place.test.mjs).
test("aim: a ray that passes every solid cell returns null", () => {
  const hit = raycastCells(worldWith([[0, 2, 0]]), 0.5, 0.5, 0.5, 1, 0, 0, REACH);
  assert.equal(hit, null);
});

// An empty world selects nothing.
test("aim: an empty world returns null", () => {
  assert.equal(raycastCells(worldWith([]), 0.5, 0.5, 0.5, 1, 1, 0, REACH), null);
});

// Criterion: "within a named reach" — a cell entered beyond the reach is
// not selected, a cell entered inside it is. The cut reads the entry
// distance of each cell, not its centre.
test("aim: a cell entered beyond the reach returns null, inside it hits", () => {
  const world = worldWith([[8, 0, 0]]); // entry at t = 7.5, past the reach
  assert.equal(raycastCells(world, 0.5, 0.5, 0.5, 1, 0, 0, REACH), null);
  const near = worldWith([[5, 0, 0]]); // entry at t = 4.5, inside the reach
  assert.deepEqual(raycastCells(near, 0.5, 0.5, 0.5, 1, 0, 0, REACH), {
    x: 5, y: 0, z: 0, nx: -1, ny: 0, nz: 0,
  });
});

// A zero direction component must not stall the walk: the diagonal ray
// steps on the axes that move and ignores the one that does not.
test("aim: zero direction components do not stall the traversal", () => {
  const world = worldWith([[1, 1, 0]]);
  // From (0.5, 0.5, 0.5) along (0.6, 0.8, 0): the y = 1 plane is crossed
  // at t = 0.625 (into cell (0, 1, 0), air), the x = 1 plane at t ≈ 0.833
  // (into the solid cell through its -x face).
  const hit = raycastCells(world, 0.5, 0.5, 0.5, 0.6, 0.8, 0, REACH);
  assert.deepEqual(hit, { x: 1, y: 1, z: 0, nx: -1, ny: 0, nz: 0 });
});

// The origin cell is checked first: a camera embedded in a block reports
// it with no entered face (a zero normal), which the placement refusal
// then declines — a placement never lands in a cell it cannot anchor to.
test("aim: a ray starting inside a solid cell reports it with a zero normal", () => {
  const hit = raycastCells(worldWith([[0, 0, 0]]), 0.5, 0.5, 0.5, 1, 0, 0, REACH);
  assert.deepEqual(hit, { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 });
});

// A ray that starts exactly on a grid plane and steps across it enters the
// next cell at t = 1 without skipping or double-reporting.
test("aim: a ray starting on a grid plane steps into the next cell cleanly", () => {
  const hit = raycastCells(worldWith([[1, 0, 0]]), 0.0, 0.5, 0.5, 1, 0, 0, REACH);
  assert.deepEqual(hit, { x: 1, y: 0, z: 0, nx: -1, ny: 0, nz: 0 });
});
