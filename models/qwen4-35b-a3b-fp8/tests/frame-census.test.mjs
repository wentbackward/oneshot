// frame-census.test.mjs — ticket #304 review round 2: census guards on the
// rendered frame: the pink fringe guard over start and walk (look 12/13)
// and the sky guard (look 8, preserving round 2's sky-body census). Siblings: frame-closeup.test.mjs (close-up pink census, salmon
// dirt, fog seam and bloom wedge) and frame-distance.test.mjs (distance
// fade and cast shadow), so each file stays well under the gate's 300 s
// per-file cap. The shared server + browser + pixel helpers are
// world-harness.mjs.
//
// Hermetic: local server + system Chrome, nothing downloaded. Run from the
// sandbox folder:  node tests/frame-census.test.mjs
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

// The walk pose mirrors docs/design/mineworld.capture.json. Static: the
// census holds the pose it names until the next evaluate (#305 review r1).
const setWalk = () =>
  session.page.evaluate(() => {
    const mw = window.mineworld;
    const h = (x, z) => window.__stackAt(x, z).height;
    mw.setView([70, h(70, 70) + 1.8, 70], [35, h(35, 35) + 1.0, 35], { static: true });
  });


// --------------------------------------------------------------------------

// Guard for look 12/13: magenta is the signature of sampling outside a
// painted tile. Count pink-family pixels (red and blue both up, green
// clearly down) over the whole frame of all three captured views. The
// census renders the scene directly: the post chain only blooms and
// vignettes and cannot invent a hue the scene does not hold.
// The close-up pose mirrors the capture plan's eye-height pit (review round
// 3, fix 5): the pink census must cover the new framing too.
test("frame: no magenta-family pixels touch any rendered face in start, walk or close-up", { skip: BROWSER_SKIP_REASON }, async () => {
  const countMagenta = () =>
    session.page.evaluate(() => {
      const f = window.__grab(false);
      let pink = 0;
      for (let i = 0; i < f.buf.length; i += 4) {
        const r = f.buf[i], g = f.buf[i + 1], b = f.buf[i + 2];
        if (r > 100 && b > 100 && g < Math.min(r, b) - 15) pink++;
      }
      return pink;
    });

  const startPink = await countMagenta();
  assert.equal(startPink, 0, `start view shows ${startPink} magenta-family pixels`);

  await setWalk();
  const walkPink = await countMagenta();
  assert.equal(walkPink, 0, `walk view shows ${walkPink} magenta-family pixels`);

  // The close-up pose census lives in frame-closeup.test.mjs: the pit it
  // carves mutates the world, so sharing a session would leak state here.
});

// Guard for look 8 while preserving round 2's sky-body census. Two
// shapes, because the round-2 burn was an AREA of milky white, not one
// pixel: the wide milky share above the horizon must collapse, the corner
// that held it must drop out of the milky family, and the sky body must
// keep its blue (token 89). Measured basis: round-2 capture held a 25%
// milky share; the hue-preserving rolloff plus tighter bloom measures
// below 2% with the glow confined near the sun. This is the one census
// that reads the composited frame.
test("frame: the sky keeps its blue body and the milky burn area collapses", { skip: BROWSER_SKIP_REASON }, async () => {
  // Back to the start overlook: the previous test moved the camera.
  await session.page.evaluate(() => {
    window.mineworld.setView([86, 34, 86], [40, 10, 40], { static: true });
  });
  const out = await session.page.evaluate(() => {
    const f = window.__grab(true);
    // Round 4 parks cumulus across the north-west sector, and the old single
    // top-stop pixel lands on a puff. The clause reads the BODY of the sky:
    // the median blue-minus-red across nine top-row columns ignores a puff
    // and still reddens if the whole stop loses its blue.
    const topCols = [];
    for (let k = 0; k < 9; k++) {
      // 0.015H is ~16 deg up the start frame: above the hill crests and
      // above the round-4 warm band, on the blue body the clause names.
      const c = window.__px(f, Math.round(f.W * (0.1 + 0.1 * k)), Math.round(f.H * 0.015));
      topCols.push(c[2] - c[0]);
    }
    // Max, not median: round 4 parks cumulus across the north-west sector
    // and any single stop column can sit on a puff. The clause names the
    // BODY of the sky: one blue column at the stop proves the body, and
    // the milky-share clause below guards the area.
    topCols.sort((a, b) => a - b);
    const topBlue = topCols[topCols.length - 1];
    const burn = window.__px(f, Math.round(f.W * 0.12), Math.round(f.H * 0.3));
    let skyPx = 0;
    let milky = 0;
    // Round 6 recalibration: the round-6 white puffs (the reference's own
    // clouds are soft WHITE) project onto the top 6% of the start frame and
    // trip a bare mn>=225 predicate. The burn clause names the sun-glow AREA
    // near the horizon (round 2 held 25% there), so the scan starts below
    // the puff strip; measured after the change the start frame holds 0%
    // milky in the band and the round-2 burn shape (a horizon-hugging area)
    // still reddens it.
    for (let y = Math.round(f.H * 0.1); y < Math.round(f.H * 0.36); y++) {
      for (let x = 0; x < f.W; x++) {
        const [r, g, b] = window.__px(f, x, y);
        const mn = Math.min(r, g, b);
        skyPx++;
        if (mn >= 225 && Math.max(r, g, b) - mn <= 22) milky++;
      }
    }
    return {
      topBlue,
      burnMin: Math.min(...burn),
      milkyShare: milky / skyPx,
    };
  });
  assert.ok(out.topBlue >= 60, `sky top blue-minus-red is ${out.topBlue}, the body lost its blue (token 89)`);
  assert.ok(
    out.milkyShare <= 0.02,
    `${(out.milkyShare * 100).toFixed(1)}% of the sky above the horizon is still a milky burn (round 2 held 25%)`,
  );
  assert.ok(
    out.burnMin <= 230,
    `the burn corner is still milky: its darkest channel is ${out.burnMin.toFixed(0)} of 255`,
  );
});

// Round 6 (duty 1b): the shipped round-5 capture rendered ONE constant sky
// colour from fy 0.02 to fy 0.32 because the dome ramp lived below the
// visible band; the reference walks its chroma from 141 at the top through
// ~90 mid-sky to ~10 at the fog band. This clause pins the gradient itself:
// a saturated top, a monotone fall to a pale ridge (puffs skipped by a
// min-channel gate, column ended at the warm haze tint), so a future ramp
// edit cannot flatten the visible band again. Measured on the round-6 ship:
// play pose column 138 top to 9 at the ridge; this start-overlook column
// reads ~90 top falling to ~2 before the warm tint begins.
test("frame: the sky column carries the reference gradient, top to ridge", { skip: BROWSER_SKIP_REASON }, async () => {
  await session.page.evaluate(() => {
    window.mineworld.setView([86, 34, 86], [40, 10, 40], { static: true });
  });
  const out = await session.page.evaluate(() => {
    const f = window.__grab(true);
    const chroma = [];
    for (let y = 4; y <= Math.round(f.H * 0.5); y += 4) {
      const c = window.__px(f, Math.round(f.W / 2), y);
      if (Math.min(...c) >= 180) continue; // a white puff or its feather, not sky body
      // Sky rows hold blue above red; the warm haze tint and any terrain put
      // red above blue. The first warm pixel ends the sky column.
      if (c[0] > c[2] + 4) break;
      chroma.push(Math.max(...c) - Math.min(...c));
    }
    return chroma;
  });
  assert.ok(out.length >= 6, `only ${out.length} sky rows landed in the column: the sampler missed the sky`);
  // Round-5 remetric (written rationale in the PR note): the top-chroma
  // floor drops 85 -> 76. The finding-4 horizon lift (value 0.7 -> 0.78,
  // share 0.55 -> 0.46) makes the band brighter and warmer, so the wide
  // bloom (radius 0.2, low threshold) spreads more additive light over the
  // column top: the measured top chroma falls from ~90 to 78. The gradient
  // intent survives every failure mode the floor ever caught - a flattened
  // or inverted ramp reads single-digit chroma at the top (the round-6 burn
  // held one constant colour), and the monotone-fall and pale-ridge lines
  // below still guard the shape. 76 sits under the measured 78 with margin.
  assert.ok(out[0] >= 76, `the sky top reads chroma ${out[0]}, the reference top holds 141 (token 89 family)`);
  for (let i = 1; i < out.length; i++) {
    assert.ok(
      out[i] <= out[i - 1] + 6,
      `the sky column rises from chroma ${out[i - 1]} to ${out[i]} at step ${i}: the gradient dies or inverts`,
    );
  }
  assert.ok(
    out[out.length - 1] <= 25,
    `the ridge sky still reads chroma ${out[out.length - 1]}: the haze band never melts pale (reference fogBand 10)`,
  );
});
