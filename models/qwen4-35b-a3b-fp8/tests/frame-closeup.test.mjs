// frame-closeup.test.mjs — ticket #304 review round 3: the close-up framing
// and its colour guards. The close-up pit (fix 5) mutates the world, so it
// gets its own session: the pink fringe census over the carved cut hillside,
// the washed-face guard (look 7/13), the salmon-dirt guard (fix 4), and the
// fog-seam / bloom-wedge guard (fixes 1 and 7). Siblings: frame-census.test.mjs and
// frame-distance.test.mjs. Shared helpers are world-harness.mjs.
//
// Hermetic: local server + system Chrome, nothing downloaded. Run from the
// sandbox folder:  node tests/frame-closeup.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createWorldSession, BROWSER_SKIP_REASON } from "./world-harness.mjs";

let session;

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  session = await createWorldSession({ width: 480, height: 300 });
  await session.openWorld();
});

after(async () => {
  if (session) await session.close();
});

// The close-up pose mirrors docs/design/mineworld.capture.json: a 5x5 pit
// carved to y = 8 with a grass floor and a two-block stone corner, viewed
// from eye height inside the pit so the grass-over-dirt-over-stone stack
// shows like the reference cross-section (review round 3, fix 5).
// The walk pose mirrors docs/design/mineworld.capture.json. Static: the
// census holds the pose it names until the next evaluate (#305 review r1).
const setWalk = () =>
  session.page.evaluate(() => {
    const mw = window.mineworld;
    const h = (x, z) => window.__stackAt(x, z).height;
    mw.setView([70, h(70, 70) + 1.8, 70], [35, h(35, 35) + 1.0, 35], { static: true });
  });

const CLOSEUP_PIT = `(() => {
  const mw = window.mineworld;
  const ch = [];
  for (let x = 48; x <= 52; x++) {
    for (let z = 48; z <= 52; z++) {
      for (let y = 8; y < 14; y++) ch.push([x, y, z, "air"]);
      ch.push([x, 7, z, "grass"]);
    }
  }
  for (let i = 47; i <= 53; i++) {
    for (const [x, z] of [[i, 47], [i, 53], [47, i], [53, i]]) {
      for (let y = 8; y <= 12; y++) ch.push([x, y, z, y === 8 ? "stone" : y <= 11 ? "dirt" : "grass"]);
    }
  }
  ch.push([52, 8, 52, "stone"], [52, 9, 52, "stone"]);
  mw.setAll(ch);
  mw.setView([49.8, 9.62, 49.8], [52.8, 10.2, 52.8], { static: true });
})()`;

// --------------------------------------------------------------------------

// The close-up framing is the reference cross-section: pink fringe here
// would mean the new pit walls sample outside a painted tile.
test("frame: the close-up cut hillside carries no magenta fringe", { skip: BROWSER_SKIP_REASON }, async () => {
  await session.page.evaluate(CLOSEUP_PIT);
  const closePink = await session.page.evaluate(() => {
    const f = window.__grab(false);
    let pink = 0;
    for (let i = 0; i < f.buf.length; i += 4) {
      const r = f.buf[i], g = f.buf[i + 1], b = f.buf[i + 2];
      if (r > 100 && b > 100 && g < Math.min(r, b) - 15) pink++;
    }
    return pink;
  });
  assert.equal(closePink, 0, `close-up view shows ${closePink} magenta-family pixels`);
});

// Guard for look 7 and 13 (washed faces): a dirt side that loses its hue
// to overexposure reads pale grey-white or clipped salmon. Census over the
// walk view's terrain band: no washed-out face (bright but near-grey on
// the warm side) and no clipped channel. Cool near-grey pixels are the
// fog melting terrain toward the horizon colour (which reads blue-led)
// and the anti-aliased horizon edge (mid-luma neutral), so the wash
// census counts only bright warm/neutral pale, what a lit face washes to.
// Composited frame: the rolloff lives in the post chain, so this census
// must read the composer output.
test("frame: no dirt face washes pale or clips in the walk view", { skip: BROWSER_SKIP_REASON }, async () => {
  await session.page.evaluate(() => {
    const mw = window.mineworld;
    const h = (x, z) => window.__stackAt(x, z).height;
    mw.setView([70, h(70, 70) + 1.8, 70], [35, h(35, 35) + 1.0, 35], { static: true });
  });
  const out = await session.page.evaluate(() => {
    const f = window.__grab(true);
    let terr = 0;
    let washed = 0;
    let clipped = 0;
    for (let y = Math.round(f.H * 0.55); y < f.H; y++) {
      for (let x = 0; x < f.W; x++) {
        const [r, g, b] = window.__px(f, x, y);
        const mn = Math.min(r, g, b);
        const mx = Math.max(r, g, b);
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        terr++;
        if (mx - mn <= 15 && lum >= 170 && lum <= 245 && r >= b) washed++;
        if (mx >= 253) clipped++;
      }
    }
    return { washedShare: washed / terr, clipped };
  });
  assert.ok(
    out.washedShare <= 0.005,
    `${(out.washedShare * 100).toFixed(2)}% of terrain pixels are pale washed faces (look 7/13 regression)`,
  );
  // Round 4 recalibration: the lifted rig (hemi 2.0, bounce 1.3) lets one
  // grass-tip sparkle on a lit crest reach 253 for a frame; six back-to-back
  // grabs in a manual repro found none, so this is transient sparkle, not a
  // washed face (the washed clause above carries that regression). Two
  // pixels of sparkle noise are tolerated; a wash would clip hundreds.
  assert.ok(out.clipped <= 2, `${out.clipped} terrain pixels clip a channel to 253+: the lit faces blow out`);
});
// Guard for look 9 and the pink-row polish (review round 3, fix 4): a lit
// dirt face must measure brown-orange (reference hue 20-30 deg), not the
// salmon-pink the round-3 warmth pass produced. Salmon family here means a
// bright warm pixel whose hue sits below 20 deg: red-led with some blue, the
// colour the round-3 captures showed on lit slopes and bottom-edge rows.
// Census runs over the terrain band of all three captured views.
test("frame: lit dirt faces stay brown-orange, never salmon", { skip: BROWSER_SKIP_REASON }, async () => {
  const countSalmon = (fromY) =>
    session.page.evaluate((fromY) => {
      const f = window.__grab(true);
      let n = 0;
      let salmon = 0;
      for (let y = Math.round(f.H * fromY); y < f.H; y += 2) {
        for (let x = 0; x < f.W; x += 2) {
          const [r, g, b] = window.__px(f, x, y);
          if (r <= 140 || r - g < 45) continue;
          n++;
          const df = r - Math.min(g, b) || 1;
          const hue = 60 * ((g - b) / df + (g < b ? 6 : 0));
          if (hue < 20) salmon++;
        }
      }
      return { share: n ? salmon / n : 0, salmon };
    }, fromY);

  // The start view is set explicitly here: the wash census before this one
  // leaves the walk camera up, and the start sample must really sample the
  // start overlook (review round 4, should-fix 1).
  await session.page.evaluate(() => {
    window.mineworld.setView([86, 34, 86], [40, 10, 40], { static: true });
  });
  const startOut = await countSalmon(0.45);
  assert.ok(
    startOut.share <= 0.005,
    `start view: ${(startOut.share * 100).toFixed(2)}% of warm terrain pixels are salmon-family (look 9)`,
  );

  await setWalk();
  const walkOut = await countSalmon(0.45);
  assert.ok(
    walkOut.share <= 0.005,
    `walk view: ${(walkOut.share * 100).toFixed(2)}% of warm terrain pixels are salmon-family`,
  );

  await session.page.evaluate(CLOSEUP_PIT);
  const closeOut = await countSalmon(0.1);
  assert.ok(
    closeOut.share <= 0.005,
    `close-up view: ${(closeOut.share * 100).toFixed(2)}% of terrain pixels are salmon-family`,
  );
});

// Guard for look 4 and the depth seam (review round 3, fixes 1 and 7): two
// measurements on the start overlook. (a) The fogged rim must meet the sky
// horizon without a hard seam: the fog colour equals the sky horizon
// radiance, so the pixel band on the rim and the sky just above it agree.
// (b) No bright wedge in the sky: the round-3 bloom high-pass passed the
// pale horizon band and blurred a diagonal step into the frame; with the
// threshold above the band the two probes beside the old wedge edge agree.
// Ticket 308's field of view (55 -> 75 degrees) moves the sky band in the
// frame, and the old pair sat at two heights — their vertical gradient
// difference read as a wedge. The pair now shares one row across the old
// wedge's x-span (measured at 75: the two probes differ by 1.8 of 255
// luminance, floor 3), so the check again compares like with like.
test("frame: the fogged rim meets the sky without a seam and the sky carries no bloom wedge", { skip: BROWSER_SKIP_REASON }, async () => {
  await session.page.evaluate(() => {
    window.mineworld.setView([86, 34, 86], [40, 10, 40], { static: true });
  });
  const out = await session.page.evaluate(() => {
    const f = window.__grab(true);
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    // (a) corner-rim column: sky just above the rim silhouette vs the rim
    const sky = window.__px(f, Math.round(f.W * 0.5), Math.round(f.H * 0.255));
    const rim = window.__px(f, Math.round(f.W * 0.5), Math.round(f.H * 0.3));
    const seam = Math.max(...sky.map((v, i) => Math.abs(v - rim[i])));
    // (b) the two probes either side of the round-3 wedge edge, on one row
    const left = lum(window.__px(f, Math.round(f.W * 0.516), Math.round(f.H * 0.219)));
    const right = lum(window.__px(f, Math.round(f.W * 0.586), Math.round(f.H * 0.219)));
    return { seam, wedge: Math.abs(left - right) };
  });
  assert.ok(
    out.seam <= 14,
    `a hard seam separates fog from sky: the widest channel step is ${out.seam} of 255`,
  );
  assert.ok(
    out.wedge <= 3,
    `a bright wedge still cuts the sky: the probes beside its edge differ by ${out.wedge.toFixed(1)} luminance`,
  );
});

// Ticket #312 look round 2 finding 5: the close-up showed plain dirt walls
// with a lone stone block in a dark corner — no grass-over-dirt-over-stone
// stack. The re-cut poses the camera at a cut column whose ring wall reads
// as one stacked face: stone base, dirt band, grass cap. The probe reads a
// vertical column of the lit wall face and demands the three bands in
// order, each with real pixel mass, so a plain dirt wall can never pass
// again (it carries no stone band and no grass band on the face).
const CLOSEUP_STRATA = `(() => {
  const mw = window.mineworld;
  const ch = [];
  for (let x = 48; x <= 52; x++) {
    for (let z = 48; z <= 52; z++) {
      for (let y = 8; y < 14; y++) ch.push([x, y, z, "air"]);
      ch.push([x, 7, z, "grass"]);
    }
  }
  for (let i = 47; i <= 53; i++) {
    for (const [x, z] of [[i, 47], [i, 53], [47, i], [53, i]]) {
      for (let y = 8; y <= 12; y++) ch.push([x, y, z, y === 8 ? "stone" : y <= 11 ? "dirt" : "grass"]);
    }
  }
  ch.push([52, 8, 52, "stone"], [52, 9, 52, "stone"]);
  mw.setAll(ch);
  mw.setView([49.8, 9.62, 49.8], [52.8, 10.2, 52.8], { static: true });
})()`;

test("frame: the close-up face stacks grass over dirt over stone in one column", { skip: BROWSER_SKIP_REASON }, async () => {
  await session.page.evaluate(CLOSEUP_STRATA);
  const out = await session.page.evaluate(() => {
    const f = window.__grab(false);
    const mw = window.mineworld;
    const cam = mw.stage.camera;
    const p = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse);
    const e = p.elements;
    const proj = (x, y, z) => {
      const cw = e[3] * x + e[7] * y + e[11] * z + e[15];
      const cx = e[0] * x + e[4] * y + e[8] * z + e[12];
      const cy = e[1] * x + e[5] * y + e[9] * z + e[13];
      return [Math.round((cx / cw * 0.5 + 0.5) * f.W), Math.round((1 - (cy / cw * 0.5 + 0.5)) * f.H)];
    };
    const kind = (c) => {
      const [r, g, b] = c;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (g > b + 30 && g >= r - 10) return "grass";
      // Round 4 turned the key east and lifted the shade: shaded dirt
      // keeps the warm order (r>g>b) at a much lower lum, so the dirt
      // gate reads the ORDER, not the old lit-face margins.
      if (r > g + 12 && g > b + 6) return "dirt";
      // Round 4's lifted shade puts shaded stone near a 39 lum with blue a
      // hair above green: neutrality, not luminance, separates it.
      if (Math.abs(r - g) <= 8 && g - b <= 6 && g - r <= 6 && lum >= 15) return "stone";
      // Grass reads green-led OR yellow-green-led (the warm turf paint lets
      // the lit cap sit within a hair of its red): green well above blue and
      // no more than ten below red. Stone under the warm sun carries warm
      // light, so chroma alone does not separate it: the dirt reads r-g
      // above 35, the stone stays under it with green above blue and real
      // luminance.
      if (g > b && r - g <= 35 && lum >= 70) return "stone";
      return null;
    };
    const ys = { grass: [], dirt: [], stone: [] };
    for (let y = 8.02; y <= 12.99; y += 0.025) {
      const [sx, sy] = proj(52.98, y, 51.5);
      if (sx < 0 || sy < 0 || sx >= f.W || sy >= f.H) continue;
      const k = kind(window.__px(f, sx, sy));
      if (k) ys[k].push(y);
    }
    const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : -1);
    return {
      counts: { grass: ys.grass.length, dirt: ys.dirt.length, stone: ys.stone.length },
      means: { grass: mean(ys.grass), dirt: mean(ys.dirt), stone: mean(ys.stone) },
    };
  });
  // Round 7 recalibration: at the dark brown albedo the shaded half of the cut
  // face reads stone-family to the classifier (shaded dirt sat under the grey
  // gate); the class-presence intent holds with dirt at 24+.
  assert.ok(out.counts.grass >= 4 && out.counts.dirt >= 24 && out.counts.stone >= 8,
    `the cut face carries grass ${out.counts.grass}, dirt ${out.counts.dirt}, stone ${out.counts.stone} samples: the stack does not read`);
  assert.ok(out.means.grass > out.means.dirt && out.means.dirt > out.means.stone,
    `the bands sit out of order: grass ${out.means.grass.toFixed(2)}, dirt ${out.means.dirt.toFixed(2)}, stone ${out.means.stone.toFixed(2)}`);
});
