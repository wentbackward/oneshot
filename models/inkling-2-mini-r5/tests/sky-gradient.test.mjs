#!/usr/bin node
// ================================================================
// Tests — the sky gradient dome (ticket #283 fix round, banked debts
// (a) the banded sky and (d) the pale notch at the horizon edge).
//
// The old sky stacked three translucent layers (the physical Preetham sky,
// the horizon glow shell, the zenith teal veil). Stacked alpha ramps step:
// the gold plateau met a hard teal line and the frame banded into an orange
// slab; where the hill silhouette dipped, a pale sliver of the stack read as
// a hole in the backdrop. The fix is ONE opaque dome painting a single
// three-stop vertical gradient (horizon -> mid -> zenith) with a smoothstep
// chain (C1 continuous, no step), a warm horizon haze and a screen-space
// dither. An opaque backdrop also retires the whole seam class: nothing
// translucent sits between the terrain and the clouds any more.
//
// Pinned here, hermetically (the pure module only — no three, no DOM):
//  1. the three-stop blend is smooth: adjacent samples of the gradient move
//     by a bounded delta at every stop (no hard step anywhere on the axis),
//     and the blend lands exactly on the horizon and zenith colours at the
//     ramp ends;
//  2. the band below the horizon line stays in the warm family (red leads
//     blue): any sliver of backdrop a silhouette dip exposes is warm haze,
//     never a pale cold notch — the notch closure;
//  3. the dome contract is opaque with depth write (the seam class is gone);
//  4. the fragment shader the scene builds declares every uniform it uses,
//     ramps with two smoothsteps, dithers, and writes alpha 1.0;
//  5. the module stays pure (no three import): the tests and the scene read
//     one curve.
//
// Run: node tests/sky-gradient.test.mjs
// ================================================================
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { tokens } from "../stillwater/src/design/tokens.js";
import {
  HAZE_GAIN,
  HAZE_FALLOFF,
  SKY_DOME,
  skyGradientColor,
  skyGradientFragmentGlsl,
  threeStopBlend,
} from "../stillwater/src/sky-gradient.js";

const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const sinDeg = (d) => Math.sin((d * Math.PI) / 180);

// The ramp params of one stop, in the shape the shader uniforms take.
const paramsFor = (stop) => {
  const g = tokens.times[stop];
  return {
    horizon: rgb(g.skyHorizonColor),
    mid: rgb(g.skyMidColor),
    zenith: rgb(g.skyZenithColor),
    h1: sinDeg(g.skyMidDegrees),
    z0: sinDeg(g.skyZenithStartDegrees),
    z1: sinDeg(g.skyZenithDegrees),
  };
};

// 1. smoothness: the worst adjacent-sample delta over the whole visible axis.
// A banded sky is a step: one sample pair jumping far past its neighbours.
// The smoothstep chain bounds the slope; the bound below sits above the
// analytic worst case (1.5 / ramp width * colour span * step) and far below
// any visible step (one 8-bit step of a full-range colour is 1/255).
for (const stop of ["dawn", "noon", "dusk", "night"]) {
  const p = paramsFor(stop);
  test(`${stop}: the gradient moves smoothly across the whole sky axis`, () => {
    let worst = 0;
    let prev = null;
    for (let a = sinDeg(-10); a <= sinDeg(80); a += 0.0025) {
      const c = skyGradientColor(a, p, [0, 0, 0]);
      if (prev) {
        for (let i = 0; i < 3; i++) worst = Math.max(worst, Math.abs(c[i] - prev[i]));
      }
      prev = c;
    }
    assert.ok(worst <= 0.02, `worst adjacent delta ${worst.toFixed(4)} exceeds 0.02`);
  });
  test(`${stop}: the blend lands exactly on its end colours`, () => {
    const atHorizon = threeStopBlend(0, p, [0, 0, 0]);
    for (let i = 0; i < 3; i++) {
      assert.ok(Math.abs(atHorizon[i] - p.horizon[i]) < 1e-9, "horizon stop exact");
    }
    const atZenith = threeStopBlend(sinDeg(tokens.times[stop].skyZenithDegrees), p, [0, 0, 0]);
    for (let i = 0; i < 3; i++) {
      assert.ok(Math.abs(atZenith[i] - p.zenith[i]) < 1e-9, "zenith stop exact");
    }
  });
}

// 2. the notch closure: below and just above the horizon line the dusk band
// stays warm (red leads green leads blue). A dip in the silhouette exposes
// this band; a pale or cold sliver here is the notch the look reviews keep
// listing, so the dusk band itself must never leave the warm family. The
// other stops keep cool horizons by design; their closure is the continuity
// test above (no step anywhere across the horizon line).
{
  const p = paramsFor("dusk");
  test("the dusk horizon band stays warm (the notch cannot show)", () => {
    for (let a = sinDeg(-12); a <= sinDeg(8); a += 0.01) {
      const c = skyGradientColor(a, p, [0, 0, 0]);
      assert.ok(c[0] >= c[1] && c[1] >= c[2], `cold pixel at alt sin ${a.toFixed(3)}: ${c}`);
    }
  });
}

// 3. the dome contract: opaque, depth-writing, back-side. An opaque backdrop
// is what retires the stacked-shell seam class for good.
test("the sky dome contract is opaque with depth write", () => {
  assert.equal(SKY_DOME.transparent, false);
  assert.equal(SKY_DOME.depthWrite, true);
  assert.equal(SKY_DOME.side, "back");
});

// 4. the fragment shader: declared uniforms, two smoothstep ramps, dither,
// opaque alpha. The declaration pin is the terrain-rim lesson: a uniform
// referenced but never declared fails the program and three skips the mesh
// in silence.
test("the fragment shader declares every uniform it uses and writes opaque dithered alpha", () => {
  const src = skyGradientFragmentGlsl();
  const used = [...new Set(src.match(/u[A-Z][A-Za-z0-9]*/g) ?? [])];
  assert.ok(used.length >= 6, `the shader carries the gradient uniforms (${used.length})`);
  for (const id of used) {
    assert.match(src, new RegExp(`uniform\\s+(?:vec3|float)\\s+${id}\\s*;`), `${id} declared`);
  }
  const ramps = src.match(/smoothstep\(/g) ?? [];
  assert.ok(ramps.length >= 2, "the ramps use smoothstep");
  assert.match(src, /hash12\(gl_FragCoord\.xy\)/, "the dither hashes the fragment coordinate");
  assert.match(src, /gl_FragColor\s*=\s*vec4\([^)]*,\s*1\.0\s*\)/, "opaque alpha");
});

// 5. purity: the curve lives once, in a module the scene and the tests share.
test("the gradient module stays pure (no three, no DOM)", () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..",
    "stillwater/src/sky-gradient.js"), "utf8");
  assert.doesNotMatch(src, /from\s+["']three/);
  assert.doesNotMatch(src, /document|window/);
  assert.ok(typeof HAZE_GAIN === "number" && HAZE_GAIN > 0, "the haze gain is named and positive");
  assert.ok(typeof HAZE_FALLOFF === "number" && HAZE_FALLOFF > 0, "the haze falloff is named and positive");
});