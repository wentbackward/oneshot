#!/usr/bin/env node
// tests/asteroids-drones.test.mjs — enemy drones for Asteroid Horizon.
//
// Covers the acceptance criteria for "Enemy drones chase the player from wave 2" (#202):
//   the wave spawns drones from wave 2 onward (count grows with the wave number, zero in wave 1);
//   each drone steers toward the player every tick — its position moves closer along the
//   shortest wrapped path, and it cannot overshoot the player (no oscillation);
//   a laser destroying a drone scores 25 and bursts explosion particles;
//   drones are never split into children (destroying one drops nothing);
//   drones render as a distinct vector shape (palette constant) — a spiky marker with a
//   pulsing radius/opacity that never falls back to image drawing, and that reads the
//   drone's own state (position, pulse phase).
//
// Run: node tests/asteroids-drones.test.mjs
import { PALETTE } from "../asteroids/palette.js";
import {
  DRONE_RADIUS,
  DRONE_POINTS,
  DRONE_SPEED,
  droneCount,
  createDrone,
  stepDrone,
} from "../asteroids/drones.js";
import { createWave, startWave, stepWave, destroyHazard } from "../asteroids/waves.js";
import { createLaser, impactOn, hitTest, stepLasers, LASER_LIFETIME } from "../asteroids/lasers.js";
import { PARTICLE_COUNT } from "../asteroids/particles.js";
import { drawDrone } from "../asteroids/render.js";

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

// Deterministic RNG so spawned positions/phases are hermetic (not flaky).
function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BOUNDS = { w: 800, h: 600 };

// Shortest wrapped distance between two points on the toroid.
function wrappedDistance(a, b, bounds) {
  const dx = wrapDelta(b.x - a.x, bounds.w);
  const dy = wrapDelta(b.y - a.y, bounds.h);
  return Math.hypot(dx, dy);
}
function wrapDelta(d, size) {
  return ((((d + size / 2) % size) + size) % size) - size / 2;
}

// --- spawning: waves 2+ spawn drones, count grows with the wave number ---

check("the wave spawns no drones in wave 1, then one drone in wave 2 and grows from there", () => {
  const w1 = createWave(1);
  startWave(w1, BOUNDS, mulberry32(1));
  assert(w1.drones.length === 0, `wave 1 should spawn 0 drones, got ${w1.drones.length}`);

  const w2 = createWave(2);
  startWave(w2, BOUNDS, mulberry32(2));
  assert(w2.drones.length === 1, `wave 2 should spawn 1 drone, got ${w2.drones.length}`);

  const w3 = createWave(3);
  startWave(w3, BOUNDS, mulberry32(3));
  assert(w3.drones.length === 2, `wave 3 should spawn 2 drones, got ${w3.drones.length}`);

  const w4 = createWave(4);
  startWave(w4, BOUNDS, mulberry32(4));
  assert(w4.drones.length === 3, `wave 4 should spawn 3 drones, got ${w4.drones.length}`);
  assert(w2.drones.length < w3.drones.length && w3.drones.length < w4.drones.length,
    "the drone count must grow with the wave number");
});

check("the drone count grows with the wave number but is zero before wave 2 (never negative)", () => {
  assert(droneCount(1) === 0, `wave 1 should spawn 0 drones, got ${droneCount(1)}`);
  assert(droneCount(2) === 1, `wave 2 should spawn 1 drone, got ${droneCount(2)}`);
  assert(droneCount(3) === 2, `wave 3 should spawn 2 drones, got ${droneCount(3)}`);
  assert(droneCount(0) === 0 && droneCount(-1) === 0, `non-positive waves must spawn 0 drones, got ${droneCount(0)}/${droneCount(-1)}`);
});

check("spawned drones are born inside the bounds at the documented radius", () => {
  const wave = createWave(3);
  startWave(wave, BOUNDS, mulberry32(11));
  assert(wave.drones.length === droneCount(3));
  for (const drone of wave.drones) {
    assert(drone.radius === DRONE_RADIUS, `drone radius ${drone.radius} should be DRONE_RADIUS ${DRONE_RADIUS}`);
    assert(drone.x >= drone.radius && drone.x <= BOUNDS.w - drone.radius, `drone out of bounds: x=${drone.x}`);
    assert(drone.y >= drone.radius && drone.y <= BOUNDS.h - drone.radius, `drone out of bounds: y=${drone.y}`);
  }
});

// --- chase: every tick moves closer, along the shortest wrapped path, no overshoot ---

check("each drone steers toward the player every tick — distance strictly decreases", () => {
  const player = { x: 600, y: 300 };
  const drone = createDrone({ x: 100, y: 100, rng: mulberry32(5) });
  const before = wrappedDistance(drone, player, BOUNDS);
  let previous = before;
  for (let i = 0; i < 25; i += 1) {
    stepDrone(drone, 1 / 60, player, BOUNDS);
    const now = wrappedDistance(drone, player, BOUNDS);
    assert(now <= previous, `drone moved away: ${previous.toFixed(2)} -> ${now.toFixed(2)}`);
    previous = now;
  }
  assert(previous < before, `drone never got closer (${before.toFixed(1)} -> ${previous.toFixed(1)})`);
});

check("a drone steers along the shortest wrapped path, not the long way around", () => {
  // Drone at x=10, player at x=795 — 15px on the other side of the wrap, 785px the long way.
  const player = { x: 795, y: 300 };
  const drone = createDrone({ x: 10, y: 300, rng: mulberry32(5) });
  const before = wrappedDistance(drone, player, BOUNDS);
  assert(before < 20, `wrapped distance should be a few px, got ${before.toFixed(2)}`);
  stepDrone(drone, 0.1, player, BOUNDS);
  const after = wrappedDistance(drone, player, BOUNDS);
  assert(after < before, `drone should move toward the player across the wrap: ${before.toFixed(2)} -> ${after.toFixed(2)}`);
  assert(drone.x < 10, `drone should move the short way (decreasing x, toward the wrap), got x=${drone.x.toFixed(2)}`);
});

check("a drone cannot overshoot the player (no oscillation into a fixed offset)", () => {
  const player = { x: 200, y: 200 };
  // Closer than one step (DRONE_SPEED * dt) — the clamp must stop it at the player.
  const oneStep = DRONE_SPEED * 0.1;
  const drone = createDrone({ x: 200 - oneStep * 0.5, y: 200, rng: mulberry32(6) });
  const before = wrappedDistance(drone, player, BOUNDS);
  stepDrone(drone, 0.1, player, BOUNDS);
  assert(wrappedDistance(drone, player, BOUNDS) < before, "drone should be at the player after a step");
  stepDrone(drone, 0.1, player, BOUNDS);
  stepDrone(drone, 0.1, player, BOUNDS);
  assert(wrappedDistance(drone, player, BOUNDS) === 0, "drone should sit on the player, not oscillate past it");
});

check("a drone exactly on the player holds still (zero distance is not divide-by-zero)", () => {
  const player = { x: 400, y: 300 };
  const drone = createDrone({ x: 400, y: 300, rng: mulberry32(7) });
  stepDrone(drone, 1 / 60, player, BOUNDS);
  assert(drone.x === 400 && drone.y === 300, `drone should not move off the player, got (${drone.x}, ${drone.y})`);
});

// --- kill flow: a laser destroying a drone scores 25 and bursts particles ---

// --- kill flow: toroid consistency (review finding #202, MUST-FIX / SHOULD-FIX) ---

check("a laser hits a drone across the world wrap edges (screen-edge case)", () => {
  // The world is a toroid: a laser 6px from a drone across the right/left edge is
  // 788px apart by raw Euclidean distance but 6px along the wrapped path.
  const laser = createLaser({ x: 797, y: 300, heading: 0 });
  const drone = createDrone({ x: 3, y: 300, rng: mulberry32(21) });
  const hit = hitTest(laser, [drone], BOUNDS);
  assert(hit, "a laser 6px from the drone across the wrap must hit (raw distance is ~794px)");
  assert(hit.distance < 20, `the reported distance must be the wrapped one (got ${hit.distance})`);

  // Same on the vertical edge: 8px across the bottom/top wrap.
  const laserY = createLaser({ x: 300, y: 596, heading: 0 });
  const droneY = createDrone({ x: 300, y: 4, rng: mulberry32(22) });
  const hitY = hitTest(laserY, [droneY], BOUNDS);
  assert(hitY, "a laser 8px from the drone across the bottom/top wrap must hit");
});

check("a laser firing from the right edge hits a chase drone across the wrap (reachable simulation)", () => {
  // Ship at x=780 fires right (heading 0); a drone at x=2 chases the player along the
  // short wrapped path. The two are within ~2px of each other at the wrap crossing.
  const player = { x: 780, y: 300 };
  const drone = createDrone({ x: 2, y: 300, rng: mulberry32(23) });
  const lasers = [createLaser({ x: 780, y: 300, heading: 0 })];
  let hit = false;
  const dt = 1 / 60;
  for (let t = 0; t < LASER_LIFETIME && lasers.length > 0; t += dt) {
    stepDrone(drone, dt, player, BOUNDS);
    stepLasers(lasers, dt, BOUNDS);
    if (lasers.length > 0 && hitTest(lasers[0], [drone], BOUNDS)) { hit = true; break; }
  }
  assert(hit, "the laser must hit the chase drone at the wrap crossing");
});

check("destroyHazard reports a drone's own points, not the DRONE_POINTS constant", () => {
  const wave = createWave(2);
  startWave(wave, BOUNDS, mulberry32(24));
  const drone = wave.drones[0];
  assert(drone, "wave 2 should spawn a drone");
  drone.points = 50;
  const { points } = destroyHazard(wave, drone, mulberry32(25));
  assert(points === 50, `destroyHazard must report the drone's own points (50), got ${points}`);
});

check("a bare caller-supplied drone without points falls back to DRONE_POINTS", () => {
  const wave = createWave(2);
  startWave(wave, BOUNDS, mulberry32(26));
  const bare = { kind: "drone", x: 100, y: 100, radius: DRONE_RADIUS, phase: 0 };
  wave.drones.push(bare);
  const { points } = destroyHazard(wave, bare, mulberry32(27));
  assert(points === DRONE_POINTS, `a bare drone must fall back to DRONE_POINTS (${DRONE_POINTS}), got ${points}`);
  assert(!wave.drones.includes(bare), "the destroyed bare drone should leave the wave");
});

check("a laser hitting a drone scores 25 and bursts explosion particles at the hit point", () => {
  const drone = createDrone({ x: 350, y: 250, rng: mulberry32(8) });
  const laser = createLaser({ x: drone.x, y: drone.y, heading: 0 });
  const impact = impactOn(laser, [drone], BOUNDS, mulberry32(9));
  assert(impact, "a laser on the drone must hit");
  assert(impact.points === 25, `a drone should score 25, got ${impact.points}`);
  assert(DRONE_POINTS === 25, "DRONE_POINTS should be 25");
  assert(impact.particles.length === PARTICLE_COUNT, "impact should spawn bounded explosion particles");
  for (const p of impact.particles) {
    assert(Math.hypot(p.x - drone.x, p.y - drone.y) < 1e-9, "particles should spawn at the drone's position");
  }
});

check("a laser hitting a bare caller-supplied drone without points falls back to DRONE_POINTS", () => {
  const bare = { kind: "drone", x: 350, y: 250, radius: DRONE_RADIUS, phase: 0 };
  const laser = createLaser({ x: bare.x, y: bare.y, heading: 0 });
  const impact = impactOn(laser, [bare], BOUNDS, mulberry32(9));
  assert(impact, "a laser on the bare drone must hit");
  assert(impact.points === DRONE_POINTS, `a bare drone must fall back to DRONE_POINTS (${DRONE_POINTS}), got ${impact.points}`);
});

check("destroying a drone drops no children and reports 25 points", () => {
  const wave = createWave(2);
  startWave(wave, BOUNDS, mulberry32(10));
  const drone = wave.drones[0];
  assert(drone, "wave 2 should spawn a drone");
  const { points, children } = destroyHazard(wave, drone, mulberry32(12));
  assert(points === 25, `destroying a drone should score 25, got ${points}`);
  assert(children.length === 0, `drones must never split into children (got ${children.length})`);
  assert(!wave.drones.includes(drone), "the destroyed drone should leave the wave");
  assert(!wave.hazards.includes(drone), "the destroyed drone is not a rock and stays out of the rock hazards");
});

check("a foreign drone is refused by destroyHazard (returns null)", () => {
  const wave = createWave(2);
  startWave(wave, BOUNDS, mulberry32(10));
  const foreign = createDrone({ x: 100, y: 100, rng: mulberry32(13) });
  assert(destroyHazard(wave, foreign, mulberry32(14)) === null, "destroying a drone not in the wave must return null");
});

check("a wave completes only when every live drone is also destroyed", () => {
  const wave = createWave(2);
  startWave(wave, BOUNDS, mulberry32(15));
  assert(wave.drones.length === 1, "wave 2 should spawn one drone");
  // Destroy every rock but keep the drone alive — the wave must not pause yet.
  let i = 0;
  while (wave.hazards.length > 0) {
    destroyHazard(wave, wave.hazards[0], mulberry32(100 + i));
    i += 1;
    assert(i < 60, "wave never emptied — splitting bug?");
  }
  assert(wave.drones.length === 1, "the drone should still be alive");
  stepWave(wave, 1 / 60, BOUNDS, mulberry32(16));
  assert(wave.state !== "pause", `wave must not complete with a live drone (state ${wave.state})`);
  // Destroy the drone — the wave completes on the next step.
  destroyHazard(wave, wave.drones[0], mulberry32(17));
  assert(wave.drones.length === 0, "the drone should leave the wave");
  stepWave(wave, 1 / 60, BOUNDS, mulberry32(18));
  assert(wave.state === "pause", `wave should pause once every hazard and drone is destroyed, got ${wave.state}`);
});

// --- render: a distinct vector shape, pulsing, from the drone's own state ---

class RecordingCtx {
  constructor() {
    this.calls = [];
  }
  save() { this.calls.push(["save"]); }
  restore() { this.calls.push(["restore"]); }
  translate(x, y) { this.calls.push(["translate", x, y]); }
  rotate() {}
  beginPath() { this.calls.push(["beginPath"]); }
  closePath() { this.calls.push(["closePath"]); }
  moveTo(x, y) { this.calls.push(["moveTo", x, y]); }
  lineTo(x, y) { this.calls.push(["lineTo", x, y]); }
  stroke() { this.calls.push(["stroke", this.strokeStyle]); }
  fill() { this.calls.push(["fill", this.fillStyle]); }
  arc(x, y, r) { this.calls.push(["arc", x, y, r]); }
  fillRect() {}
  fillText() {}
  drawImage() { throw new Error("drawDrone must never fall back to image drawing"); }
  get globalAlpha() { return this._alpha ?? 1; }
  set globalAlpha(v) { this._alpha = v; this.calls.push(["globalAlpha", v]); }
}

// Every distinct outer-vertex radius recorded for a draw — the "pulsing radius".
function recordedOuterRadii(ctx) {
  const radii = [];
  for (const [op, x, y] of ctx.calls) {
    if (op === "moveTo" || op === "lineTo") {
      const r = Math.hypot(x, y);
      radii.push(r);
    }
  }
  return radii;
}

check("drones render as a distinct vector shape, not a rock — a spiky marker", () => {
  const drone = createDrone({ x: 300, y: 200, rng: mulberry32(20) });
  const ctx = new RecordingCtx();
  drawDrone(ctx, drone, { time: 0.4 });
  const ops = ctx.calls.map((c) => c[0]);
  assert(ops.includes("moveTo") && ops.includes("lineTo"), "the drone should be drawn as a spiky polygon");
  assert(ops.includes("closePath"), "the drone should close its polygon");
  const fills = ctx.calls.filter((c) => c[0] === "fill");
  assert(fills.length >= 1, "the drone should be filled");
  for (const [, style] of fills) {
    assert(style === PALETTE.DRONE, `fill style ${style} should be PALETTE.DRONE — a drone filled with any other palette colour would read as something else`);
  }
  assert(!ops.includes("arc"), "the drone should not be drawn as a plain circle (that is how a rock reads)");
  assert(ctx.calls.every((c) => c[0] !== "drawImage"), "the drone must be vector-only, never an image");
});

check("the drone renderer is wired to the drone state — spiky marker placed at the drone's position", () => {
  const drone = createDrone({ x: 410, y: 170, rng: mulberry32(21) });
  const ctx = new RecordingCtx();
  drawDrone(ctx, drone, { time: 1.25 });
  const translate = ctx.calls.find((c) => c[0] === "translate");
  assert(translate, "the renderer must place the shape at the drone's position");
  assert(Math.abs(translate[1] - 410) < 1e-9 && Math.abs(translate[2] - 170) < 1e-9,
    `shape translated to (${translate[1]}, ${translate[2]}) — expected the drone at (410, 170)`);
});

check("the drone render pulses its radius and opacity over time (and reads the drone's pulse phase)", () => {
  const drone = createDrone({ x: 100, y: 100, rng: mulberry32(22), phase: 0 });
  const early = new RecordingCtx();
  drawDrone(early, drone, { time: 0.0 });
  const late = new RecordingCtx();
  drawDrone(late, drone, { time: 0.35 });
  const earlyRadii = recordedOuterRadii(early);
  const lateRadii = recordedOuterRadii(late);
  assert(Math.max(...earlyRadii) !== Math.max(...lateRadii),
    `radius must pulse with time (earliest ${Math.max(...earlyRadii).toFixed(2)} vs ${Math.max(...lateRadii).toFixed(2)})`);
  const earlyAlpha = early.calls.find((c) => c[0] === "globalAlpha");
  const lateAlpha = late.calls.find((c) => c[0] === "globalAlpha");
  assert(earlyAlpha && lateAlpha, "the renderer must set globalAlpha for the pulse");
  assert(Math.abs(earlyAlpha[1] - lateAlpha[1]) > 1e-6,
    `opacity must pulse with time (${earlyAlpha[1]} -> ${lateAlpha[1]})`);

  // Two drones with different phases must pulse out of sync — the renderer reads the drone state.
  const other = createDrone({ x: 100, y: 100, rng: mulberry32(53), phase: Math.PI });
  const otherCtx = new RecordingCtx();
  drawDrone(otherCtx, other, { time: 0.35 });
  assert(Math.max(...recordedOuterRadii(otherCtx)) !== Math.max(...lateRadii),
    "drones with different pulse phases must render different pulse radii at the same time");
  assert(other.phase !== drone.phase, "the two drones should carry distinct pulse phases");
});

check("the drone render pulses within a bounded, non-zero range (visible at a glance)", () => {
  const drone = createDrone({ x: 50, y: 50, rng: mulberry32(24) });
  for (let t = 0; t < 1; t += 0.05) {
    const ctx = new RecordingCtx();
    drawDrone(ctx, drone, { time: t });
    const radii = recordedOuterRadii(ctx);
    const maxR = Math.max(...radii);
    assert(maxR > 0 && maxR <= DRONE_RADIUS * 1.5, `max radius ${maxR.toFixed(2)} outside a sane pulse range`);
    const alpha = ctx.calls.find((c) => c[0] === "globalAlpha");
    assert(alpha && alpha[1] > 0 && alpha[1] <= 1, `alpha ${alpha && alpha[1]} out of range`);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
