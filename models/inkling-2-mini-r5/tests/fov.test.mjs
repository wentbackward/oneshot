#!/usr/bin/env node
// ================================================================
// Tests — the aspect-adaptive camera FOV (ticket #280, design review
// round 2: the phone frame cropped the sun).
//
// The pinned 60 degree VERTICAL FOV shrinks the horizontal view on tall
// screens: at phone aspect the horizontal coverage collapsed and the sun sat
// on the frame edge. The fix holds the HORIZONTAL coverage of the desktop
// reference frame and lets the vertical FOV move, clamped to the fov tokens'
// min/max. Ticket #284 (banked debt 1, the phone portrait framing): the
// portrait side now also caps at fov.portraitMax, so the tall frame holds
// sky gradient, hills, water and meadow with intent instead of a flat teal
// cap over a blurred near bank; the landscape side keeps the old rule.
// Pure module: src/fov.js. No three.js, no DOM, no network.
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
  verticalFovFor(1.33, fov) > verticalFovFor(DESKTOP, fov),
  `tablet=${verticalFovFor(1.33, fov).toFixed(1)} desktop=${verticalFovFor(DESKTOP, fov).toFixed(1)}`);

check("the portrait aspect caps the vertical FOV at fov.portraitMax",
  verticalFovFor(PHONE, fov) === Math.min(fov.max, fov.portraitMax),
  `vFov=${verticalFovFor(PHONE, fov)}`);

check("the portrait cap still shows the sun's azimuth",
  hFovAt(Math.min(fov.max, fov.portraitMax), PHONE) / 2 > 18,
  `halfH=${(hFovAt(Math.min(fov.max, fov.portraitMax), PHONE) / 2).toFixed(1)}`);

check("a wider aspect narrows the vertical FOV down to fov.min",
  verticalFovFor(2.4, fov) === fov.min,
  `vFov=${verticalFovFor(2.4, fov)}`);

// The old single sweep broke at the portrait cap: a capped tall frame and an
// uncapped square frame cannot both narrow as the aspect widens across the
// boundary. The monotone rule now holds inside each side, and the cap sits
// below the landscape clamp at the boundary — the recorded shape of the
// ticket #284 rebalance.
let landscapeMonotone = true;
let prev = Infinity;
for (let a = 1.0; a <= 2.4; a += 0.05) {
  const v = verticalFovFor(a, fov);
  if (v > prev + 1e-9) landscapeMonotone = false;
  prev = v;
}
check("the vertical FOV never grows as the aspect widens (landscape side)",
  landscapeMonotone);

let portraitFlat = true;
for (let a = 0.4; a <= 0.99; a += 0.05) {
  if (Math.abs(verticalFovFor(a, fov) - Math.min(fov.max, fov.portraitMax)) > 1e-9) portraitFlat = false;
}
check("the portrait side holds the cap from tablet to phone", portraitFlat);

check("the portrait cap sits below the landscape clamp at aspect 1",
  verticalFovFor(0.99, fov) < verticalFovFor(1.0, fov),
  `0.99=${verticalFovFor(0.99, fov)} 1.0=${verticalFovFor(1.0, fov)}`);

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
