// Stillwater — sky: the dome and its colours.
//
// A big BackSide sphere with a per-vertex gradient: the skyTop colour at
// the zenith blending to the skyHorizon colour at and below the horizon
// line. The scene owns the dome; the time changes re-dress it in place.
// Colours come from the token file — nothing here carries a literal.
import * as THREE from "../vendor/three.module.js";
import { tokens } from "./tokens.js";

// The dome radius and segment counts live in the token file (tokens.sky).
const RADIUS = tokens.sky.radius; // metres — well outside the world
const SEGMENTS_X = tokens.sky.segmentsX;
const SEGMENTS_Y = tokens.sky.segmentsY;
// How much of the dome radius the skyTop band reaches — the gradient
// bottom (horizon colour) to the top (zenith skyTop) is compressed into
// this fraction of the dome. The cap sits just above the frame's top edge
// (tokens.sky.zenithScale 0.28 — the saturation line at ~238 m, the
// frame top at ~229 m (center) to ~186 m (corners) at the established
// framing), so the frame's top band reads the pinned deep-violet skyTop
// and no cap edge or polygonal seam can appear in view
// (see tokens.sky.zenithScale).
const ZENITH_SCALE = tokens.sky.zenithScale;

export function buildSkyDome() {
  const geometry = new THREE.SphereGeometry(RADIUS, SEGMENTS_X, SEGMENTS_Y);
  const position = geometry.attributes.position;
  const colours = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  geometry.setAttribute("color", colours);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    fog: false,
  });
  const dome = new THREE.Mesh(geometry, material);
  dome.name = "skyDome";
  return dome;
}

// Re-paint the dome for a given sky. The gradient is a smooth eased band
// of the vertex height across the sphere — vertices near the zenith carry
// skyTop, everything at/below the horizon line carries skyHorizon, with a
// smoothstep blend between. The band caps just above the frame's top edge
// and the cap is eased toward zero slope, so the gradient is single-band
// and no polygonal seam can be seen in the frame.
export function applySky(dome, skyTop, skyHorizon) {
  const position = dome.geometry.attributes.position;
  const colours = dome.geometry.attributes.color;
  const top = new THREE.Color(skyTop);
  const horizon = new THREE.Color(skyHorizon);
  for (let i = 0; i < position.count; i += 1) {
    const s = Math.max(0, Math.min(1, position.getY(i) / (RADIUS * ZENITH_SCALE)));
    const shade = s * s * (3 - 2 * s); // smoothstep — one eased band, no hard cap edge
    colours.setXYZ(
      i,
      horizon.r + (top.r - horizon.r) * shade,
      horizon.g + (top.g - horizon.g) * shade,
      horizon.b + (top.b - horizon.b) * shade
    );
  }
  colours.needsUpdate = true;
  return dome;
}
