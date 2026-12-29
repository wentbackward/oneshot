// frame-ao.test.mjs — ticket #304 review round 4, MUST FIX 1: the GPU-side
// delivery guard for corner ambient occlusion. The review found the AO
// riding an InstancedBufferAttribute: three binds it with divisor 1, so
// every vertex of block j read float j — one corner value borrowed from an
// unrelated block. Corner shading never reached the screen and most blocks
// carried a uniform unintended tint. Both probes here render the product's
// own meshes and read the pixels: a carved join corner must measure darker
// than an open corner of the same top (that is per-vertex delivery), and
// every top of a flat plateau must measure alike (no borrowed per-instance
// tint). A per-instance delivery fails the first probe at a ratio near 1.0.
// Siblings: frame-census.test.mjs, frame-closeup.test.mjs and
// frame-distance.test.mjs. Shared helpers are world-harness.mjs.
//
// Hermetic: local server + system Chrome, nothing downloaded. Run from the
// sandbox folder:  node tests/frame-ao.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createWorldSession, BROWSER_SKIP_REASON } from "./world-harness.mjs";

let session;

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  session = await createWorldSession({ width: 640, height: 400 });
  await session.openWorld();
});

after(async () => {
  if (session) await session.close();
});

// --------------------------------------------------------------------------

// The delivery probe: carve a 5x4 pad at a fixed spot so the probe never
// depends on the terrain, then stand two stone cells one level up so the
// sampled block's +x+z top corner gets two solid side neighbours (the
// deepest AO level) while its -x-z corner keeps every neighbour open. The
// two corners of ONE top face must then measure differently. Every vertex
// of one block shares one instance under per-instance delivery, so the
// ratio would sit near 1.0 and the probe fails.
test("frame: corner AO reaches the screen per vertex, darkening a join corner of a top", { skip: BROWSER_SKIP_REASON }, async () => {
  const out = await session.page.evaluate(() => {
    const mw = window.mineworld;
    const st = mw.stage;
    const X0 = 44;
    const Z0 = 44;
    const cols = [];
    for (let x = X0; x <= X0 + 4; x++) {
      for (let z = Z0; z <= Z0 + 3; z++) cols.push([x, z, window.__stackAt(x, z).height]);
    }
    const T = Math.min(...cols.map((c) => c[2]));
    const ch = [];
    for (const [x, z, h] of cols) {
      for (let y = T; y < h; y++) ch.push([x, y, z, "air"]); // carve down to the cap
      for (let y = h; y < T; y++) ch.push([x, y, z, "dirt"]); // fill up to the cap
      ch.push([x, T, z, "grass"]);
      for (let y = T - 3; y < T; y++) ch.push([x, y, z, "dirt"]);
    }
    // The sampled block B = (X0+2, T, Z0+1) carries the cap at y = T, so
    // its top face lies at y = T+1. Two stone cells one level up on the
    // pad give B's +x+z corner side1 AND side2 solid: the level the mesher
    // maps to its darkest shade. The corner cells around B stay inside the
    // carved pad, so no outside column can leak into the probe.
    ch.push([X0 + 3, T + 1, Z0 + 1, "stone"]);
    ch.push([X0 + 2, T + 1, Z0 + 2, "stone"]);
    mw.setAll(ch);
    // Eye 8 blocks above the sampled top face, tilted a hair so lookAt
    // stays off the up-vector degeneracy.
    mw.setView([X0 + 2.5, T + 9, Z0 + 1.3], [X0 + 2.5, T + 1, Z0 + 1.5], { static: true });
    st.key.castShadow = false;
    st.key.shadow.map?.dispose();
    st.key.shadow.map = null;
    const f = window.__grab(false);
    st.key.castShadow = true;
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const patch = (x, z) => window.__patch(f, x, T + 1.02, z, 3);
    const bx = X0 + 2;
    const bz = Z0 + 1;
    return {
      dark: patch(bx + 0.88, bz + 0.88), // +x+z corner: two solid sides
      open: patch(bx + 0.12, bz + 0.12), // -x-z corner: every cell open
    };
  });
  assert.ok(out.dark && out.open, "a sampled corner fell outside the frame");
  const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const dark = lum(out.dark);
  const open = lum(out.open);
  const ratio = dark / open;
  assert.ok(
    open >= 60,
    `the open corner of the sampled top reads luminance ${open.toFixed(0)}: the probe surface is not lit`,
  );
  assert.ok(
    ratio >= 0.35 && ratio <= 0.88,
    `the join corner measures ${ratio.toFixed(2)}x the open corner of the same top: ` +
      `per-instance AO delivery tints every vertex of a block alike (round-4 must-fix 1)`,
  );
});

// The borrowed-tint probe: carve a 14x14 plateau at one level, so every
// top face there has four level side neighbours and open sky above — the
// mesher maps every one of those corners to full brightness. Sampled tops
// must then measure alike within the texture noise. Per-instance delivery
// hands each block one borrowed corner value from an unrelated block, and
// the spread blows past the band.
test("frame: every top of a flat plateau renders at the same full brightness", { skip: BROWSER_SKIP_REASON }, async () => {
  const out = await session.page.evaluate(() => {
    const mw = window.mineworld;
    const st = mw.stage;
    const X0 = 28;
    const Z0 = 28;
    const N = 14;
    const cols = [];
    for (let x = X0; x < X0 + N; x++) {
      for (let z = Z0; z < Z0 + N; z++) cols.push([x, z, window.__stackAt(x, z).height]);
    }
    const T = Math.min(...cols.map((c) => c[2]));
    const ch = [];
    for (const [x, z, h] of cols) {
      for (let y = T; y < h; y++) ch.push([x, y, z, "air"]); // carve down to the cap
      for (let y = h; y < T; y++) ch.push([x, y, z, "dirt"]); // fill up to the cap
      ch.push([x, T, z, "grass"]);
      for (let y = T - 3; y < T; y++) ch.push([x, y, z, "dirt"]);
    }
    mw.setAll(ch);
    // Eye 12 blocks above the plateau surface; every sample sits at least
    // two columns inside the pad, so its corner AO cells all read the open
    // sky the carve created.
    mw.setView([X0 + 7, T + 13, Z0 + 6.8], [X0 + 7, T + 1, Z0 + 7], { static: true });
    st.key.castShadow = false;
    st.key.shadow.map?.dispose();
    st.key.shadow.map = null;
    const f = window.__grab(false);
    st.key.castShadow = true;
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const lums = [];
    for (const sx of [30.5, 33.0, 35.5, 38.0]) {
      for (const sz of [30.5, 33.0, 35.5, 38.0]) {
        const p = window.__patch(f, sx, T + 1.02, sz, 3);
        if (p) lums.push(lum(p));
      }
    }
    return { lums, T };
  });
  assert.ok(out.lums.length >= 12, `only ${out.lums.length} plateau tops landed on screen`);
  const max = Math.max(...out.lums);
  const min = Math.min(...out.lums);
  const spread = (max - min) / max;
  assert.ok(
    min >= 60,
    `the dimmest plateau top reads ${min.toFixed(0)}: the plateau is not fully lit (T = ${out.T})`,
  );
  assert.ok(
    spread <= 0.15,
    `plateau tops span ${(spread * 100).toFixed(0)}% luminance: blocks carry a borrowed ` +
      `per-instance tint instead of their own full-brightness corners (round-4 must-fix 1)`,
  );
});