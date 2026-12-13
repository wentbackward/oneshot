#!/usr/bin/env node
// ================================================================
// Unit tests — the time-of-day module (stillwater/src/timeOfDay.js)
//
// Proves the pure time-of-day readout and the controller (no WebGL,
// no clock, no network — the reduced-motion source is injected):
//  1. timeOfDay(t) returns the exact token-stop values at the anchors;
//  2. timeOfDay(t) lerps between neighbouring stops — two midpoints
//     whose expected values are hand-computed from the pinned token
//     stops (frozen literals below, never computed via the
//     implementation's own code path);
//  3. the continuous channels vary smoothly with t — measured over 101
//     evenly spaced t values, per-channel jumps bounded by 1.5x the
//     natural stop-pair ramp (the pinned tokens make the ticket's
//     literal 0.02 bound unsatisfiable; see docs/DECISIONS.md);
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

// Token-file-side helpers shared by the anchors and the smoothness bounds.
// These read the token file (the source of truth), never the implementation.
function hexRgb(hex) {
  const h = hex.slice(1);
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

const STOP_T = { dawn: tokens?.time.dawn ?? 0, noon: tokens?.time.noon ?? 0.5, dusk: tokens?.time.dusk ?? 0.75, night: tokens?.time.night ?? 1 };
const STOP_NAMES = ["dawn", "noon", "dusk", "night"];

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

// 2. Mid-pair values — hand-computed from the pinned token stops ─────────────
// The expected values below are frozen literals derived by hand from the
// token stops (u = 0.4 in the dawn→noon pair and u = 0.2 in the dusk→night
// pair — deliberately NOT u = 0.5, where a blend-direction inversion is a
// no-op), NOT computed via the implementation's own code path — a broken
// lerp is a failure here, not a pass.
check("timeOfDay lerps between the bracketing stops — hand-computed samples at t = 0.20 (u = 0.4, dawn→noon) and t = 0.80 (u = 0.2, dusk→night)", () => {
  requireModules();
  const EXPECTED = {
    0.20: {
      skyTop: "#517496",       // dawn #5f7a96 → noon #3c6a96
      skyHorizon: "#d1c4a4",   // dawn #e3c194 → noon #b7c9bb
      fogColour: "#b9b49d",    // dawn #cbb49a → noon #9db3a2
      sunColour: "#f4dfa9",    // dawn #f2d9a4 → noon #f7e8b0
      terrainColour: "#636e4b", // dawn #66704f → noon #5f6c45
      grassColour: "#778457",   // dawn #7d8461 → noon #6f8449
      waterColour: "#5b7183",   // dawn #6f7f8e → noon #3e5d72
      fogNear: 86,             // 70 → 110
      fogFar: 280,             // 240 → 340
      sunAzimuth: 0.15,        // 0.35 → -0.15
      sunElevation: 0.532,     // 0.12 → 1.15
      sunPosition: [0.128785, 0.507258, 0.852117], // sin(0.15)·cos(0.532), sin(0.532), cos(0.15)·cos(0.532)
    },
    0.80: {
      skyTop: "#232243",       // dusk #29264a → night #0b1126
      skyHorizon: "#b7724e",   // dusk #dd8450 → night #1d2a45
      fogColour: "#704c45",    // dusk #87584a → night #131c30
      sunColour: "#eeae76",    // dusk #efa15e → night #e8e4d4
      terrainColour: "#302c44", // dusk #37304b → night #131a29
      grassColour: "#453d2d",   // dusk #50432c → night #1b2433
      waterColour: "#322d47",   // dusk #3b3350 → night #0d1524
      fogNear: 51,             // 55 → 35
      fogFar: 150,             // 150 → 150 (dusk far now matches the night stop)
      sunAzimuth: 2.96,        // 2.85 → 3.4
      sunElevation: 0.02,      // 0.10 → -0.30
      sunPosition: [0.180560, 0.019999, -0.983361], // sin(2.96)·cos(0.02), sin(0.02), cos(2.96)·cos(0.02)
    },
  };
  for (const [tKey, expected] of Object.entries(EXPECTED)) {
    const t = Number(tKey);
    const o = timeOfDay(t);
    assert.equal(o.skyTop, expected.skyTop, `skyTop at t=${t}`);
    assert.equal(o.skyHorizon, expected.skyHorizon, `skyHorizon at t=${t}`);
    assert.equal(o.fogColour, expected.fogColour, `fog colour at t=${t}`);
    assert.equal(o.sunColour, expected.sunColour, `sun colour at t=${t}`);
    assert.equal(o.terrainColour, expected.terrainColour, `terrain colour at t=${t}`);
    assert.equal(o.grassColour, expected.grassColour, `grass colour at t=${t}`);
    assert.equal(o.waterColour, expected.waterColour, `water colour at t=${t}`);
    assert.ok(Math.abs(o.fogNear - expected.fogNear) < 1e-9, `fog near at t=${t}`);
    assert.ok(Math.abs(o.fogFar - expected.fogFar) < 1e-9, `fog far at t=${t}`);
    assert.ok(Math.abs(o.sunAzimuth - expected.sunAzimuth) < 1e-9, `sun azimuth at t=${t}`);
    assert.ok(Math.abs(o.sunElevation - expected.sunElevation) < 1e-9, `sun elevation at t=${t}`);
    for (let k = 0; k < 3; k += 1) {
      assert.ok(
        Math.abs(o.sunPosition[k] - expected.sunPosition[k]) < 1e-6,
        `sun position[${k}] at t=${t}: expected ≈ ${expected.sunPosition[k].toFixed(6)}, got ${o.sunPosition[k].toFixed(6)}`
      );
    }
  }
});

// 3. smoothness over 101 samples ─────────────────────────────────────────────
check("continuous channels vary smoothly — no per-channel jump beyond 1.5x the natural stop-pair ramp", () => {
  requireModules();
  const N = 100; // 101 samples, Δt = 0.01
  const samples = [];
  for (let i = 0; i <= N; i += 1) samples.push(timeOfDay(i / N));

  // Natural stop-pair ramp (max slope |Δv|/|Δt| across the three stop pairs),
  // derived from the token values. The bound is |Δv|/Δt over each pair — the
  // definition of the pinned criterion, never the implementation's own code.
  const pairBounds = (getValues) => {
    let maxSlope = 0;
    for (let i = 0; i < STOP_NAMES.length - 1; i += 1) {
      const lo = STOP_NAMES[i];
      const hi = STOP_NAMES[i + 1];
      const span = STOP_T[hi] - STOP_T[lo];
      const va = getValues(lo);
      const vb = getValues(hi);
      if (Array.isArray(va)) {
        for (let k = 0; k < 3; k += 1) {
          const slope = Math.abs(vb[k] - va[k]) / span;
          if (slope > maxSlope) maxSlope = slope;
        }
      } else {
        const slope = Math.abs(vb - va) / span;
        if (slope > maxSlope) maxSlope = slope;
      }
    }
    return maxSlope;
  };

  const colourChannels = ["skyTop", "skyHorizon", "fogColour", "sunColour", "terrainColour", "grassColour", "waterColour"];
  const colourBounds = {};
  for (const ch of colourChannels) {
    colourBounds[ch] = pairBounds((name) => hexRgb(stopValues(name)[ch]));
  }

  const scalarBounds = {};
  for (const name of ["fogNear", "fogFar", "sunAzimuth", "sunElevation"]) {
    scalarBounds[name] = pairBounds((n) => stopValues(n)[name]);
  }

  // Sun position is a nonlinear function of the blended (azimuth, elevation);
  // sample the natural path per pair (t = 0.001 steps inside each pair),
  // hand-written from the token stops.
  let positionSlope = [0, 0, 0];
  for (let i = 0; i < STOP_NAMES.length - 1; i += 1) {
    const lo = STOP_NAMES[i];
    const hi = STOP_NAMES[i + 1];
    const tLo = STOP_T[lo];
    const span = STOP_T[hi] - STOP_T[lo];
    const azLo = tokens.sun[lo].azimuth;
    const azHi = tokens.sun[hi].azimuth;
    const elLo = tokens.sun[lo].elevation;
    const elHi = tokens.sun[hi].elevation;
    const steps = 250;
    for (let j = 0; j < steps; j += 1) {
      const u0 = j / steps;
      const u1 = (j + 1) / steps;
      const az0 = azLo + (azHi - azLo) * u0;
      const el0 = elLo + (elHi - elLo) * u0;
      const az1 = azLo + (azHi - azLo) * u1;
      const el1 = elLo + (elHi - elLo) * u1;
      const p0 = [Math.sin(az0) * Math.cos(el0), Math.sin(el0), Math.cos(az0) * Math.cos(el0)];
      const p1 = [Math.sin(az1) * Math.cos(el1), Math.sin(el1), Math.cos(az1) * Math.cos(el1)];
      for (let k = 0; k < 3; k += 1) {
        const slope = Math.abs(p1[k] - p0[k]) / (span * (u1 - u0));
        if (slope > positionSlope[k]) positionSlope[k] = slope;
      }
    }
  }

  const assertChannel = (name, values, bound) => {
    const limit = 1.5 * bound * 0.01; // Δt = 0.01 between adjacent samples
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
    assertChannel(`sunPosition[${k}]`, samples.map((o) => o.sunPosition[k]), positionSlope[k]);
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
