#!/usr/bin/env node
// ================================================================
// Unit tests — assets/grass.js (ticket #258)
//
// The grass field: one instanced batch at the token grassCount, one
// geometry and one material, the sway phase animated from the time and
// the sway amplitude from the token windSpeed. Every blade stands on
// the land, out of the lake basin.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/grass.test.mjs
// ================================================================
import { tokens } from "../assets/tokens.js";
import { heightAt } from "../assets/terrain.js";
import { createGrass } from "../assets/grass.js";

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

check("the sway phase animates from the time", () => {
  const g = createGrass();
  g.sway(0);
  assert(g.material.uniforms.uTime.value === 0, "the sway phase does not start at zero");
  g.sway(5.5);
  assert(g.material.uniforms.uTime.value === 5.5, "the sway phase did not advance with the time");
  g.sway(1.25);
  assert(g.material.uniforms.uTime.value === 1.25, "the sway phase did not animate");
});

check("the sway amplitude comes from the token windSpeed", () => {
  const g = createGrass();
  assert(g.material.uniforms.uAmplitude.value === tokens.windSpeed, `sway amplitude is ${g.material.uniforms.uAmplitude.value} (expected ${tokens.windSpeed})`);
});

check("every blade stands on the land, out of the lake basin", () => {
  const g = createGrass();
  const arr = g.mesh.instanceMatrix.array;
  for (let i = 0; i < tokens.grassCount; i++) {
    const x = arr[i * 16 + 12];
    const y = arr[i * 16 + 13];
    const z = arr[i * 16 + 14];
    assert(y >= tokens.waterLevel, `blade ${i} stands at y=${y} (below water ${tokens.waterLevel}) at (${x.toFixed(1)}, ${z.toFixed(1)})`);
    assert(Math.abs(y - heightAt(x, z)) < 1e-6, `blade ${i} floats or sinks (y=${y}, ground=${heightAt(x, z)}) at (${x.toFixed(1)}, ${z.toFixed(1)})`);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
