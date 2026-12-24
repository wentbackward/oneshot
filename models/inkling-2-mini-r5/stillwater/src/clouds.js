// stillwater/src/clouds.js — the sparse cloud layer near the horizon.
//
// Provenance (docs/DECISIONS.md): cloudCoverage and cloudDensity have lived
// in times.dusk since ticket 280 round 5, but no cloud layer ever read in
// the frame. The vendored Sky's cloud branch projects the whole sky onto a
// fraction of one noise cell (cloudScale 0.0002 over direction.xz /
// direction.y), so its field is nearly constant and never carves bodies; and
// the horizon glow shell composites over the band where any cloud sits. This
// dome is the renderer that honours the same two tokens: sparse soft bodies
// from a gradient-noise fbm, tinted rose-gold, hugging the horizon and gone
// by the ceiling token. It drifts on the scene clock, so reduced motion
// freezes it like the ripples.
//
// Look review 281 round 2 finding e measured the first dome as two faint
// streaks: its plane projection (dir.xz / dir.y) diverges toward the
// horizon, so the whole visible sky folded into a fraction of one noise
// cell and the few bodies that formed stretched into smears. The projection
// is now angular (azimuth x elevation), one body per cell at every altitude,
// and each body carries a lit core so the layer reads as soft dusk-lit
// shapes with volume instead of flat stains.
//
// Ticket ticket 284 (banked debt 2, the azimuth wrap seam): the angular projection
// fed the azimuth to the noise LINEARLY (atan(dir.x, dir.z) * scale), and
// atan jumps a full turn at +-pi — a seam slicing the cloud layer that no
// pinned camera could see and every pointer-lock turn would. The azimuth now
// walks a CIRCLE in noise space: the noise is three-dimensional and its
// horizontal coordinates are (cos az, sin az) * ring, so the field is
// periodic in azimuth and the wrap cannot show. The ring radius keeps the
// old body density (the circumference carries the span the linear azimuth
// used), the elevation keeps its own scale, and the drift keeps its pair of
// rates: an angular rate along the ring and a rise rate up the elevation.
//
// The dome sits between the glow shell (9400 m) and the sky shell (10000
// m), BackSide, no depth write: the terrain occludes it through the depth
// test, and the sun core paints over it by renderOrder. The look values read
// the tokens; the construction tolerances (field scale, drift rate, octave
// count, density gain) are named here once, like SHORE_BAND in lake.js.

import * as THREE from "three";
import { tokens } from "./design/tokens.js";

const dusk = tokens.times.dusk;

const CLOUD_RADIUS_M = 9600; // between the glow shell and the sky shell
// Angular field scales: the ring radius carries the azimuth (the circle's
// circumference spans what the old linear azimuth spanned, so the body
// density round the horizon is unchanged) and the elevation scale carries
// the altitude band. Exported as CLOUD_FIELD, with cloudRingPoint below
// carrying the same mapping for tests/clouds.test.mjs: the suite pins the
// projection's periodicity and wrap continuity through the public function,
// never through the shader's source text.
export const CLOUD_FIELD = Object.freeze({
  ring: 1.8,
  elScale: 3.5,
  elvOffset: -0.15,
  driftPerSecond: 0.004, // uv units per second of scene time
  octaves: 4,
});
// The angular drift rate: the linear drift rate over the ring radius, so a
// body slides along the ring at the old sideways speed.
const CLOUD_RING_DRIFT_RATE = CLOUD_FIELD.driftPerSecond / CLOUD_FIELD.ring;
// The rise rate: the elevation-scaled units per second, the old uv.y drift.
const CLOUD_RISE_PER_SECOND = CLOUD_FIELD.driftPerSecond;
// The ring projection as a public function: the JS twin of the shader's
// mapping, built from the same named constants above. The tests check the
// projection through this interface — periodic across the +-pi wrap and
// continuous through it — so a reformat cannot break the pin and a semantic
// tear cannot hide behind it.
export function cloudRingPoint(azimuthRad, altitude, timeSec) {
  const drifted = azimuthRad + timeSec * CLOUD_RING_DRIFT_RATE;
  return [
    Math.cos(drifted) * CLOUD_FIELD.ring,
    altitude * CLOUD_FIELD.elScale + CLOUD_FIELD.elvOffset + timeSec * CLOUD_RISE_PER_SECOND,
    Math.sin(drifted) * CLOUD_FIELD.ring,
  ];
}
// Coverage is an AREA fraction, not a threshold: the fbm field carries a
// standard deviation near 0.11, so a raw 1 - coverage threshold would sit
// past three sigma and carve no bodies at all. This multiplier maps the
// token onto a threshold that reads sparse at 0.16 and overcast near 1.
// Look review 281 round 2 finding e: at 2.8 the visible azimuth held one
// body cluster; 3.6 lowers the threshold until the row carries several
// soft bodies across the frame (mask debug, passes 6-7).
const COVERAGE_TO_THRESHOLD = 3.6;
// The density token sets how solid the bodies read; this named gain carries
// it onto the alpha (fix-round nit: the gain was an anonymous literal).
const DENSITY_GAIN = 3.4;
// How far the body core walks from the rose-gold tint toward the pale
// warm light a dusk cloud carries on its dense side (finding e).
const CLOUD_CORE_MIX = 0.7;
const CLOUD_OCTAVES = CLOUD_FIELD.octaves;

export function createCloudDome() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTint: { value: new THREE.Color(dusk.cloudColor) },
      uCoverage: { value: dusk.cloudCoverage },
      uDensity: { value: dusk.cloudDensity },
      uCeiling: { value: Math.sin(THREE.MathUtils.degToRad(dusk.cloudCeilingDegrees)) },
      uTime: { value: 0 },
    },
    vertexShader: `varying vec3 vPos;
      void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTint;
      uniform float uCoverage;
      uniform float uDensity;
      uniform float uCeiling;
      uniform float uTime;
      varying vec3 vPos;

      // Gradient noise on a lattice, then fbm: the same family as the
      // vendored sky's clouds, at a field scale that carves bodies. The
      // lattice is three-dimensional: the ring projection below feeds it
      // (cos az, elevation, sin az), so the azimuth wraps seamlessly.
      vec3 gradient3(vec3 i) {
        vec3 p = fract(i.xyx * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.zyx + 33.33);
        return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0;
      }
      float noise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        return mix(
          mix(
            mix(dot(gradient3(i), f),
                dot(gradient3(i + vec3(1.0, 0.0, 0.0)), f - vec3(1.0, 0.0, 0.0)), u.x),
            mix(dot(gradient3(i + vec3(0.0, 1.0, 0.0)), f - vec3(0.0, 1.0, 0.0)),
                dot(gradient3(i + vec3(1.0, 1.0, 0.0)), f - vec3(1.0, 1.0, 0.0)), u.x),
            u.y),
          mix(
            mix(dot(gradient3(i + vec3(0.0, 0.0, 1.0)), f - vec3(0.0, 0.0, 1.0)),
                dot(gradient3(i + vec3(1.0, 0.0, 1.0)), f - vec3(1.0, 0.0, 1.0)), u.x),
            mix(dot(gradient3(i + vec3(0.0, 1.0, 1.0)), f - vec3(0.0, 1.0, 1.0)),
                dot(gradient3(i + vec3(1.0, 1.0, 1.0)), f - vec3(1.0, 1.0, 1.0)), u.x),
            u.y),
          u.z) * 1.6;
      }
      float fbm3(vec3 p) {
        float result = 0.0;
        float amplitude = 1.0;
        float norm = 0.0;
        for (int i = 0; i < ${CLOUD_OCTAVES}; i++) {
          result += amplitude * noise3(p);
          norm += amplitude;
          amplitude *= 0.5;
          p = p * 2.03 + 17.1;
        }
        return result / norm;
      }

      void main() {
        vec3 dir = normalize(vPos);
        float alt = dir.y;
        // Ring projection: the azimuth walks a circle in noise space, so the
        // field is periodic across the +-pi wrap (the old linear azimuth tore
        // a seam there); the elevation rides the circle's own y axis, so a
        // body keeps its shape from the ridge line to the ceiling. The drift
        // rotates the sample along the ring and lifts it up the elevation.
        float az = atan(dir.x, dir.z) + uTime * ${CLOUD_RING_DRIFT_RATE.toFixed(6)};
        vec3 p = vec3(
          cos(az) * ${CLOUD_FIELD.ring.toFixed(2)},
          alt * ${CLOUD_FIELD.elScale.toFixed(2)} + ${CLOUD_FIELD.elvOffset.toFixed(2)}
            + uTime * ${CLOUD_RISE_PER_SECOND.toFixed(4)},
          sin(az) * ${CLOUD_FIELD.ring.toFixed(2)});
        float field = clamp(fbm3(p) * 0.5 + 0.5, 0.0, 1.0);
        // Coverage carves the sparseness: only the tail of the field rises
        // above the threshold; density sets how solid the bodies read.
        float threshold = 1.0 - uCoverage * ${COVERAGE_TO_THRESHOLD.toFixed(2)};
        float mask = smoothstep(threshold, threshold + 0.25, field);
        // Dusk-lit bodies: the dense core carries a paler, warmer light than
        // the rose-gold rim (look review 281 round 2 finding e: rose on the
        // gold band read as a faint streak), so each body reads as a soft
        // dusk-lit shape with volume and an edge the eye can follow.
        float core = smoothstep(threshold + 0.10, threshold + 0.40, field);
        vec3 coreLight = mix(uTint, vec3(1.0, 0.94, 0.88), core * ${CLOUD_CORE_MIX.toFixed(2)});
        // Near the horizon only: rise clear of the ridge line, fade by the
        // ceiling token so the upper sky stays bare as the target's.
        float window = smoothstep(0.0, 0.03, alt)
          * (1.0 - smoothstep(uCeiling * 0.8, uCeiling, alt));
        float alpha = mask * window * uDensity * ${DENSITY_GAIN.toFixed(2)};
        vec3 lit = coreLight * (0.75 + 0.45 * core);
        gl_FragColor = vec4(lit, clamp(alpha, 0.0, 1.0));
      }`,
    blending: THREE.NormalBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
  });
  const height = 2 * CLOUD_RADIUS_M; // rim at +-45 degrees of altitude
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(CLOUD_RADIUS_M, CLOUD_RADIUS_M, height, 64, 1, true),
    material,
  );
  mesh.renderOrder = 1; // over the horizon glow shell and the teal veil, under the sun
  return mesh;
}