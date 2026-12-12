// Stillwater — fog: distance fog, the one thing the eye can't dodge.
//
// The scene owns a single fog instance; the time changes re-dress it in
// place (colour, near/far from the token file) so the far hills blend
// into the sky at every time of day. Fog colours and distances come from
// the token file — nothing is written here.
import * as THREE from "../vendor/three.module.js";

export function createFog(colour, near, far) {
  return new THREE.Fog(new THREE.Color(colour), near, far);
}

export function applyFog(fog, colour, near, far) {
  fog.color.set(colour);
  fog.near = near;
  fog.far = far;
  return fog;
}
