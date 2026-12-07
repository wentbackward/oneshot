// asteroids/render.js — geometric canvas renderers: ship, lasers, particles, HUD.
//
// Plain ESM, no browser APIs at import time — `ctx`, `canvas` and window dims are
// injected, so the module is importable and testable in node.
//
// The renderer never decides whether the flame is on: it only consumes the
// `flame` flag the physics state reports (asteroids/ship.js) — true while thrust
// is held, false otherwise. The canvas fills and follows the window through
// resizeCanvas(), wired to the `resize` event by the product shell (index.html).
import { FLAME_FLICKER_HZ } from "./ship.js";
import { BLINK_HZ } from "./damage.js";
import { PALETTE } from "./palette.js";

// Pulse rate (Hz) of the drone marker — its radius and opacity oscillate at this rate.
export const DRONE_PULSE_HZ = 2.4;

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
// behind the ship, flickering at FLAME_FLICKER_HZ. When the damage state reports
// `blink` visible, the whole ship is dimmed at BLINK_HZ — the invulnerability
// blink. `time` is the seconds counter the loop passes in; both phases depend
// only on it.
export function drawShip(ctx, ship, { time = 0, nose = 10, halfWidth = 6, blinkDim = 0.3 } = {}) {
  ctx.save();
  ctx.translate(ship.x, ship.y);
  ctx.rotate(ship.heading);
  if (ship.blink) {
    ctx.globalAlpha = Math.sin(2 * Math.PI * BLINK_HZ * time) > 0 ? 1 : blinkDim;
  }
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

// The hazards/lasers/HUD renderers draw from the palette (asteroids/palette.js) —
// the same single source of truth every other visual reads.

// Draw the laser as a fading trail: a sequence of short segments behind the tip,
// each with decaying alpha and a tapering width, plus the bright tip circle.
// The trail points back along the heading (the laser just came from here).
// `segmentCount` is the number of trail segments (default 6); `trailLength` is the
// full length of the trail in px (default 42). No images, no gradients.
export function drawLaser(ctx, laser, { segmentCount = 6, trailLength = 42 } = {}) {
  const dirX = Math.cos(laser.heading);
  const dirY = Math.sin(laser.heading);
  ctx.save();
  ctx.strokeStyle = PALETTE.LASER;
  for (let i = 0; i < segmentCount; i += 1) {
    const t = i / segmentCount;                 // 0 at the tip, 1 at the tail
    const alpha = 0.9 - 0.75 * t;                // decays from 0.9 toward 0.15
    const p0x = laser.x - dirX * (trailLength * t);
    const p0y = laser.y - dirY * (trailLength * t);
    const p1x = laser.x - dirX * (trailLength * (t + 1 / segmentCount));
    const p1y = laser.y - dirY * (trailLength * (t + 1 / segmentCount));
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 3 - 2 * t;                   // taper 3px -> 1px
    ctx.beginPath();
    ctx.moveTo(p0x, p0y);
    ctx.lineTo(p1x, p1y);
    ctx.stroke();
  }
  // Bright tip.
  ctx.globalAlpha = 1;
  ctx.fillStyle = PALETTE.LASER;
  ctx.beginPath();
  ctx.arc(laser.x, laser.y, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Draw explosion particles as vector circles, fading out over their lifetime.
// No images, no gradients: each particle is one `arc` + `fill` in the palette.
export function drawParticles(ctx, particles, { palette = PALETTE } = {}) {
  for (const p of particles) {
    const fade = p.maxLife > 0 ? Math.max(0, p.life / p.maxLife) : 0;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = palette.ASTEROID;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  return particles.length;
}

// Draw the HUD: score, wave and hull (as pips — live pips filled, lost pips dim).
// Vector text and rects from the palette; the state comes from asteroids/hud.js.
export function drawHud(ctx, hud, { x = 12, y = 18 } = {}) {
  ctx.save();
  ctx.textAlign = "left";
  ctx.font = "600 14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  ctx.fillStyle = PALETTE.INK;
  ctx.fillText(`SCORE ${hud.score}`, x, y);
  ctx.fillText(`WAVE ${hud.wave}`, x, y + 18);
  ctx.fillText("HULL", x, y + 36);
  for (let i = 0; i < hud.maxHull; i += 1) {
    ctx.fillStyle = i < hud.hull ? PALETTE.SHIP : PALETTE.DIM;
    ctx.fillRect(x + 52 + i * 16, y + 36 - 12, 12, 10);
  }
  ctx.restore();
}

// Draw a drone as a spiky marker (an 8-point starburst) — visually distinct from the
// rounded rock outline: pointed, pink-red (PALETTE.DRONE), and pulsing in both radius
// (0.9R..1.2R) and opacity (0.55..1.0) so it reads as an enemy at a glance. The pulse
// is driven by the caller's clock (`time`) plus the drone's own pulse phase (`drone.phase`),
// so two drones never pulse in lockstep and the renderer reads the drone state, never
// a global timer. No images, no gradients, no arcs.
const DRONE_SPIKE_COUNT = 8;
export function drawDrone(ctx, drone, { time = 0, spikeCount = DRONE_SPIKE_COUNT } = {}) {
  const pulse = Math.sin(2 * Math.PI * DRONE_PULSE_HZ * time + drone.phase);
  const t = pulse * 0.5 + 0.5;                    // 0..1
  const alpha = 0.55 + 0.45 * t;                  // 0.55..1.0
  const outerR = drone.radius * (0.9 + 0.3 * t);  // 0.9R..1.2R
  const innerR = outerR * 0.45;
  ctx.save();
  ctx.translate(drone.x, drone.y);
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  for (let i = 0; i < spikeCount * 2; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i / (spikeCount * 2)) * Math.PI * 2;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = PALETTE.DRONE;
  ctx.fill();
  ctx.strokeStyle = PALETTE.DRONE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}
