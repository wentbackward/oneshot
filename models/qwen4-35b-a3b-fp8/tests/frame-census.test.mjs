// frame-census.test.mjs — ticket #304 review round 2: census guards on the
// rendered frame: the pink fringe guard over start and walk (look 12/13)
// and the sky guard (look 8, preserving round 2's sky-body census). Siblings: frame-closeup.test.mjs (close-up pink census, salmon
// dirt, fog seam and bloom wedge) and frame-distance.test.mjs (distance
// fade and cast shadow), so each file stays well under the gate's 60 s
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
    const top = window.__px(f, Math.round(f.W * 0.5), Math.round(f.H * 0.06));
    const burn = window.__px(f, Math.round(f.W * 0.12), Math.round(f.H * 0.3));
    let skyPx = 0;
    let milky = 0;
    for (let y = 0; y < Math.round(f.H * 0.36); y++) {
      for (let x = 0; x < f.W; x++) {
        const [r, g, b] = window.__px(f, x, y);
        const mn = Math.min(r, g, b);
        skyPx++;
        if (mn >= 225 && Math.max(r, g, b) - mn <= 22) milky++;
      }
    }
    return {
      topBlue: top[2] - top[0],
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
