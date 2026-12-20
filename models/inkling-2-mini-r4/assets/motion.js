// Stillwater motion — the time-of-day lerp.
//
// The shell owns the time of day; this module owns the transition
// between palettes. setTime(t) starts the lerp from the palette in
// force (the palette the scene was showing at the moment of the
// call) to the palette for t. Each tick grows the lerp clock by dtMs
// over the token durations.slow window (a plan choice — see
// docs/DECISIONS.md): the palette is interpolated linearly per colour
// channel, and snaps to the target once the clock reaches the window.
//
// The module never reads the reduced-motion preference itself — the
// caller (tick) passes the value in force to every mutating entry
// point, so one boolean drives the whole motion system. The module
// also never derives a palette for a time — the target comes from
// paletteForTime, the one shared palette rule.

import { tokens } from "./tokens.js";

const COLOUR_KEYS = ["sky", "fog", "water", "terrain", "grass", "sun", "light"];

function channelOf(hex, shift) {
  return (parseInt(hex.slice(1), 16) >> shift) & 255;
}

function lerpChannel(a, b, k) {
  return a + (b - a) * k;
}

function lerpHex(hexA, hexB, k) {
  const r = Math.round(lerpChannel(channelOf(hexA, 16), channelOf(hexB, 16), k));
  const g = Math.round(lerpChannel(channelOf(hexA, 8), channelOf(hexB, 8), k));
  const b = Math.round(lerpChannel(channelOf(hexA, 0), channelOf(hexB, 0), k));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

// A fresh, plain snapshot of the palette in force — no caller ever
// mutates the module's internal copy.
function snapshot(palette) {
  if (!palette) return null;
  const out = {};
  for (const key of COLOUR_KEYS) out[key] = palette[key];
  out.sunElevation = palette.sunElevation;
  out.stars = palette.stars === true;
  return out;
}

const state = {
  current: null,   // the full palette in force (colours + sunElevation + stars)
  lerp: null,      // { from, to, clock } — in flight while set
};

const current = () => snapshot(state.current);

// Interpolate the full palette linearly over the window. The sun
// elevation is interpolated too (the sun path is the palette's
// elevation, so the sun drifts gently rather than teleporting);
// the stars follow the interpolated elevation.
function interpolate(from, to, k) {
  const out = {};
  for (const key of COLOUR_KEYS) out[key] = lerpHex(from[key], to[key], k);
  out.sunElevation = lerpChannel(from.sunElevation ?? 0, to.sunElevation ?? 0, k);
  out.stars = out.sunElevation < 0;
  return out;
}

// The palette in force — a fresh plain snapshot every read.
export function getCurrent() {
  return current();
}

// Set the palette in force (no lerp in flight). Used by the
// reduced-motion path, which applies the target on the same frame.
export function setCurrent(palette) {
  state.current = snapshot(palette);
  state.lerp = null;
  return current();
}

// Start a lerp from the palette in force to the target palette.
// The lerp starts from whatever the scene is showing at this moment.
export function startLerp(target) {
  const from = state.current ?? target;
  state.lerp = { from: snapshot(from), to: snapshot(target), clock: 0 };
  return current();
}

// Advance the lerp clock by dtMs. When reduced motion is in force
// (or no lerp is in flight) the palette is untouched and the
// snapshot comes back as-is. Once the clock reaches the token
// window the palette snaps to the target.
export function step(dtMs, reducedMotion) {
  if (reducedMotion === true || !state.lerp) return current();
  state.lerp.clock += dtMs;
  const window_ms = tokens.durations.slow;
  if (state.lerp.clock >= window_ms) {
    state.current = state.lerp.to;
    state.lerp = null;
    return current();
  }
  const k = state.lerp.clock / window_ms;
  state.current = interpolate(state.lerp.from, state.lerp.to, k);
  return current();
}

export default { getCurrent, setCurrent, startLerp, step };
