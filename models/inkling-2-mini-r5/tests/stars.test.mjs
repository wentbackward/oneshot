#!/usr/bin/env node
// ================================================================
// Tests — the star field's variation (ticket #283 fix round, look 5).
//
// The look review found the night sky's stars uniform in size and
// brightness across the field: one PointsMaterial carries one size for all
// 4000 points, so the field reads as drilled holes. The fix gives every
// star its own point size and magnitude from the seeded stream, correlated
// (the bright stars are the big ones) and dim-biased (many faint, few
// bright, as the target-night field shows).
//
// Pinned here, hermetically (three from the locked vendor copy through
// tests/three-loader.mjs — no DOM, no network):
//  1. the count stays the token's, and the two per-star attributes exist
//     with one value per star;
//  2. sizes and magnitudes VARY (a spread past a floor, not one value),
//     stay inside the token bands, and are correlated (bright = big);
//  3. the field is deterministic: the same seed plants the same attributes
//     (the seeded-rng precedent — captures and tests agree);
//  4. the material keeps the sky contract: fog off, transparent, depth
//     write off, opacity gated at zero until the star ramp turns it on.
// Run: node tests/stars.test.mjs
// ================================================================
import { register } from "node:module";

register(new URL("./three-loader.mjs", import.meta.url).href, import.meta.url);

const THREE = await import(new URL("../stillwater/vendor/three-0.187.0/build/three.module.js", import.meta.url).href);
const { createStars } = await import(new URL("../stillwater/src/stars.js", import.meta.url).href);
const { tokens } = await import(new URL("../stillwater/src/design/tokens.js", import.meta.url).href);

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

const st = tokens.stars;
const stars = createStars();
const geo = stars.geometry;
const sizes = geo.getAttribute("aSize");
const mags = geo.getAttribute("aMagnitude");

check("the field holds the token count with one size and one magnitude per star",
  stars instanceof THREE.Points
  && geo.getAttribute("position").count === st.count
  && !!sizes && sizes.count === st.count
  && !!mags && mags.count === st.count,
  `count=${st.count} sizes=${sizes?.count} mags=${mags?.count}`);
if (!sizes || !mags) {
  console.error("stars.test: the per-star attributes are missing; cannot measure the spread");
  process.exit(1);
}

const spread = (arr) => {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let sum2 = 0;
  for (let i = 0; i < arr.count; i++) {
    const v = arr.getX(i);
    min = Math.min(min, v);
    max = Math.max(max, v);
    sum += v;
    sum2 += v * v;
  }
  const mean = sum / arr.count;
  return { min, max, std: Math.sqrt(Math.max(0, sum2 / arr.count - mean * mean)) };
};
const sz = spread(sizes);
const mg = spread(mags);

check("the star sizes vary (a spread, not one drilled size)",
  sz.std > 0.15 && sz.max - sz.min > 0.5,
  `std=${sz.std.toFixed(3)} range=${(sz.max - sz.min).toFixed(3)}`);
check("the star magnitudes vary (a spread, not one drilled brightness)",
  mg.std > 0.1 && mg.max - mg.min > 0.3,
  `std=${mg.std.toFixed(3)} range=${(mg.max - mg.min).toFixed(3)}`);
check("the sizes stay inside the token band",
  sz.min >= st.size * (1 - st.sizeSpread / 2) - 1e-6
  && sz.max <= st.size * (1 + st.sizeSpread / 2) + 1e-6,
  `sizes=[${sz.min.toFixed(2)}, ${sz.max.toFixed(2)}] band=${st.size * (1 - st.sizeSpread / 2)}..${st.size * (1 + st.sizeSpread / 2)}`);
check("the magnitudes stay inside the token band",
  mg.min >= st.magnitudeFloor - 1e-6 && mg.max <= st.magnitudeFloor + st.magnitudeSpan + 1e-6,
  `mags=[${mg.min.toFixed(2)}, ${mg.max.toFixed(2)}]`);

// Correlation: the bright stars are the big ones (one draw drives both).
{
  let agree = 0;
  let pairs = 0;
  for (let i = 0; i < 400; i += 2) {
    for (let j = i + 1; j < 400; j += 2) {
      const ds = sizes.getX(i) - sizes.getX(j);
      const dm = mags.getX(i) - mags.getX(j);
      if (Math.abs(ds) < 1e-9 || Math.abs(dm) < 1e-9) continue;
      pairs++;
      if (ds > 0 === dm > 0) agree++;
    }
  }
  check("the bright stars are the big stars (size tracks magnitude)",
    pairs > 100 && agree / pairs > 0.9,
    `agreement=${(agree / Math.max(1, pairs)).toFixed(3)} over ${pairs} pairs`);
}

// Determinism: the seeded stream plants the same field twice.
{
  const again = createStars();
  const a = geo.getAttribute("position").array;
  const b = again.geometry.getAttribute("position").array;
  const sa = sizes.array;
  const sb = again.geometry.getAttribute("aSize").array;
  let same = a.length === b.length && sa.length === sb.length;
  for (let i = 0; same && i < a.length; i++) same = a[i] === b[i];
  for (let i = 0; same && i < sa.length; i++) same = sa[i] === sb[i];
  check("the seeded field is deterministic (two builds agree byte for byte)", same);
}

check("the star material keeps the sky contract (fog off, gated opacity, no depth write)",
  stars.material instanceof THREE.ShaderMaterial
  && stars.material.fog === false
  && stars.material.transparent === true
  && stars.material.depthWrite === false
  && stars.material.uniforms.uOpacity.value === 0
  && stars.material.uniforms.uColor.value.isColor === true);

if (failed) console.error(`${failed} check(s) failed`);
else console.log("stars.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;
