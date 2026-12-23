// stillwater/src/detail.js — the terrain detail-map data (ticket 280).
//
// A pure ES module: no three.js, no DOM. scene.js wraps these byte arrays
// in DataTextures; the tests check the bytes directly. The spec below is
// the one place the detail maps are tuned (SKILL.md §6-7): look review
// round 5 closed the pendulum. Round 1's fine speckle smeared into streaks,
// round 2's calm wide tiles blurred the near ground, round 4's grain read as
// uniform salt-and-pepper, and its strong normal relief smeared horizontally
// at the grazing dusk sun. The architectural fix: the maps carry a whisper
// (faint albedo, faint relief); the visible ground variation lives in the
// broad position-based colour bands of colour.js. The grey map normalises
// its noise, so the window is the real modulation whatever the noise
// distribution is.

export const DETAIL_SPEC = Object.freeze({
  size: 256,
  // Round 8 (design review, both frames): a regular dot-lattice grain covered
  // the near ground and read as halftone dither. The tile grows to 10 m with
  // 16 cells (0.625 m base cells). Round 12 adds a third octave: the 0.31 m
  // grain reads at arm's length where the round-8 two-octave tile read smooth,
  // and every octave still mips into a smooth haze beyond the fade.
  period: 16,
  octaves: 3, // round 12: a third octave puts 0.31 m grain at arm's length inside the same 10 m tile; it mips to haze beyond the fade
  seed: 2,
  // Round 8: a whisper, not a speckle field. Round 12 opens the window one
  // step (look review, the foreground-grain region): the near ground read as
  // airbrushed blur, so the albedo grain lifts to a 0.16 window — still inside
  // the calm band the design review set (0.08-0.18), never salt-and-pepper.
  // Round 14 (look review, the shore-grain finding): the sand bank still read
  // smooth at arm's length, so the window rides the TOP of the calm band
  // (0.18, greyLo 0.89) and the relief carries the fine grain at grazing
  // angles (normalScale below).
  greyLo: 0.89,
  greyHi: 1.07,
  normalStrength: 1.2,
  repeat: 60, // 600 m / 60 = 10 m tiles: soft blobs at arm's length, haze beyond
  normalScale: 0.24, // relief that shapes the grain (round 14: a step from 0.18 so the fine grain survives the shore's grazing key; half of round 4's smeared 0.38)
  // Round 7: the rotation is GONE. A rotated repeated lattice beats against
  // the pixel grid at minified distances: the mid ground carried a faint
  // vertical darker-green band (look review round 7, the x=160 seam). The
  // whisper grain is isotropic noise, so an axis-aligned lattice still reads
  // as grain under the grazing key; the tile stays square to the world.
  rotation: 0,
  // Round 6 added small-scale COLOUR speckle; round 8 calms the tints to a hue
  // whisper (channel spread <= 0.1): the speckle must not read as coloured
  // halftone dots at mid distance.
  tintCool: [0.97, 1.02, 0.96],
  tintWarm: [1.03, 0.98, 0.94],
  // Round 8: a repeated tile reads as a regular grid at mid distance even
  // when its contrast is low — the periodicity shows, not the contrast. The
  // maps fade with view distance (scene.js injects the fade into the standard
  // material): the lattice stops resolvable before the pixel grid beats it,
  // and the colour bands of colour.js carry the ground beyond the fade.
  fadeNear: 25, // m, full grain inside this radius
  fadeFar: 80, // m, detail fully faded beyond this radius
});

// Tileable value noise (SKILL.md §6): periodic hashing, smoothstep
// interpolation, fBm octaves. Returns 0..1 per cell.
export function tileableNoise(size, period, octaves, seed) {
  const hash = (ix, iy) => {
    const s = Math.sin((((ix % period) + period) % period) * 127.1
      + (((iy % period) + period) % period) * 311.7 + seed * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const value = (x, y) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1);
    const d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      let amp = 1;
      let norm = 0;
      let f = period / size;
      for (let o = 0; o < octaves; o++) {
        sum += amp * value(x * f, y * f);
        norm += amp;
        amp *= 0.5;
        f *= 2;
      }
      out[y * size + x] = sum / norm;
    }
  }
  return out;
}

// Round 12 (look review): the middle ground carried a pale grey-green wash and
// the far ridges flat single-tone cutouts. One root cause: the injected fade
// mixed the WHOLE albedo — vertex colour included — toward white with distance,
// so the ground lost its bands exactly where the ridges and the far shore sit.
// The fade now belongs to the map sample alone: beyond fadeFar the ground keeps
// the vertex colour of colour.js and the fog carries the distance. These two
// builders are the one source of the injected GLSL; tests/detail.test.mjs pins
// them so the wash cannot return silently.
export function mapFragmentGlsl(spec) {
  return `float detailFade = 1.0 - smoothstep(${spec.fadeNear.toFixed(1)}, ${spec.fadeFar.toFixed(1)}, length( vViewPosition ));
#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv );
	#ifdef DECODE_VIDEO_TEXTURE
		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
	#endif
	sampledDiffuseColor.rgb = mix( vec3( 1.0 ), sampledDiffuseColor.rgb, detailFade );
	diffuseColor *= sampledDiffuseColor;
#endif`;
}

// The relief fade relaxes to a flat normal with distance; detailFade is
// declared by mapFragmentGlsl, which the standard shader places earlier.
export function normalFragmentGlsl() {
  return `#include <normal_fragment_maps>
	normal = normalize(mix(vec3(0.0, 0.0, 1.0), normal, detailFade));`;
}

// Height field to detail bytes (RGBA, a colour: SRGBColorSpace in the
// scene). The noise is normalised to 0..1 first, so greyLo..greyHi is the
// real modulation window and the contrast floor holds. Round 6: a second
// noise field mixes a cool grass tint against a warm earth tint per pixel,
// so the albedo speckle carries small colour variation (look review round 6).
export function greyData(spec) {
  const { size } = spec;
  const h = tileableNoise(size, spec.period, spec.octaves, spec.seed);
  const t = tileableNoise(size, spec.period, spec.octaves, spec.seed + 1);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < h.length; i++) {
    if (h[i] < lo) lo = h[i];
    if (h[i] > hi) hi = h[i];
  }
  let tLo = Infinity;
  let tHi = -Infinity;
  for (let i = 0; i < t.length; i++) {
    if (t[i] < tLo) tLo = t[i];
    if (t[i] > tHi) tHi = t[i];
  }
  const span = hi - lo || 1;
  const tSpan = tHi - tLo || 1;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const n = (h[i] - lo) / span;
    const mixT = (t[i] - tLo) / tSpan;
    const v = spec.greyLo + (spec.greyHi - spec.greyLo) * n;
    for (let c = 0; c < 3; c++) {
      const tint = spec.tintCool[c] + (spec.tintWarm[c] - spec.tintCool[c]) * mixT;
      data[i * 4 + c] = Math.min(255, Math.round(v * tint * 255));
    }
    data[i * 4 + 3] = 255;
  }
  return data;
}

// Height field to normal-map bytes (RGBA, data: NoColorSpace in the scene).
export function normalData(h, size, strength) {
  const data = new Uint8Array(size * size * 4);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const ny = (at(x, y - 1) - at(x, y + 1)) * strength;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      data[i] = (nx / len * 0.5 + 0.5) * 255;
      data[i + 1] = (ny / len * 0.5 + 0.5) * 255;
      data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  return data;
}