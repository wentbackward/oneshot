#!/usr/bin/env node
// ================================================================
// Tests — the pure time-of-day engine (ticket #283).
//
// Covers, per the ticket's acceptance criteria:
//  1. sampleTimes(t): stops exact at integer t (token values within
//     1e-6, colours lerped in sRGB float channels); every midpoint
//     strictly between its two neighbours (or equal when equal);
//     t = 3.5 sits between the night and dawn values; t = 4 samples
//     the dawn stop (the slider max is safe); a 0.01 sweep of [0, 4)
//     yields no NaN and colour channels within 0-1;
//  2. starOpacityFor(elevation): the named ramp (0 at >= 0 degrees,
//     0.45 at -0.75, 0.9 at -1.5 and below); the night stop samples
//     >= 0.5 and the noon stop < 0.05;
//  3. easeTowards: shortest signed arc on the mod-4 circle, never
//     drags time backwards through the day, reaches the target within
//     timeTransition * 1.5 simulated seconds, snaps in one step when
//     instant; the wrap easing 3.98 -> 0.03 stays on the short arc
//     3.98 -> 4.0 -> 4.03 with total travel <= 0.05 + 1e-6 and a
//     direction that never reverses;
//  4. rebakeDue: the environment re-bake throttle — a synthetic sweep
//     of four seconds grows the bake count by at most one per swept
//     second, and no two bakes sit closer than the interval.
//
// Hermetic: the pure modules only. No three.js, no DOM, no network.
// Run: node tests/time.test.mjs
// ================================================================
import {
  DAY_STOPS,
  DAYLIGHT_GATE_HI,
  DAYLIGHT_GATE_LO,
  ENV_REBAKE_INTERVAL,
  daylightGate,
  easeTowards,
  keyPairFor,
  lowSunGate,
  rebakeDue,
  sampleTimes,
  starOpacityFor,
  wrapTime,
} from "../stillwater/src/time.js";
import { tokens } from "../stillwater/src/design/tokens.js";

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

const span = tokens.timeTransition;
const hexChannels = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
};

// The stop groups in day-axis order.
const stops = DAY_STOPS.map((name) => tokens.times[name]);

// ---- 1. the stop order and the axis ---------------------------------------
check("DAY_STOPS is dawn, noon, dusk, night on the [0, 4) axis",
  JSON.stringify(DAY_STOPS) === JSON.stringify(["dawn", "noon", "dusk", "night"]));

// Every leaf of every stop is a number or a #rrggbb colour: the sample
// interpolates numbers linearly and colours in sRGB float channels.
const colourKeysOf = (stop) =>
  Object.keys(stop).filter((k) => typeof stop[k] === "string");
const numericKeysOf = (stop) =>
  Object.keys(stop).filter((k) => typeof stop[k] === "number");

const keySetsEqual = stops.every(
  (s) => JSON.stringify(Object.keys(s).sort()) === JSON.stringify(Object.keys(stops[0]).sort()),
);
check("all four palettes carry the same key set (sampleTimes can interpolate every key)",
  keySetsEqual);

// ---- 2. stops exact within 1e-6 -------------------------------------------
for (let i = 0; i < 4; i++) {
  const s = sampleTimes(i);
  const stop = stops[i];
  let numOk = true;
  let colOk = true;
  let worst = 0;
  for (const k of numericKeysOf(stop)) {
    worst = Math.max(worst, Math.abs(s[k] - stop[k]));
    if (!(Math.abs(s[k] - stop[k]) <= 1e-6)) numOk = false;
  }
  for (const k of colourKeysOf(stop)) {
    const want = hexChannels(stop[k]);
    const got = [s[k].r, s[k].g, s[k].b];
    for (let c = 0; c < 3; c++) {
      if (!(Math.abs(got[c] - want[c]) <= 1e-6)) colOk = false;
    }
  }
  check(`sampleTimes(${i}) equals the ${DAY_STOPS[i]} token values within 1e-6`,
    numOk && colOk, `worst numeric delta ${worst}`);
}

// ---- 3. midpoints strictly between the neighbours -------------------------
for (let i = 0; i < 4; i++) {
  const a = stops[i];
  const b = stops[(i + 1) % 4];
  const m = sampleTimes(i + 0.5);
  let ok = true;
  let detail = "";
  for (const k of numericKeysOf(a)) {
    const lo = Math.min(a[k], b[k]);
    const hi = Math.max(a[k], b[k]);
    const v = m[k];
    const between = lo === hi ? v === lo : v > lo && v < hi;
    if (!between) {
      ok = false;
      detail = `${k}=${v} not between ${lo} and ${hi}`;
    }
  }
  check(`the midpoint t=${i + 0.5} lies strictly between ${DAY_STOPS[i]} and ${DAY_STOPS[(i + 1) % 4]} (numeric fields)`,
    ok, detail);
}
{
  // The wrap midpoint, named on its own: night to dawn.
  const m = sampleTimes(3.5);
  const night = stops[3];
  const dawn = stops[0];
  let ok = true;
  let detail = "";
  for (const k of numericKeysOf(night)) {
    const lo = Math.min(night[k], dawn[k]);
    const hi = Math.max(night[k], dawn[k]);
    const v = m[k];
    const between = lo === hi ? v === lo : v > lo && v < hi;
    if (!between) {
      ok = false;
      detail = `${k}=${v} not between ${lo} and ${hi}`;
    }
  }
  check("t = 3.5 sits between the night and dawn values (the wrap segment)", ok, detail);
}

// ---- 4. t = 4 samples the dawn stop (the slider max is safe) ---------------
{
  const four = sampleTimes(4);
  const zero = sampleTimes(0);
  let ok = true;
  for (const k of numericKeysOf(stops[0])) if (four[k] !== zero[k]) ok = false;
  for (const k of colourKeysOf(stops[0])) {
    if (four[k].r !== zero[k].r || four[k].g !== zero[k].g || four[k].b !== zero[k].b) ok = false;
  }
  check("t = 4 samples the dawn stop exactly", ok);
  const eight = sampleTimes(8);
  check("t = 8 wraps onto the dawn stop", eight.sunElevation === zero.sunElevation);
  const neg = sampleTimes(-1);
  check("t = -1 wraps backwards onto the night stop (the circle closes)",
    neg.sunElevation === sampleTimes(3).sunElevation);
}

// ---- 5. the 0.01 sweep: no NaN, channels within 0-1 -----------------------
{
  let bad = "";
  for (let t = 0; t < 4 - 1e-9; t += 0.01) {
    const s = sampleTimes(t);
    for (const k of Object.keys(s)) {
      const v = s[k];
      if (typeof v === "number") {
        if (!Number.isFinite(v)) bad = `${k} NaN at t=${t}`;
      } else {
        for (const c of ["r", "g", "b"]) {
          if (!(v[c] >= 0 && v[c] <= 1)) bad = `${k}.${c} out of 0-1 at t=${t}: ${v[c]}`;
        }
      }
    }
    if (!(s.starOpacity >= 0 && s.starOpacity <= 1)) bad = `starOpacity out of 0-1 at t=${t}`;
  }
  check("a 0.01-step sweep of [0, 4) yields no NaN and colour channels within 0-1",
    bad === "", bad);
}

// ---- 6. the star ramp ------------------------------------------------------
check("starOpacityFor(+10) is 0", starOpacityFor(10) === 0);
check("starOpacityFor(0) is 0", starOpacityFor(0) === 0);
check("starOpacityFor(-0.75) is 0.45", Math.abs(starOpacityFor(-0.75) - 0.45) < 1e-9);
check("starOpacityFor(-1.5) is 0.9", Math.abs(starOpacityFor(-1.5) - 0.9) < 1e-9);
check("starOpacityFor(-10) is 0.9 (clamped)", starOpacityFor(-10) === 0.9);
check("the night stop samples starOpacity >= 0.5", sampleTimes(3).starOpacity >= 0.5,
  `${sampleTimes(3).starOpacity}`);
check("the noon stop samples starOpacity < 0.05", sampleTimes(1).starOpacity < 0.05,
  `${sampleTimes(1).starOpacity}`);
check("sampleTimes starOpacity equals starOpacityFor of the sampled elevation",
  Math.abs(sampleTimes(2.6).starOpacity - starOpacityFor(sampleTimes(2.6).sunElevation)) < 1e-12);

// ---- 7. easeTowards: the short arc, the arrival, the snap ------------------
{
  // Forward ease from a 2.0-unit distance: arrives (snapped) within span*1.5.
  let t = 0;
  let cur = 0.1;
  const dt = 1 / 240;
  while (t < span * 1.5 - 1e-12) {
    cur = easeTowards(cur, 2.1, dt, span, false);
    t += dt;
  }
  cur = easeTowards(cur, 2.1, dt, span, false);
  check("easeTowards reaches the target within timeTransition * 1.5 simulated seconds",
    cur === 2.1, `cur=${cur}`);
}
{
  // Backwards short arc 0.1 -> 3.9: never drags through the day forwards.
  let cur = 0.1;
  let travelled = 0;
  let reversed = false;
  let prevSign = 0;
  const dt = 1 / 120;
  for (let i = 0; i < 2000 && cur !== 3.9; i++) {
    const next = easeTowards(cur, 3.9, dt, span, false);
    let d = next - cur;
    if (d > 2) d -= 4;
    if (d < -2) d += 4;
    const sign = Math.sign(d);
    if (sign !== 0) {
      if (prevSign !== 0 && sign !== prevSign) reversed = true;
      prevSign = sign;
      travelled += Math.abs(d);
    }
    cur = next;
  }
  check("easeTowards takes the shortest signed arc (0.1 -> 3.9 moves back, never forward through the day)",
    !reversed && cur === 3.9 && travelled <= 0.2 + 1e-6,
    `cur=${cur} travelled=${travelled} reversed=${reversed}`);
}
{
  // The wrap easing the ticket pins: 3.98 -> 0.03 across the dawn boundary.
  let cur = 3.98;
  let t = 0;
  let travelled = 0;
  let posPrev = 0;
  let monotonic = true;
  let onArc = true;
  const dt = 1 / 120;
  const samples = [];
  while (t < span * 1.5 - 1e-12) {
    const next = easeTowards(cur, 0.03, dt, span, false);
    let d = next - cur;
    if (d > 2) d -= 4;
    if (d < -2) d += 4;
    travelled += Math.abs(d);
    const pos = (((next - 3.98) % 4) + 4) % 4;
    if (pos < posPrev - 1e-12) monotonic = false;
    if (pos > 0.05 + 1e-6) onArc = false;
    posPrev = pos;
    cur = next;
    t += dt;
    samples.push(next);
  }
  const final = easeTowards(cur, 0.03, dt, span, false);
  check("easeTowards(3.98, 0.03) reaches the target within span * 1.5 simulated seconds",
    final === 0.03, `final=${final}`);
  check("every intermediate sample lies on the short arc 3.98 -> 4.0 -> 4.03 (mod 4)",
    monotonic && onArc, `monotonic=${monotonic} onArc=${onArc}`);
  check("the wrap easing travels at most 0.05 + 1e-6 and never reverses",
    travelled <= 0.05 + 1e-6 && monotonic, `travelled=${travelled}`);
}
{
  check("easeTowards snaps in one step when instant is true",
    easeTowards(1.2, 3.4, 0.016, span, true) === 3.4);
  check("the instant snap normalises (t = 4 lands on 0)",
    easeTowards(0.5, 4, 0.016, span, true) === 0);
}

// ---- 8. the environment re-bake throttle ----------------------------------
{
  check("rebakeDue waits the full interval", rebakeDue(10, 10 + ENV_REBAKE_INTERVAL - 0.001) === false);
  check("rebakeDue fires at the interval", rebakeDue(10, 10 + ENV_REBAKE_INTERVAL) === true);
  // Synthetic sweep through the four stops: one second of swept time grows
  // the bake count by at most one.
  let now = 0;
  let last = -Infinity;
  let bakes = 0;
  const swept = [];
  for (let step = 0; step < 4 * 60; step++) {
    sampleTimes(step / 60); // the time changes every frame of the sweep
    if (rebakeDue(last, now)) {
      last = now;
      bakes++;
      swept.push(now);
    }
    now += 1 / 60;
  }
  const gapsOk = swept.every((s, i) => i === 0 || s - swept[i - 1] >= ENV_REBAKE_INTERVAL - 1e-9);
  check("a four-second synthetic sweep bakes at most once per swept second",
    bakes <= Math.floor(4) + 1 && gapsOk, `bakes=${bakes}`);
}

// ---- 9. the daylight gate (ticket #283 fix round: the night gate) --------
// The emissive washes (the terrain slope wash, the dome sun-side warmth, the
// cloud core light) are day terms: they must die with the sun, or the night
// meadow carries a bright band while the sky goes dark (the orchestrator's
// measured leak: mid-left (76,86,121) against a (12,33,79) night sky).
{
  check("daylightGate is 0 at and below its low bound",
    daylightGate(DAYLIGHT_GATE_LO) === 0 && daylightGate(DAYLIGHT_GATE_LO - 5) === 0,
    `lo=${DAYLIGHT_GATE_LO}`);
  check("daylightGate is 1 at and above its high bound",
    daylightGate(DAYLIGHT_GATE_HI) === 1 && daylightGate(DAYLIGHT_GATE_HI + 10) === 1,
    `hi=${DAYLIGHT_GATE_HI}`);
  check("daylightGate rises monotonically between its bounds",
    (() => {
      let prev = -1;
      for (let e = DAYLIGHT_GATE_LO; e <= DAYLIGHT_GATE_HI; e += 0.05) {
        const v = daylightGate(e);
        if (v < prev || v < 0 || v > 1) return false;
        prev = v;
      }
      return true;
    })());
  check("the night stop's sun elevation sits at or below the gate's low bound",
    tokens.times.night.sunElevation <= DAYLIGHT_GATE_LO,
    `night=${tokens.times.night.sunElevation} lo=${DAYLIGHT_GATE_LO}`);
  check("the dusk and dawn stops keep the gate fully open",
    daylightGate(tokens.times.dusk.sunElevation) === 1
    && daylightGate(tokens.times.dawn.sunElevation) === 1);
}

// ---- 10. the low-sun rim gate (fix round 283: the noon rim wash) ------------
// The crest rim and the grass rim are LOW-SUN emission terms: under a high
// sun the away-facing facets scored rimSun with rimFacing at zero and
// painted a flat pale wash over the mat (the noon mint cards). The gate is
// 1 under the low-sun window and 0 past the high bound; dawn and dusk keep
// it fully open, noon closes it.
{
  check("lowSunGate is 1 under the low-sun window", lowSunGate(0) === 1 && lowSunGate(7.5) === 1);
  check("lowSunGate is 0 at and above the high bound", lowSunGate(40) === 0 && lowSunGate(55) === 0);
  check("lowSunGate falls monotonically between its bounds",
    (() => {
      let prev = 2;
      for (let e = 0; e <= 45; e += 0.5) {
        const v = lowSunGate(e);
        if (v > prev + 1e-12 || v < 0 || v > 1) return false;
        prev = v;
      }
      return true;
    })());
  check("the noon stop closes the low-sun rim gate and the dawn stop keeps it open",
    lowSunGate(tokens.times.noon.sunElevation) === 0
    && lowSunGate(tokens.times.dawn.sunElevation) === 1
    && lowSunGate(tokens.times.dusk.sunElevation) === 1);
}

// ---- 10. wrapTime is the engine's one normaliser (the dedupe pin) ---------
{
  check("wrapTime maps 4 onto 0 (the slider max is safe)", wrapTime(4) === 0);
  check("wrapTime wraps negative t backwards onto the circle",
    Math.abs(wrapTime(-1) - 3) < 1e-12);
  check("wrapTime passes an exact target through bit-for-bit", wrapTime(2.1) === 2.1);
  check("wrapTime agrees with sampleTimes normalisation (t = 4 samples dawn)",
    (() => {
      const a = sampleTimes(4);
      const b = sampleTimes(wrapTime(4));
      return a.sunElevation === b.sunElevation && a.starOpacity === b.starOpacity;
    })());
}

// ---- 11. the sun-to-moon cross-fade bounds (the ticket's proof, hermetic) --
// Step setTime by 0.01 across dusk -> night and night -> dawn and read the
// blended key pair: the per-step change stays <= 0.2 in intensity and
// <= 0.1 in each colour channel. A hard swap would show as one step carrying
// the whole light change, far above these bounds.
{
  const MOON = tokens.times.night;
  let prev = keyPairFor(sampleTimes(2));
  let maxIntensity = 0;
  let maxChannel = 0;
  for (let t = 2.01; t <= 4.0001; t += 0.01) {
    const cur = keyPairFor(sampleTimes(t));
    maxIntensity = Math.max(maxIntensity, Math.abs(cur.intensity - prev.intensity));
    for (let i = 0; i < 3; i++) {
      maxChannel = Math.max(maxChannel, Math.abs(cur.rgb[i] - prev.rgb[i]));
    }
    prev = cur;
  }
  check("the cross-fade steps at most 0.2 in intensity per 0.01 of time",
    maxIntensity <= 0.2, `maxIntensity=${maxIntensity.toFixed(4)}`);
  check("the cross-fade steps at most 0.1 per colour channel per 0.01 of time",
    maxChannel <= 0.1, `maxChannel=${maxChannel.toFixed(4)}`);
  check("the night stop's key pair is the moonlight the night tokens carry",
    (() => {
      const k = keyPairFor(sampleTimes(3));
      const moon = hexChannels(MOON.sunColor);
      return Math.abs(k.intensity - MOON.sunIntensity) < 1e-9
        && k.rgb.every((c, i) => Math.abs(c - moon[i]) < 1e-9);
    })(),
    `night sunColor=${MOON.sunColor} sunIntensity=${MOON.sunIntensity}`);
}

if (failed) console.error(`${failed} check(s) failed`);
else console.log("time.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;