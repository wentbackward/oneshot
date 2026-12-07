// asteroids/ship.js — the ship: physics and the named-constant block.
//
// Pure ESM module with no browser APIs — the browser renderer (render.js, wired by
// the product in index.html/main.js) imports it and the tests drive it directly.
//
// Contract (locked by tests/asteroids-ship.test.mjs):
//   - thrust accelerates the ship along its heading up to `MAX_SPEED` — never beyond it;
//   - releasing thrust coasts with inertia and settles gradually to rest (exact rest
//     once the speed dips below `REST_EPSILON`);
//   - rotation advances the heading at the steady `TURN_RATE`, in either direction;
//   - positions wrap on both axes — past an edge reappears on the opposite edge;
//   - the physics state reports a flame-visible flag through `state.flame` (true
//     while thrust is held in the step, false otherwise) — the renderer consumes
//     this flag, never the raw input;
//   - frame-rate independent — same simulated duration, different dt, same end state.
//
// World space: x right, y DOWN (matches the canvas), heading 0 = +x, +heading =
// clockwise on screen. `bounds` is the window's current size ({ w, h }); the ship
// wraps within it. The canvas is sized to the window by render.js's resizeCanvas.

export const THRUST_ACCEL = 300;      // px/s^2 — acceleration along the heading while thrust is held
export const MAX_SPEED = 380;         // px/s — hard cap, the top speed the ship never exceeds
export const TURN_RATE = 3.4;         // rad/s — steady turn rate
export const COAST_DRAG = 1.05;       // 1/s — exponential drag applied while coasting
export const REST_EPSILON = 2;        // px/s — below this the ship rests exactly (v = 0)
export const FLAME_FLICKER_HZ = 12;   // Hz — flame oscillation rate while thrust is held

export const DEFAULT_HEADING = -Math.PI / 2;         // rad — the ship starts facing up (PRD §Gameplay detail)

export const NO_SHIP_INPUT = Object.freeze({ thrust: false, rotate: 0 });

export function createShip({ x = 0, y = 0, heading = DEFAULT_HEADING, vx = 0, vy = 0 } = {}) {
  return { x, y, vx, vy, heading, flame: false };
}

// Wrap `value` into [0, size) — the same behaviour for negative inputs.
export function wrap(value, size) {
  const m = value % size;
  return m < 0 ? m + size : m;
}

// Advance the ship by one step. `input` is { thrust: bool, rotate: -1 | 0 | 1 };
// `bounds` is the window's current size { w, h }. Mutates and returns `ship`.
export function step(ship, input, dt, bounds) {
  input = input || NO_SHIP_INPUT;
  const { w, h } = bounds;

  if (input.rotate) ship.heading += TURN_RATE * input.rotate * dt;

  if (input.thrust) {
    ship.vx += Math.cos(ship.heading) * THRUST_ACCEL * dt;
    ship.vy += Math.sin(ship.heading) * THRUST_ACCEL * dt;
    const speed = Math.hypot(ship.vx, ship.vy);
    if (speed > MAX_SPEED) {
      const k = MAX_SPEED / speed;
      ship.vx *= k;
      ship.vy *= k;
    }
  } else {
    const decay = Math.exp(-COAST_DRAG * dt);
    ship.vx *= decay;
    ship.vy *= decay;
    if (Math.hypot(ship.vx, ship.vy) < REST_EPSILON) {
      ship.vx = 0;
      ship.vy = 0;
    }
  }

  ship.x = wrap(ship.x + ship.vx * dt, w);
  ship.y = wrap(ship.y + ship.vy * dt, h);
  ship.flame = !!input.thrust;
  return ship;
}
