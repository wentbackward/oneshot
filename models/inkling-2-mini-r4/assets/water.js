// Stillwater lake — a reflection pass at the token water level.
//
// The plane sits at the token waterLevel and reflects the sky and the
// hills through a THREE.Reflector pass (three.js's reflection helper).
// The Fresnel term is a pure Schlick-style term that grows toward
// grazing angles. The ripple amplitude is the token waveSize and the
// ripple phase animates from the time, at the token wind speed.

import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { tokens } from "./tokens.js";

// The ripple amplitude in metres — the token waveSize. The phase is
// driven by the time at the token wind speed.
export function rippleAmplitude() {
  return tokens.waveSize;
}

export function ripplePhase(timeSec) {
  return timeSec * tokens.windSpeed;
}

// The Fresnel term grows toward grazing angles. cosAngle is the cosine
// between the surface normal and the view direction: 1 at a steep
// (downward) look, near 0 at a grazing look. F = (1 - cos)^5 is large
// at grazing angles and small at steep angles.
export function fresnel(cosAngle) {
  return Math.pow(1 - cosAngle, 5);
}

// The lake plane at the token water level, using a reflection pass.
// The reflector is tinted with the palette water colour; the scene
// retints it on every time-of-day change.
export function createLake() {
  const lake = new Reflector(new THREE.PlaneGeometry(tokens.worldSize, tokens.worldSize), {
    textureWidth: 512,
    textureHeight: 512,
    clipBias: 0.0025,
    color: new THREE.Color(tokens.palettes[2].water),
  });
  lake.rotateX(-Math.PI / 2);
  lake.position.y = tokens.waterLevel;
  lake.name = "lake";
  return lake;
}
