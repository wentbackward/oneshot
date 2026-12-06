#!/usr/bin/env node
// tests/worldops.test.mjs — break/place/switch world operations for MineWorld,
// hermetic (node only, no I/O, no network, no THREE).
//
// Covers the acceptance criteria for "Break, place and switch blocks; show HUD":
//   - a ray through the camera centre selects the aimed block (and the face it entered through);
//   - a left-click breaks exactly that block — the live world and the renderer's
//     position list lose it, neighbouring blocks are untouched;
//   - a right-click places the selected block in the cell adjacent along the hit-face
//     normal (on the top face it lands directly above the hit block), carrying the
//     selected type, and leaves an occupied cell untouched;
//   - keys 1/2/3 select grass/dirt/stone; unmapped keys change nothing.
//
// Run: node tests/worldops.test.mjs
import {
  cameraRay,
  raycastBlock,
  breakBlock,
  placeBlock,
  selectBlockType,
  collectBlockPositions,
} from "../mineworld/worldops.js";
import { createPlayer, step, EYE_HEIGHT, NO_INPUT } from "../mineworld/physics.js";

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok   - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

// Synthetic world: rows are depth (gy), columns are width (gx). Column (gx, gy) spans
// world x, z in [gx - width/2, gx - width/2 + 1) and y in [0, height). Blocks are
// top-first: grass at the top, stone at the bottom, dirt between.
function makeWorld(rows) {
  const depth = rows.length;
  const width = rows[0].length;
  const columns = [];
  for (let gy = 0; gy < depth; gy++) {
    for (let gx = 0; gx < width; gx++) {
      const h = rows[gy][gx];
      const blocks = [];
      for (let level = h - 1; level >= 0; level--) {
        if (level === h - 1) blocks.push("grass");
        else if (level === 0) blocks.push("stone");
        else blocks.push("dirt");
      }
      columns.push({ x: gx, y: gy, height: h, blocks });
    }
  }
  return { seed: 0, width, depth, columns };
}

function columnAt(world, gx, gy) {
  return world.columns[gy * world.width + gx];
}
function snapshotColumns(world) {
  return world.columns.map((c) => JSON.stringify({ x: c.x, y: c.y, height: c.height, blocks: c.blocks }));
}
function neighboursUntouched(world, before, keepGx, keepGy) {
  const after = snapshotColumns(world);
  after.forEach((row, i) => {
    const wx = i % world.width, wz = Math.floor(i / world.width);
    if (wx === keepGx && wz === keepGy) return; // the column we modified
    assert(row === before[i], `column (${wx}, ${wz}) changed unexpectedly`);
  });
}

const ROWS = [
  [3, 3, 3, 3],
  [3, 3, 3, 3],
  [1, 1, 1, 1],
  [1, 1, 1, 1],
];

// ---- camera ray + raycast ----------------------------------------------------
check("cameraRay centres on the camera, looking along yaw/pitch", () => {
  const player = createPlayer({ x: 0.2, y: 3, z: -0.2, yaw: 0, pitch: 0 });
  const { origin, direction } = cameraRay(player);
  assert(Math.abs(origin.x - 0.2) < 1e-12 && Math.abs(origin.y - (3 + EYE_HEIGHT)) < 1e-12 && Math.abs(origin.z - (-0.2)) < 1e-12,
    `origin ${JSON.stringify(origin)} is not at the camera centre`);
  assert(Math.abs(direction.x) < 1e-12 && Math.abs(direction.y) < 1e-12 && Math.abs(direction.z + 1) < 1e-12,
    `direction ${JSON.stringify(direction)} is not straight ahead (yaw=0, pitch=0)`);
});

check("cameraRay looks down/up with pitch and around with yaw", () => {
  const down = cameraRay(createPlayer({ x: 0, y: 0, z: 0, yaw: 0, pitch: -Math.PI / 2 }));
  assert(Math.abs(down.direction.y + 1) < 1e-12, `pitch -90deg does not look straight down: ${JSON.stringify(down.direction)}`);
  const yawed = cameraRay(createPlayer({ x: 0, y: 0, z: 0, yaw: Math.PI / 2, pitch: 0 }));
  assert(Math.abs(yawed.direction.x + 1) < 1e-12 && Math.abs(yawed.direction.z) < 1e-12,
    `yaw +90deg does not look along -x: ${JSON.stringify(yawed.direction)}`);
});

check("a ray through the camera centre selects the aimed block (looking down at a column)", () => {
  const world = makeWorld(ROWS);
  // Player directly over column (2, 1), standing 5 blocks above it; pitch = -90deg → straight down.
  const player = createPlayer({ x: 0.5, y: 5, z: -0.5, yaw: 0, pitch: -Math.PI / 2 });
  const { origin, direction } = cameraRay(player);
  const hit = raycastBlock(world, origin, direction);
  assert(hit, "ray hit nothing");
  assert(hit.gx === 2 && hit.gy === 1 && hit.level === 2,
    `hit ${JSON.stringify(hit)} — expected the top block of column (2, 1) at level 2`);
  assert(hit.normal.x === 0 && hit.normal.y === 1 && hit.normal.z === 0,
    `normal ${JSON.stringify(hit.normal)} is not the top face (0, 1, 0)`);
});

check("a sideways ray hits the face it entered through", () => {
  // Column (0, 1) is 1-high (empty at level 1); column (1, 1) is 3-high.
  // Origin cell (0, 1) at level 1 is air; the ray travels +x and enters
  // column (1, 1) at level 1 through its -x face.
  const world = makeWorld([
    [3, 3, 3, 3],
    [1, 3, 3, 3],
    [1, 1, 1, 1],
    [1, 1, 1, 1],
  ]);
  const hit = raycastBlock(world, { x: -1.5, y: 1.5, z: -0.5 }, { x: 1, y: 0, z: 0 });
  assert(hit, "ray hit nothing");
  assert(hit.gx === 1 && hit.gy === 1 && hit.level === 1,
    `hit ${JSON.stringify(hit)} — expected the dirt block of column (1, 1)`);
  assert(hit.normal.x === -1 && hit.normal.y === 0 && hit.normal.z === 0,
    `normal ${JSON.stringify(hit.normal)} is not the -x entry face`);
});

check("a ray heading at the sky, below the world or past the grid edge returns null", () => {
  const world = makeWorld(ROWS);
  assert(raycastBlock(world, { x: 0.5, y: 20, z: -0.5 }, { x: 0, y: 1, z: 0 }) === null, "looking up from above hit something");
  assert(raycastBlock(world, { x: 0.5, y: -2, z: -0.5 }, { x: 0, y: -1, z: 0 }) === null, "looking down below the world hit something");
  assert(raycastBlock(world, { x: 0.5, y: 1.5, z: 6 }, { x: 0, y: 0, z: 1 }) === null, "pointing past the grid edge hit something");
  assert(raycastBlock(world, { x: 0.5, y: 1.5, z: -0.5 }, { x: 0, y: 0, z: 0 }) === null, "a zero ray hit something");
});

check("a camera sitting inside a block returns null (nothing to break)", () => {
  const world = makeWorld(ROWS);
  // Column (2, 1) spans world x in [0, 1), z in [-1, 0); level 1 is dirt.
  assert(raycastBlock(world, { x: 0.5, y: 1.5, z: -0.5 }, { x: 0, y: 0, z: 1 }) === null,
    "a camera inside a solid cell produced an aimed block");
});

check("a camera outside the grid still selects the aimed block (horizontal ray through the rim)", () => {
  // The player walked off the void edge: the camera sits 1.5 cells past the
  // rim (2-wide world, half-width 1), but the ray is aimed at the rim — the
  // gap at level 1 of column 0 is only an air cell the ray crosses.
  const world = makeWorld([[3, 3], [3, 3]]);
  breakBlock(world, { gx: 0, gy: 0, level: 1 }); // gap at level 1 of column 0
  const hit = raycastBlock(world, { x: -2.5, y: 1.5, z: -0.5 }, { x: 1, y: 0, z: 0 });
  assert(hit, "ray hit nothing");
  assert(hit.gx === 1 && hit.gy === 0 && hit.level === 1,
    `hit ${JSON.stringify(hit)} — expected the dirt block of column (1, 0) via the -x face`);
  assert(hit.normal.x === -1 && hit.normal.y === 0 && hit.normal.z === 0,
    `normal ${JSON.stringify(hit.normal)} is not the -x entry face`);
});

check("a camera outside the grid still selects the aimed block (diagonal ray through the rim)", () => {
  // Same rim scene, but the ray travels diagonally (non-45°, so its x/z steps do
  // not tie) across the rim — it crosses the out-of-grid cells and the air gap
  // before landing on column (0, 1), entered through the -x face. (A 45° ray
  // ties its x/z steps to exact grid corners; see the exact-corner tests below.)
  const world = makeWorld([[3, 3], [3, 3]]);
  breakBlock(world, { gx: 0, gy: 0, level: 1 }); // gap at level 1 of column 0
  const hit = raycastBlock(world, { x: -2.5, y: 1.5, z: -0.5 }, { x: 1, y: 0, z: 0.5 });
  assert(hit, "ray hit nothing");
  assert(hit.gx === 0 && hit.gy === 1 && hit.level === 1,
    `hit ${JSON.stringify(hit)} — expected the dirt block of column (0, 1)`);
  assert(hit.normal.x === -1 && hit.normal.y === 0 && hit.normal.z === 0,
    `normal ${JSON.stringify(hit.normal)} is not the -x entry face`);
});


check("an exact-corner ray (x/z tie) enters the corner cell, not the intermediate cell", () => {
  // 2x2 world, camera inside cell (0, 0) at level 1 (the grass there is broken,
  // so the level-1 cell is air). The ray travels (1, 0, 1) at 45°, crossing the
  // x=0/z=0 grid corner at t=0.5: the ray passes through the corner point and
  // enters cell (1, 1) — never the intermediate cells (1, 0) and (0, 1).
  const world = makeWorld([[2, 2], [2, 2]]);
  breakBlock(world, { gx: 0, gy: 0, level: 1 }); // air at level 1 of cell (0, 0)
  const hit = raycastBlock(world, { x: -0.5, y: 1.5, z: -0.5 }, { x: 1, y: 0, z: 1 });
  assert(hit, "ray hit nothing");
  assert(hit.gx === 1 && hit.gy === 1 && hit.level === 1,
    `hit ${JSON.stringify(hit)} — expected the grass of column (1, 1), entered through the corner`);
  assert(hit.normal.x === -1 && hit.normal.y === 0 && hit.normal.z === -1,
    `normal ${JSON.stringify(hit.normal)} is not the corner entry (-1, 0, -1)`);
  assert(placeBlock(world, hit, "grass") === null,
    "placeBlock placed a block along an ambiguous corner entry");
});

check("an exact-corner ray never reports a hit from a cell the ray never enters", () => {
  // The intermediate cell (1, 0) is solid (grass at level 1); the corner cell
  // (1, 1) is air — the ray enters the corner cell first and never the
  // intermediate cell, so the ray must report nothing (it keeps walking out of
  // the grid instead of returning the intermediate cell's hit).
  const world = makeWorld([[2, 2], [2, 2]]);
  breakBlock(world, { gx: 0, gy: 0, level: 1 }); // air at level 1 of cell (0, 0)
  breakBlock(world, { gx: 1, gy: 1, level: 1 });  // air at level 1 of cell (1, 1)
  const before = snapshotColumns(world);
  const hit = raycastBlock(world, { x: -0.5, y: 1.5, z: -0.5 }, { x: 1, y: 0, z: 1 });
  assert(hit === null,
    `ray walked through no solid cell but reported a hit: ${JSON.stringify(hit)}`);
  assert(JSON.stringify(snapshotColumns(world)) === JSON.stringify(before), "the world changed");
});

// ---- break -------------------------------------------------------------------
check("a left-click breaks exactly the aimed block (live world and renderer lose it, neighbours untouched)", () => {
  const world = makeWorld(ROWS);
  const before = snapshotColumns(world);
  const hit = raycastBlock(world, { x: 0.5, y: 8, z: -0.5 }, { x: 0, y: -1, z: 0 });
  assert(hit, "ray hit nothing");
  assert(hit.gx === 2 && hit.gy === 1 && hit.level === 2,
    `ray pointed at ${JSON.stringify(hit)} — expected the top of column (2, 1)`);
  const result = breakBlock(world, hit);
  assert(result, "breakBlock refused a solid block");
  assert(result.type === "grass" && result.gx === 2 && result.gy === 1 && result.level === 2,
    `broken block was ${JSON.stringify(result)} — expected grass at level 2 in column (2, 1)`);
  const col = columnAt(world, 2, 1);
  assert(col.height === 2, `column (2, 1) height is ${col.height} after the top block broke (expected 2)`);
  assert(col.blocks.length === 2 && col.blocks[0] === "dirt" && col.blocks[1] === "stone",
    `column (2, 1) blocks are ${JSON.stringify(col.blocks)} after the top break`);
  neighboursUntouched(world, before, 2, 1);
  // the renderer's position list lost the broken block
  const remaining = collectBlockPositions(world);
  assert(remaining.grass.length === 15, `renderer still shows ${remaining.grass.length} grass, expected 15`);
  assert(remaining.dirt.length === 8, `renderer shows ${remaining.dirt.length} dirt, expected 8`);
  assert(remaining.stone.length === 8, `renderer shows ${remaining.stone.length} stone, expected 8`);
});

check("breaking a middle block leaves a gap, keeps the blocks above and below, neighbours untouched", () => {
  const world = makeWorld(ROWS);
  const before = snapshotColumns(world);
  const result = breakBlock(world, { gx: 2, gy: 1, level: 1 }); // dirt at level 1
  assert(result, "breakBlock refused the middle block");
  assert(result.type === "dirt", `broken block type was ${result.type}`);
  const col = columnAt(world, 2, 1);
  assert(col.height === 3, `column height ${col.height} — a middle break must not change it`);
  assert(col.blocks[0] === "grass" && col.blocks[1] === null && col.blocks[2] === "stone",
    `column blocks are ${JSON.stringify(col.blocks)} — expected grass, gap, stone`);
  neighboursUntouched(world, before, 2, 1);
  const positions = collectBlockPositions(world);
  assert(positions.grass.length === 16, `renderer shows ${positions.grass.length} grass, expected 16`);
  assert(positions.stone.length === 8, `renderer shows ${positions.stone.length} stone, expected 8`);
  assert(positions.dirt.length === 7, `renderer shows ${positions.dirt.length} dirt, expected 7`);
});

check("breaking every block empties the column (height 0)", () => {
  const world = makeWorld(ROWS);
  breakBlock(world, { gx: 0, gy: 0, level: 2 });
  breakBlock(world, { gx: 0, gy: 0, level: 1 });
  breakBlock(world, { gx: 0, gy: 0, level: 0 });
  const col = columnAt(world, 0, 0);
  assert(col.height === 0 && col.blocks.length === 0, `column (0, 0) is not empty: ${JSON.stringify(col)}`);
});

check("breaking an already-empty cell is refused, not a silent no-op", () => {
  const world = makeWorld(ROWS);
  breakBlock(world, { gx: 2, gy: 1, level: 2 }); // top grass
  const before = snapshotColumns(world);
  assert(breakBlock(world, { gx: 2, gy: 1, level: 2 }) === null, "breakBlock re-broke the empty top cell");
  assert(JSON.stringify(snapshotColumns(world)) === JSON.stringify(before), "the empty-cell break mutated the world");
});

check("breaking the block under a player turns that column into a void (the player falls through)", () => {
  const world = makeWorld([[3, 3], [3, 3]]);
  // column (1, 0) spans world x in [0, 1), z in [-1, 0).
  const player = createPlayer({ x: 0.5, y: 3, z: -0.5 });
  step(player, NO_INPUT, world, 1 / 60);
  assert(player.grounded && Math.abs(player.y - 3) < 1e-3, `player did not rest on the 3-high column: y=${player.y}`);
  breakBlock(world, { gx: 1, gy: 0, level: 2 }); // grass
  breakBlock(world, { gx: 1, gy: 0, level: 1 }); // dirt
  breakBlock(world, { gx: 1, gy: 0, level: 0 }); // stone
  assert(columnAt(world, 1, 0).height === 0, "the column should be empty after the final break");
  const rest = player.y;
  for (let i = 0; i < 30; i++) step(player, NO_INPUT, world, 1 / 60);
  assert(player.y < rest - 0.5, `player did not fall into the void: y=${player.y} (rest ${rest})`);
});

// ---- place --------------------------------------------------------------------
check("a right-click on the top face places the selected block directly above the hit block", () => {
  const world = makeWorld(ROWS);
  const before = snapshotColumns(world);
  const hit = raycastBlock(world, { x: 0.5, y: 8, z: -0.5 }, { x: 0, y: -1, z: 0 });
  assert(hit, "ray hit nothing");
  const result = placeBlock(world, hit, "stone");
  assert(result, "placeBlock refused a legal cell");
  assert(result.type === "stone" && result.gx === 2 && result.gy === 1 && result.level === 3,
    `placed block was ${JSON.stringify(result)} — expected stone at level 3 in column (2, 1)`);
  const col = columnAt(world, 2, 1);
  assert(col.height === 4, `column (2, 1) height is ${col.height}, expected 4`);
  assert(col.blocks[0] === "stone" && col.blocks[1] === "grass" && col.blocks[2] === "dirt" && col.blocks[3] === "stone",
    `column blocks are ${JSON.stringify(col.blocks)} — expected the placed stone on top of the grass`);
  neighboursUntouched(world, before, 2, 1);
  const positions = collectBlockPositions(world);
  assert(positions.stone.length === 9, `renderer shows ${positions.stone.length} stone, expected 9`);
  assert(positions.stone.some((p) => Math.abs(p.y - 3.5) < 1e-9 && Math.abs(p.x - 0.5) < 1e-9 && Math.abs(p.z - (-0.5)) < 1e-9),
    "the placed stone is not drawn above column (2, 1)");
});

check("a right-click on a side face places in the neighbouring column, carrying the selected type", () => {
  // Column (0, 1) is 1-high (empty at level 1); column (1, 1) is 3-high.
  const world = makeWorld([
    [3, 3, 3, 3],
    [1, 3, 3, 3],
    [1, 1, 1, 1],
    [1, 1, 1, 1],
  ]);
  const before = snapshotColumns(world);
  const hit = raycastBlock(world, { x: -1.5, y: 1.5, z: -0.5 }, { x: 1, y: 0, z: 0 });
  assert(hit, "ray hit nothing");
  assert(hit.gx === 1 && hit.gy === 1 && hit.level === 1 && hit.normal.x === -1,
    `hit ${JSON.stringify(hit)} — expected dirt of column (1, 1) via the -x entry face`);
  const result = placeBlock(world, hit, "dirt");
  assert(result, "placeBlock refused a legal neighbouring cell");
  assert(result.type === "dirt" && result.gx === 0 && result.gy === 1 && result.level === 1,
    `placed block was ${JSON.stringify(result)} — expected dirt at level 1 in column (0, 1)`);
  const col = columnAt(world, 0, 1);
  assert(col.height === 2 && col.blocks[0] === "dirt" && col.blocks[1] === "grass",
    `column (0, 1) blocks after place are ${JSON.stringify(col.blocks)}`);
  neighboursUntouched(world, before, 0, 1);
  const positions = collectBlockPositions(world);
  const inColumn = positions.dirt.filter((p) => Math.abs(p.x - (-1.5)) < 1e-9 && Math.abs(p.z - (-0.5)) < 1e-9);
  assert(inColumn.length === 1 && Math.abs(inColumn[0].y - 1.5) < 1e-9,
    `renderer shows ${JSON.stringify(positions.dirt)} — expected one dirt block in column (0, 1)`);
});

check("a right-click on a side face well above a short neighbour refuses the grow (no floating block)", () => {
  // Column (0, 0) is 2-high; the hit is on column (1, 0) at level 4 (a side face).
  // The adjacent cell would sit at level 4 — above the 2-high column, leaving two
  // hole cells below the new block (physics surface = 5 while nothing sits there).
  const world = makeWorld([[2, 5], [2, 5]]);
  const before = snapshotColumns(world);
  const result = placeBlock(world, { gx: 1, gy: 0, level: 4, normal: { x: -1, y: 0, z: 0 } }, "stone");
  assert(result === null, `placeBlock placed into a floating cell: ${JSON.stringify(result)}`);
  assert(JSON.stringify(snapshotColumns(world)) === JSON.stringify(before), "the world changed");
  assert(collectBlockPositions(world).stone.length === 4, "a stone block appeared above the short column");
});

check("a right-click leaves an occupied cell untouched instead of overwriting it", () => {
  const world = makeWorld(ROWS);
  const before = snapshotColumns(world);
  // Hit the dirt block at level 1 of column (2, 1) with the normal pointing up —
  // the adjacent cell is level 2 (grass), occupied.
  assert(placeBlock(world, { gx: 2, gy: 1, level: 1, normal: { x: 0, y: 1, z: 0 } }, "stone") === null,
    "placeBlock overwrote an occupied cell");
  assert(JSON.stringify(snapshotColumns(world)) === JSON.stringify(before), "the occupied cell was changed");
  assert(collectBlockPositions(world).stone.length === 8, "a stone block appeared");
});

check("breaking then placing refills the gap with the selected type, in the same cell", () => {
  const world = makeWorld(ROWS);
  breakBlock(world, { gx: 2, gy: 1, level: 1 }); // dirt → gap at level 1
  const before = snapshotColumns(world);
  // Ray entered column (2, 1) through its grass (level 2) bottom face → normal (0,-1,0)
  const hit = raycastBlock(world, { x: 0.5, y: 1.5, z: -0.5 }, { x: 0, y: 1, z: 0 });
  assert(hit, "ray hit nothing");
  assert(hit.gx === 2 && hit.gy === 1 && hit.level === 2 && hit.normal.y === -1,
    `hit ${JSON.stringify(hit)} — expected grass of column (2, 1) from below`);
  const result = placeBlock(world, hit, "dirt");
  assert(result, "placeBlock refused the gap cell");
  assert(result.type === "dirt" && result.gx === 2 && result.gy === 1 && result.level === 1,
    `placed block was ${JSON.stringify(result)} — expected dirt filling the gap at level 1`);
  const col = columnAt(world, 2, 1);
  assert(col.height === 3 && col.blocks[0] === "grass" && col.blocks[1] === "dirt" && col.blocks[2] === "stone",
    `column blocks are ${JSON.stringify(col.blocks)} — the gap should be re-filled`);
  neighboursUntouched(world, before, 2, 1);
});

check("a right-click refuses to place below the world or past the grid edge", () => {
  const world = makeWorld(ROWS);
  const before = snapshotColumns(world);
  // Ray rising through column (2, 1) from below: enters the stone cell (level 0)
  // from below → normal (0,-1,0), adjacent cell level -1.
  const hit = raycastBlock(world, { x: 0.5, y: -3, z: -0.5 }, { x: 0, y: 1, z: 0 });
  assert(hit, "ray hit nothing");
  assert(hit.gx === 2 && hit.gy === 1 && hit.level === 0 && hit.normal.y === -1,
    `hit ${JSON.stringify(hit)} — expected stone of column (2, 1) from below`);
  assert(placeBlock(world, hit, "dirt") === null, "placeBlock placed below level 0");
  // Hand hit at the corner cell, normal pointing off-grid.
  assert(placeBlock(world, { gx: 0, gy: 0, level: 0, normal: { x: -1, y: 0, z: 0 } }, "dirt") === null,
    "placeBlock placed outside the grid");
  assert(JSON.stringify(snapshotColumns(world)) === JSON.stringify(before), "the world changed");
});

check("a hit with a mixed or zero normal is refused", () => {
  const world = makeWorld(ROWS);
  assert(placeBlock(world, { gx: 2, gy: 1, level: 1, normal: { x: 0, y: 0, z: 0 } }, "dirt") === null,
    "placeBlock accepted a zero normal");
  assert(placeBlock(world, { gx: 2, gy: 1, level: 1, normal: { x: 1, y: 1, z: 0 } }, "dirt") === null,
    "placeBlock accepted a mixed normal");
});

check("a non-unit single-axis normal is refused (exactly one unit axis required)", () => {
  const world = makeWorld(ROWS);
  const before = snapshotColumns(world);
  assert(placeBlock(world, { gx: 2, gy: 1, level: 1, normal: { x: 2, y: 0, z: 0 } }, "dirt") === null,
    "placeBlock accepted a non-unit x normal");
  assert(placeBlock(world, { gx: 2, gy: 1, level: 1, normal: { x: 0, y: 0.5, z: 0 } }, "dirt") === null,
    "placeBlock accepted a non-unit y normal");
  assert(placeBlock(world, { gx: 2, gy: 1, level: 1, normal: { x: 0, y: 0, z: -2 } }, "dirt") === null,
    "placeBlock accepted a non-unit z normal");
  assert(JSON.stringify(snapshotColumns(world)) === JSON.stringify(before), "the world changed");
});

// ---- keys ---------------------------------------------------------------------
check("keys 1/2/3 select grass/dirt/stone (and the keypad path)", () => {
  assert(selectBlockType("stone", "Digit1") === "grass", "key 1 did not select grass");
  assert(selectBlockType("grass", "Digit2") === "dirt", "key 2 did not select dirt");
  assert(selectBlockType("grass", "Digit3") === "stone", "key 3 did not select stone");
  assert(selectBlockType("stone", "Numpad1") === "grass", "Numpad1 did not select grass");
  assert(selectBlockType("stone", "Numpad2") === "dirt", "Numpad2 did not select dirt");
  assert(selectBlockType("stone", "Numpad3") === "stone", "Numpad3 did not select stone");
});

check("unmapped keys change nothing (selection stays put)", () => {
  assert(selectBlockType("dirt", "Digit4") === "dirt", "key 4 should not select anything");
  assert(selectBlockType("dirt", "Digit0") === "dirt", "key 0 should not select anything");
  assert(selectBlockType("dirt", "KeyW") === "dirt", "W should not select anything");
  assert(selectBlockType("dirt", "Space") === "dirt", "Space should not select anything");
  assert(selectBlockType("dirt", "Escape") === "dirt", "Esc should not select anything");
  assert(selectBlockType("dirt", "Numpad4") === "dirt", "Numpad4 should not select anything");
  assert(selectBlockType("dirt", "") === "dirt", "empty code should not select anything");
  assert(selectBlockType("dirt", undefined) === "dirt", "undefined code should not select anything");
  assert(selectBlockType("grass", undefined) === "grass", "undefined code should not change the current selection");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
