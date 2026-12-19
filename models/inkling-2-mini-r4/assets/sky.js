// Stillwater sky — one palette per time of day, and the sun path.
//
// The time of day t runs from 0 (dawn) to 1 (night), through the four
// keyframe times 0, 1/3 (noon), 2/3 (dusk) and 1 (night). Between the
// keyframes every colour is a straight blend of the neighbouring
// palettes; at the keyframes the exact palette colours come through.
// The sun elevation rises to noon and falls below the horizon at
// night. The stars are on only in the night range — when the sun is
// below the horizon.

import { tokens } from "./tokens.js";

const KEYFRAMES = [0, 1 / 3, 2 / 3, 1];
const COLOUR_KEYS = ["sky", "fog", "water", "terrain", "grass", "sun", "light"];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpHex(hexA, hexB, t) {
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, t));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t));
  const bl = Math.round(lerp(a & 255, b & 255, t));
  return `#${((r << 16) | (g << 8) | bl).toString(16).padStart(6, "0")}`;
}

// The four keyframe times in the same order as the palettes.
function keyframeIndex(t) {
  for (let i = 0; i < 3; i++) {
    if (t <= KEYFRAMES[i + 1]) return i;
  }
  return 2;
}

// The palette — and the sun elevation and stars flag — for time t.
// t is clamped to [0, 1].
export function paletteForTime(t) {
  t = Math.min(Math.max(t, 0), 1);
  const i = keyframeIndex(t);
  const t0 = KEYFRAMES[i];
  const t1 = KEYFRAMES[i + 1];
  const span = t1 - t0;
  const localT = span === 0 ? 0 : (t - t0) / span;
  const a = tokens.palettes[i];
  const b = tokens.palettes[i + 1];
  const palette = { sunElevation: sunElevation(t) };
  for (const key of COLOUR_KEYS) {
    palette[key] = lerpHex(a[key], b[key], localT);
  }
  palette.stars = sunElevation(t) < 0;
  return palette;
}

// The sun elevation in degrees for time t (deg). Piecewise-linear
// through the token sunPath at the four keyframe times: it rises to
// noon and falls below the horizon at night.
export function sunElevation(t) {
  t = Math.min(Math.max(t, 0), 1);
  const elevations = [tokens.sunPath.dawn, tokens.sunPath.noon, tokens.sunPath.dusk, tokens.sunPath.night];
  for (let i = 0; i < 3; i++) {
    if (t <= KEYFRAMES[i + 1]) {
      const span = KEYFRAMES[i + 1] - KEYFRAMES[i];
      const localT = (t - KEYFRAMES[i]) / span;
      return lerp(elevations[i], elevations[i + 1], localT);
    }
  }
  return elevations[3];
}

// The stars are on only in the night range — when the sun is below
// the horizon.
export function starsOn(t) {
  return sunElevation(t) < 0;
}
