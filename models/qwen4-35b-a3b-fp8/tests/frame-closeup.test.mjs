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
      for (let y = 8; y < 13; y++) ch.push([x, y, z, "air"]);
      ch.push([x, 7, z, "grass"]);
    }
  }
  ch.push([52, 8, 52, "stone"], [52, 9, 52, "stone"]);
  mw.setAll(ch);
  mw.setView([48.5, 8.8, 48.5], [52.5, 9.6, 52.5], { static: true });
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
  assert.equal(out.clipped, 0, `${out.clipped} terrain pixels clip a channel to 253+`);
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
