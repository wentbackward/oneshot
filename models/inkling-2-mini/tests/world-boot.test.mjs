#!/usr/bin/env node
// ================================================================
// World-shell boot test — Inkling 2 mini mineworld
//
// Hermetic: boots the product's real inline <script> from
// models/inkling-2-mini/mineworld.html inside a node:vm context with
// DOM/THREE stubbed — nothing is downloaded and no browser is started.
//
// Asserts the sandbox's world rule:
//   - the heightfield is hilly across the sample grid (≥ 2 distinct
//     column heights),
//   - every column is contiguous (no floating or gap cells),
//   - grass sits on top of every column, dirt directly beneath the
//     grass, stone at the bottom,
// and that the same boot constructs the first-person scene (camera,
// lights, world meshes) without throwing.
// ================================================================
import { bootProduct } from "./vm-boot.mjs";

let passed = 0;
let failed = 0;
const failures = [];

function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; failures.push(name); console.error(`FAIL - ${name}\n       ${err.message}`); }
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }

const { app, created, bootError } = bootProduct();

const createdInstances = created;
const scene = created.find((o) => o.type === "Scene") || null;
const camera = created.find((o) => o.type === "PerspectiveCamera") || null;
const lights = created.filter((o) => o.type === "AmbientLight" || o.type === "DirectionalLight");
const worldMeshes = created.filter((o) => o.type === "InstancedMesh");

// ---------------------------------------------------------------
// Tests.
// ---------------------------------------------------------------
check("boots the product's real inline script without throwing", () => {
  assert(bootError === null, `boot threw: ${bootError && bootError.message}`);
  assert(app, "boot did not publish window.Mineworld");
  assert(app.world && Array.isArray(app.world.columns), "window.Mineworld.world is missing its columns");
});

check("generated heightfield is hilly across the sample grid (≥ 2 distinct column heights)", () => {
  assert(app, "boot missing window.Mineworld");
  const heights = app.world.columns.map((c) => c.height);
  const expected = app.world.width * app.world.depth;
  assert(heights.length === expected,
    `expected ${expected} columns, got ${heights.length}`);
  const distinct = new Set(heights);
  assert(distinct.size >= 2,
    `expected ≥ 2 distinct column heights, got ${distinct.size} (${[...distinct].join(", ")})`);
});

check("every column is contiguous (no floating or gap cells)", () => {
  assert(app, "boot missing window.Mineworld");
  app.world.columns.forEach((col) => {
    assert(col.cells.length === col.height,
      `column (${col.x}, ${col.z}): cells length ${col.cells.length} != height ${col.height}`);
    assert(col.height >= 3,
      `column (${col.x}, ${col.z}): height ${col.height} < 3 (grass + dirt + stone need ≥ 3 cells)`);
    col.cells.forEach((cell, y) => {
      assert(typeof cell === "string" && cell.length > 0,
        `column (${col.x}, ${col.z}): cell at y=${y} is ${cell}`);
    });
  });
});

check("grass on top, dirt directly beneath the grass, stone at the bottom", () => {
  assert(app, "boot missing window.Mineworld");
  app.world.columns.forEach((col) => {
    assert(col.cells[col.height - 1] === "grass",
      `column (${col.x}, ${col.z}): top cell (y=${col.height - 1}) is ${col.cells[col.height - 1]}, expected grass`);
    for (let y = 1; y <= col.height - 2; y++) {
      assert(col.cells[y] === "dirt",
        `column (${col.x}, ${col.z}): cell at y=${y} is ${col.cells[y]}, expected dirt`);
    }
    assert(col.cells[0] === "stone",
      `column (${col.x}, ${col.z}): bottom cell (y=0) is ${col.cells[0]}, expected stone`);
  });
});

check("boot constructs the first-person scene (camera, lights, world meshes)", () => {
  assert(bootError === null, `boot threw: ${bootError && bootError.message}`);
  assert(scene, "no Scene constructed");
  assert(camera, "no PerspectiveCamera constructed");
  assert(typeof camera.fov === "number" && camera.fov > 0, "camera FOV is not a positive number");
  assert(lights.length >= 2, `expected ≥ 2 lights (ambient + directional), got ${lights.length}`);
  assert(worldMeshes.length >= 1, "no InstancedMesh world mesh constructed");
  for (const mesh of worldMeshes) {
    assert(typeof mesh.count === "number" && mesh.count > 0, "world mesh with count 0");
    assert(typeof mesh.material?.opts?.color === "number", "world mesh missing a colour material");
    assert(mesh.matrices.length === mesh.count,
      `world mesh has ${mesh.matrices.length} matrices for ${mesh.count} instances`);
    for (let i = 0; i < mesh.count; i++) {
      assert(mesh.matrices[i],
        `world mesh is missing a matrix for instance ${i} of ${mesh.count}`);
    }
    assert(mesh.instanceMatrix.needsUpdate === true, "world mesh instanceMatrix.needsUpdate not set");
  }
  for (const mesh of worldMeshes) {
    assert(scene.children.includes(mesh), "world mesh not added to the scene");
  }
  for (const light of lights) {
    assert(scene.children.includes(light), "light not added to the scene");
  }
});

check("world meshes match the generated world rule", () => {
  assert(app, "boot missing window.Mineworld");
  const { columns } = app.world;
  const expected = { grass: 0, dirt: 0, stone: 0 };
  // Per-type instance lists in the same iteration order the product used
  // (columns in order, cells in order) so instance i maps to a known cell.
  const cellsByType = { grass: [], dirt: [], stone: [] };
  for (const col of columns) {
    for (let y = 0; y < col.cells.length; y++) {
      const cell = col.cells[y];
      expected[cell] += 1;
      cellsByType[cell].push({ x: col.x, y, z: col.z });
    }
  }
  const totalCells = columns.reduce((n, c) => n + c.height, 0);

  const meshCount = worldMeshes.reduce((n, m) => n + m.count, 0);
  assert(meshCount === totalCells,
    `world meshes cover ${meshCount} instances, but the heightfield has ${totalCells} cells`);
  assert(worldMeshes.length === 3,
    `expected 3 world meshes (one per block type), got ${worldMeshes.length}`);
  // Identify each mesh by the block type its colour matches and compare
  // per type: a sorted-count comparison cannot see a grass↔dirt swap.
  for (const mesh of worldMeshes) {
    const type = Object.keys(app.COLORS).find((t) => app.COLORS[t] === mesh.material?.opts?.color);
    assert(type,
      `world mesh has no colour matching a known block type (color ${mesh.material?.opts?.color})`);
    assert(mesh.count === expected[type],
      `world mesh for ${type} has count ${mesh.count}, expected ${expected[type]}`);
    // Every instance must translate to its cell's position; a misplacement
    // (vertical or horizontal) would otherwise ship invisibly.
    const cells = cellsByType[type];
    for (let i = 0; i < mesh.count; i++) {
      const t = mesh.matrices[i] && mesh.matrices[i].translation;
      const cell = cells[i];
      assert(cell,
        `world mesh for ${type}: instance ${i} has no matching cell (count ${cells.length})`);
      assert(Array.isArray(t) && t.length === 3 &&
        t[0] === cell.x && t[1] === cell.y + 0.5 && t[2] === cell.z,
        `world mesh for ${type} instance ${i}: translation ${JSON.stringify(t)} != [${cell.x}, ${cell.y + 0.5}, ${cell.z}]`);
    }
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
