#!/usr/bin/env node
// ================================================================
// Tests — the aspect-adaptive camera FOV (ticket #280, design review
// round 2: the phone frame cropped the sun).
//
// The pinned 60 degree VERTICAL FOV shrinks the horizontal view on tall
// screens: at phone aspect the horizontal coverage collapsed and the sun sat
// on the frame edge. The fix holds the HORIZONTAL coverage of the desktop
// reference frame and lets the vertical FOV move, clamped to the fov tokens'
// min/max. Pure module: src/fov.js. No three.js, no DOM, no network.
// Run: node tests/fov.test.mjs
// ================================================================
import { verticalFovFor } from "../stillwater/src/fov.js";
import { tokens } from "../stillwater/src/design/tokens.js";

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

const fov = tokens.fov;
const hFovAt = (vFov, aspect) =>
  (2 * Math.atan(Math.tan((vFov * Math.PI) / 360) * aspect) * 180) / Math.PI;
const DESKTOP = 1280 / 800; // 1.6, the framed reference aspect
const PHONE = 390 / 844;

check("the desktop reference aspect keeps the default FOV",
  Math.abs(verticalFovFor(DESKTOP, fov) - fov.default) < 0.01,
  `vFov=${verticalFovFor(DESKTOP, fov).toFixed(2)}`);

check("a taller aspect widens the vertical FOV (horizontal coverage held)",
  verticalFovFor(PHONE, fov) > verticalFovFor(DESKTOP, fov),
  `phone=${verticalFovFor(PHONE, fov).toFixed(1)} desktop=${verticalFovFor(DESKTOP, fov).toFixed(1)}`);

check("the phone frame clamps at fov.max and still shows the sun's azimuth",
  verticalFovFor(PHONE, fov) === fov.max
  && hFovAt(fov.max, PHONE) / 2 > 18,
  `vFov=${verticalFovFor(PHONE, fov)} halfH=${(hFovAt(fov.max, PHONE) / 2).toFixed(1)}`);

check("a wider aspect narrows the vertical FOV down to fov.min",
  verticalFovFor(2.4, fov) === fov.min,
  `vFov=${verticalFovFor(2.4, fov)}`);

let monotone = true;
let prev = Infinity;
for (let a = 0.5; a <= 2.4; a += 0.05) {
  const v = verticalFovFor(a, fov);
  if (v > prev + 1e-9) monotone = false;
  prev = v;
}
check("the vertical FOV never grows as the aspect widens", monotone);

let threw = false;
try {
  verticalFovFor(0, fov);
} catch {
  threw = true;
}
check("a non-positive aspect throws instead of returning NaN", threw);

if (failed) console.error(`${failed} check(s) failed`);
else console.log("fov.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;
