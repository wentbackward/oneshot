#!/usr/bin/env node
// ================================================================
// Walk / look / jump boot test — Inkling 2 mini mineworld
//
// Hermetic: boots the product's real inline <script> from
// models/inkling-2-mini/mineworld.html inside a node:vm context with
// DOM/THREE stubbed — nothing is downloaded and no browser is started.
// Input is fed through the product's own registered key/mouse handlers,
// exactly as a browser would dispatch it; the test drives the real loop
// one frame at a time via Mineworld.step().
//
// Asserts the movement and ground rules from the PRD:
//   - W walks the player forward along the yawed heading; A/D strafe
//     perpendicularly (no drift into the heading axis); walking on a
//     pitched view still walks the yawed heading;
//   - mouse deltas rotate yaw and pitch; pitch is clamped to a bounded
//     band and further deltas at the band do not flip or oscillate it;
//   - a player dropped above a column reaches rest with feet exactly at
//     that column's top-block surface (gravity + collision, no
//     integration step below the surface, no phasing through); pressing
//     Space while grounded lifts the player, and it lands back on the
//     surface in finite time — no below-surface step anywhere in the path.
// ================================================================
import { bootProduct } from "./vm-boot.mjs";

const { app, handlers, bootError } = bootProduct();

let passed = 0;
let failed = 0;
const failures = [];

function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; failures.push(name); console.error(`FAIL - ${name}\n       ${err.message}`); }
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }

const DT = 1 / 60;

// Feed input exactly as the browser would: through the handlers the
// product registered on window.
function keyDown(code) { for (const h of handlers.keydown ?? []) h({ code, repeat: false, preventDefault() {} }); }
function keyUp(code) { for (const h of handlers.keyup ?? []) h({ code, preventDefault() {} }); }
function mouseMove(dx, dy) { for (const h of handlers.mousemove ?? []) h({ movementX: dx, movementY: dy }); }

// Reset the player to a known state through the product's real input
// path (clear held keys first), then optionally drop it from above the
// column at (x, z).
function resetPlayer(x, z, opts = {}) {
  const p = app.player;
  for (const code of ["KeyW", "KeyA", "KeyS", "KeyD", "Space"]) keyUp(code);
  p.yaw = opts.yaw ?? 0;
  p.pitch = opts.pitch ?? 0;
  p.vy = 0;
  p.x = x; p.z = z;
  if (opts.drop) {
    p.y = app.surfaceAt(x, z) + (opts.feetAbove ?? 2.5);
    p.grounded = false;
  } else {
    p.y = app.surfaceAt(x, z);
    p.grounded = true;
  }
  return app.player;
}

function yawedHeading(yaw) {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

// ----- movement ------------------------------------------------------
check("feeding W walks the player forward along the yawed heading", () => {
  assert(bootError === null, `boot threw: ${bootError && bootError.message}`);
  assert(app, "boot did not publish window.Mineworld");
  const p = resetPlayer(12, 12, { yaw: 0.9 });
  const x0 = p.x, z0 = p.z;
  const heading = yawedHeading(p.yaw);
  keyDown("KeyW");
  const steps = 20;
  for (let i = 0; i < steps; i++) app.step(DT);
  keyUp("KeyW");
  const dx = p.x - x0, dz = p.z - z0;
  const dist = Math.hypot(dx, dz);
  assert(Math.abs(dist - app.WALK_SPEED * steps * DT) < 1e-6,
    `W walked ${dist} units, expected ${app.WALK_SPEED * steps * DT}`);
  const along = (dx * heading.x + dz * heading.z) / dist;
  assert(Math.abs(along - 1) < 1e-6,
    `W displacement (${dx}, ${dz}) is not along the heading (along-heading fraction ${along})`);
});

check("A and D produce strafe displacement perpendicular to the heading, with no drift into the heading axis", () => {
  assert(app, "boot missing window.Mineworld");
  const steps = 20;
  for (const [code, sideSign] of [["KeyA", -1], ["KeyD", 1]]) {
    const p = resetPlayer(12, 12, { yaw: 0.9 });
    const x0 = p.x, z0 = p.z;
    const heading = yawedHeading(p.yaw);
    const right = { x: Math.cos(p.yaw), z: -Math.sin(p.yaw) };
    keyDown(code);
    for (let i = 0; i < steps; i++) app.step(DT);
    keyUp(code);
    const dx = p.x - x0, dz = p.z - z0;
    const dist = Math.hypot(dx, dz);
    assert(dist > 0, `${code} did not move the player`);
    const along = dx * heading.x + dz * heading.z;
    assert(Math.abs(along) < 1e-6,
      `${code} drifted into the heading axis by ${along} units (displacement ${dx}, ${dz})`);
    const lateral = dx * right.x + dz * right.z;
    assert(Math.sign(lateral) === sideSign && Math.abs(lateral) > 0,
      `${code} stepped sideways the wrong way (lateral ${lateral}, expected sign ${sideSign})`);
    assert(Math.abs(dist - app.WALK_SPEED * steps * DT) < 1e-6,
      `${code} strafed ${dist} units, expected ${app.WALK_SPEED * steps * DT}`);
  }
});

check("holding W on a pitched view still walks along the yawed heading", () => {
  assert(app, "boot missing window.Mineworld");
  const p = resetPlayer(12, 12, { yaw: 0.9 });
  for (let i = 0; i < 40; i++) mouseMove(0, -5); // look up
  assert(p.pitch > 0.2, `view did not pitch up (pitch ${p.pitch})`);
  assert(Math.abs(p.pitch) <= app.PITCH_LIMIT + 1e-12,
    `pitch ${p.pitch} outside the bounded band ±${app.PITCH_LIMIT}`);
  const x0 = p.x, z0 = p.z;
  const heading = yawedHeading(p.yaw);
  keyDown("KeyW");
  const steps = 20;
  for (let i = 0; i < steps; i++) app.step(DT);
  keyUp("KeyW");
  const dx = p.x - x0, dz = p.z - z0;
  const dist = Math.hypot(dx, dz);
  const along = (dx * heading.x + dz * heading.z) / dist;
  assert(Math.abs(along - 1) < 1e-6,
    `pitched W walked (${dx}, ${dz}), not along the yawed heading (along-heading fraction ${along})`);
  assert(Math.abs(dist - app.WALK_SPEED * steps * DT) < 1e-6,
    `pitched W walked ${dist} units, expected ${app.WALK_SPEED * steps * DT}`);
});

check("walking downhill along the yawed heading keeps the feet at the surface", () => {
  assert(app, "boot missing window.Mineworld");
  // Straight downhill path: from cell (4, 0) the heading toward -x
  // descends 5 -> 4 -> 4 -> 3 across the cell boundaries.
  const p = resetPlayer(4, 0, { yaw: Math.PI / 2 });
  const heading = yawedHeading(p.yaw);
  keyDown("KeyW");
  const steps = 40;
  for (let i = 0; i < steps; i++) {
    app.step(DT);
    const surface = app.surfaceAt(p.x, p.z);
    assert(surface !== null, `walked off the world edge at (${p.x}, ${p.z})`);
    assert(p.y === surface,
      `feet at ${p.y} after step ${i + 1}, expected the surface ${surface} (x ${p.x.toFixed(3)}, z ${p.z.toFixed(3)})`);
  }
  keyUp("KeyW");
  const dx = p.x - 4, dz = p.z - 0;
  const dist = Math.hypot(dx, dz);
  assert(dist > 0, "W did not move the player along the heading");
  const along = (dx * heading.x + dz * heading.z) / dist;
  assert(Math.abs(along - 1) < 1e-6,
    `downhill walker drifted off the heading (along-heading fraction ${along})`);
});

// ----- look ------------------------------------------------------
check("mouse deltas rotate yaw and pitch; pitch is clamped to a bounded band without flipping or oscillating", () => {
  assert(app, "boot missing window.Mineworld");
  const p = resetPlayer(12, 12, { yaw: 0, pitch: 0 });
  const startYaw = p.yaw;
  const limit = app.PITCH_LIMIT;
  const samples = [];
  for (let i = 0; i < 200; i++) {
    mouseMove(10, -10); // mouse right + mouse up
    samples.push(p.pitch);
  }
  assert(p.yaw < startYaw, `mouse right did not rotate yaw (start ${startYaw}, now ${p.yaw})`);
  assert(p.yaw < startYaw - 1, `mouse right barely rotated yaw (${p.yaw - startYaw} rad)`);
  // before the band edge, pitch strictly increased (mouse up = look up)
  const before = samples.findIndex((s) => s >= limit - 1e-9);
  assert(before > 0, "pitch never reached the clamp");
  for (let i = 1; i < before; i++) {
    assert(samples[i] >= samples[i - 1] - 1e-12,
      `pitch not monotone before the clamp (samples ${i - 1},${i}: ${samples[i - 1]} -> ${samples[i]})`);
  }
  assert(samples[samples.length - 1] === limit,
    `pitch did not pin at the band edge (stuck at ${samples[samples.length - 1]}, expected ${limit})`);
  for (let i = before; i < samples.length; i++) {
    assert(samples[i] === limit,
      `pitch moved off the band edge after reaching it (sample ${i}: ${samples[i]}) — flipped or oscillated`);
  }
  // The −limit band: mouse down (positive dy) pitches the view down and
  // pins at the same bounded band edge — the same pattern, mirrored.
  const pDown = resetPlayer(12, 12, { yaw: 0, pitch: 0 });
  const startYawDown = pDown.yaw;
  const samplesDown = [];
  for (let i = 0; i < 200; i++) {
    mouseMove(0, 10); // mouse down
    samplesDown.push(pDown.pitch);
  }
  assert(pDown.yaw === startYawDown,
    `dx = 0 should not rotate yaw (start ${startYawDown}, now ${pDown.yaw})`);
  const beforeDown = samplesDown.findIndex((s) => s <= -limit + 1e-9);
  assert(beforeDown > 0, "pitch never reached the lower band edge");
  for (let i = 1; i < beforeDown; i++) {
    assert(samplesDown[i] <= samplesDown[i - 1] + 1e-12,
      `pitch not monotone before the clamp (samples ${i - 1},${i}: ${samplesDown[i - 1]} -> ${samplesDown[i]})`);
  }
  assert(samplesDown[samplesDown.length - 1] === -limit,
    `pitch did not pin at the lower band edge (stuck at ${samplesDown[samplesDown.length - 1]}, expected ${-limit})`);
  for (let i = beforeDown; i < samplesDown.length; i++) {
    assert(samplesDown[i] === -limit,
      `pitch moved off the lower band edge after reaching it (sample ${i}: ${samplesDown[i]}) — flipped or oscillated`);
  }
});

// ----- physics -----------------------------------------------------
check("a player dropped from above a column reaches rest with feet exactly at that column's top-block surface", () => {
  assert(app, "boot missing window.Mineworld");
  const col = app.world.columns.find((c) => c.x === 12 && c.z === 12);
  assert(col, "world column (12, 12) missing from the generated world");
  const surface = col.height; // cells fill [0, height); the top-block surface is y == height
  const p = resetPlayer(12, 12, { drop: true, feetAbove: 2.5 });
  assert(p.y > surface, `drop spawn not above the surface (feet ${p.y}, surface ${surface})`);
  let steps = 0;
  let minDiff = Infinity;
  for (; steps < 1000; steps++) {
    app.step(DT);
    const diff = p.y - surface;
    if (diff < minDiff) minDiff = diff;
    if (p.grounded && p.vy === 0) break;
  }
  assert(p.grounded, `player never reached rest (after ${steps} steps, feet ${p.y})`);
  assert(p.y === surface, `player rests with feet at ${p.y}, expected exactly the surface ${surface}`);
  assert(minDiff >= -1e-6, `feet dipped ${-minDiff} below the surface at some integration step`);
});

check("pressing Space while grounded lifts the player, and it lands back on a surface in finite time", () => {
  assert(app, "boot missing window.Mineworld");
  const col = app.world.columns.find((c) => c.x === 12 && c.z === 12);
  assert(col, "world column (12, 12) missing from the generated world");
  const surface = col.height;
  const p = resetPlayer(12, 12);
  assert(p.grounded && p.y === surface, `spawn not grounded on the surface (grounded ${p.grounded}, feet ${p.y}, surface ${surface})`);
  keyDown("Space");
  assert(!p.grounded, "Space did not lift the player off the ground");
  assert(p.vy > 0, `Space did not lift the player (vy ${p.vy})`);
  keyUp("Space");
  let steps = 0;
  let minDiff = Infinity;
  for (; steps < 1000; steps++) {
    app.step(DT);
    const diff = p.y - surface;
    if (diff < minDiff) minDiff = diff;
    if (p.grounded && p.vy === 0) break;
  }
  assert(p.grounded, `player never landed back on the surface (after ${steps} steps, feet ${p.y})`);
  assert(p.y === surface, `player landed at ${p.y}, expected exactly the surface ${surface}`);
  assert(minDiff >= -1e-6, `feet dipped ${-minDiff} below the surface anywhere in the arc`);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
