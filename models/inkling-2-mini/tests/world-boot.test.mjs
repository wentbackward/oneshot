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
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const htmlPath = path.join(sandbox, "mineworld.html");

let passed = 0;
let failed = 0;
const failures = [];

function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; failures.push(name); console.error(`FAIL - ${name}\n       ${err.message}`); }
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }

// ---------------------------------------------------------------
// Extract the product's real inline script from the HTML file.
// (The remote <script src="..."> tag is skipped on purpose: tests
// never download anything at run time.)
// ---------------------------------------------------------------
let readError = null;
let inline = [];
try {
  const html = readFileSync(htmlPath, "utf8");
  inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !/\bsrc\s*=/i.test(m[1]))
    .map((m) => m[2])
    .filter((body) => body.trim().length > 0);
} catch (err) {
  readError = err;
}

// ---------------------------------------------------------------
// Fakes: a DOM stub and a recording THREE stub.
// ---------------------------------------------------------------
const canvas = { id: "view", width: 960, height: 540 };
const documentStub = {
  getElementById(id) {
    if (id !== "view") throw new Error(`test stub: unknown element #${id}`);
    return canvas;
  },
};

const sandboxGlobals = {};
sandboxGlobals.document = documentStub;
sandboxGlobals.requestAnimationFrame = () => 0; // loop never runs during the boot
sandboxGlobals.innerWidth = 960;
sandboxGlobals.innerHeight = 540;
sandboxGlobals.devicePixelRatio = 1;
sandboxGlobals.window = sandboxGlobals; // `window` aliases the vm global

// A recording THREE fake. Every component the product touches is a
// recorded constructor so the test can assert on what was built.
function makeTHREEStub() {
  const created = [];
  const track = (name, props) => {
    const ctor = class {
      constructor(...args) {
        this.type = name;
        this.args = [...args];
        const own = typeof props === "function" ? props(...args) : props;
        if (own) for (const [k, v] of Object.entries(own)) this[k] = v;
        created.push(this);
      }
    };
    return ctor;
  };

  class Scene {
    constructor() { this.type = "Scene"; this.children = []; this.background = null; created.push(this); }
    add(o) { this.children.push(o); return this; }
  }
  class Color { constructor(hex) { this.type = "Color"; this.hex = hex; created.push(this); } }
  class PerspectiveCamera {
    constructor(fov, aspect, near, far) {
      this.type = "PerspectiveCamera";
      this.fov = fov; this.aspect = aspect; this.near = near; this.far = far;
      this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.lookedAt = null;
      created.push(this);
    }
    lookAt(x, y, z) { this.lookedAt = [x, y, z]; }
  }
  class AmbientLight {
    constructor(color, intensity) {
      this.type = "AmbientLight"; this.color = color; this.intensity = intensity;
      created.push(this);
    }
  }
  class DirectionalLight {
    constructor(color, intensity) {
      this.type = "DirectionalLight"; this.color = color; this.intensity = intensity;
      this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      created.push(this);
    }
  }
  class BoxGeometry {
    constructor(w, h, d) {
      this.type = "BoxGeometry"; this.w = w; this.h = h; this.d = d;
      created.push(this);
    }
  }
  class MeshStandardMaterial {
    constructor(opts) {
      this.type = "MeshStandardMaterial"; this.opts = opts;
      created.push(this);
    }
  }
  class Matrix4 {
    constructor() { this.type = "Matrix4"; this.translation = null; created.push(this); }
    makeTranslation(x, y, z) { this.translation = [x, y, z]; return this; }
  }
  class InstancedMesh {
    constructor(geometry, material, count) {
      this.type = "InstancedMesh";
      this.geometry = geometry; this.material = material; this.count = count;
      this.matrices = []; this.frustumCulled = true;
      this.instanceMatrix = { needsUpdate: false };
      created.push(this);
    }
    setMatrixAt(i, m) { this.matrices[i] = m; }
  }
  class WebGLRenderer {
    constructor(opts) {
      this.type = "WebGLRenderer"; this.opts = opts;
      this.pixelRatio = 1; this.width = 0; this.height = 0; this.renderCalls = 0;
      created.push(this);
    }
    setPixelRatio(n) { this.pixelRatio = n; }
    setSize(w, h) { this.width = w; this.height = h; }
    render(scene, camera) { this.renderCalls += 1; this.lastRender = [scene, camera]; }
  }

  return {
    Scene, Color, PerspectiveCamera, AmbientLight, DirectionalLight,
    BoxGeometry, MeshStandardMaterial, Matrix4, InstancedMesh, WebGLRenderer,
    __created: created,
  };
}

sandboxGlobals.THREE = makeTHREEStub();

// ---------------------------------------------------------------
// Boot the real product script, exactly once.
// ---------------------------------------------------------------
const ctx = vm.createContext(sandboxGlobals);

let bootError = readError
  || (inline.length !== 1 ? new Error(`expected exactly one inline <script> in mineworld.html (found ${inline.length})`) : null);
try {
  if (!bootError) {
    vm.runInContext(inline[0], ctx, { filename: "mineworld.html <inline>" });
  }
} catch (err) {
  bootError = err;
}

const app = sandboxGlobals.Mineworld || null;
const createdInstances = sandboxGlobals.THREE.__created;
const scene = createdInstances.find((o) => o.type === "Scene") || null;
const camera = createdInstances.find((o) => o.type === "PerspectiveCamera") || null;
const lights = createdInstances.filter((o) => o.type === "AmbientLight" || o.type === "DirectionalLight");
const worldMeshes = createdInstances.filter((o) => o.type === "InstancedMesh");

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
