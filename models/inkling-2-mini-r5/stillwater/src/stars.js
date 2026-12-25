// stillwater/src/stars.js — the night sky's points (ticket 283).
//
// SKILL.md §10 recipe, made deterministic: the same seeded stream plants
// the same 4000 stars on every load (the meadow's seeded-rng precedent), so
// captures and the night proof agree. The points sit at 900 m on the upper
// dome, fog: false so the haze never eats them, centred on the camera each
// frame by the scene loop. The opacity is NOT set here: the scene reads the
// sampled starOpacity from time.js and writes it every frame the time
// changes. The count, size, colour, spread and seed are tokens
// (tokens.stars).
//
// Fix round 283 (look 5): one PointsMaterial carries ONE size for the whole
// field, so the stars read as drilled holes uniform in size and brightness.
// The field is now a ShaderMaterial with two per-star attributes: a point
// size and a magnitude, both driven by one seeded draw per star — the bright
// stars are the big ones — and the squared draw biases the field dim (many
// faint, few bright, as target-night shows). The fragment draws a soft
// round sprite, so a point reads as a star and not as a square.

import * as THREE from "three";
import { tokens } from "./design/tokens.js";

// mulberry32: the suite's generator promoted to the product (grass.js uses
// the same stream); a determinism knob, not a tunable look value.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STAR_RADIUS_M = 900; // inside every sky shell, outside the valley

export function createStars() {
  const rand = mulberry32(tokens.stars.seed);
  const count = tokens.stars.count;
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const magnitudes = new Float32Array(count);
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    // The skill's dome: polar angle from acos(u * 0.95), so the stars cover
    // the horizon-to-zenith band the pinned frame can see.
    v.setFromSphericalCoords(
      STAR_RADIUS_M,
      Math.acos(rand() * 0.95),
      rand() * Math.PI * 2,
    );
    positions[i * 3] = v.x;
    positions[i * 3 + 1] = v.y;
    positions[i * 3 + 2] = v.z;
    // One draw drives both attributes: magnitude squares it (dim-biased —
    // many faint, few bright) and the size swings about the token base with
    // the same draw (the bright stars are the big ones).
    const u = rand();
    magnitudes[i] = tokens.stars.magnitudeFloor + tokens.stars.magnitudeSpan * u * u;
    sizes[i] = tokens.stars.size * (1 + tokens.stars.sizeSpread * (u - 0.5));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute("aMagnitude", new THREE.BufferAttribute(magnitudes, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(tokens.stars.color) },
      uOpacity: { value: 0 }, // the scene writes the sampled star ramp
    },
    vertexShader: `attribute float aSize;
      attribute float aMagnitude;
      varying float vMagnitude;
      void main() {
        vMagnitude = aMagnitude;
        gl_PointSize = aSize;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `uniform vec3 uColor;
      uniform float uOpacity;
      varying float vMagnitude;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float disc = 1.0 - smoothstep(0.35, 1.0, d);
        gl_FragColor = vec4(uColor * vMagnitude, disc * uOpacity);
      }`,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const points = new THREE.Points(geo, mat);
  points.visible = false; // the first apply turns it on with the star ramp
  return points;
}