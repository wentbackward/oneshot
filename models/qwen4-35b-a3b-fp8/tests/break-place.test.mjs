// break-place.test.mjs — ticket #309: break and place with an aim outline.
//
// The suite drives the real product through its controls and reads the
// state back through the window.mineworld hook, in the ticket's proof
// order: before Play a canvas click changes nothing; after Play the aim
// ray selects the first block within the reach and the hook reports the
// outline visible at the aimed cell in the aim token colour, hidden at
// nothing (sky, past the reach); a left click breaks the aimed block
// SYNCHRONOUSLY inside the click handler — the grid, the block getter and
// counts() all read it in the same evaluate, before the next animation
// frame — and the edit survives rendered frames; a right click places the
// selected default type (grass) on the exposed face, at a cell the break
// did not touch; a placement inside the player box is refused; with the
// pause menu open a canvas click changes nothing and a cancelable
// contextmenu comes back defaultPrevented; renderedCounts() (the mesh
// totals read back from the merged geometry) ties to counts() after every
// edit and rendered frame, so a stale mesh fails the proof; and
// newWorld(seed) regenerates the terrain, clears every edit and respawns
// the player — the broken cell holds a block again, the placed cell is
// empty, and the per-type counts return to the recorded values.
//
// The break targets the top block of a column ADJACENT to the one the
// player stands on (the scan finds an equal-height pair at run time), so
// the block under the player is never the target and the break never drops
// the player. pose() places the body; the test waits for grounded before
// the click, so gravity is resolved and the aim ray cannot drift.
//
// Pointer lock: the gate's headless Chrome grants it, and the click
// proofs gate on the play phase, not the lock — the same proofs run
// unchanged in the unlocked arrow-key mode. MW_REFUSE_POINTER_LOCK=1
// installs the refusal stub before the first load (the shell suite's
// seam), so a refusing browser drives the identical run; docs/DECISIONS.md
// records the limit.
//
// Hermetic: a local static server on an ephemeral port, the system Chrome
// binary, nothing downloaded at run time. Run from the sandbox folder:
//   node tests/break-place.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createWorldSession, BROWSER_SKIP_REASON } from "./world-harness.mjs";
import { EYE_HEIGHT, SPAWN_X, SPAWN_Z, PITCH_CLAMP } from "../mineworld/src/config.js";

// The aim outline colour: the hook reports the token value, so the proof
// reads the same token file the product reads (tokens.js lowercases it).
const TOKENS_CSS = readFileSync(new URL("../mineworld/style/tokens.css", import.meta.url), "utf8");
const AIM_TOKEN = /--color-aim\s*:\s*(#[0-9a-fA-F]{6})/.exec(TOKENS_CSS)[1].toLowerCase();

// The refused-run seam (shell-isolation.test.mjs reads the same one for
// the shell suite): one whole run behaves like the browser that refuses
// the pointer lock. The break/place proofs gate on the phase, so the run
// is identical either way (docs/DECISIONS.md).
const REFUSE_LOCK = process.env.MW_REFUSE_POINTER_LOCK === "1";

function refusePointerLock() {
  window.__nativeRequestPointerLock = HTMLCanvasElement.prototype.requestPointerLock;
  HTMLCanvasElement.prototype.requestPointerLock = function () {
    return Promise.reject(new DOMException("refused for the test", "NotAllowedError"));
  };
}

// The shared scenario state the sequential tests build up.
let session;
let pair = null; // the adjacent equal-height column pair the proofs drive
let countsBefore = null; // the per-type counts recorded before the break

// Yaw/pitch that aim the camera from (ex, ey, ez) at (tx, ty, tz), the
// product's own FPS convention (forward = (-sin yaw cos pitch, sin pitch,
// -cos yaw cos pitch)).
function aimAngles(ex, ey, ez, tx, ty, tz) {
  const dx = tx - ex;
  const dy = ty - ey;
  const dz = tz - ez;
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.asin(dy / Math.hypot(dx, dy, dz)),
  };
}

// Poses the body and waits until physics has settled on it (grounded) and
// two frames have rendered — the ticket's "gravity is already resolved
// before the click, so the aim ray cannot drift".
async function poseAndSettle(pose) {
  await session.page.evaluate((p) => window.mineworld.pose(p), pose);
  await session.page.waitForFunction(() => window.mineworld.grounded === true, {
    timeout: 10_000,
    polling: 50,
  });
  const f0 = await session.page.evaluate(() => window.mineworld.frames());
  await session.page.waitForFunction((n) => window.mineworld.frames() >= n + 2, {
    timeout: 15_000,
    polling: 50,
  }, f0);
}

// The column heights the proofs need, derived from the grid at run time.
async function columnHeights(cells) {
  return session.page.evaluate((cols) => {
    const mw = window.mineworld;
    return cols.map(([x, z]) => {
      let y = 0;
      while (y < 40 && mw.get(x, y, z) !== "air") y++;
      return y;
    });
  }, cells);
}

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  session = await createWorldSession({ width: 900, height: 540 });
  if (REFUSE_LOCK) await session.page.evaluateOnNewDocument(refusePointerLock);
  // The isolation launcher (break-place-isolation.test.mjs) reads this line
  // back from the child's output as its anti-vacuity check: a refused run
  // that never armed the seam would pass everything and prove nothing about
  // isolation (the shell-isolation.test.mjs pattern).
  if (REFUSE_LOCK) console.error("MW_REFUSE_POINTER_LOCK=1: the lock-refusal seam armed for this run");
  // Simulation-only run, like the movement and look suites: software GL
  // renders this world below one frame per second and every proof here is
  // state-based (the outline and the meshes are read through the hooks,
  // never through pixels). The frame loop, physics, input and hooks keep
  // running (main.js setPresentation, DECISIONS).
  await session.openWorld({ presentation: false });
  // The canvas press helper the proofs dispatch through: a synthetic
  // MouseEvent on the canvas element, so every proof rides the product's
  // own listener path.
  await session.page.evaluate(() => {
    window.__press = (button) => {
      const canvas = document.getElementById("scene");
      canvas.dispatchEvent(new MouseEvent("mousedown", {
        button,
        bubbles: true,
        cancelable: true,
      }));
    };
  });
});

after(async () => {
  if (session) await session.close();
});

// --------------------------------------------------------------------------

// Criterion: "A click on the start screen ... does nothing." On a fresh
// load before the Play press, a dispatched canvas click changes neither
// counts() nor the grid, and nothing is aimed at while the world is
// frozen.
test("break-place: before Play, canvas clicks change neither the grid nor the counts", { skip: BROWSER_SKIP_REASON }, async () => {
  const before = await session.page.evaluate(() => {
    const mw = window.mineworld;
    const sample = [];
    for (const [x, z] of [[48, 48], [12, 12], [80, 20]]) {
      for (let y = 0; y < 6; y++) sample.push(mw.get(x, y, z));
    }
    return { phase: mw.phase, counts: mw.counts(), aim: mw.aim(), sample };
  });
  assert.equal(before.phase, "start", "the proof needs the fresh start screen");
  assert.equal(before.aim, null, "a frozen world aims at nothing");
  await session.page.evaluate(() => {
    window.__press(0);
    window.__press(2);
  });
  const after = await session.page.evaluate(() => {
    const mw = window.mineworld;
    const sample = [];
    for (const [x, z] of [[48, 48], [12, 12], [80, 20]]) {
      for (let y = 0; y < 6; y++) sample.push(mw.get(x, y, z));
    }
    return { counts: mw.counts(), aim: mw.aim(), sample };
  });
  assert.deepEqual(after.counts, before.counts, "a pre-Play click changed the counts");
  assert.deepEqual(after.sample, before.sample, "a pre-Play click changed the grid");
  assert.equal(after.aim, null, "a pre-Play click started an aim");
});

// Criterion: "A ray from the camera centre selects the first block within
// a named reach. The aimed block shows an outline in the outline token
// while aiming." and "while aiming, the hook reports the outline visible
// at the aimed cell in the outline token colour, and hidden when nothing
// is aimed at. Aiming at sky or at a block past the named reach selects
// nothing, and a click does nothing."
test("break-place: while aiming the hook reports the outline at the aimed cell in the aim token, hidden at nothing", { skip: BROWSER_SKIP_REASON }, async () => {
  await session.play();

  // Find an adjacent pair of equal-height columns away from the rim: the
  // player stands on one and aims at the top block of the other.
  pair = await session.page.evaluate(() => {
    const mw = window.mineworld;
    const h = (x, z) => {
      let y = 0;
      while (y < 40 && mw.get(x, y, z) !== "air") y++;
      return y;
    };
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let z = 8; z < 88; z++) {
      for (let x = 8; x < 88; x++) {
        const ha = h(x, z);
        if (ha < 4) continue; // headroom for the eye and the aim arc
        for (const [dx, dz] of dirs) {
          const bx = x + dx;
          const bz = z + dz;
          if (bx < 4 || bz < 4 || bx > 91 || bz > 91) continue;
          if (h(bx, bz) === ha) return { ax: x, az: z, bx, bz, dx, dz, h: ha };
        }
      }
    }
    return null;
  });
  assert.ok(pair, "the scan found no adjacent equal-height column pair");

  // Pose the player standing on column A, aiming at the top block of
  // column B (its centre). The arc passes over A's own top and enters B's
  // top cell through its top face — the block under the player is never
  // the target, so the break never drops the player.
  const eye = [pair.ax + 0.5, pair.h + EYE_HEIGHT, pair.az + 0.5];
  const target = [pair.bx + 0.5, pair.h - 0.5, pair.bz + 0.5];
  const angles = aimAngles(eye[0], eye[1], eye[2], target[0], target[1], target[2]);
  await poseAndSettle({ x: eye[0], y: pair.h, z: eye[2], yaw: angles.yaw, pitch: angles.pitch });

  const aim = await session.page.evaluate(() => window.mineworld.aim());
  assert.ok(aim, "aiming at the adjacent column's top block selected nothing");
  assert.equal(aim.visible, true, "the outline must report itself visible while aiming");
  assert.deepEqual([aim.x, aim.y, aim.z], [pair.bx, pair.h - 1, pair.bz],
    "the aim must select the top block of the adjacent column");
  assert.deepEqual([aim.nx, aim.ny, aim.nz], [0, 1, 0],
    "the ray must enter the top block through its top face");
  assert.equal(aim.color, AIM_TOKEN, "the outline colour must be the --color-aim token");

  // Aiming at sky: the pose points straight up (the pitch clamp), the ray
  // meets nothing, and a click in that state does nothing. Pose, read and
  // click happen in ONE evaluate — no frame can interrupt the task.
  const sky = await session.page.evaluate(([ax, az, h, yaw, clamp]) => {
    const mw = window.mineworld;
    mw.pose({ x: ax + 0.5, y: h, z: az + 0.5, yaw, pitch: clamp });
    const aimUp = mw.aim();
    const countsUp = mw.counts();
    window.__press(0);
    return { aimUp, countsUp, countsAfter: mw.counts() };
  }, [pair.ax, pair.az, pair.h, angles.yaw, PITCH_CLAMP]);
  assert.equal(sky.aimUp, null, "aiming at sky must select nothing");
  assert.deepEqual(sky.countsAfter, sky.countsUp, "a click at sky changed the counts");

  // Past the reach: an eye high above every column, looking along the
  // horizon — no block lies within the reach, nothing is selected, and a
  // click does nothing. (The reach cut itself is pinned by aim.test.mjs.)
  const far = await session.page.evaluate(() => {
    const mw = window.mineworld;
    mw.pose({ x: 48.5, y: 40, z: 48.5, yaw: 0, pitch: 0 });
    const aimFar = mw.aim();
    const countsFar = mw.counts();
    window.__press(0);
    return { aimFar, countsFar, countsAfter: mw.counts() };
  });
  assert.equal(far.aimFar, null, "an eye past every block within the reach must select nothing");
  assert.deepEqual(far.countsAfter, far.countsFar, "a click past the reach changed the counts");
});

// Criterion: "Left click removes the aimed block. The grid, the block
// getter and counts() reflect the removal synchronously inside the click
// handler, before the next animation frame. The rendered meshes rebuild
// from the grid." and "After a break, the edit survives several rendered
// frames."
test("break-place: a left click breaks the aimed block synchronously, the edit survives frames, renderedCounts ties", { skip: BROWSER_SKIP_REASON }, async () => {
  assert.ok(pair, "the pair scan must have run");
  // Back to the standing pose on column A, aimed at B's top block.
  const eye = [pair.ax + 0.5, pair.h + EYE_HEIGHT, pair.az + 0.5];
  const target = [pair.bx + 0.5, pair.h - 0.5, pair.bz + 0.5];
  const angles = aimAngles(eye[0], eye[1], eye[2], target[0], target[1], target[2]);
  await poseAndSettle({ x: eye[0], y: pair.h, z: eye[2], yaw: angles.yaw, pitch: angles.pitch });

  countsBefore = await session.page.evaluate(() => window.mineworld.counts());

  // ONE evaluate: dispatch the left click, then read the grid and the
  // counts IN THE SAME TURN. The broken cell must already be empty — the
  // edit lands before the next animation frame.
  const broke = await session.page.evaluate(([bx, by, bz]) => {
    const mw = window.mineworld;
    window.__press(0);
    return { cell: mw.get(bx, by, bz), counts: mw.counts(), aim: mw.aim() };
  }, [pair.bx, pair.h - 1, pair.bz]);
  assert.equal(broke.cell, "air", "the broken cell must be empty in the same turn as the click");
  assert.equal(broke.counts.grass, countsBefore.grass - 1,
    "counts() must reflect the removal: one grass top block gone");
  assert.deepEqual([broke.aim.x, broke.aim.y, broke.aim.z], [pair.bx, pair.h - 2, pair.bz],
    "the aim must track the grid: the new top block is now the first hit");

  // Several rendered frames follow; the edit survives them, and the
  // rendered meshes tie to the grid: renderedCounts() (read back from the
  // merged geometry) equals counts() — a stale mesh fails here.
  const f0 = await session.page.evaluate(() => window.mineworld.frames());
  await session.page.waitForFunction((n) => window.mineworld.frames() >= n + 3, {
    timeout: 15_000,
    polling: 50,
  }, f0);
  const survived = await session.page.evaluate(([bx, by, bz]) => {
    const mw = window.mineworld;
    return { cell: mw.get(bx, by, bz), counts: mw.counts(), rendered: mw.renderedCounts() };
  }, [pair.bx, pair.h - 1, pair.bz]);
  assert.equal(survived.cell, "air", "the edit must survive rendered frames");
  assert.deepEqual(survived.counts, broke.counts, "the counts drifted across rendered frames");
  assert.deepEqual(survived.rendered, survived.counts,
    "renderedCounts() must tie to counts(): the meshes rebuild from the grid");
});

// Criterion: "Right click places the selected block type on the clicked
// face. The selected type lives in the block-state module with the named
// default grass." The place lands on the exposed face of the adjacent
// column — the top face of the block under the broken one — at a cell the
// break did not touch. "Right click always suppresses the browser context
// menu."
test("break-place: a right click places the selected default type on the exposed face, and contextmenu is suppressed", { skip: BROWSER_SKIP_REASON }, async () => {
  assert.ok(pair && countsBefore, "the break proof must have run");
  // Move to stand on B's new top block and aim back at A's top block:
  // the face the placement anchors to is exposed, and the placement cell
  // sits above A's top — a different cell from the broken one.
  const backEye = [pair.bx + 0.5, pair.h - 1 + EYE_HEIGHT, pair.bz + 0.5];
  const backTarget = [pair.ax + 0.5, pair.h - 0.5, pair.az + 0.5];
  const back = aimAngles(backEye[0], backEye[1], backEye[2], backTarget[0], backTarget[1], backTarget[2]);
  await poseAndSettle({
    x: backEye[0], y: pair.h - 1, z: backEye[2], yaw: back.yaw, pitch: back.pitch,
  });

  const aim = await session.page.evaluate(() => window.mineworld.aim());
  assert.ok(aim, "standing on B's new top must aim at A's top block");
  assert.deepEqual([aim.x, aim.y, aim.z], [pair.ax, pair.h - 1, pair.az],
    "the aim must select A's top block");
  assert.deepEqual([aim.nx, aim.ny, aim.nz], [0, 1, 0],
    "the placement must anchor to the top face");

  // ONE evaluate: dispatch the right click, then read the placement cell
  // and the counts in the same turn.
  const placed = await session.page.evaluate(([ax, ay, az]) => {
    const mw = window.mineworld;
    window.__press(2);
    return { cell: mw.get(ax, ay, az), counts: mw.counts() };
  }, [pair.ax, pair.h, pair.az]);
  assert.equal(placed.cell, "grass",
    "the placed cell must hold the selected default type (grass)");
  assert.notDeepEqual([pair.ax, pair.h, pair.az], [pair.bx, pair.h - 1, pair.bz],
    "the proof needs the placed cell distinct from the broken one");
  assert.equal(placed.counts.grass, countsBefore.grass,
    "the counts must balance: one block broken, one placed");

  // A rendered frame follows the edit; the meshes tie to the grid again.
  const f0 = await session.page.evaluate(() => window.mineworld.frames());
  await session.page.waitForFunction((n) => window.mineworld.frames() >= n + 2, {
    timeout: 15_000,
    polling: 50,
  }, f0);
  const tied = await session.page.evaluate(() => {
    const mw = window.mineworld;
    return { counts: mw.counts(), rendered: mw.renderedCounts() };
  });
  assert.deepEqual(tied.rendered, tied.counts,
    "renderedCounts() must tie to counts() after the place");

  // "Right click always suppresses the browser context menu" — during
  // play too.
  const prevented = await session.page.evaluate(() => {
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    document.getElementById("scene").dispatchEvent(event);
    return event.defaultPrevented;
  });
  assert.equal(prevented, true, "a cancelable contextmenu on the canvas must come back defaultPrevented");
});

// Criterion: "Placement is refused when the new block would overlap the
// player box." Looking steeply down from the pose above, the ray meets the
// block under the player's feet; the face-adjacent cell is inside the
// player box, and the right click must change nothing.
test("break-place: placement inside the player box is refused", { skip: BROWSER_SKIP_REASON }, async () => {
  assert.ok(pair, "the pair scan must have run");
  const backEye = [pair.bx + 0.5, pair.h - 1 + EYE_HEIGHT, pair.bz + 0.5];
  const back = aimAngles(backEye[0], backEye[1], backEye[2], pair.ax + 0.5, pair.h - 0.5, pair.az + 0.5);
  await poseAndSettle({ x: backEye[0], y: pair.h - 1, z: backEye[2], yaw: back.yaw, pitch: -1.396 });

  const player = await session.page.evaluate(() => window.mineworld.player);
  const countsPrior = await session.page.evaluate(() => window.mineworld.counts());
  // The premise: the feet rest on B's new top (its cell below), and the
  // steep ray meets that same cell — the block under the player.
  assert.ok(Math.abs(player.y - (pair.h - 1)) < 0.05, "the player must stand on B's new top");
  const aim = await session.page.evaluate(() => window.mineworld.aim());
  assert.ok(aim, "the steep aim must select something");
  assert.deepEqual([aim.x, aim.y, aim.z], [pair.bx, pair.h - 2, pair.bz],
    "the steep ray must meet the block under the player's feet");
  assert.deepEqual([aim.nx, aim.ny, aim.nz], [0, 1, 0],
    "the face-adjacent cell sits on the top face, inside the player box");

  const refused = await session.page.evaluate(([cx, cy, cz]) => {
    const mw = window.mineworld;
    window.__press(2);
    return { cell: mw.get(cx, cy, cz), counts: mw.counts() };
  }, [pair.bx, pair.h - 1, pair.bz]);
  assert.equal(refused.cell, "air", "a placement inside the player box must be refused");
  assert.deepEqual(refused.counts, countsPrior, "a refused placement must change no counts");
});

// Criterion: "Break and place act only during active play ... A click on
// the start screen or while any menu is open does nothing." (The start
// screen leg ran first, before Play.) With the pause menu open, a canvas
// click changes nothing, and the contextmenu stays suppressed.
test("break-place: with the pause menu open, canvas clicks change nothing and contextmenu stays suppressed", { skip: BROWSER_SKIP_REASON }, async () => {
  await session.page.keyboard.press("Escape");
  await session.page.waitForFunction(() => window.mineworld.phase === "paused", {
    timeout: 10_000,
    polling: 50,
  });
  assert.equal(await session.page.evaluate(() => document.getElementById("pause").hidden), false,
    "the pause menu must be open");

  const before = await session.page.evaluate(() => {
    const mw = window.mineworld;
    return { counts: mw.counts(), aim: mw.aim() };
  });
  assert.equal(before.aim, null, "a frozen-while-menu-open world aims at nothing");
  await session.page.evaluate(() => {
    window.__press(0);
    window.__press(2);
  });
  const after = await session.page.evaluate(() => {
    const mw = window.mineworld;
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    document.getElementById("scene").dispatchEvent(event);
    return { counts: mw.counts(), ctx: event.defaultPrevented };
  });
  assert.deepEqual(after.counts, before.counts, "a menu-open click changed the counts");
  assert.equal(after.ctx, true, "the contextmenu must stay suppressed with the menu open");

  await session.page.click("#resume");
  await session.page.waitForFunction(() => window.mineworld.phase === "playing", {
    timeout: 10_000,
    polling: 50,
  });
});

// Criterion: "This ticket adds a newWorld(seed) method ... It regenerates
// the terrain from the given seed, clears every edit and respawns the
// player." The broken cell holds a block again, the placed cell is empty,
// and the per-type counts return to the recorded values.
test("break-place: newWorld(seed) regenerates the terrain, clears the edits and respawns the player", { skip: BROWSER_SKIP_REASON }, async () => {
  assert.ok(pair && countsBefore, "the break and place proofs must have run");
  const regen = await session.page.evaluate(([bx, by, bz, ax, ay, az]) => {
    const mw = window.mineworld;
    const seed = mw.seed;
    mw.newWorld(seed); // the seed the hook reports: the same terrain, edits cleared
    return {
      seed,
      reported: mw.seed,
      broken: mw.get(bx, by, bz),
      placed: mw.get(ax, ay, az),
      counts: mw.counts(),
      phase: mw.phase,
    };
  }, [pair.bx, pair.h - 1, pair.bz, pair.ax, pair.h, pair.az]);
  assert.equal(regen.reported, regen.seed, "the hook must report the seed it regenerated with");
  assert.equal(regen.broken, "grass", "the broken cell must hold a block again");
  assert.equal(regen.placed, "air", "the placed cell must be empty: the edit is cleared");
  assert.deepEqual(regen.counts, countsBefore, "the per-type counts must return to the recorded values");
  assert.equal(regen.phase, "playing", "newWorld through the hook leaves the phase alone");

  // The player respawns on the spawn column.
  await session.page.waitForFunction(() => window.mineworld.grounded === true, {
    timeout: 10_000,
    polling: 50,
  });
  const [player, feet] = await Promise.all([
    session.page.evaluate(() => window.mineworld.player),
    columnHeights([[SPAWN_X, SPAWN_Z]]).then((h) => h[0]),
  ]);
  assert.ok(Math.abs(player.x - (SPAWN_X + 0.5)) < 0.01, "the respawn x must be the spawn column centre");
  assert.ok(Math.abs(player.z - (SPAWN_Z + 0.5)) < 0.01, "the respawn z must be the spawn column centre");
  assert.ok(Math.abs(player.y - feet) < 0.05, "the respawn feet must rest on the spawn column top");

  // The run left no page errors (the last proof of the session).
  assert.deepEqual(session.pageErrors, [], `page errors: ${session.pageErrors.join("; ")}`);
  assert.deepEqual(session.consoleErrors, [], `console errors: ${session.consoleErrors.join("; ")}`);
});
