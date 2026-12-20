#!/usr/bin/env node
// ================================================================
// Unit tests — assets/grass.js (ticket #258)
//
// The grass field: one instanced batch at the token grassCount, one
// geometry and one material, the sway phase a module-level accumulator
// the motion system advances by the token wind speed, the sway
// amplitude from the token windSpeed. Every blade stands on the land,
// out of the lake basin.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/grass.test.mjs
// ================================================================
import { tokens } from "../assets/tokens.js";
import { heightAt } from "../assets/terrain.js";
import { createGrass, getSwayPhase, advanceSway } from "../assets/grass.js";

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

check("the blades are one instanced batch at the token grassCount", () => {
  const g = createGrass();
  assert(g.mesh && g.mesh.isInstancedMesh === true, "the grass is not an InstancedMesh");
  assert(g.mesh.count === tokens.grassCount, `instance count is ${g.mesh.count} (expected ${tokens.grassCount})`);
  assert(g.mesh.instanceMatrix.count === tokens.grassCount, `instanceMatrix count is ${g.mesh.instanceMatrix.count} (expected ${tokens.grassCount})`);
});

check("the grass has one geometry and one material", () => {
  const g = createGrass();
  assert(g.geometry && g.material, "grass is missing its geometry or material");
  assert(g.mesh.geometry === g.geometry, "the mesh's geometry is not the exported geometry");
  assert(g.mesh.material === g.material, "the mesh's material is not the exported material");
  assert(!Array.isArray(g.mesh.material), "the mesh holds more than one material");
});

check("a single advance moves the sway phase by exactly the token wind speed per tick", () => {
  const before = getSwayPhase();
  advanceSway(16);
  const after = getSwayPhase();
  assert(after - before === tokens.windSpeed * (16 / 1000),
    `sway advanced by ${after - before} (expected ${tokens.windSpeed * (16 / 1000)})`);
});

check("the sway phase is additive over advances, never re-derived from wall time", () => {
  const before = getSwayPhase();
  advanceSway(16);
  advanceSway(16);
  advanceSway(16);
  const after = getSwayPhase();
  assert(after - before === 3 * tokens.windSpeed * (16 / 1000),
    `sway advanced by ${after - before} (expected ${3 * tokens.windSpeed * (16 / 1000)}) — the phase is not additive over advances`);
});

check("the sway uniform mirrors the accumulator", () => {
  const g = createGrass();
  g.sway();
  assert(g.material.uniforms.uTime.value === getSwayPhase(),
    `uTime is ${g.material.uniforms.uTime.value} (expected the accumulator ${getSwayPhase()})`);
});

check("the sway amplitude comes from the token windSpeed", () => {
  const g = createGrass();
  assert(g.material.uniforms.uAmplitude.value === tokens.windSpeed, `sway amplitude is ${g.material.uniforms.uAmplitude.value} (expected ${tokens.windSpeed})`);
});

check("the blades all share one fixed orientation", () => {
  const g = createGrass();
  const arr = g.mesh.instanceMatrix.array;
  // The column-0 (x-axis) and column-2 (z-axis) of each blade's
  // instance matrix carry the yaw; the blades share one fixed yaw,
  // so every blade's rotation columns equal the first blade's.
  const firstCol0 = [arr[0], arr[1], arr[2]];
  const firstCol2 = [arr[8], arr[9], arr[10]];
  for (let i = 0; i < tokens.grassCount; i++) {
    const m = i * 16;
    const col0 = [arr[m + 0], arr[m + 1], arr[m + 2]];
    const col2 = [arr[m + 8], arr[m + 9], arr[m + 10]];
    assert(Math.abs(col0[0] - firstCol0[0]) < 1e-6 && Math.abs(col0[1] - firstCol0[1]) < 1e-6 && Math.abs(col0[2] - firstCol0[2]) < 1e-6,
      `blade ${i} has a different x column than the first blade (${col0.map((v) => v.toFixed(3)).join(", ")})`);
    assert(Math.abs(col2[0] - firstCol2[0]) < 1e-6 && Math.abs(col2[1] - firstCol2[1]) < 1e-6 && Math.abs(col2[2] - firstCol2[2]) < 1e-6,
      `blade ${i} has a different z column than the first blade (${col2.map((v) => v.toFixed(3)).join(", ")})`);
  }
});

check("every blade stands on the land, out of the lake basin", () => {
  const g = createGrass();
  const arr = g.mesh.instanceMatrix.array;
  for (let i = 0; i < tokens.grassCount; i++) {
    const x = arr[i * 16 + 12];
    const y = arr[i * 16 + 13];
    const z = arr[i * 16 + 14];
    assert(y >= tokens.waterLevel, `blade ${i} stands at y=${y} (below water ${tokens.waterLevel}) at (${x.toFixed(1)}, ${z.toFixed(1)})`);
    assert(Math.abs(y - heightAt(x, z)) < 1e-3, `blade ${i} floats or sinks (y=${y}, ground=${heightAt(x, z)}) at (${x.toFixed(1)}, ${z.toFixed(1)})`);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
