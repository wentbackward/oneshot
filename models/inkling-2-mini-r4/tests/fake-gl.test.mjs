#!/usr/bin/env node
// ================================================================
// Unit tests — tests/fake-gl.mjs (determinism of the GL stub)
//
// The stub answers unlisted GL constants and locations with seeded,
// reproducible values — never Math.random — so two contexts and a
// repeat run agree.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/fake-gl.test.mjs
// ================================================================
import path from "node:path";
import { fileURLToPath } from "node:url";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let fakeGl;
try {
  fakeGl = await import(path.join(sandbox, "tests", "fake-gl.mjs"));
} catch (err) {
  console.error(`fake-gl.test: cannot load the stub: ${err.message}`);
  process.exit(1);
}

const { createFakeCanvas, createFakeGl } = fakeGl;
const canvas = createFakeCanvas();

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

check("unlisted GL constants are reproducible across contexts", () => {
  const glA = createFakeGl(canvas);
  const glB = createFakeGl(canvas);
  const a = glA.UNSEEN_CONSTANT;
  const b = glB.UNSEEN_CONSTANT;
  assert(Number.isFinite(a), `glA unlisted constant is ${a}`);
  assert(a === b, `glA ${a} differs from glB ${b}`);
  const other = glA.OTHER_UNSEEN_CONSTANT;
  assert(Number.isFinite(other), `glA unlisted constant is ${other}`);
  assert(other !== a, `two unlisted constants collided (${other})`);
});

check("uniform locations are reproducible across contexts and advance", () => {
  const glA = createFakeGl(canvas);
  const glB = createFakeGl(canvas);
  const firstA = glA.getUniformLocation();
  const firstB = glB.getUniformLocation();
  assert(firstA && firstB && firstA._location === firstB._location, 
    `first locations differ (${firstA && firstA._location} vs ${firstB && firstB._location})`);
  const secondA = glA.getUniformLocation();
  assert(secondA && secondA._location !== firstA._location, "repeated calls do not advance the location counter");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
