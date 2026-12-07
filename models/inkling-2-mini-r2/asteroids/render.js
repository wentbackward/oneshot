// asteroids/render.js — the ship's renderer: geometric canvas draw + window resize.
//
// Plain ESM, no browser APIs at import time — `ctx`, `canvas` and window dims are
// injected, so the module is importable and testable in node.
//
// The renderer never decides whether the flame is on: it only consumes the
// `flame` flag the physics state reports (asteroids/ship.js) — true while thrust
// is held, false otherwise. The canvas fills and follows the window through
// resizeCanvas(), wired to the `resize` event by the product shell (index.html).
import { FLAME_FLICKER_HZ } from "./ship.js";

// Size the canvas to the window. `dims` is the { innerWidth, innerHeight } of the
// window (or a stand-in); returns the size the canvas was set to.
export function resizeCanvas(canvas, dims) {
  const w = dims.innerWidth;
  const h = dims.innerHeight;
  canvas.width = w;
  canvas.height = h;
  return { w, h };
}

// Draw the ship (vector triangle, nose along its heading) at its wrapped position.
// When the physics state reports `flame` visible, a flickering flame is drawn
// behind the ship, flickering at FLAME_FLICKER_HZ. `time` is the seconds counter
// the loop passes in; the ship's flicker phase depends only on it.
export function drawShip(ctx, ship, { time = 0, nose = 10, halfWidth = 6 } = {}) {
  ctx.save();
  ctx.translate(ship.x, ship.y);
  ctx.rotate(ship.heading);
  if (ship.flame) {
    const flick = 0.75 + 0.25 * Math.sin(2 * Math.PI * FLAME_FLICKER_HZ * time);
    const base = -6 - 12 * flick;
    ctx.beginPath();
    ctx.moveTo(-6, -5);
    ctx.lineTo(base, 0);
    ctx.lineTo(-6, 5);
    ctx.closePath();
    ctx.fillStyle = "#f6a72b";
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(nose, 0);
  ctx.lineTo(-halfWidth, -halfWidth);
  ctx.lineTo(-halfWidth, halfWidth);
  ctx.closePath();
  ctx.fillStyle = "#e8e8e8";
  ctx.fill();
  ctx.strokeStyle = "#6eeff0";
  ctx.stroke();
  ctx.restore();
}
