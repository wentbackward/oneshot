// stillwater/src/time.js — the pure time-of-day engine (ticket 283).
//
// No three.js, no DOM: the day axis, the palette sampler, the easing along
// its short arc, the star ramp and the environment re-bake throttle. The
// scene imports these names; the hermetic tests drive them without a
// browser. Every design value stays in the token file — this module only
// reads and interpolates.
//
// The day axis is [0, 4): dawn 0, noon 1, dusk 2, night 3, wrapping
// night -> dawn. sampleTimes(t) normalises any t by modulo 4, so t = 4
// samples the dawn stop (the slider's max value is safe) and negative
// values wrap backwards onto the same circle.

import { tokens } from "./design/tokens.js";

// The stops in day-axis order.
export const DAY_STOPS = Object.freeze(["dawn", "noon", "dusk", "night"]);

// The axis length: the circle closes after four stops.
export const DAY_SPAN = DAY_STOPS.length;

const STOPS = DAY_STOPS.map((name) => tokens.times[name]);

// The star ramp (SKILL.md §10 read by the ticket): 0 at sun elevations of
// 0 degrees and above, rising linearly to 0.9 at -1.5 degrees, clamped at
// 0.9 below. The one source of star opacity; the star material reads it.
export const STAR_RAMP_FLOOR_DEGREES = -1.5;
export const STAR_RAMP_PEAK = 0.9;

export function starOpacityFor(elevation) {
  if (elevation >= 0) return 0;
  if (elevation <= STAR_RAMP_FLOOR_DEGREES) return STAR_RAMP_PEAK;
  return STAR_RAMP_PEAK * (-elevation / -STAR_RAMP_FLOOR_DEGREES);
}

// Any t onto the circle: [0, 4). The negative branch only fires for
// negative t; a positive t below the span passes through untouched, so an
// exact target (2.1) survives the call bit-for-bit and the arrival snap can
// land on it exactly. Exported as wrapTime: the scene's time engine and the
// slider handlers share this one normaliser (fix round 283 item 12: the
// scene's private copy is retired).
export const wrapTime = (t) => {
  let x = t % DAY_SPAN;
  if (x < 0) x += DAY_SPAN;
  return x >= DAY_SPAN ? x - DAY_SPAN : x;
};

// The daylight gate (fix round 283 item 1, the night gate): the emissive
// washes are DAY terms — the terrain's sun-side slope wash, the dome's
// sun-side warmth, the cloud layer's warm core light. They must die with the
// sun or the night meadow carries a bright band while the sky goes dark (the
// orchestrator measured mid-left (76,86,121) against a (12,33,79) night sky).
// Zero once the sun sits at or below the low bound (the night stop's -1.5
// degrees is below it), one once it climbs back above the high bound, smooth
// between — the same smoothstep shape the grass rim gate already used.
export const DAYLIGHT_GATE_LO = -1.2;
export const DAYLIGHT_GATE_HI = 1;
export function daylightGate(elevation) {
  const t = Math.min(1, Math.max(0, (elevation - DAYLIGHT_GATE_LO) / (DAYLIGHT_GATE_HI - DAYLIGHT_GATE_LO)));
  return t * t * (3 - 2 * t);
}

// The low-sun rim gate (fix round 283, the noon rim wash): the crest rim and
// the grass rim are LOW-SUN emission terms. Under a high sun the away-facing
// facets scored rimSun with rimFacing at zero and painted a flat pale wash
// over the mat (the noon mint cards). The gate is 1 under the window and 0
// past the high bound; dawn and dusk keep it open, noon closes it.
export const LOW_SUN_RIM_LO = 18;
export const LOW_SUN_RIM_HI = 40;
export function lowSunGate(elevation) {
  const t = Math.min(1, Math.max(0, (elevation - LOW_SUN_RIM_LO) / (LOW_SUN_RIM_HI - LOW_SUN_RIM_LO)));
  return 1 - t * t * (3 - 2 * t);
}

// The blended key-light pair (SKILL.md §12: the night stop's sunColor and
// sunIntensity carry the moonlight). Colour, intensity and direction each
// blend inside the band from sampled sun elevation 0 down to -1, so the
// sun-to-moon swap never pops mid-transition. sRGB float channels in, one
// statement the scene and the hermetic cross-fade bounds pin share.
const moonRGB = (() => {
  const n = parseInt(tokens.times.night.sunColor.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
})();
const moonIntensity = tokens.times.night.sunIntensity;
export function keyPairFor(s) {
  const mix = Math.min(1, Math.max(0, -s.sunElevation));
  return {
    intensity: s.sunIntensity + (moonIntensity - s.sunIntensity) * mix,
    rgb: [
      s.sunColor.r + (moonRGB[0] - s.sunColor.r) * mix,
      s.sunColor.g + (moonRGB[1] - s.sunColor.g) * mix,
      s.sunColor.b + (moonRGB[2] - s.sunColor.b) * mix,
    ],
  };
}

// A #rrggbb token colour as sRGB float channels.
const hexChannels = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
};

// The full interpolated parameter set at t: every `times` token number and
// colour linearly interpolated between the adjacent stops (colour lerp in
// sRGB float channels), stops exact at integer t, the wrap segment
// interpolating night -> dawn. starOpacity rides along, derived from the
// sampled sun elevation by starOpacityFor.
export function sampleTimes(t) {
  const x = wrapTime(t);
  const i = Math.min(DAY_SPAN - 1, Math.floor(x));
  const f = x - i;
  const a = STOPS[i];
  const b = STOPS[(i + 1) % DAY_SPAN];
  const out = {};
  for (const key of Object.keys(a)) {
    const va = a[key];
    const vb = b[key];
    if (typeof va === "string") {
      const ca = hexChannels(va);
      const cb = hexChannels(vb);
      out[key] = {
        r: ca[0] + (cb[0] - ca[0]) * f,
        g: ca[1] + (cb[1] - ca[1]) * f,
        b: ca[2] + (cb[2] - ca[2]) * f,
      };
    } else {
      out[key] = va + (vb - va) * f;
    }
  }
  out.starOpacity = starOpacityFor(out.sunElevation);
  return out;
}

// The easing: approach rate per span (the residual is exp(-EASE_GAIN * T /
// span)) and the arrival window in time units. The window stays at or
// under 1e-6 so the wrap easing's total travel bound holds, and the gain
// keeps the worst 2.0-unit distance inside span * 1.5 (exp(-15) * 2 < 1e-6).
export const EASE_GAIN = 10;
export const EASE_SNAP = 1e-6;

// Eases current towards target along the shortest signed arc of the mod-4
// circle: the direction never reverses and never drags time backwards
// through the day. Reaches the target within span * 1.5 simulated seconds.
// Snaps in one step when instant (the scene caller passes reducedMotion).
export function easeTowards(current, target, dt, span, instant) {
  if (instant) return wrapTime(target);
  const from = wrapTime(current);
  const to = wrapTime(target);
  // The shortest signed arc of the circle, in (-span/2, span/2]. JS % keeps
  // the dividend's sign, so the negative branch is mandatory: without it the
  // wrap case 3.98 -> 0.03 reads as a -3.95 backwards drag.
  let diff = (to - from + DAY_SPAN / 2) % DAY_SPAN;
  if (diff < 0) diff += DAY_SPAN;
  diff -= DAY_SPAN / 2;
  if (Math.abs(diff) < EASE_SNAP) return to;
  const step = diff * (1 - Math.exp((-EASE_GAIN * dt) / span));
  return wrapTime(from + step);
}

// The environment re-bake throttle (SKILL.md §3): at most one re-bake per
// second while the time changes. Pure: the caller feeds wall-clock seconds.
export const ENV_REBAKE_INTERVAL = 1;

export function rebakeDue(lastRebake, now) {
  return now - lastRebake >= ENV_REBAKE_INTERVAL;
}