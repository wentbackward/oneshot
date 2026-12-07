#!/usr/bin/env node
// tests/asteroids-ship.test.mjs — ship thrust, rotation, wrap and flame for Asteroid Horizon.
//
// Covers the acceptance criteria for "Ship thrust, rotation, wrap and flame" (#199):
//   (a) thrust accelerates the ship along its heading up to the top speed and never beyond it;
//   (b) releasing thrust coasts with inertia and reaches rest over a bounded time;
//   (c) rotation advances at the steady turn rate;
//   (d) positions wrap on both axes (past an edge reappears on the opposite edge);
//   (e) frame-rate independence — two integrators stepped over the same simulated duration
//       (dt 1/60 vs dt 1/120) end within an arbitrary small tolerance of each other;
// plus the ship/renderer contract: the physics state reports a flame-visible flag while
// thrust is held (and clears it on release), and the renderer draws the flame only while
// the physics state reports the flag. Also: the canvas canvas-follows-the-window resize.
//
// Run: node tests/asteroids-ship.test.mjs
import {
  THRUST_ACCEL,
  MAX_SPEED,
  TURN_RATE,
  COAST_DRAG,
  REST_EPSILON,
  FLAME_FLICKER_HZ,
  NO_SHIP_INPUT,
  createShip,
  step,
} from "../asteroids/ship.js";
import { resizeCanvas, drawShip } from "../asteroids/render.js";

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

const DT = 1 / 60;
const SIZE = { w: 1000, h: 800 };
const MID = { x: SIZE.w / 2, y: SIZE.h / 2 };

// --- (a) thrust accelerates along the heading, capped at the top speed ---

check("thrust accelerates the ship along its heading up to the top speed and never beyond it", () => {
  const ship = createShip({ x: MID.x, y: MID.y, heading: 0 });
  let maxSpeed = 0;
  for (let i = 0; i < 60 * 8; i += 1) { // 8 s of held thrust — well past the cap
    step(ship, { thrust: true, rotate: 0 }, DT, SIZE);
    const speed = Math.hypot(ship.vx, ship.vy);
    assert(speed <= MAX_SPEED + 1e-9, `speed exceeded the top speed: ${speed.toFixed(2)} > ${MAX_SPEED}`);
    maxSpeed = Math.max(maxSpeed, speed);
  }
  assert(maxSpeed === MAX_SPEED, `ship never reached the top speed: ${maxSpeed.toFixed(2)} < ${MAX_SPEED}`);
  assert(Math.abs(ship.vy) < 1e-9, `velocity not along the heading: vx=${ship.vx.toFixed(2)} vy=${ship.vy.toFixed(2)}`);
  assert(ship.vx > 0, "thrust should accelerate along +x for heading 0");
});

check("thrust adds acceleration along the heading, even while rotating", () => {
  const ship = createShip({ x: MID.x, y: MID.y, heading: 0 });
  for (let i = 0; i < 30; i += 1) { // 0.5 s of thrust + rotate-right — stays below the cap
    step(ship, { thrust: true, rotate: 1 }, DT, SIZE);
  }
  assert(Math.hypot(ship.vx, ship.vy) < MAX_SPEED, "should be below the cap at 0.5 s");
  const v0 = { x: ship.vx, y: ship.vy };
  step(ship, { thrust: true, rotate: 1 }, DT, SIZE);
  const h = ship.heading; // rotation applies first, so thrust uses the new heading
  const dvx = ship.vx - v0.x;
  const dvy = ship.vy - v0.y;
  assert(Math.abs(dvx - Math.cos(h) * THRUST_ACCEL * DT) < 1e-9, `dvx ${dvx} not along the heading ${h}`);
  assert(Math.abs(dvy - Math.sin(h) * THRUST_ACCEL * DT) < 1e-9, `dvy ${dvy} not along the heading ${h}`);
});

// --- (b) released thrust coasts with inertia and reaches rest over a bounded time ---

check("released thrust coasts with inertia and reaches rest over a bounded time", () => {
  const ship = createShip({ x: MID.x, y: MID.y, heading: 0 });
  for (let i = 0; i < 60; i += 1) step(ship, { thrust: true, rotate: 0 }, DT, SIZE); // 1 s of thrust
  const speedAfterThrust = Math.hypot(ship.vx, ship.vy);
  assert(speedAfterThrust > 0, "no thrust was applied");
  step(ship, NO_SHIP_INPUT, DT, SIZE);
  const afterCoast = Math.hypot(ship.vx, ship.vy);
  assert(afterCoast < speedAfterThrust, "coasting did not drain the speed at all");
  assert(afterCoast > speedAfterThrust * 0.5, "coasting drained the speed almost instantly — no inertia");
  let steps = 0;
  let speed = afterCoast;
  while (speed > 0 && steps < 12 * 60) { // bounded: 12 s is generous (~6 s in practice)
    step(ship, NO_SHIP_INPUT, DT, SIZE);
    speed = Math.hypot(ship.vx, ship.vy);
    steps += 1;
  }
  assert(speed === 0, `ship never reached rest after ${steps} steps (speed ${speed.toFixed(3)})`);
});

// --- (c) rotation advances at the steady turn rate ---

check("rotation advances the heading at the steady turn rate (both directions, no-input no-op)", () => {
  const h0 = -Math.PI / 2;
  const forward = createShip({ x: MID.x, y: MID.y, heading: h0 });
  const backward = createShip({ x: MID.x, y: MID.y, heading: h0 });
  for (let i = 0; i < 90; i += 1) {
    step(forward, { thrust: false, rotate: 1 }, DT, SIZE);
    step(backward, { thrust: false, rotate: -1 }, DT, SIZE);
  }
  const expected = TURN_RATE * 1.5;
  assert(Math.abs(forward.heading - h0 - expected) < 1e-9, `forward advance ${forward.heading - h0} != ${expected}`);
  assert(Math.abs(backward.heading - h0 + expected) < 1e-9, `backward advance ${backward.heading - h0} != -${expected}`);

  const still = createShip({ x: MID.x, y: MID.y, heading: h0 });
  step(still, NO_SHIP_INPUT, DT, SIZE);
  assert(still.heading === h0, "no input should leave the heading unchanged");
});

// --- (d) positions wrap on both axes ---

check("positions wrap on both axes — past an edge reappears on the opposite edge", () => {
  const right = createShip({ x: SIZE.w - 2, y: MID.y, heading: 0, vx: 400, vy: 0 });
  step(right, NO_SHIP_INPUT, DT, SIZE);
  assert(right.x >= 0 && right.x < 10, `ship past the right edge should reappear on the left: x=${right.x.toFixed(2)}`);

  const left = createShip({ x: 2, y: MID.y, heading: Math.PI, vx: -400, vy: 0 });
  step(left, NO_SHIP_INPUT, DT, SIZE);
  assert(left.x > SIZE.w - 10 && left.x < SIZE.w, `ship past the left edge should reappear on the right: x=${left.x.toFixed(2)}`);

  const bottom = createShip({ x: MID.x, y: SIZE.h - 2, heading: Math.PI / 2, vx: 0, vy: 400 });
  step(bottom, NO_SHIP_INPUT, DT, SIZE);
  assert(bottom.y >= 0 && bottom.y < 10, `ship past the bottom edge should reappear on the top: y=${bottom.y.toFixed(2)}`);

  const top = createShip({ x: MID.x, y: 2, heading: -Math.PI / 2, vx: 0, vy: -400 });
  step(top, NO_SHIP_INPUT, DT, SIZE);
  assert(top.y > SIZE.h - 10 && top.y < SIZE.h, `ship past the top edge should reappear on the bottom: y=${top.y.toFixed(2)}`);
});

// --- (e) frame-rate independence ---

check("two integrators stepped over the same simulated duration end within a small tolerance", () => {
  const duration = 0.6;
  const coarse = createShip({ x: MID.x, y: MID.y, heading: -Math.PI / 2 });
  const fine = createShip({ x: MID.x, y: MID.y, heading: -Math.PI / 2 });
  const coarseSteps = Math.round(duration * 60);
  for (let i = 0; i < coarseSteps; i += 1) step(coarse, { thrust: true, rotate: 1 }, duration / coarseSteps, SIZE);
  const fineSteps = Math.round(duration * 120);
  for (let i = 0; i < fineSteps; i += 1) step(fine, { thrust: true, rotate: 1 }, duration / fineSteps, SIZE);
  // The per-step discretization differs by design (semi-implicit Euler); the end
  // state still must be essentially identical, i.e. frame-rate independent.
  assert(Math.abs(coarse.x - fine.x) < 2.0, `x differ: ${coarse.x.toFixed(3)} vs ${fine.x.toFixed(3)}`);
  assert(Math.abs(coarse.y - fine.y) < 2.0, `y differ: ${coarse.y.toFixed(3)} vs ${fine.y.toFixed(3)}`);
  assert(Math.abs(coarse.vx - fine.vx) < 2.0, `vx differ: ${coarse.vx.toFixed(3)} vs ${fine.vx.toFixed(3)}`);
  assert(Math.abs(coarse.vy - fine.vy) < 2.0, `vy differ: ${coarse.vy.toFixed(3)} vs ${fine.vy.toFixed(3)}`);
  assert(Math.abs(coarse.heading - fine.heading) < 1e-9, `heading differ: ${coarse.heading} vs ${fine.heading}`);
});

// --- flame flag contract (physics state -> renderer) and canvas resize ---

check("the physics state reports a flame-visible flag while thrust is held and clears it on release", () => {
  const ship = createShip({ x: MID.x, y: MID.y, heading: 0 });
  step(ship, { thrust: true, rotate: 0 }, DT, SIZE);
  assert(ship.flame === true, "no flame flag reported while thrust is held");
  step(ship, NO_SHIP_INPUT, DT, SIZE);
  assert(ship.flame === false, "flame flag not cleared after thrust was released");
});

check("the renderer draws the flame only while the physics state reports the flag", () => {
  const fills = [];
  const ctx = {
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    fill() {
      fills.push(ctx.fillStyle);
    },
    stroke() {},
    fillStyle: "",
  };
  const hot = createShip({ x: MID.x, y: MID.y, heading: 0, vx: 10, vy: 0 });
  step(hot, { thrust: true, rotate: 0 }, DT, SIZE);
  assert(hot.flame === true, "test setup failed: flame should be visible after a thrust step");
  drawShip(ctx, hot, { time: 0.1 });
  assert(fills.length === 2, `flame visible but only ${fills.length} fill call(s) — the flame was not drawn`);
  const cold = createShip({ x: MID.x, y: MID.y, heading: 0, vx: 10, vy: 0 });
  step(cold, NO_SHIP_INPUT, DT, SIZE);
  assert(cold.flame === false, "test setup failed: flame should be hidden after a coast step");
  fills.length = 0;
  drawShip(ctx, cold, { time: 0.1 });
  assert(fills.length === 1, `flame hidden but ${fills.length} fill call(s) — a flame was drawn`);
});

check("the canvas follows the window (resize sets width/height from the window dims)", () => {
  const canvas = { width: 100, height: 50 };
  resizeCanvas(canvas, { innerWidth: 800, innerHeight: 600 });
  assert(canvas.width === 800, `canvas width ${canvas.width} != 800`);
  assert(canvas.height === 600, `canvas height ${canvas.height} != 600`);
  resizeCanvas(canvas, { innerWidth: 1024, innerHeight: 768 });
  assert(canvas.width === 1024 && canvas.height === 768, "resize did not follow a second window size");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
