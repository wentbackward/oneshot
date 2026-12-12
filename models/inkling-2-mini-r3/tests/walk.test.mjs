#!/usr/bin/env node
// ================================================================
// Unit tests — the walk module (stillwater/src/walk.js)
//
// Proves the first-person walker (no WebGL, no document, no clock —
// heightAt is read from stillwater/src/terrain.js and every design value
// is read from stillwater/src/tokens.js, never a literal):
//  1. the walker exposes the movement contract: { x, z, yaw, pitch,
//     applyMove(direction, dt), applyLook(movementX, movementY), camera() };
//  2. the default sensitivity comes from the token file and is editable live;
//  3. forward moves the walker along the facing direction (yaw-derived
//     horizontal) at the token-file speed times dt;
//  4. strafe left/right moves along the facing perpendicular;
//  5. diagonal input stays at walking speed (normalised);
//  6. no key and dt = 0 move nothing;
//  7. successive look deltas accumulate yaw/pitch and persist across frames;
//  8. pitch clamps at ±tokens.walker.pitchLimit while yaw never clamps;
//  9. camera() returns the camera position — x/z equal the walker and y equals
//     heightAt(x, z) + tokens.walker.eyeHeight;
// 10. the walker never walks into the lake — a candidate whose ground is
//     below the water level is rejected and the walker stays at the last land
//     position;
// 11. a position beyond the world edge is clamped to the world bounds.
//
// Run: node tests/walk.test.mjs
// ================================================================
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let walk = null;
let tokens = null;
let terrain = null;
let loadError = null;
try {
  walk = await import(path.join(root, "stillwater/src/walk.js"));
  tokens = (await import(path.join(root, "stillwater/src/tokens.js"))).tokens;
  terrain = await import(path.join(root, "stillwater/src/terrain.js"));
} catch (err) {
  loadError = err;
}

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

function requireModules() {
  if (loadError) throw new Error(`walk module did not load: ${loadError.message}`);
  assert.equal(typeof walk.createWalker, "function", "walk module must export createWalker");
  assert.ok(tokens && typeof tokens === "object", "tokens module did not load");
  assert.ok(terrain && typeof terrain.heightAt === "function", "terrain module did not load");
}

function makeWalker(options = {}) {
  requireModules();
  return walk.createWalker(options);
}

const EPSILON = 1e-9;

function step(walker, direction, dt) {
  walker.applyMove(direction, dt);
}

const NO_KEYS = { forward: false, back: false, strafeLeft: false, strafeRight: false };

// 1. the movement contract ────────────────────────────────────────────────────
check("the walker exposes { x, z, yaw, pitch, applyMove, applyLook, camera }", () => {
  const walker = makeWalker({ x: 0, z: 45, yaw: 0, pitch: 0 });
  for (const field of ["x", "z", "yaw", "pitch"]) {
    assert.equal(typeof walker[field], "number", `walker.${field} must be a number`);
  }
  for (const fn of ["applyMove", "applyLook", "camera"]) {
    assert.equal(typeof walker[fn], "function", `walker.${fn} must be a function`);
  }
});

// 2. the default sensitivity comes from the token file and is editable live ──
check("the default sensitivity comes from the token file and is editable live", () => {
  const walker = makeWalker({ x: 0, z: 45, yaw: 0, pitch: 0 });
  assert.equal(walker.sensitivity, tokens.walker.sensitivity, "walker.sensitivity must default to tokens.walker.sensitivity");

  walker.sensitivity = 0.01;
  walker.applyLook(2, 0);
  assert.ok(
    Math.abs(walker.yaw - 2 * 0.01) < EPSILON,
    `after an edit, one pixel of yaw must be sensitivity x 1 px, walker.yaw is ${walker.yaw}`,
  );
});

// 3. forward moves along the facing direction ───────────────────────────────
check("forward moves the walker toward the facing direction at the token-file speed times dt", () => {
  const yaw = 0.8;
  const dt = 1.5;
  const walker = makeWalker({ x: 0, z: 45, yaw, pitch: 0 });
  const before = { x: walker.x, z: walker.z };
  step(walker, { forward: true, back: false, strafeLeft: false, strafeRight: false }, dt);
  const speed = tokens.walker.speed;
  const dx = walker.x - before.x;
  const dz = walker.z - before.z;
  const expectedDx = -Math.sin(yaw) * speed * dt;
  const expectedDz = -Math.cos(yaw) * speed * dt;
  assert.ok(Math.abs(dx - expectedDx) < 1e-7, `expected forward Δx ${expectedDx}, got ${dx}`);
  assert.ok(Math.abs(dz - expectedDz) < 1e-7, `expected forward Δz ${expectedDz}, got ${dz}`);

  const back = makeWalker({ x: 0, z: 45, yaw, pitch: 0 });
  const beforeBack = { x: back.x, z: back.z };
  step(back, { forward: false, back: true, strafeLeft: false, strafeRight: false }, dt);
  assert.ok(Math.abs((back.x - beforeBack.x) + expectedDx) < 1e-7, "back must reverse the forward direction");
  assert.ok(Math.abs((back.z - beforeBack.z) + expectedDz) < 1e-7, "back must reverse the forward direction");
});

// 4. strafe left/right moves along the perpendicular ────────────────────────
check("strafe left/right moves along the facing perpendicular", () => {
  const yaw = 0.8;
  const dt = 1.0;
  const right = makeWalker({ x: 0, z: 45, yaw, pitch: 0 });
  const beforeRight = { x: right.x, z: right.z };
  step(right, { forward: false, back: false, strafeLeft: false, strafeRight: true }, dt);
  const speed = tokens.walker.speed;
  assert.ok(Math.abs((right.x - beforeRight.x) - speed * dt * Math.cos(yaw)) < 1e-7, "strafeRight Δx must follow cos(yaw)");
  assert.ok(Math.abs((right.z - beforeRight.z) - -speed * dt * Math.sin(yaw)) < 1e-7, "strafeRight Δz must follow -sin(yaw)");

  const left = makeWalker({ x: 0, z: 45, yaw, pitch: 0 });
  const beforeLeft = { x: left.x, z: left.z };
  step(left, { forward: false, back: false, strafeLeft: true, strafeRight: false }, dt);
  assert.ok(Math.abs((left.x - beforeLeft.x) + speed * dt * Math.cos(yaw)) < 1e-7, "strafeLeft must reverse the perpendicular");
  assert.ok(Math.abs((left.z - beforeLeft.z) - speed * dt * Math.sin(yaw)) < 1e-7, "strafeLeft must reverse the perpendicular");
});

// 5. diagonal input stays at walking speed ──────────────────────────────────
check("diagonal input stays at walking speed (normalised, never √2x)", () => {
  const yaw = 0.8;
  const dt = 1.0;
  const walker = makeWalker({ x: 0, z: 45, yaw, pitch: 0 });
  const before = { x: walker.x, z: walker.z };
  step(walker, { forward: true, back: false, strafeLeft: false, strafeRight: true }, dt);
  const speed = tokens.walker.speed;
  const moved = Math.hypot(walker.x - before.x, walker.z - before.z);
  assert.ok(
    Math.abs(moved - speed * dt) < 1e-7,
    `diagonal must travel exactly speed x dt (${(speed * dt).toFixed(3)} m), got ${moved.toFixed(3)} m`,
  );
});

// 6. no key and dt = 0 move nothing ─────────────────────────────────────────
check("no key and dt = 0 move nothing", () => {
  const walker = makeWalker({ x: 0, z: 45, yaw: 0.8, pitch: 0.1 });
  const before = { x: walker.x, z: walker.z };
  step(walker, NO_KEYS, 0.5);
  step(walker, { forward: true, back: false, strafeLeft: false, strafeRight: false }, 0);
  assert.ok(Math.abs(walker.x - before.x) < EPSILON, "an empty direction and dt = 0 must not move the walker");
  assert.ok(Math.abs(walker.z - before.z) < EPSILON, "an empty direction and dt = 0 must not move the walker");

  walker.applyLook(0, 0);
  assert.ok(Math.abs(walker.yaw - 0.8) < EPSILON, "a zero look delta must not move yaw");
  assert.ok(Math.abs(walker.pitch - 0.1) < EPSILON, "a zero look delta must not move pitch");
});

// 7. successive look deltas accumulate across frames ───────────────────────
check("successive look deltas accumulate yaw/pitch and persist across frames", () => {
  const walker = makeWalker({ x: 0, z: 45, yaw: 0, pitch: 0 });
  const sensitivity = walker.sensitivity;
  walker.applyLook(3, -2);
  step(walker, { forward: true, back: false, strafeLeft: false, strafeRight: false }, 0.25);
  walker.applyLook(2, 5);
  assert.ok(
    Math.abs(walker.yaw - (3 + 2) * sensitivity) < 1e-12,
    `successive deltas must accumulate yaw += movementX x sensitivity (expected ${(5 * sensitivity).toFixed(5)}, got ${walker.yaw})`,
  );
  assert.ok(
    Math.abs(walker.pitch - (-2 + 5) * sensitivity) < 1e-12,
    `successive deltas must accumulate pitch (expected ${(3 * sensitivity).toFixed(5)}, got ${walker.pitch})`,
  );
});

// 8. pitch clamps, yaw never clamps ─────────────────────────────────────────
check("pitch clamps at ±tokens.walker.pitchLimit while yaw never clamps", () => {
  const walker = makeWalker({ x: 0, z: 45, yaw: 0, pitch: 0 });
  const limit = tokens.walker.pitchLimit;
  walker.applyLook(0, 10_000); // a huge positive delta
  assert.ok(Math.abs(walker.pitch - limit) < EPSILON, `positive pitch must clamp at ${limit}`);
  const yawAfterFirst = walker.yaw;

  walker.applyLook(10_000, 10_000);
  assert.ok(Math.abs(walker.pitch - limit) < EPSILON, "pitch must stay clamped at the limit");
  assert.ok(
    walker.yaw > yawAfterFirst,
    "yaw must never clamp — it must grow past any viewport edge",
  );
  assert.ok(
    Math.abs(walker.yaw - 10_000 * walker.sensitivity) < 1e-12,
    `yaw must be the accumulated 10,000 px x sensitivity (${10_000 * walker.sensitivity}), got ${walker.yaw}`,
  );

  walker.applyLook(0, -10_000);
  assert.ok(Math.abs(walker.pitch - -limit) < EPSILON, `negative pitch must clamp at -${limit}`);
});

// 9. camera() returns the camera position ────────────────────────────────────
check("camera() returns the camera position — x/z equal the walker, y equals ground + eyeHeight", () => {
  const walker = makeWalker({ x: 0, z: 45, yaw: 0.8, pitch: 0 });
  step(walker, { forward: true, back: false, strafeLeft: false, strafeRight: false }, 1.0);
  const camera = walker.camera();
  const eyeHeight = tokens.walker.eyeHeight;
  assert.ok(Math.abs(camera.x - walker.x) < EPSILON, "camera x must equal the walker x");
  assert.ok(Math.abs(camera.z - walker.z) < EPSILON, "camera z must equal the walker z");
  assert.ok(
    Math.abs(camera.y - (terrain.heightAt(walker.x, walker.z) + eyeHeight)) < EPSILON,
    `camera y must be ground + eyeHeight (${terrain.heightAt(walker.x, walker.z) + eyeHeight}), got ${camera.y}`,
  );
});

// 10. the walker never walks into the lake ────────────────────────────────────
check("a candidate whose ground is below the water level is rejected — the walker stays at the last land position", () => {
  const walker = makeWalker({ x: 0, z: 45, yaw: 0, pitch: 0 });
  assert.ok(
    terrain.heightAt(walker.x, walker.z) >= tokens.lake.waterLevel,
    "the walker must start on land (ground above the water level)",
  );

  let converged = false;
  for (let i = 0; i < 400 && !converged; i += 1) {
    const px = walker.x;
    const pz = walker.z;
    step(walker, { forward: true, back: false, strafeLeft: false, strafeRight: false }, 0.5);
    assert.ok(
      terrain.heightAt(walker.x, walker.z) >= tokens.lake.waterLevel,
      `step ${i}: the walker must stay above the water level (height ${terrain.heightAt(walker.x, walker.z)})`,
    );
    if (walker.x === px && walker.z === pz) converged = true;
  }
  assert.ok(converged, "walking toward the lake must eventually stop the walker (clamped at the last land position)");
  assert.ok(
    walker.z > tokens.lake.minZ,
    `the walker must never reach the lake interior (z ${walker.z} vs minZ ${tokens.lake.minZ})`,
  );
});

// 11. the world edge is a hard clamp ──────────────────────────────────────────
check("a position beyond the world edge is clamped to the world bounds", () => {
  const minX = tokens.world.minX;
  const minZ = tokens.world.minZ;

  const left = makeWalker({ x: minX + 2, z: 0, yaw: Math.PI / 2, pitch: 0 });
  for (let i = 0; i < 100; i += 1) {
    const before = left.x;
    step(left, { forward: true, back: false, strafeLeft: false, strafeRight: false }, 0.5);
    if (left.x === before) break;
  }
  assert.ok(Math.abs(left.x - minX) < 1e-9, `the walker must clamp at the world minX (${minX}), got ${left.x}`);
  assert.ok(Math.abs(left.z - 0) < 1e-9, "a forward move along yaw keeps z fixed");

  const south = makeWalker({ x: 0, z: minZ + 1, yaw: 0, pitch: 0 });
  for (let i = 0; i < 100; i += 1) {
    const before = south.z;
    step(south, { forward: true, back: false, strafeLeft: false, strafeRight: false }, 0.5);
    if (south.z === before) break;
  }
  assert.ok(Math.abs(south.z - minZ) < 1e-9, `the walker must clamp at the world minZ (${minZ}), got ${south.z}`);
  assert.ok(Math.abs(south.x - 0) < 1e-9, "a forward move along yaw keeps x fixed");
});

// Summary ─────────────────────────────────────────────────────────────────────
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
