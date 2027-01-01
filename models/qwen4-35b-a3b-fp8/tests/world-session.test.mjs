// world-session.test.mjs — ticket #304: the hilly block world, part 2 of 2
// (review finding 9). The session behaviours: the drawing buffer tracks
// viewport changes, get/set treat y = 0 like any cell, and a reload rebuilds
// the identical world. Split out of world.test.mjs so each file stays well
// under the gate's 300 s per-file cap. The shared server + browser harness is
// world-harness.mjs.
//
// Hermetic: a local static server on an ephemeral port, the system Chrome
// binary, nothing downloaded at run time. Run from the sandbox folder:
//   node tests/world-session.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createWorldSession, FRAME_TIMEOUT_MS, BROWSER_SKIP_REASON } from "./world-harness.mjs";

let session;

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  session = await createWorldSession();
  await session.openWorld();
});

after(async () => {
  if (session) await session.close();
});

// --------------------------------------------------------------------------

// Criterion: canvas and renderer track window resize and full screen change;
// frames keep rendering afterwards. One handler covers both events.
test("world: the drawing buffer tracks two viewport changes and frames keep advancing", { skip: BROWSER_SKIP_REASON }, async () => {
  for (const [width, height] of [[1024, 640], [720, 460]]) {
    await session.page.setViewport({ width, height });
    await session.page.waitForFunction(
      ([w, h]) => innerWidth === w && innerHeight === h,
      { timeout: FRAME_TIMEOUT_MS },
      [width, height],
    );
    const before = await session.page.evaluate(() => window.mineworld.frames());
    await session.page.waitForFunction(
      (n) => window.mineworld.frames() > n, // the counter advanced: frames keep rendering
      { timeout: FRAME_TIMEOUT_MS },
      before,
    );
    const buf = await session.page.evaluate(() => {
      const canvas = document.querySelector("canvas");
      return { bufferWidth: canvas.width, bufferHeight: canvas.height, dpr: devicePixelRatio };
    });
    assert.equal(
      buf.bufferWidth,
      Math.floor(width * buf.dpr),
      `canvas drawing buffer width is ${buf.bufferWidth} at viewport ${width}`,
    );
    assert.equal(
      buf.bufferHeight,
      Math.floor(height * buf.dpr),
      `canvas drawing buffer height is ${buf.bufferHeight} at viewport ${height}`,
    );
  }
});

// Criterion: get and set treat y = 0 like any other cell, with no special
// case. Below y = 0 is air. A bad block type changes nothing.
test("world: get and set treat y = 0 like any cell, and below y = 0 is air", { skip: BROWSER_SKIP_REASON }, async () => {
  const result = await session.page.evaluate(() => {
    const mw = window.mineworld;
    const [x, z] = [48, 48];
    // Reads y = -1 .. 5: index 0 is the air cell below the floor.
    const readStrip = () => {
      const strip = [];
      for (let y = -1; y <= 5; y++) strip.push(mw.get(x, y, z));
      return strip;
    };
    const out = {};
    out.before = readStrip();
    mw.set(x, 0, z, "dirt");
    out.afterSetDirt = mw.get(x, 0, z);
    out.during = readStrip();
    mw.set(x, 0, z, "stone");
    out.restored = mw.get(x, 0, z);
    out.afterRestore = readStrip();
    mw.set(x, 0, z, "lava"); // not a block type: nothing may change
    out.afterBadType = mw.get(x, 0, z);
    mw.set(x, -3, z, "dirt"); // below the floor: nothing may change
    out.afterSetBelowFloor = mw.get(x, -3, z);
    return out;
  });
  assert.equal(result.before[0], "air", "a cell below y = 0 is not air");
  assert.equal(result.before[1], "stone", "y = 0 of a full column is not stone");
  assert.equal(result.afterSetDirt, "dirt", "the setter did not write dirt at y = 0");
  const expectedDuring = [...result.before];
  expectedDuring[1] = "dirt";
  assert.deepEqual(
    result.during,
    expectedDuring,
    "setting y = 0 changed cells other than y = 0",
  );
  assert.equal(result.restored, "stone", "the setter did not restore stone at y = 0");
  assert.deepEqual(result.afterRestore, result.before, "restoring did not bring the column back");
  assert.equal(result.afterBadType, "stone", "a set with an unknown type changed the cell");
  assert.equal(result.afterSetBelowFloor, "air", "a set below the floor wrote a cell");
});

// Criterion: seed determinism. The same seed always builds the same world:
// the seed survives a reload and the sampled grid comes back identical.
// The session-error guard from the old single-file suite lives here too:
// this is the last test of the session, reloads included.
test("world: a reload keeps the seed and rebuilds the identical grid", { skip: BROWSER_SKIP_REASON }, async () => {
  const seed1 = await session.page.evaluate(() => window.mineworld.seed);
  const grid1 = await session.page.evaluate(() => window.__sampleColumns(6));

  await session.reloadWorld();

  const seed2 = await session.page.evaluate(() => window.mineworld.seed);
  const grid2 = await session.page.evaluate(() => window.__sampleColumns(6));
  assert.equal(seed2, seed1, "the reported seed changed across the reload");
  assert.deepEqual(grid2, grid1, "the rebuilt grid differs from the first load");
  assert.deepEqual(session.pageErrors, [], `page errors: ${session.pageErrors.join("; ")}`);
  assert.deepEqual(session.consoleErrors, [], `console errors: ${session.consoleErrors.join("; ")}`);
});
