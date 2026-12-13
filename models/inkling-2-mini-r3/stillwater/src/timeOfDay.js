// Stillwater — timeOfDay: the pure readout + the controller.
//
// timeOfDay(t) — a pure, pre-blended readout of the palette at a slider
// position t in [0, 1] (dawn 0, noon 0.5, dusk 0.75, night 1): sky colours,
// fog (colour + near/far), the sun (position, azimuth, elevation and
// colour), the terrain/grass/water palette colours and the star visibility.
// Colours are lerped in sRGB space between the two bracketing stops; the
// scalar channels lerp linearly.
//
// createTimeOfDay({ reducedMotion }) — the animation controller. The
// reduced-motion source is INJECTED by the entry page (the scene never
// reads matchMedia — it stays importable in plain node). The controller
// starts at dusk (the first paint is the dusk scene); apply(t)
// sets the target; update(dt) eases the value toward the target in normal
// mode and moves it to the target on the first update under reduced
// motion — no tween.
import { tokens } from "./tokens.js";

const STOP_T = tokens.time;

// The starting time: dusk — read from the token file (tokens.time.dusk), not
// a literal, so the first paint is the dusk scene and there is no dawn→dusk
// sweep on load.
export const START_TIME = tokens.time.dusk;

// Normal-mode easing: the time constant in seconds (value approaches the
// target exponentially — ~63% of the remaining distance each time constant).
// Pinned in the token file (tokens.timeEasing.timeConstant).
const EASE_TIME_CONSTANT = tokens.timeEasing.timeConstant;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, u) {
  return a + (b - a) * u;
}

function parseHex(hex) {
  const h = hex.slice(1);
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

function toHexString([r, g, b]) {
  const h = (v) => Math.round(v * 255).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

function lerpHex(h1, h2, u) {
  const a = parseHex(h1);
  const b = parseHex(h2);
  return toHexString([lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)]);
}

function bracket(t) {
  if (t <= STOP_T.noon) return ["dawn", "noon", t / STOP_T.noon];
  if (t <= STOP_T.dusk) return ["noon", "dusk", (t - STOP_T.noon) / (STOP_T.dusk - STOP_T.noon)];
  return ["dusk", "night", (t - STOP_T.dusk) / (STOP_T.night - STOP_T.dusk)];
}

export function timeOfDay(t) {
  const [loName, hiName, u] = bracket(t);
  const lo = tokens.palettes[loName];
  const hi = tokens.palettes[hiName];
  const az = lerp(tokens.sun[loName].azimuth, tokens.sun[hiName].azimuth, u);
  const el = lerp(tokens.sun[loName].elevation, tokens.sun[hiName].elevation, u);
  return {
    skyTop: lerpHex(lo.skyTop, hi.skyTop, u),
    skyHorizon: lerpHex(lo.skyHorizon, hi.skyHorizon, u),
    fogColour: lerpHex(lo.fog, hi.fog, u),
    fogNear: lerp(tokens.fog[loName].near, tokens.fog[hiName].near, u),
    fogFar: lerp(tokens.fog[loName].far, tokens.fog[hiName].far, u),
    sunColour: lerpHex(lo.sun, hi.sun, u),
    terrainColour: lerpHex(lo.terrain, hi.terrain, u),
    grassColour: lerpHex(lo.grass, hi.grass, u),
    waterColour: lerpHex(lo.water, hi.water, u),
    sunAzimuth: az,
    sunElevation: el,
    sunPosition: [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)],
    // Stars show iff the blended sun elevation is below the horizon — a
    // boolean, not a continuous channel.
    starVisible: el < 0,
  };
}

export function createTimeOfDay({ reducedMotion = () => false } = {}) {
  let value = START_TIME;
  let target = START_TIME;
  const controller = {
    get value() {
      return value;
    },
    apply(t) {
      target = clamp(t, 0, 1);
      return controller;
    },
    update(dt) {
      if (reducedMotion()) {
        value = target; // no tween under reduced motion — jump on the first update
      } else {
        value = value + (target - value) * Math.min(1, dt / EASE_TIME_CONSTANT);
      }
      return value;
    },
  };
  return controller;
}
