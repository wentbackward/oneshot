#!/usr/bin/env node
// tests/physics.test.mjs — first-person physics for MineWorld, hermetic (node only).
//
// Covers the acceptance criteria for "Walk, look and jump in first person":
//   - a player dropped above a column rests exactly on the column's top-block surface,
//     never below it in any step;
//   - pressing Space while grounded lifts the player and it returns to the rest height
//     in finite time;
//   - a horizontal push into a solid block stops the player without penetrating;
//   - gravity is applied every tick;
//   - walking forward walks along the yawed heading (two different yaws);
//   - walking sideways walks along the right heading (two different yaws);
//   - Space in mid-air does not lift the player (no double-jump);
//   - a player straddling two columns rests on the higher column.
//
// Run: node tests/physics.test.mjs
import { generateWorld } from "../mineworld/worldgen.js";
import { createPlayer, step } from "../mineworld/physics.js";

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

const NO_INPUT = { forward: false, back: false, left: false, right: false, jump: false };
const TICK = 1 / 60;

// Synthetic world: rows are depth (y index), cells are width (x index).
// Cell (gx, gy) spans world x, z in [gx - width/2, gx - width/2 + 1)
function makeWorld(rows) {
  const depth = rows.length;
  const width = rows[0].length;
  const columns = [];
  for (let gy = 0; gy < depth; gy++) {
    for (let gx = 0; gx < width; gx++) {
      const h = rows[gy][gx];
      columns.push({ x: gx, y: gy, height: h, blocks: new Array(h).fill("grass") });
    }
  }
  return { width, depth, columns, seed: 0 };
}

check("a player dropped above a column rests exactly on the column's top-block surface, never below it in any step", () => {
  const world = makeWorld([[5, 5], [5, 5]]); // 4 cells, all height 5, half = 1
  const player = createPlayer({ x: 0, y: 8, z: 0 });
  const surface = 5;
  let steps = 0;
  while (!player.grounded && steps < 500) {
    step(player, NO_INPUT, world, TICK);
    steps += 1;
    assert(player.y >= surface - 1e-9, `player fell below the surface: y=${player.y.toFixed(4)} < ${surface}`);
  }
  assert(player.grounded, `player never landed after ${steps} steps (y=${player.y})`);
  assert(Math.abs(player.y - surface) < 1e-3, `rest height ${player.y} != surface ${surface}`);
});

check("Space while grounded lifts the player and it returns to the rest height in finite time", () => {
  const world = makeWorld([[5, 5], [5, 5]]);
  const player = createPlayer({ x: 0, y: 5, z: 0 });
  step(player, NO_INPUT, world, TICK);
  assert(player.grounded, "player did not become grounded on the first tick");
  const rest = player.y;
  // press Space (jump) once
  step(player, { forward: false, back: false, left: false, right: false, jump: true }, world, TICK);
  assert(player.y > rest, `jump did not lift the player: y=${player.y} (rest ${rest})`);
  let steps = 0;
  while (!player.grounded && steps < 1000) {
    step(player, NO_INPUT, world, TICK);
    steps += 1;
    assert(player.y >= rest - 1e-9, `fell below the surface after jump: y=${player.y.toFixed(4)}`);
  }
  assert(player.grounded, `player never returned to the ground after the jump (after ${steps} ticks)`);
  assert(Math.abs(player.y - rest) < 1e-3, `returned height ${player.y} != rest height ${rest}`);
});

check("a horizontal push into a solid block stops the player without penetrating", () => {
  // cell 0 (world x in [-1, 0)) height 5; cell 1 (world x in [0, 1)) height 7 (a wall)
  const world = makeWorld([[5, 7]]);
  const player = createPlayer({ x: -0.5, y: 5, z: 0 });
  step(player, NO_INPUT, world, TICK);
  assert(player.grounded, "player did not become grounded");
  const x0 = player.x;
  // push right (toward the 7-high column) for 120 ticks
  for (let i = 0; i < 120; i++) {
    step(player, { forward: false, back: false, left: false, right: true }, world, TICK);
  }
  assert(player.x > x0, `player did not move toward the wall: x=${player.x.toFixed(4)} (x0=${x0})`);
  assert(player.x <= -0.25 + 1e-6, `player penetrated the block: footprint edge at ${player.x + 0.25} (cell 1 starts at x=0)`);
  assert(player.y === 5, `player should rest on the 5-high column: y=${player.y}`);
});

check("gravity is applied every tick", () => {
  const world = makeWorld([[5, 5], [5, 5]]);
  const player = createPlayer({ x: 0, y: 8, z: 0 }); // in mid-air
  step(player, NO_INPUT, world, TICK);
  assert(player.vy < 0, `gravity must push the velocity down: vy=${player.vy}`);
  assert(player.y < 8, `player should have fallen: y=${player.y}`);
});

check("walking forward walks along the yawed heading", () => {
  const world = makeWorld([[5, 5, 5, 5], [5, 5, 5, 5], [5, 5, 5, 5], [5, 5, 5, 5]]); // half = 2
  // yaw = 0: facing -z, so forward walks toward -z
  const p = createPlayer({ x: 0, y: 5, z: 0, yaw: 0 });
  step(p, NO_INPUT, world, TICK);
  for (let i = 0; i < 20; i++) step(p, { forward: true }, world, TICK);
  assert(p.z < 0, `player should walk toward -z: z=${p.z}`);
  assert(Math.abs(p.x) < 1e-3, `player drifted in x: ${p.x}`);
  // yaw = π/2: facing -x, so forward walks toward -x
  const p2 = createPlayer({ x: 0, y: 5, z: 0, yaw: Math.PI / 2 });
  step(p2, NO_INPUT, world, TICK);
  for (let i = 0; i < 20; i++) step(p2, { forward: true }, world, TICK);
  assert(p2.x < 0, `player should walk toward -x: x=${p2.x}`);
  assert(Math.abs(p2.z) < 1e-3, `player drifted in z: ${p2.z}`);
});

check("walking sideways walks along the right heading (per-yaw A/D)", () => {
  // Right vector rx = cos(yaw), rz = -sin(yaw). A sign error there would ship
  // silently (the wrong-way strafe is only visible in the browser).
  const world = makeWorld([[5, 5, 5, 5], [5, 5, 5, 5], [5, 5, 5, 5], [5, 5, 5, 5]]); // half = 2
  // yaw = 0: right vector is +x — D walks +x, A walks -x
  const d = createPlayer({ x: 0, y: 5, z: 0, yaw: 0 });
  step(d, NO_INPUT, world, TICK);
  for (let i = 0; i < 20; i++) step(d, { right: true }, world, TICK);
  assert(d.x > 0, `D at yaw=0 should walk toward +x: x=${d.x}`);
  assert(Math.abs(d.z) < 1e-3, `player drifted in z: ${d.z}`);
  const a = createPlayer({ x: 0, y: 5, z: 0, yaw: 0 });
  step(a, NO_INPUT, world, TICK);
  for (let i = 0; i < 20; i++) step(a, { left: true }, world, TICK);
  assert(a.x < 0, `A at yaw=0 should walk toward -x: x=${a.x}`);
  assert(Math.abs(a.z) < 1e-3, `player drifted in z: ${a.z}`);
  // yaw = π/2: right vector is -z — D walks -z, A walks +z
  const d2 = createPlayer({ x: 0, y: 5, z: 0, yaw: Math.PI / 2 });
  step(d2, NO_INPUT, world, TICK);
  for (let i = 0; i < 20; i++) step(d2, { right: true }, world, TICK);
  assert(d2.z < 0, `D at yaw=π/2 should walk toward -z: z=${d2.z}`);
  assert(Math.abs(d2.x) < 1e-3, `player drifted in x: ${d2.x}`);
  const a2 = createPlayer({ x: 0, y: 5, z: 0, yaw: Math.PI / 2 });
  step(a2, NO_INPUT, world, TICK);
  for (let i = 0; i < 20; i++) step(a2, { left: true }, world, TICK);
  assert(a2.z > 0, `A at yaw=π/2 should walk toward +z: z=${a2.z}`);
  assert(Math.abs(a2.x) < 1e-3, `player drifted in x: ${a2.x}`);
});

check("Space in mid-air does not lift the player (no double-jump)", () => {
  const world = makeWorld([[5, 5], [5, 5]]);
  const player = createPlayer({ x: 0, y: 6.5, z: 0 }); // in mid-air
  step(player, NO_INPUT, world, TICK);
  assert(player.y > 5, `player should still be airborne after one tick: y=${player.y}`);
  step(player, { forward: false, back: false, left: false, right: false, jump: true }, world, TICK);
  assert(player.vy < 0, `jump in mid-air must not add velocity: vy=${player.vy}`);
});

check("a player straddling two columns rests on the higher column", () => {
  // cell 0 (world x in [-1, 0)) height 5; cell 1 (world x in [0, 1)) height 6 — boundary at x=0
  const world = makeWorld([[5, 6]]);
  const player = createPlayer({ x: 0, y: 6, z: 0 }); // straddling the boundary
  step(player, NO_INPUT, world, TICK);
  assert(player.grounded, "player did not become grounded");
  assert(Math.abs(player.y - 6) < 1e-3, `straddle rest height ${player.y} != higher column height 6`);
});

check("the physics module agrees with the world the renderer draws (the default world)", () => {
  const world = generateWorld(1234);
  // center cell of the default world: column (8, 8) spans world [0, 1) x [0, 1), height 6
  const center = world.columns.find((c) => c.x === 8 && c.y === 8);
  assert(center && center.height === 6, `unexpected center column: ${JSON.stringify(center)}`);
  const player = createPlayer({ x: 0.5, y: center.height + 3, z: 0.5 });
  let steps = 0;
  while (!player.grounded && steps < 500) {
    step(player, NO_INPUT, world, TICK);
    steps += 1;
    assert(player.y >= center.height - 1e-9, `player fell below the drawn world: y=${player.y} < ${center.height}`);
  }
  assert(player.grounded, "player never landed on the drawn world");
  assert(Math.abs(player.y - center.height) < 1e-3, `rest height ${player.y} != drawn top ${center.height}`);
});

check("walking up a 1-block step is possible (the player climbs, no jump)", () => {
  // cell 0 (x in [-1, 0)) height 5; cell 1 (x in [0, 1)) height 6 — a 1-block ledge
  const world = makeWorld([[5, 6]]);
  const player = createPlayer({ x: -0.5, y: 5, z: 0 });
  step(player, NO_INPUT, world, TICK);
  assert(player.grounded, "player did not become grounded");
  // push toward the ledge, hold right, no jump — 15 ticks ≈ 1.0 block of travel,
  // enough to step up and still rest fully on the 1-block-wide ledge column
  for (let i = 0; i < 15; i++) {
    step(player, { forward: false, back: false, left: false, right: true }, world, TICK);
  }
  assert(player.y >= 6 - 1e-3, `player did not climb the 1-block step: y=${player.y}`);
  assert(player.grounded, "player floated above the ledge instead of resting on it");
});

check("jumping while pushing into a 2-block wall never penetrates it", () => {
  // cell 0 (x in [-1, 0)) height 5; cell 1 (x in [0, 1)) height 7 — a 2-block wall
  const world = makeWorld([[5, 7]]);
  const player = createPlayer({ x: -0.5, y: 5, z: 0 });
  step(player, NO_INPUT, world, TICK);
  assert(player.grounded, "player did not become grounded");
  // push right AND hold Space (jump every tick) for 120 ticks
  for (let i = 0; i < 120; i++) {
    step(player, { forward: false, back: false, left: false, right: true, jump: true }, world, TICK);
    const footprintEdge = player.x + 0.25;
    assert(footprintEdge <= 0 + 1e-6, `player penetrated the 2-block wall: footprint edge at ${footprintEdge.toFixed(4)} (cell 1 starts at x=0)`);
  }
  assert(Math.abs(player.y - 5) < 1e-3, `player did not stay on the 5-high column: y=${player.y}`);
  assert(player.x <= -0.25 + 1e-6, `player should stay at the face: x=${player.x}`);
});

check("a forward push toward a +z wall stops the player without penetrating (yaw=π)", () => {
  // cell 0 (world z in [-1, 0)) height 5; cell 1 (world z in [0, 1)) height 7 — a 2-block wall on the +z side
  const world = makeWorld([[5], [7]]);
  const player = createPlayer({ x: 0, y: 5, z: -0.5, yaw: Math.PI }); // yaw=π faces +z
  step(player, NO_INPUT, world, TICK);
  assert(player.grounded, "player did not become grounded");
  const z0 = player.z;
  // push forward (toward the +z wall) for 120 ticks
  for (let i = 0; i < 120; i++) {
    step(player, { forward: true }, world, TICK);
  }
  assert(player.z > z0, `player did not move toward the wall: z=${player.z.toFixed(4)} (z0=${z0.toFixed(4)})`);
  assert(player.z <= 0 - 0.25 + 1e-6, `player penetrated the +z wall: footprint edge at ${(player.z + 0.25).toFixed(4)} (cell 1 starts at z=0)`);
  assert(player.y === 5, `player should rest on the 5-high column: y=${player.y}`);
});

check("walking up a 1-block step facing +z is possible (the player climbs, no jump)", () => {
  // cell 0 (world z in [-1, 0)) height 5; cell 1 (world z in [0, 1)) height 6 — a 1-block ledge on the +z side
  const world = makeWorld([[5], [6]]);
  const player = createPlayer({ x: 0, y: 5, z: -0.5, yaw: Math.PI }); // yaw=π faces +z
  step(player, NO_INPUT, world, TICK);
  assert(player.grounded, "player did not become grounded");
  // push forward, no jump — 15 ticks ≈ 1.0 block of travel, enough to step up and rest on the ledge
  for (let i = 0; i < 15; i++) {
    step(player, { forward: true }, world, TICK);
  }
  assert(player.y >= 6 - 1e-3, `player did not climb the 1-block +z step: y=${player.y}`);
  assert(player.grounded, "player floated above the ledge instead of resting on it");
});

check("jumping while pushing toward a +z wall never penetrates it", () => {
  // cell 0 (world z in [-1, 0)) height 5; cell 1 (world z in [0, 1)) height 7 — a 2-block wall on the +z side
  const world = makeWorld([[5], [7]]);
  const player = createPlayer({ x: 0, y: 5, z: -0.5, yaw: Math.PI }); // yaw=π faces +z
  step(player, NO_INPUT, world, TICK);
  assert(player.grounded, "player did not become grounded");
  // push forward AND hold Space (jump every tick) for 120 ticks
  for (let i = 0; i < 120; i++) {
    step(player, { forward: true, jump: true }, world, TICK);
    const footprintEdge = player.z + 0.25;
    assert(footprintEdge <= 0 + 1e-6, `player penetrated the +z wall: footprint edge at ${footprintEdge.toFixed(4)} (cell 1 starts at z=0)`);
  }
  assert(Math.abs(player.y - 5) < 1e-3, `player did not stay on the 5-high column: y=${player.y}`);
  assert(player.z <= 0 - 0.25 + 1e-6, `player should stay at the face: z=${player.z}`);
});


check("an airborne player straddling a wall is held at the face (never phase-through)", () => {
  // cell 0 (world x in [-1, 0)) height 5; cell 1 (world x in [0, 1)) height 7 — a 2-block wall
  const world = makeWorld([[5, 7]]);
  // airborne, straddling the wall's footprint: footprint [-0.35, 0.15) touches cell 0
  // (the stand-on column) and cell 1 (the wall) while the feet (6.5) are below the wall top (7)
  const player = createPlayer({ x: -0.10, y: 6.5, z: 0, yaw: 0 });
  assert(!player.grounded, "player should start airborne");
  // push right (+x, toward the wall) for 30 ticks
  for (let i = 0; i < 30; i++) {
    step(player, { forward: false, back: false, left: false, right: true }, world, TICK);
    const footprintEdge = player.x + 0.25;
    assert(footprintEdge <= 0 + 1e-6, `player penetrated the 2-block wall: footprint edge at ${footprintEdge.toFixed(4)} (cell 1 starts at x=0)`);
  }
  assert(player.grounded, `player never landed: y=${player.y}`);
  assert(player.x <= -0.25 + 1e-6, `player should stay at the face: x=${player.x}`);
  assert(Math.abs(player.y - 5) < 1e-3, `player should rest on the 5-high column: y=${player.y}`);
});


console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

