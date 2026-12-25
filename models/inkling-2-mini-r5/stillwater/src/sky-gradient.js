// stillwater/src/sky-gradient.js — the one sky gradient curve (ticket 283,
// fix round banked debts (a) and (d)).
//
// The old sky stacked three translucent layers (the physical Preetham sky,
// the horizon glow shell with its plateau, the zenith teal veil). Stacked
// alpha ramps step: the gold plateau met a hard teal line, the frame banded
// into an orange slab, and wherever the hill silhouette dipped a pale sliver
// of the stack read as a hole in the backdrop. This module owns the single
// replacement: ONE opaque dome painting one three-stop vertical gradient —
// horizon colour to mid colour to zenith colour — with a smoothstep chain
// (zero slope at every ramp end, so the tones melt), a warm horizon haze and
// a screen-space dither against 8-bit contouring.
//
// Pure on purpose: no three, no DOM. The scene builds the dome material from
// skyGradientFragmentGlsl(); the hermetic tests sample threeStopBlend /
// skyGradientColor from this same module, so the curve is written once and
// read in two places (the clouds.js cloudRingPoint pattern).

// The screen-space hash the shells and the output dither share (kept here so
// the dome and the vignette pass hash identically).
export const GLSL_HASH = `float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }`;

// The warm horizon haze: a lift of the horizon colour, peaking at the horizon
// line (alt 0) and decaying both ways, so the band's tones melt upward into
// the mid stop and downward into whatever the silhouette dips expose.
export const HAZE_GAIN = 0.34;
export const HAZE_FALLOFF = 5;

// The sun-side warmth: the sky beside the sun's azimuth carries the sun's own
// tint, strongest at the horizon band (the ridge mist) and fading with
// altitude. This is the warm halo the references spill onto the nearby ridge;
// it ties the disc into the sky instead of leaving a dull lamp on a slab.
export const SUN_SIDE_GAIN = 0.22;
export const SUN_SIDE_FALLOFF = 4;

// The dome contract (pinned by tests/sky-gradient.test.mjs): opaque with
// depth write. An opaque backdrop is what retires the stacked-shell seam
// class for good — nothing translucent sits between the terrain and the
// clouds any more, so no shell rim, seam or plateau edge can draw a line
// across the sky or a pale notch at the frame edges.
export const SKY_DOME = Object.freeze({ transparent: false, depthWrite: true, side: "back" });

// One 8-bit step of screen-space dither on the dome, like the output pass:
// the gradient is smooth in math, but 8-bit output stripes it without this.
export const DOME_DITHER = 0.016;

const smooth01 = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

// The three-stop blend, in sin-altitude: horizon -> mid across [0, h1],
// mid -> zenith across [z0, z1] with z0 below h1 so the ranges OVERLAP and
// the two ramps melt instead of stepping. The weights (1-k1, k1(1-k2), k2)
// sum to one, so the mix cannot overshoot or dip between the stops.
export function threeStopBlend(altSin, p, out) {
  const k1 = smooth01(0, p.h1, altSin);
  const k2 = smooth01(p.z0, p.z1, altSin);
  const wH = 1 - k1;
  const wM = k1 * (1 - k2);
  const wZ = k2;
  for (let i = 0; i < 3; i++) out[i] = p.horizon[i] * wH + p.mid[i] * wM + p.zenith[i] * wZ;
  return out;
}

// The full curve the dome paints (without the dither): the blend plus the
// warm horizon haze. The sun-side term lives in the shader, where the sun
// azimuth is available; it is altitude-shaped like the haze and pinned
// separately by the look captures.
export function skyGradientColor(altSin, p, out) {
  threeStopBlend(altSin, p, out);
  const haze = HAZE_GAIN * Math.exp(-Math.abs(altSin) * HAZE_FALLOFF);
  for (let i = 0; i < 3; i++) out[i] += p.horizon[i] * haze;
  return out;
}

// The fragment source the dome material is built from. Uniform names match
// the scene's writes; every uniform used is declared here (the terrain-rim
// lesson: an undeclared uniform fails the program and three skips the mesh
// in silence). Alpha stays 1.0: the dome is the backdrop, never a veil.
export function skyGradientFragmentGlsl() {
  return `uniform vec3 uHorizon;
uniform vec3 uMid;
uniform vec3 uZenith;
uniform float uH1;
uniform float uZ0;
uniform float uZ1;
uniform vec3 uSunDir;
uniform vec3 uSunTint;
uniform float uSunSideGain;
varying vec3 vPos;
${GLSL_HASH}
void main(){
  vec3 dir = normalize(vPos);
  float alt = dir.y;
  float k1 = smoothstep(0.0, uH1, alt);
  float k2 = smoothstep(uZ0, uZ1, alt);
  vec3 col = uHorizon * (1.0 - k1) + uMid * (k1 * (1.0 - k2)) + uZenith * k2;
  float haze = ${HAZE_GAIN.toFixed(2)} * exp(-abs(alt) * ${HAZE_FALLOFF.toFixed(1)});
  col += uHorizon * haze;
  vec3 sunXZ = normalize(vec3(uSunDir.x, 0.0, uSunDir.z));
  vec3 dirXZ = normalize(vec3(dir.x, 0.0, dir.z));
  float side = max(dot(dirXZ, sunXZ), 0.0);
  col += uSunTint * (${SUN_SIDE_GAIN.toFixed(2)} * side * side
    * exp(-abs(alt) * ${SUN_SIDE_FALLOFF.toFixed(1)}));
  col += (hash12(gl_FragCoord.xy) - 0.5) * ${DOME_DITHER.toFixed(3)};
  gl_FragColor = vec4(col, 1.0);
}`;
}