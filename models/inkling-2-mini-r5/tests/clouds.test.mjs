#!/usr/bin/env node
// ================================================================
// Tests — the cloud dome (ticket #284, banked debt 2: the azimuth wrap
// seam; fix round SF2: the form check now reads outputs, not source text).
//
// The cloud layer projects the sky onto a noise field. The old field took
// the azimuth linearly (atan(dir.x, dir.z) * scale), and atan jumps by a
// full turn at +-pi: every body near the wrap smeared into a seam across
// the sky — invisible from the pinned camera, obvious the moment pointer
// lock turns the head. The field now walks a CIRCLE in noise space (the
// ring projection), so the azimuth is periodic and the wrap cannot show.
//
// Pinned here, hermetically (three from the locked vendor copy through
// tests/three-loader.mjs):
//  1. the dome is one BackSide, transparent, depth-write-off cylinder mesh
//     painted over the glow shell and under the sun (renderOrder 1);
//  2. the uniforms read the dusk tokens: tint, coverage, density and the
//     ceiling as sin(cloudCeilingDegrees);
//  3. the ring projection THROUGH ITS PUBLIC FUNCTION (cloudRingPoint, the
//     JS twin of the shader's mapping, built from the same named
//     constants): the mapped point is periodic across the +-pi wrap at any
//     scene time, AND continuous through the wrap — the points either side
//     converge as the gap closes, so no seam can form where the azimuth
//     jumps. Output-level, not source-level: a reformat cannot break it
//     and a semantic tear cannot hide behind it;
//  4. the field constants stay positive and named (ring, elevation scale
//     and octave count carry the construction).
//
// Run: node tests/clouds.test.mjs
// ================================================================
import { register } from "node:module";

const sandbox = new URL("..", import.meta.url);
register(new URL("./three-loader.mjs", import.meta.url).href, import.meta.url);

const THREE = await import(new URL("stillwater/vendor/three-0.187.0/build/three.module.js", sandbox).href);
const { createCloudDome, CLOUD_FIELD, cloudRingPoint } = await import(new URL("stillwater/src/clouds.js", sandbox).href);
const { tokens } = await import(new URL("stillwater/src/design/tokens.js", sandbox).href);

const dusk = tokens.times.dusk;

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

const dome = createCloudDome();

// --- 1. the dome's shape in the paint order ---------------------------------
check("the cloud dome is one back-sided transparent cylinder under the sun",
  dome.isMesh === true
  && dome.material.side === THREE.BackSide
  && dome.material.transparent === true
  && dome.material.depthWrite === false
  && dome.renderOrder === 1,
  `side=${dome.material.side} renderOrder=${dome.renderOrder}`);

// --- 2. the uniforms read the dusk tokens ------------------------------------
const u = dome.material.uniforms;
check("the cloud uniforms read the dusk cloud tokens",
  u.uTint.value.equals(new THREE.Color(dusk.cloudColor))
  && u.uCoverage.value === dusk.cloudCoverage
  && u.uDensity.value === dusk.cloudDensity
  && Math.abs(u.uCeiling.value - Math.sin((dusk.cloudCeilingDegrees * Math.PI) / 180)) < 1e-12,
  JSON.stringify({
    tint: u.uTint.value.getHexString(),
    coverage: u.uCoverage.value,
    density: u.uDensity.value,
  }));

// --- 3. the ring projection through its public function -----------------------
// Periodicity: the mapped point one full turn apart agrees at any scene
// time. Continuity at the wrap: the separation between point(+pi - eps)
// and point(-pi + eps) shrinks with eps and stays inside the ring's
// Lipschitz bound (2 * ring * eps, up to float slack). A linear azimuth
// tears by a full drift step at the wrap; the ring closes.
{
  let worstPeriodic = 0;
  for (const t of [0, 0.7, 13.5, 240]) {
    for (let i = 0; i < 72; i++) {
      const az = -Math.PI + (i / 72) * Math.PI * 2;
      const a = cloudRingPoint(az, 0.3, t);
      const b = cloudRingPoint(az + Math.PI * 2, 0.3, t);
      for (let k = 0; k < 3; k++) worstPeriodic = Math.max(worstPeriodic, Math.abs(a[k] - b[k]));
    }
  }
  check("the ring projection is periodic across the azimuth wrap at any time",
    worstPeriodic < 1e-12, `worst delta=${worstPeriodic}`);

  let gapBefore = Infinity;
  const gaps = [];
  let boundOk = true;
  for (const eps of [1e-2, 1e-3, 1e-4]) {
    const lo = cloudRingPoint(Math.PI - eps, 0.3, 3.2);
    const hi = cloudRingPoint(-Math.PI + eps, 0.3, 3.2);
    const gap = Math.hypot(lo[0] - hi[0], lo[1] - hi[1], lo[2] - hi[2]);
    gaps.push(gap.toExponential(2));
    if (gap >= gapBefore || gap > 2 * CLOUD_FIELD.ring * eps * 1.01) boundOk = false;
    gapBefore = gap;
  }
  check("the ring projection is continuous through the wrap: the two sides meet",
    boundOk, `gaps=${gaps.join(", ")}`);
}

// --- 4. the field constants carry the named construction ----------------------
{
  const { ring, elScale, driftPerSecond, octaves } = CLOUD_FIELD;
  check("the field constants are the named construction pair",
    ring > 0 && elScale > 0 && octaves >= 1 && driftPerSecond > 0,
    JSON.stringify(CLOUD_FIELD));
}

if (failed) console.error(`${failed} check(s) failed`);
else console.log("clouds.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;
