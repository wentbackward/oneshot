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
// The dome sits between the glow shell (9400 m) and the sky shell (10000
// m), BackSide, no depth write: the terrain occludes it through the depth
// test, and the sun core paints over it by renderOrder. The look values read
// the tokens; the construction tolerances (field scale, drift rate, octave
// count, density gain) are named here once, like SHORE_BAND in lake.js.

import * as THREE from "three";
import { tokens } from "./design/tokens.js";

const dusk = tokens.times.dusk;

const CLOUD_RADIUS_M = 9600; // between the glow shell and the sky shell
// Angular field scales: the visible sky ring spans ~1.5 rad of azimuth and
// ~0.4 of elevation; these put a few soft bodies across the frame (the
// round-1 plane scale could not: it diverged at the horizon).
const CLOUD_AZ_SCALE = 1.8;
const CLOUD_EL_SCALE = 3.5;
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
// Elevation offset: a small walk of the fbm's occupied cell row. The mask
// debug (pass 3) pinned the strong bodies at ~13-20 degrees; the ceiling
// token moved with the offset so the row stays inside the window, above the
// gold band the clouds cannot contrast against (look review round 2, e).
const CLOUD_ELV_OFFSET = -0.15;
// How far the body core walks from the rose-gold tint toward the pale
// warm light a dusk cloud carries on its dense side (finding e).
const CLOUD_CORE_MIX = 0.7;
const CLOUD_DRIFT_PER_SECOND = 0.004; // uv units per second of scene time
const CLOUD_OCTAVES = 4;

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
      // vendored sky's clouds, at a field scale that carves bodies.
      vec2 gradient(vec2 i) {
        vec3 p = fract(i.xyx * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yzx + 33.33);
        return fract((p.xx + p.yz) * p.zy) * 2.0 - 1.0;
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        float a = dot(gradient(i), f);
        float b = dot(gradient(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
        float c = dot(gradient(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
        float d = dot(gradient(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 1.6;
      }
      float fbm(vec2 p) {
        float result = 0.0;
        float amplitude = 1.0;
        float norm = 0.0;
        for (int i = 0; i < ${CLOUD_OCTAVES}; i++) {
          result += amplitude * noise(p);
          norm += amplitude;
          amplitude *= 0.5;
          p = p * 2.03 + 17.1;
        }
        return result / norm;
      }

      void main() {
        vec3 dir = normalize(vPos);
        float alt = dir.y;
        // Angular projection: azimuth wraps the dome once around, elevation
        // carries the altitude band; neither diverges at the horizon, so the
        // bodies keep their shape from the ridge line to the ceiling.
        vec2 uv = vec2(atan(dir.x, dir.z) * ${CLOUD_AZ_SCALE.toFixed(2)},
          alt * ${CLOUD_EL_SCALE.toFixed(2)} + ${CLOUD_ELV_OFFSET.toFixed(2)});
        uv += uTime * ${CLOUD_DRIFT_PER_SECOND.toFixed(4)};
        float field = clamp(fbm(uv) * 0.5 + 0.5, 0.0, 1.0);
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