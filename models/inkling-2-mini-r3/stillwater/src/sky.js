// Stillwater — sky: the dome and its colours.
//
// A big BackSide sphere with a per-vertex gradient: the skyTop colour at
// the zenith blending to the skyHorizon colour at and below the horizon
// line. The scene owns the dome; the time changes re-dress it in place.
// Colours come from the token file — nothing here carries a literal.
import * as THREE from "../vendor/three.module.js";

const RADIUS = 850; // metres — well outside the world, inside nothing that fogs
const SEGMENTS_X = 48;
const SEGMENTS_Y = 32;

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

// Re-paint the dome for a given sky. The gradient is a plain clamp of the
// vertex height across the sphere: zenith vertices are skyTop, everything
// at/below the horizon line is skyHorizon, with a linear blend between.
export function applySky(dome, skyTop, skyHorizon) {
  const position = dome.geometry.attributes.position;
  const colours = dome.geometry.attributes.color;
  const top = new THREE.Color(skyTop);
  const horizon = new THREE.Color(skyHorizon);
  for (let i = 0; i < position.count; i += 1) {
    const shade = Math.max(0, Math.min(1, position.getY(i) / RADIUS));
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
