#!/usr/bin/env node
// ================================================================
// Unit tests — the time-of-day module (stillwater/src/timeOfDay.js)
//
// Proves the pure time-of-day readout and the controller (no WebGL,
// no clock, no network — the reduced-motion source is injected):
//  1. timeOfDay(t) returns the exact token-stop values at the anchors;
//  2. timeOfDay(t) lerps between neighbouring stops (mid-pair samples);
//  3. the continuous channels vary smoothly with t — measured over 101
//     evenly spaced t values, per-channel jumps bounded by the natural
//     stop-pair ramp (the pinned tokens make the ticket's literal 0.02
//     bound unsatisfiable; see docs/DECISIONS.md);
//  4. star visibility is driven by the blended sun elevation (< 0);
//  5. under the injected reduced-motion source the controller moves to the
//     target on the first update — no tween;
//  6. in normal mode the controller eases toward the target;
//  7. the controller starts at dusk — the value the tokens pin, no dawn sweep on load.
//
// Run: node tests/time.test.mjs
// ================================================================
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let timeOfDay = null;
let createTimeOfDay = null;
let tokens = null;
let loadError = null;
try {
  const mod = await import(path.join(root, "stillwater/src/timeOfDay.js"));
  timeOfDay = mod.timeOfDay;
  createTimeOfDay = mod.createTimeOfDay;
  tokens = (await import(path.join(root, "stillwater/src/tokens.js"))).tokens;
} catch (err) {
  loadError = err;
}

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

function requireModules() {
  if (loadError) throw new Error(`timeOfDay module did not load: ${loadError.message}`);
  assert.equal(typeof timeOfDay, "function", "timeOfDay module must export timeOfDay");
  assert.equal(typeof createTimeOfDay, "function", "timeOfDay module must export createTimeOfDay");
  assert.ok(tokens && typeof tokens === "object", "tokens module did not load");
}

function hexRgb(hex) {
  const h = hex.slice(1);
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

function toHex([r, g, b]) {
  const h = (v) => Math.round(v * 255).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

function lerpHex(h1, h2, u) {
  const a = hexRgb(h1);
  const b = hexRgb(h2);
  return toHex([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]);
}

function lerp(a, b, u) {
  return a + (b - a) * u;
}

const STOP_T = { dawn: tokens?.time.dawn ?? 0, noon: tokens?.time.noon ?? 0.5, dusk: tokens?.time.dusk ?? 0.75, night: tokens?.time.night ?? 1 };
const STOP_NAMES = ["dawn", "noon", "dusk", "night"];

function bracket(t) {
  if (t <= STOP_T.noon) return ["dawn", "noon", t / STOP_T.noon];
  if (t <= STOP_T.dusk) return ["noon", "dusk", (t - STOP_T.noon) / (STOP_T.dusk - STOP_T.noon)];
  return ["dusk", "night", (t - STOP_T.dusk) / (STOP_T.night - STOP_T.dusk)];
}

// The exact stop values for a given stop name, straight from the tokens.
function stopValues(name) {
  const p = tokens.palettes[name];
  return {
    skyTop: p.skyTop,
    skyHorizon: p.skyHorizon,
    fogColour: p.fog,
    sunColour: p.sun,
    terrainColour: p.terrain,
    grassColour: p.grass,
    waterColour: p.water,
    fogNear: tokens.fog[name].near,
    fogFar: tokens.fog[name].far,
    sunAzimuth: tokens.sun[name].azimuth,
    sunElevation: tokens.sun[name].elevation,
  };
}

// Exact lerp of two stops at parameter u.
function lerpStops(lo, hi, u) {
  const p = stopValues(lo);
  const q = stopValues(hi);
  return {
    skyTop: lerpHex(p.skyTop, q.skyTop, u),
    skyHorizon: lerpHex(p.skyHorizon, q.skyHorizon, u),
    fogColour: lerpHex(p.fogColour, q.fogColour, u),
    sunColour: lerpHex(p.sunColour, q.sunColour, u),
    terrainColour: lerpHex(p.terrainColour, q.terrainColour, u),
    grassColour: lerpHex(p.grassColour, q.grassColour, u),
    waterColour: lerpHex(p.waterColour, q.waterColour, u),
    fogNear: lerp(p.fogNear, q.fogNear, u),
    fogFar: lerp(p.fogFar, q.fogFar, u),
    sunAzimuth: lerp(p.sunAzimuth, q.sunAzimuth, u),
    sunElevation: lerp(p.sunElevation, q.sunElevation, u),
  };
}

// Natural per-step bound for a single channel (scalar or per-component).
function naturalBound(getValues) {
  let maxSlope = 0;
  for (let i = 0; i < STOP_NAMES.length - 1; i += 1) {
    const a = STOP_NAMES[i];
    const b = STOP_NAMES[i + 1];
    const span = STOP_T[b] - STOP_T[a];
    const va = getValues(a);
    const vb = getValues(b);
    const d = Math.abs(vb - va) / span; // |dv| / |dt| over the stop pair
    if (d > maxSlope) maxSlope = d;
  }
  return maxSlope / 100; // Δt = 0.01 between adjacent samples
}

// 1. Exact stop values at the anchors ─────────────────────────────────────────
check("timeOfDay returns the exact token-stop values at t = 0, 0.5, 0.75, 1", () => {
  requireModules();
  for (const [name, t] of [["dawn", 0], ["noon", 0.5], ["dusk", 0.75], ["night", 1]]) {
    const o = timeOfDay(t);
    const s = stopValues(name);
    assert.equal(o.skyTop, s.skyTop, `${name} skyTop`);
    assert.equal(o.skyHorizon, s.skyHorizon, `${name} skyHorizon`);
    assert.equal(o.fogColour, s.fogColour, `${name} fog colour`);
    assert.equal(o.sunColour, s.sunColour, `${name} sun colour`);
    assert.equal(o.terrainColour, s.terrainColour, `${name} terrain colour`);
    assert.equal(o.grassColour, s.grassColour, `${name} grass colour`);
    assert.equal(o.waterColour, s.waterColour, `${name} water colour`);
    assert.equal(o.fogNear, s.fogNear, `${name} fog near`);
    assert.equal(o.fogFar, s.fogFar, `${name} fog far`);
    assert.ok(Math.abs(o.sunAzimuth - s.sunAzimuth) < 1e-9, `${name} sun azimuth`);
    assert.ok(Math.abs(o.sunElevation - s.sunElevation) < 1e-9, `${name} sun elevation`);
  }
});

// 2. exact lerp between neighbouring stops ───────────────────────────────────
check("timeOfDay lerps between the bracketing stops — exact lerp at t = 0.25, 0.625, 0.875", () => {
  requireModules();
  for (const t of [0.25, 0.625, 0.875]) {
    const [lo, hi, u] = bracket(t);
    const expected = lerpStops(lo, hi, u);
    const o = timeOfDay(t);
    assert.equal(o.skyTop, expected.skyTop, `skyTop at t=${t}`);
    assert.equal(o.skyHorizon, expected.skyHorizon, `skyHorizon at t=${t}`);
    assert.equal(o.fogColour, expected.fogColour, `fog colour at t=${t}`);
    assert.equal(o.terrainColour, expected.terrainColour, `terrain colour at t=${t}`);
    assert.equal(o.grassColour, expected.grassColour, `grass colour at t=${t}`);
    assert.equal(o.waterColour, expected.waterColour, `water colour at t=${t}`);
    assert.equal(o.sunColour, expected.sunColour, `sun colour at t=${t}`);
    assert.ok(Math.abs(o.fogNear - expected.fogNear) < 1e-9, `fog near at t=${t}`);
    assert.ok(Math.abs(o.fogFar - expected.fogFar) < 1e-9, `fog far at t=${t}`);
    assert.ok(Math.abs(o.sunAzimuth - expected.sunAzimuth) < 1e-9, `sun azimuth at t=${t}`);
    assert.ok(Math.abs(o.sunElevation - expected.sunElevation) < 1e-9, `sun elevation at t=${t}`);
  }
});

// 3. smoothness over 101 samples ─────────────────────────────────────────────
check("continuous channels vary smoothly — no per-channel jump beyond 1.5x the natural stop-pair ramp", () => {
  requireModules();
  const N = 100;
  const samples = [];
  for (let i = 0; i <= N; i += 1) samples.push(timeOfDay(i / N));

  // Exact natural per-step bound for the pinned piecewise-linear lerp:
  // max over stop-pairs of |dv|/dT * 0.01, computed from the token values.
  const colourChannels = ["skyTop", "skyHorizon", "fogColour", "sunColour", "terrainColour", "grassColour", "waterColour"];
  const colourBounds = {};
  for (const ch of colourChannels) {
    let maxSlope = 0;
    for (let i = 0; i < STOP_NAMES.length - 1; i += 1) {
      const a = STOP_NAMES[i];
      const b = STOP_NAMES[i + 1];
      const span = STOP_T[b] - STOP_T[a];
      const va = hexRgb(stopValues(a)[ch]);
      const vb = hexRgb(stopValues(b)[ch]);
      for (let k = 0; k < 3; k += 1) {
        const slope = Math.abs(vb[k] - va[k]) / span;
        if (slope > maxSlope) maxSlope = slope;
      }
    }
    colourBounds[ch] = maxSlope / 100;
  }

  const scalarBounds = {
    fogNear: naturalBound((n) => tokens.fog[n].near),
    fogFar: naturalBound((n) => tokens.fog[n].far),
    sunAzimuth: naturalBound((n) => tokens.sun[n].azimuth),
    sunElevation: naturalBound((n) => tokens.sun[n].elevation),
  };

  // Sun position direction is a nonlinear function of (azimuth, elevation);
  // derive its natural bound numerically from the same token stops, by
  // evaluating the lerp direction at fine steps across the full t range.
  const naturalMaxPositionSlope = [0, 0, 0];
  for (let i = 0; i < 500; i += 1) {
    const t1 = i / 500;
    const t2 = (i + 1) / 500;
    const [lo1, hi1, u1x] = bracket(t1);
    const [lo2, hi2, u2x] = bracket(t2);
    const az1 = lerp(tokens.sun[lo1].azimuth, tokens.sun[hi1].azimuth, u1x);
    const el1 = lerp(tokens.sun[lo1].elevation, tokens.sun[hi1].elevation, u1x);
    const az2 = lerp(tokens.sun[lo2].azimuth, tokens.sun[hi2].azimuth, u2x);
    const el2 = lerp(tokens.sun[lo2].elevation, tokens.sun[hi2].elevation, u2x);
    const p1 = [Math.sin(az1) * Math.cos(el1), Math.sin(el1), Math.cos(az1) * Math.cos(el1)];
    const p2 = [Math.sin(az2) * Math.cos(el2), Math.sin(el2), Math.cos(az2) * Math.cos(el2)];
    for (let k = 0; k < 3; k += 1) {
      const slope = Math.abs(p2[k] - p1[k]) / (t2 - t1);
      if (slope > naturalMaxPositionSlope[k]) naturalMaxPositionSlope[k] = slope;
    }
  }

  const assertChannel = (name, values, bound) => {
    const limit = 1.5 * bound;
    for (let i = 0; i < values.length - 1; i += 1) {
      const d = Math.abs(values[i + 1] - values[i]);
      assert.ok(
        d <= limit,
        `${name} jumps by ${d.toFixed(4)} between t=${(i / 100).toFixed(2)} and t=${((i + 1) / 100).toFixed(2)}, expected within the natural ramp (${limit.toFixed(4)})`
      );
    }
  };

  for (const ch of colourChannels) {
    for (let k = 0; k < 3; k += 1) {
      assertChannel(`${ch}[${k}]`, samples.map((o) => hexRgb(o[ch])[k]), colourBounds[ch]);
    }
  }
  for (const name of Object.keys(scalarBounds)) {
    assertChannel(name, samples.map((o) => o[name]), scalarBounds[name]);
  }
  for (let k = 0; k < 3; k += 1) {
    assertChannel(`sunPosition[${k}]`, samples.map((o) => o.sunPosition[k]), naturalMaxPositionSlope[k] * 0.01);
  }
});

// 4. star visibility at fixed t values ───────────────────────────────────────
check("star visibility is driven by the blended sun elevation (visible iff elevation < 0)", () => {
  requireModules();
  const cases = [
    ["dawn", 0, false],
    ["noon", 0.5, false],
    ["dusk", 0.75, false],
    ["night", 1, true],
  ];
  for (const [name, t, expected] of cases) {
    const o = timeOfDay(t);
    assert.equal(typeof o.starVisible, "boolean", `${name} starVisible must be a boolean`);
    assert.equal(o.starVisible, expected, `${name} star visibility`);
    assert.equal(o.starVisible, o.sunElevation < 0, `${name} star visibility must follow the elevation rule`);
  }
});

// 5. reduced-motion source — no tween ─────────────────────────────────────────
check("under the injected reduced-motion source the controller moves to the target on the first update — no tween", () => {
  requireModules();
  const c = createTimeOfDay({ reducedMotion: () => true });
  c.apply(1);
  c.update(0.016);
  assert.equal(c.value, 1, "reduced-motion controller must jump to the target on the first update");
  c.apply(0);
  c.update(0.016);
  assert.equal(c.value, 0, "reduced-motion controller must jump to the target on the first update");
});

// 6. normal mode — eases ───────────────────────────────────────────────────────
check("in normal mode the controller eases toward the target — not an instant jump", () => {
  requireModules();
  const dusk = tokens.time.dusk;
  const c = createTimeOfDay({ reducedMotion: () => false });
  c.apply(1);
  c.update(0.016);
  assert.ok(c.value > dusk && c.value < 1, `normal-mode controller eased value is ${c.value}, expected strictly between dusk (${dusk}) and 1`);
  c.update(0.016);
  assert.ok(c.value > dusk && c.value < 1, `second update eased value is ${c.value}, expected strictly between dusk (${dusk}) and 1`);
});

// 7. the starting time ─────────────────────────────────────────────────────────
check("the controller starts at dusk — the value the tokens pin, no dawn sweep on load", () => {
  requireModules();
  const dusk = tokens.time.dusk;
  const c = createTimeOfDay({ reducedMotion: () => false });
  assert.equal(c.value, dusk, `controller must initialise at the dusk stop (${dusk}), not a hardcoded value`);
});

// Summary ─────────────────────────────────────────────────────────────────────
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
