#!/usr/bin/env node
// ================================================================
// Tests — the cloud dome (ticket #284, banked debt 2: the azimuth wrap
// seam; fix round 283 bundled round, cluster 1: the soft bodies).
//
// The dome's first two forms both failed the same review: the linear
// azimuth smeared bodies into a wrap seam, and the fbm threshold mask
// carved HARD-EDGED supports (the design review measured rectangular
// patches and vertical slivers at dusk, and no bodies at all at noon).
// The field is now a table of analytic soft bodies: each is a seeded
// (azimuth, altitude, size, amplitude) entry with a wide radial
// smoothstep falloff, so no lattice can cut a hard edge and every body
// reads as a soft blob. The azimuth distance wraps, so the wrap seam
// cannot form either.
//
// Pinned here, hermetically (three from the locked vendor copy through
// tests/three-loader.mjs):
//  1. the dome is one BackSide, transparent, depth-write-off cylinder mesh
//     painted over the glow shell and under the sun (renderOrder 1);
//  2. the uniforms read the dusk tokens: tint, coverage, density and the
//     ceiling as sin(cloudCeilingDegrees);
//  3. the field constants carry the named construction (body count, drift
//     and rise rates, soft falloff band ordered inside the outer edge);
//  4. the body field is periodic across the azimuth wrap at any scene time
//     (the JS twin of the shader's wrapped angular distance);
//  5. NOON carries bodies in the framed band (the regression this pin
//     prevents is the cloudless noon the orchestrator probed: zero
//     near-white sky pixels);
//  6. DUSK reads soft (the regression prevented is the hard-edged
//     rectangular supports): a soft-edge band exists, no binary plateau,
//     and the alpha changes slowly between neighbours;
//  7. coverage is monotone: lifting the coverage token never lowers the
//     body alpha at any sample;
//  8. the low-body haze melt stays a monotone falloff inside 0..1.
//
// Run: node tests/clouds.test.mjs
// ================================================================
import { register } from "node:module";

const sandbox = new URL("..", import.meta.url);
register(new URL("./three-loader.mjs", import.meta.url).href, import.meta.url);

const THREE = await import(new URL("stillwater/vendor/three-0.187.0/build/three.module.js", sandbox).href);
const {
  createCloudDome, CLOUD_FIELD, CLOUD_BODIES, cloudVisibility, cloudAlphaAt,
  cloudHazeMelt, DENSITY_GAIN,
} = await import(new URL("stillwater/src/clouds.js", sandbox).href);
const { tokens } = await import(new URL("stillwater/src/design/tokens.js", sandbox).href);

const dusk = tokens.times.dusk;
const noon = tokens.times.noon;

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
check("the cloud dome is one back-sided transparent shell under the sun",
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

// --- 3. the field constants carry the named construction ----------------------
{
  const { bodies, driftPerSecond, risePerSecond, softInner, softOuter, seed } = CLOUD_FIELD;
  check("the field constants are the named soft-body construction",
    bodies >= 8 && bodies <= 40 && driftPerSecond > 0 && risePerSecond >= 0
    && softInner > 0 && softOuter > softInner && Number.isInteger(seed),
    JSON.stringify(CLOUD_FIELD));
  check("the body table matches the named body count",
    Array.isArray(CLOUD_BODIES) && CLOUD_BODIES.length === CLOUD_FIELD.bodies,
    `len=${CLOUD_BODIES?.length}`);
  check("every body carries azimuth, altitude, size and amplitude in band",
    CLOUD_BODIES.every((b) => b.az0 >= -Math.PI && b.az0 <= Math.PI
      && b.altT >= 0 && b.altT <= 1 && b.size > 0.03 && b.size < 0.4 && b.amp > 0 && b.amp <= 1),
    JSON.stringify(CLOUD_BODIES.slice(0, 3)));
}

// --- 4. the body field is periodic across the azimuth wrap ---------------------
{
  let worst = 0;
  for (const t of [0, 0.7, 13.5, 240]) {
    for (let i = 0; i < 24; i++) {
      const az = -Math.PI + (i / 24) * Math.PI * 2;
      const a = cloudAlphaAt(az, 0.3, t, { coverage: 0.3, density: 0.35, ceilingSin: 0.5 });
      const b = cloudAlphaAt(az + Math.PI * 2, 0.3, t, { coverage: 0.3, density: 0.35, ceilingSin: 0.5 });
      worst = Math.max(worst, Math.abs(a - b));
    }
  }
  check("the body field is periodic across the azimuth wrap at any time",
    worst < 1e-9, `worst delta=${worst}`);
}

// --- 5. noon carries bodies in the framed band ---------------------------------
// The orchestrator's probe measured zero near-white sky pixels at noon: the
// old threshold mask left the framed band bare. The body table must place
// visible bodies whose falloff covers the framed altitudes (sin-alt 0.15 to
// 0.5) at the noon tokens, with real alpha.
{
  const params = {
    coverage: noon.cloudCoverage,
    density: noon.cloudDensity,
    ceilingSin: Math.sin((noon.cloudCeilingDegrees * Math.PI) / 180),
  };
  let best = 0;
  let softBand = 0;
  let samples = 0;
  for (let az = -0.7; az <= 0.7; az += 0.01) {
    for (let alt = 0.15; alt <= 0.5; alt += 0.01) {
      const a = cloudAlphaAt(az, alt, 3.0, params);
      best = Math.max(best, a);
      if (a > 0.05 && a < 0.95) softBand++;
      samples++;
    }
  }
  check("the noon sky carries a body with real alpha inside the framed band",
    best >= 0.6, `bestAlpha=${best.toFixed(3)} coverage=${noon.cloudCoverage} density=${noon.cloudDensity}`);
  check("the noon bodies carry a soft falloff band, not bare sky nor a sheet",
    softBand / samples >= 0.01 && best < 0.999,
    `softShare=${(softBand / samples).toFixed(3)} best=${best.toFixed(3)}`);
  const visible = CLOUD_BODIES.filter((b) => cloudVisibility(b.hash, noon.cloudCoverage) > 0.5).length;
  check("the noon coverage opens at least two bodies", visible >= 2, `visible=${visible}`);
}

// --- 6. dusk reads soft, no hard-edged supports --------------------------------
// The design review measured rectangular patches and vertical slivers at
// dusk: the old mask carved binary supports out of the noise field. The
// radial smoothstep must keep every cut soft: a wide partial-alpha band,
// no large full-alpha plateau, and slow neighbour-to-neighbour change.
{
  const params = {
    coverage: dusk.cloudCoverage,
    density: dusk.cloudDensity,
    ceilingSin: Math.sin((dusk.cloudCeilingDegrees * Math.PI) / 180),
  };
  let best = 0;
  let soft = 0;
  let full = 0;
  let samples = 0;
  let worstStep = 0;
  for (let az = -0.9; az <= 0.9; az += 0.005) {
    let prev = null;
    for (let alt = 0.1; alt <= 0.45; alt += 0.005) {
      const a = cloudAlphaAt(az, alt, 3.0, params);
      best = Math.max(best, a);
      if (a > 0.05 && a < 0.95) soft++;
      if (a > 0.985) full++;
      if (prev !== null) worstStep = Math.max(worstStep, Math.abs(a - prev));
      prev = a;
      samples++;
    }
  }
  check("the dusk sky carries a body with real alpha", best >= 0.6, `bestAlpha=${best.toFixed(3)}`);
  check("the dusk bodies read soft: a partial-alpha band exists",
    soft / samples >= 0.02, `softShare=${(soft / samples).toFixed(3)}`);
  check("the dusk bodies carry no binary full-alpha plateau",
    full / samples <= 0.25, `fullShare=${(full / samples).toFixed(3)}`);
  check("the dusk alpha changes slowly between neighbours (no hard edge)",
    worstStep <= 0.2, `worstStep=${worstStep.toFixed(3)}`);
}

// --- 7. coverage is monotone in the token --------------------------------------
{
  let monoOk = true;
  for (let az = -0.5; az <= 0.5; az += 0.05) {
    for (let alt = 0.15; alt <= 0.45; alt += 0.05) {
      const lo = cloudAlphaAt(az, alt, 2.0, { coverage: 0.1, density: 0.3, ceilingSin: 0.5 });
      const hi = cloudAlphaAt(az, alt, 2.0, { coverage: 0.4, density: 0.3, ceilingSin: 0.5 });
      if (hi < lo - 1e-12) monoOk = false;
    }
  }
  check("lifting the coverage token never lowers the body alpha", monoOk);
}

// --- 8. the low-body haze melt (ticket 283 fix round, banked debt e) --------
{
  let prev = Infinity;
  let monoOk = true;
  let rangeOk = true;
  for (let alt = 0; alt <= 0.5; alt += 0.005) {
    const m = cloudHazeMelt(alt);
    if (!(m >= 0 && m <= 1)) rangeOk = false;
    if (m > prev + 1e-12) monoOk = false;
    prev = m;
  }
  check("the haze melt is a monotone falloff inside 0..1",
    monoOk && rangeOk, `melt(0)=${cloudHazeMelt(0)} melt(0.5)=${cloudHazeMelt(0.5)}`);
  check("the melt is full at the row floor and gone by the melt top",
    cloudHazeMelt(0) === 1 && cloudHazeMelt(0.16) === 0,
    `melt(0)=${cloudHazeMelt(0)} melt(0.16)=${cloudHazeMelt(0.16)}`);
  const dome2 = createCloudDome();
  const hazeUniform = dome2.material.uniforms.uHazeColor;
  check("the dome carries a haze-uniform initialised from the dusk fog tone",
    Boolean(hazeUniform) && hazeUniform.value.getHexString() === dusk.fogColor.slice(1),
    hazeUniform ? hazeUniform.value.getHexString() : "missing");
}

// --- 9. the density gain stays named and positive -------------------------------
check("the density gain is the named construction value",
  Number.isFinite(DENSITY_GAIN) && DENSITY_GAIN > 0, `DENSITY_GAIN=${DENSITY_GAIN}`);

if (failed) console.error(`${failed} check(s) failed`);
else console.log("clouds.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;