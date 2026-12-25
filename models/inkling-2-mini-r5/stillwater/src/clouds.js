// stillwater/src/clouds.js — the sparse cloud layer near the horizon and
// the dawn mist band over the water.
//
// Provenance (docs/DECISIONS.md): the first dome took the azimuth
// linearly and tore a wrap seam (ticket 284). The second dome walked the
// azimuth around a circle in noise space, but its fbm THRESHOLD MASK carved
// hard-edged supports: the design review measured rectangular patches and
// vertical slivers in the dusk mid sky, and the orchestrator's probe
// measured zero near-white sky pixels at noon — the threshold cut sat in
// the flat part of the field, so bodies opened as binary skyline shapes.
//
// The third form retires the noise field entirely. The layer is a table of
// ANALYTIC SOFT BODIES: each body is a seeded (azimuth, altitude, size,
// amplitude) entry drawn as a wide radial smoothstep, wider than tall like
// a cumulus bank. No lattice can cut a hard edge from a radial falloff, so
// the rectangle class dies by construction; the azimuth distance wraps, so
// the wrap seam dies too; and the coverage token opens a fraction of the
// table, so a stop either carries bodies (noon's white cumulus, dusk's
// rose-gold banks) or stays clear (night's near-clear sky). The bodies
// drift along the ring on the scene clock, so reduced motion freezes them
// like the ripples.
//
// The low bodies still melt into the horizon haze band (the ticket 283
// banked debt (e) behaviour, kept): below the melt top the colour walks to
// the live haze tone and the alpha thins, so mist reads as one soft band
// tied to the sky.
//
// The dome sits between the glow shell (9400 m) and the sky shell (10000
// m), BackSide, no depth write: the terrain occludes it through the depth
// test, and the sun core paints over it by renderOrder. The look values
// read the tokens; the construction tolerances (body count, drift rate,
// falloff band, seed) are named here once, like SHORE_BAND in lake.js.

import * as THREE from "three";
import { tokens } from "./design/tokens.js";

const dusk = tokens.times.dusk;

// The dome sits at 9400 m: a SPHERE of constant radius, in front of the
// sky gradient dome (9800 m) at every altitude. The old cylinder wall sat
// at 9600/cos(alt) metres, so past ~12 degrees of altitude it fell BEHIND
// the sky dome and the two surfaces crossed — the crossing line plus the
// 24-bit depth precision at ten kilometres carved the comb-shaped notches
// the design review measured as "rectangular patches" (bisected on the
// live page: an opaque constant sheet showed the same comb, and hiding the
// sky dome closed it). A sphere never crosses: the whole layer stays in
// front, and the sun billboards (9000 m) still paint over it.
const CLOUD_RADIUS_M = 9400;

// The construction tolerances, named once. `bodies` is the size of the
// seeded body table; `coverage` opens a fraction of it (see
// cloudVisibility); the falloff band is the smoothstep pair that makes
// every cut soft; the seed pins the table so captures and tests agree.
export const CLOUD_FIELD = Object.freeze({
  bodies: 16,
  driftPerSecond: 0.004, // rad of ring travel per second of scene time
  risePerSecond: 0, // the bodies drift along the ring only (still water mood)
  softInner: 0.45, // radial share where the body is full
  softOuter: 1.0, // radial share where the body is gone
  seed: 283,
});
export const DENSITY_GAIN = 3.4;

// The seeded table: mulberry32, the meadow's and the star field's precedent
// (a determinism knob). altT rides the row floor to three quarters of the
// ceiling; size is the body's angular radius in radians (wider than tall on
// draw); amp is its share of full density; hash is the visibility draw the
// coverage token thresholds.
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const CLOUD_BODIES = Object.freeze(
  Array.from({ length: CLOUD_FIELD.bodies }, (_, i) => {
    const rng = mulberry32(CLOUD_FIELD.seed + i * 7919);
    return Object.freeze({
      az0: (rng() * 2 - 1) * Math.PI,
      altT: rng(),
      size: 0.1 + rng() * 0.1,
      amp: 0.65 + rng() * 0.35,
      hash: rng(),
    });
  }),
);

const TAU = Math.PI * 2;
const smoothstep = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
// The wrapped azimuth distance: the same mod the shader's atan space lives
// in, so the field is periodic across the +-pi wrap (the old linear azimuth
// tore a seam there; ticket 284 banked debt 2).
const wrapPi = (a) => {
  let x = (a + Math.PI) % TAU;
  if (x < 0) x += TAU;
  return x - Math.PI;
};

// The visibility weight: coverage opens a fraction of the table. Below the
// threshold minus the band a body is fully open, above the band fully shut;
// monotone in coverage, so lifting the token never closes a body.
export function cloudVisibility(hash, coverage) {
  const thr = coverage * 1.8;
  return 1 - smoothstep(thr - 0.15, thr + 0.15, hash);
}

// Ticket 283 banked debt (e): the low bodies melt into the horizon haze
// band. cloudHazeMelt is the public weight — 1 at the row floor (full melt
// into the haze tone), 0 by the melt top (full body).
const CLOUD_MELT_TOP = 0.16; // sin-altitude where the melt completes
const CLOUD_MELT_MIX = 0.9; // haze-tone share at full melt
const CLOUD_ROW_FLOOR = 0.13; // sin-altitude the body row starts above the ridge
export function cloudHazeMelt(altSin) {
  const t = Math.min(1, Math.max(0, altSin / CLOUD_MELT_TOP));
  return 1 - t * t * (3 - 2 * t);
}

// The body altitude: the row floor to three quarters of the ceiling, so the
// bodies sit between the ridge line and the bare upper sky at every stop.
function cloudBodyAltitude(body, ceilingSin) {
  const span = Math.max(0.05, ceilingSin * 0.75 - CLOUD_ROW_FLOOR);
  return CLOUD_ROW_FLOOR + body.altT * span;
}

// The alpha twin of the shader's body sum: the JS the hermetic suite pins
// and the fragment shader repeats with the same named constants. Returns
// the accumulated alpha (clamped 0..1) for one sky direction.
export function cloudAlphaAt(azRad, altSin, timeSec, params) {
  const { coverage, density, ceilingSin } = params;
  let acc = 0;
  for (const b of CLOUD_BODIES) {
    const vis = cloudVisibility(b.hash, coverage);
    if (vis <= 0) continue;
    const altc = cloudBodyAltitude(b, ceilingSin);
    const azc = b.az0 + timeSec * CLOUD_FIELD.driftPerSecond;
    const dx = wrapPi(azRad - azc) / (b.size * 1.9); // wider than tall
    const dy = (altSin - altc) / (b.size * 0.8);
    const r = Math.hypot(dx, dy);
    const fall = 1 - smoothstep(CLOUD_FIELD.softInner, CLOUD_FIELD.softOuter, r);
    if (fall <= 0) continue;
    const melt = cloudHazeMelt(altc);
    acc += vis * b.amp * fall * density * DENSITY_GAIN * (1 - melt * 0.6);
  }
  return Math.min(1, acc);
}

export function createCloudDome() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTint: { value: new THREE.Color(dusk.cloudColor) },
      uCoverage: { value: dusk.cloudCoverage },
      uDensity: { value: dusk.cloudDensity },
      uCeiling: { value: Math.sin(THREE.MathUtils.degToRad(dusk.cloudCeilingDegrees)) },
      uHazeColor: { value: new THREE.Color(dusk.fogColor) },
      // The daylight gate (fix round 283 item 1): the warm core light is a
      // day term; at night the bodies stay the moonlit grey-blue tint.
      uDaylight: { value: 1 },
      uTime: { value: 0 },
      // The seeded body table rides as uniform arrays (GLSL ES 1.00 has no
      // array constructors): az0, altitude share, angular radius, amplitude.
      kBodies: { value: CLOUD_BODIES.map((b) => new THREE.Vector4(b.az0, b.altT, b.size, b.amp)) },
      kHash: { value: CLOUD_BODIES.map((b) => b.hash) },
    },
    vertexShader: `varying vec3 vPos;
      void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTint;
      uniform float uCoverage;
      uniform float uDensity;
      uniform float uCeiling;
      uniform vec3 uHazeColor;
      uniform float uDaylight;
      uniform float uTime;
      varying vec3 vPos;

      // The seeded body table, baked from the same named construction the
      // JS twin (clouds.js CLOUD_BODIES) reads: az0, altitude share,
      // angular radius, amplitude.
      uniform vec4 kBodies[${CLOUD_FIELD.bodies}];
      uniform float kHash[${CLOUD_FIELD.bodies}];

      const float TAU = 6.283185307179586;
      float sstep(float e0, float e1, float x) {
        float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
        return t * t * (3.0 - 2.0 * t);
      }

      void main() {
        vec3 dir = normalize(vPos);
        float az = atan(dir.x, dir.z);
        float alt = dir.y;
        float thr = uCoverage * 1.8;
        float acc = 0.0;
        vec3 colAcc = vec3(0.0);
        for (int i = 0; i < ${CLOUD_FIELD.bodies}; i++) {
          vec4 b = kBodies[i];
          float vis = 1.0 - sstep(thr - 0.15, thr + 0.15, kHash[i]);
          if (vis <= 0.0) continue;
          float span = max(0.05, uCeiling * 0.75 - ${CLOUD_ROW_FLOOR.toFixed(2)});
          float altc = ${CLOUD_ROW_FLOOR.toFixed(2)} + b.y * span;
          float azc = b.x + uTime * ${CLOUD_FIELD.driftPerSecond.toFixed(6)};
          float da = az - azc;
          da = mod(da + 3.141592653589793, TAU) - 3.141592653589793;
          vec2 d = vec2(da / (b.z * 1.9), (alt - altc) / (b.z * 0.8));
          float r = length(d);
          float fall = 1.0 - sstep(${CLOUD_FIELD.softInner.toFixed(2)}, ${CLOUD_FIELD.softOuter.toFixed(2)}, r);
          if (fall <= 0.0) continue;
          float melt = 1.0 - sstep(0.0, ${CLOUD_MELT_TOP.toFixed(2)}, altc);
          float core = 1.0 - sstep(0.0, 0.55, r);
          float a = vis * b.w * fall * uDensity * ${DENSITY_GAIN.toFixed(2)} * (1.0 - melt * 0.6);
          vec3 coreLight = mix(uTint, vec3(1.0, 0.94, 0.88), core * 0.45 * uDaylight);
          vec3 lit = mix(coreLight * (0.75 + 0.45 * core), uHazeColor,
            melt * ${CLOUD_MELT_MIX.toFixed(2)});
          colAcc += lit * a;
          acc += a;
        }
        gl_FragColor = vec4(colAcc / max(acc, 0.0001), clamp(acc, 0.0, 1.0));
      }`,
    blending: THREE.NormalBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
  });
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(CLOUD_RADIUS_M, 64, 32),
    material,
  );
  mesh.renderOrder = 1; // over the horizon glow shell and the teal veil, under the sun
  return mesh;
}

// --- the dawn mist band (fix round 283, cluster 3, look 2) --------------------
// A low shell over the water: the thin mist the target's dawn lays on the
// glass-flat lake. The shell stands at the lake's far radius, so its far
// wall crosses the water and the hill bases in front of them (depth test
// keeps the near bank and the terrain honest) while the near wall stays
// behind the camera. The strength token is per palette: the dawn carries
// the band, the other stops stay nearly clear.
export const MIST_BAND = Object.freeze({
  radiusM: 60, // over the water itself, in front of the mid hills
  heightM: 12, // root under the line, top ~+6 m: the band climbs the hill bases
  baseM: -4, // metres below the shell centre: the band root sits under the water line
});
export function createMistBand() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMist: { value: dusk.mistStrength },
      uMistColor: { value: new THREE.Color(dusk.fogColor) },
    },
    vertexShader: `varying vec3 vPos;
      void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uMist;
      uniform vec3 uMistColor;
      varying vec3 vPos;
      void main() {
        // The band peaks at the water line and fades up and down: a low
        // mist, not a wall. The slow azimuth sine breaks the ring into
        // drifts so the band never reads as one perfect collar.
        float v = clamp(abs(vPos.y) / ${(MIST_BAND.heightM / 2).toFixed(1)}, 0.0, 1.0);
        float vert = 1.0 - smoothstep(0.2, 1.0, v);
        float az = atan(vPos.x, vPos.z);
        float drift = 0.8 + 0.2 * sin(az * 3.0 + 1.7);
        gl_FragColor = vec4(uMistColor, uMist * vert * drift);
      }`,
    blending: THREE.NormalBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
  });
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(MIST_BAND.radiusM, MIST_BAND.radiusM, MIST_BAND.heightM, 64, 1, true),
    material,
  );
  mesh.position.y = tokens.waterLevel + MIST_BAND.baseM + MIST_BAND.heightM / 2;
  // Over the water: the lake's alpha-1 body sorts nearer than the shell's
  // centre and would paint over the band, so the band rides above every
  // transparent layer except the sun glow (renderOrder beats depth sort).
  mesh.renderOrder = 2;
  return mesh;
}