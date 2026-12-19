#!/usr/bin/env node
// ================================================================
// Unit tests — assets/walker.js (ticket #258)
//
// The walker model: the speed and the eye height come from the token
// values walkSpeed and eyeHeight. The camera eye is the seeded height
// field heightAt(x, z) of assets/terrain.js plus the eye height at every
// position. The position is clamped to the world bound of the token
// worldSize. No step enters the lake basin below the token waterLevel.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/movement.test.mjs
// ================================================================
import { tokens } from "../assets/tokens.js";
import { heightAt } from "../assets/terrain.js";
import { createWalker } from "../assets/walker.js";

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
const close = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

const half = tokens.worldSize / 2;

check("the walk advances at the token walkSpeed along its heading", () => {
  const w = createWalker({ x: 0, z: -140, yaw: 0 });
  w.move(1, { forward: true });
  const dz = w.z - (-140);
  assert(close(Math.hypot(w.x - 0, dz), tokens.walkSpeed), `moved ${Math.hypot(w.x - 0, dz)} m in 1 s (expected ${tokens.walkSpeed})`);
  assert(Math.abs(w.x) < 1e-9, `walker drifted in x (x=${w.x})`);
  assert(dz < 0, `walker walked backward at yaw 0 (dz=${dz})`);
});

check("a diagonal walk moves at the token speed, not the diagonal speed", () => {
  const w = createWalker({ x: 0, z: -140, yaw: 0 });
  w.move(1, { forward: true, right: true });
  const dist = Math.hypot(w.x - 0, w.z - (-140));
  assert(close(dist, tokens.walkSpeed), `moved ${dist} m in 1 s (expected ${tokens.walkSpeed})`);
});

check("the heading turns with the yaw", () => {
  const w = createWalker({ x: 0, z: -140, yaw: Math.PI }); // facing the lake at the origin
  w.move(1, { forward: true });
  assert(w.z > -140, `walker did not move toward the lake (yaw=${w.yaw}, z=${w.z})`);
  assert(Math.abs(w.x) < 1e-9, `walker drifted in x (x=${w.x})`);
});

check("the eye height is the seeded height field plus the token eye height at every position", () => {
  const w = createWalker({ x: 30, z: -140, yaw: 0 });
  for (let i = 0; i < 12; i++) {
    w.move(0.25, { forward: true });
    const p = w.eyePosition();
    const delta = p.y - heightAt(w.x, w.z);
    assert(close(delta, tokens.eyeHeight), `eye above ground is ${delta} (expected ${tokens.eyeHeight}) at (${w.x}, ${w.z})`);
    assert(close(p.x, w.x) && close(p.z, w.z), "the eye x/z did not follow the walker");
  }
});

check("the position is clamped to the world bound", () => {
  const w = createWalker({ x: 0, z: -100, yaw: 0 });
  for (let i = 0; i < 100; i++) w.move(1, { forward: true });
  assert(close(w.z, -half), `z=${w.z} (expected the clamp ${-half})`);
  assert(Math.abs(w.x) <= half && Math.abs(w.z) <= half, `position (${w.x}, ${w.z}) escaped the world`);
});

check("no step enters the lake basin below the token waterLevel", () => {
  const w = createWalker({ x: 0, z: -140, yaw: Math.PI }); // facing the lake at the origin
  let blocked = 0;
  for (let i = 0; i < 300; i++) {
    if (!w.move(0.25, { forward: true })) blocked += 1;
    assert(heightAt(w.x, w.z) >= tokens.waterLevel, `in the lake at (${w.x.toFixed(2)}, ${w.z.toFixed(2)}) — ground ${heightAt(w.x, w.z).toFixed(3)} < water ${tokens.waterLevel}`);
  }
  assert(blocked > 0, "the walk never reached the lake edge");
});

check("mouse look turns the yaw and pitch with the mouse delta", () => {
  const w = createWalker({ yaw: 0, pitch: 0 });
  const beforeYaw = w.yaw;
  const beforePitch = w.pitch;
  w.look(24, 12);
  assert(w.yaw !== beforeYaw, "yaw did not change with the mouse");
  assert(w.pitch !== beforePitch, "pitch did not change with the mouse");
  assert(w.yaw < 0, `yaw ${w.yaw} should turn the view right (mouse delta +x)`);
  assert(w.pitch < 0, `pitch ${w.pitch} should tilt down (mouse delta +y)`);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
