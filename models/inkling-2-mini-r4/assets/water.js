// Stillwater lake — a reflection pass at the token water level.
//
// The plane sits at the token waterLevel and reflects the sky and the
// hills through a THREE.Reflector pass (three.js's reflection helper),
// re-tinted with a soft ripple shimmer and a Fresnel mixing term on the
// custom shader below. The ripple amplitude is the token waveSize and
// the ripple phase lives in a module-level accumulator that the motion
// system advances by the token windSpeed each tick, never re-derived
// from wall time. The Fresnel term is the same Schlick-style term as
// the JS fresnel() below, evaluated once per frame by the scene.

import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { tokens } from "./tokens.js";

// The ripple amplitude in metres — the token waveSize.
export function rippleAmplitude() {
  return tokens.waveSize;
}

// The ripple phase is a module-level accumulator: the motion system
// advances it by the token windSpeed (windSpeed * dtMs/1000) per
// tick, and the scene reads the current value — never re-derived
// from wall time. It is consumed from the caller, never read itself.
let ripplePhase = 0;

export function getRipplePhase() {
  return ripplePhase;
}

export function advanceRipple(dtMs, reducedMotion) {
  if (reducedMotion === true) return ripplePhase;
  ripplePhase += tokens.windSpeed * (dtMs / 1000);
  return ripplePhase;
}

// The Fresnel term grows toward grazing angles. cosAngle is the cosine
// between the surface normal and the view direction: 1 at a steep
// (downward) look, near 0 at a grazing look. F = (1 - cos)^5 is large
// at grazing angles and small at steep angles.
export function fresnel(cosAngle) {
  return Math.pow(1 - cosAngle, 5);
}

// The local frequency of the ripple — 2*pi over the token wave
// wavelength, in radians per metre.
function rippleFrequency() {
  return (2 * Math.PI) / tokens.rippleWavelength;
}

// A soft moving ripple shimmer on the reflection, followed by the
// Fresnel mix: the lake shows its palette colour at steep angles and
// the reflection more and more toward grazing angles. The ripple is a
// gentle brightness oscillation — never a UV wobble, so the surface
// stays a mirror and the ripple reads as soft light on the water.
const RIPPLE_SHADER = {
  name: "StillwaterReflectorShader",
  uniforms: {
    "color": { value: null },
    "tDiffuse": { value: null },
    "textureMatrix": { value: null },
    "uRipplePhase": { value: 0 },
    "uRippleAmplitude": { value: 0 },
    "uRippleFrequency": { value: 0 },
    "uFresnel": { value: 0 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorldPosition;

    #include <common>
    #include <logdepthbuf_pars_vertex>

    void main() {
      vUv = textureMatrix * vec4( position, 1.0 );
      vWorldPosition = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uRipplePhase;
    uniform float uRippleAmplitude;
    uniform float uRippleFrequency;
    uniform float uFresnel;
    varying vec4 vUv;
    varying vec3 vWorldPosition;

    #include <logdepthbuf_pars_fragment>

    float blendOverlay( float base, float blend ) {
      return( base < 0.5 ? ( 2.0 * base * blend ) : ( 1.0 - 2.0 * ( 1.0 - base ) * ( 1.0 - blend ) ) );
    }

    vec3 blendOverlay( vec3 base, vec3 blend ) {
      return vec3( blendOverlay( base.r, blend.r ), blendOverlay( base.g, blend.g ), blendOverlay( base.b, blend.b ) );
    }

    void main() {
      #include <logdepthbuf_fragment>
      vec4 base = texture2DProj( tDiffuse, vUv );
      float ripple = sin( vWorldPosition.x * uRippleFrequency + uRipplePhase )
                   * cos( vWorldPosition.z * uRippleFrequency + uRipplePhase );
      vec3 shimmer = base.rgb * ( 1.0 + uRippleAmplitude * ripple );
      vec3 reflection = blendOverlay( shimmer, color );
      gl_FragColor = vec4( mix( color, reflection, uFresnel ), 1.0 );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
};

// The lake plane at the token water level, using a reflection pass.
// The reflector is tinted with the palette's water colour and carries
// the ripple and Fresnel uniforms; the scene retints it and re-drives
// the ripple phase and Fresnel on every frame and time-of-day change.
export function createLake(palette, options = {}) {
  // The reflection texture is square at the render-quality level's
  // size (the default 512) — the low setting lowers it.
  const size = typeof options.textureSize === "number" && options.textureSize > 0
    ? options.textureSize
    : 512;
  const lake = new Reflector(new THREE.PlaneGeometry(tokens.worldSize, tokens.worldSize), {
    textureWidth: size,
    textureHeight: size,
    clipBias: 0.0025,
    color: new THREE.Color(palette.water),
    shader: RIPPLE_SHADER,
  });
  lake.rotateX(-Math.PI / 2);
  lake.position.y = tokens.waterLevel;
  lake.name = "lake";
  lake.material.uniforms.uRippleAmplitude.value = rippleAmplitude();
  lake.material.uniforms.uRippleFrequency.value = rippleFrequency();
  return lake;
}
