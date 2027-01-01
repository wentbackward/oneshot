// movement.test.mjs — ticket #305: walk, jump and collide in first person.
// Part 1 of the two first-person suites (review round 1, should-fix 2):
// this file holds the locomotion and collision proofs — walk, jump, hill
// side, ledge fall and world bounds. Part 2 is look.test.mjs: the look
// controls, the pointer lock and the ten-second stand. The split keeps each
// file well under the gate's 300 s per-file cap under load (the #304 split
// precedent): the locomotion budgets stretch under starvation, so this file
// carries no fixed-cost proof.
//
// The shared proof kit — the terrain derivation that names the hill sides,
// ledges and corridors around the spawn, the page-side drivers and the
// watchers — lives in movement-helpers.mjs. The proofs drive the real
// product through its controls (keyboard, mouse, canvas click) and read
// the state back through the window.mineworld hook.
//
// The geometry the proofs need (hill side, ledge, open corridors) is derived
// before the browser runs: deriveDirections() walks the seeded world in 16
// directions — each at three yaws spanning the face() tolerance — with the
// SAME physics module the product runs (node-side, no browser), and keeps a
// direction only when all three walks agree. That derivation IS the ticket's
// spawn criterion proved: the chosen constants place a hill side and a
// ledge within a short walk, robust to the yaw error of the real controls,
// and the browser proofs below then drive the real product through the real
// controls along those directions. A ray-only search cannot prove this: the
// 0.6-wide box clips corners and feeder steps the centre ray never sees,
// and the terrain beside a path decides which column catches a fall.
//
// Hermetic: a local static server on an ephemeral port, the system Chrome
// binary, nothing downloaded at run time. Run from the sandbox folder:
//   node tests/movement.test.mjs
//
// Starvation resistance: this box is shared and its load spikes, and a
// starved headless Chrome delivers animation frames at a fraction of a
// second each. Every proof here therefore waits on PROGRESS (blocks
// travelled, a stall, a rise, a landing) with a budget, never on a fixed
// sleep, and every in-page waitForFunction polls on a timer (polling: 50),
// not on rAF, which starves with the frames. On a healthy machine the
// budgets are never felt; under starvation they stretch the wall clock but
// never the physics — and a proof that needs more than its budget fails
// honestly instead of hanging the gate.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createWorldSession, BROWSER_SKIP_REASON } from "./world-harness.mjs";
import {
  SPAWN_YAW_DEGREES,
  PLAYER_HALF_WIDTH,
} from "../mineworld/src/config.js";
import { GRID } from "../mineworld/src/world.js";
import {
  SPAWN_FEET,
  CENTER,
  yawOfAngle,
  angleDelta,
  findNearestEdge,
  deriveDirections,
  installMovementWatchers,
  readState,
  settle,
  respawn,
  readFlags,
  face,
  holdUntilTravel,
  holdUntilStalled,
  sleep,
} from "./movement-helpers.mjs";

const SPAWN_YAW = SPAWN_YAW_DEGREES * (Math.PI / 180);

// --- session ---------------------------------------------------------------

let session;
let features;

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  features = deriveDirections();
  // The ticket's spawn criterion, proved: a hill side and a ledge within a
  // short walk, plus two open corridors at least 45 degrees apart.
  assert.ok(features.stops.length >= 1, "the chosen spawn must place a hill side within a short walk");
  assert.ok(features.ledges.length >= 1, "the chosen spawn must place a ledge within a short walk");
  assert.ok(features.opens.length >= 2, "the chosen spawn must offer two open walking directions");
  let widest = 0;
  for (let i = 0; i < features.opens.length; i++) {
    for (let j = i + 1; j < features.opens.length; j++) {
      const sep = Math.min(
        Math.abs(features.opens[i].angle - features.opens[j].angle),
        360 - Math.abs(features.opens[i].angle - features.opens[j].angle),
      );
      widest = Math.max(widest, sep);
    }
  }
  assert.ok(widest >= 45, "the two open corridors must differ by at least 45 degrees");
  session = await createWorldSession({ width: 800, height: 500 });
  // Simulation-only run: software GL renders this world at ~0.3 fps (2048
  // shadows, 4x MSAA, bloom), and every proof here is time-based. The
  // frame loop, physics, input and hooks keep running; only the composer
  // render is skipped (main.js setPresentation, recorded in DECISIONS).
  await session.openWorld({ presentation: false });
  // Ticket 306: the simulation is frozen until Play. Every proof below
  // drives the body, so the suite enters the world through the real start
  // screen first (the harness clicks #play and waits for the phase flip).
  await session.play();
  await session.page.evaluate(installMovementWatchers, {
    halfWidth: PLAYER_HALF_WIDTH,
    grid: GRID,
  });
  await settle(session.page);
});

after(async () => {
  if (session) await session.close();
});

// --- the proofs ------------------------------------------------------------

// Criterion: "The hook exposes yaw, pitch, grounded, locked and the player
// position (x, y, z) for these proofs."
test("hook: exposes yaw, pitch, grounded, locked and the player position", { skip: BROWSER_SKIP_REASON }, async () => {
  const s = await readState(session.page);
  for (const k of ["x", "y", "z", "yaw", "pitch"]) {
    assert.equal(typeof s[k], "number", `hook field ${k} must be a number`);
  }
  assert.equal(typeof s.grounded, "boolean");
  assert.equal(typeof s.locked, "boolean");
  assert.equal(s.grounded, true, "the player rests on the terrain at load");
  assert.ok(Math.abs(s.y - SPAWN_FEET) <= 0.05, "the player spawns on the spawn column top");
  assert.ok(Math.abs(s.x - CENTER.x) <= 0.05 && Math.abs(s.z - CENTER.z) <= 0.05,
    "the player spawns at the spawn column centre");
  assert.ok(Math.abs(angleDelta(s.yaw, SPAWN_YAW)) <= 0.05, "the spawn yaw is the named constant");
});

// Criterion: "holding W travels at least 4 blocks within a 3 s window."
// The 3 s window itself is pinned on the node side (config.test.mjs:
// WALK_SPEED * 3 >= 4); this proof drives the real control and measures
// the distance in the running product.
test("walk: holding W travels at least four blocks within a three second window", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await respawn(page);
  // The open corridor closest to the spawn facing.
  const best = features.opens.reduce((a, b) =>
    Math.abs(angleDelta(yawOfAngle(a.angle), SPAWN_YAW)) <
    Math.abs(angleDelta(yawOfAngle(b.angle), SPAWN_YAW)) ? a : b);
  await face(page, yawOfAngle(best.angle));
  // The ticket's window is three seconds of held walking; on a healthy
  // machine four blocks take about one second. The budget only stretches
  // the wall clock when the machine starves the frame loop — the physics
  // distance is what the criterion measures.
  const run = await holdUntilTravel(page, "KeyW", 4, 12000);
  const travelled = Math.hypot(run.p1.x - run.p0.x, run.p1.z - run.p0.z);
  assert.ok(travelled >= 4, `travelled ${travelled.toFixed(2)} blocks in ${run.elapsedMs} ms, want at least 4`);
  assert.deepEqual(await readFlags(page), { phased: false, escaped: false },
    "the walk must never phase through a block nor leave the world");
});

// Criterion: "Space jumps when grounded." The jump rises, gravity brings
// the player back, and the landing is on the same surface.
test("jump: space rises off the ground and lands back on the surface", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await respawn(page);
  const s0 = await readState(page);
  assert.equal(s0.grounded, true);
  // Hold space until the rise shows: the hold spans at least one frame even
  // when the machine starves the loop to a frame per seconds.
  await page.keyboard.down("Space");
  let rose = true;
  try {
    await page.waitForFunction((y0) => window.mineworld.player.y > y0 + 0.15, { timeout: 4000, polling: 50 }, s0.y);
  } catch {
    rose = false;
  }
  await page.keyboard.up("Space");
  assert.ok(rose, "space did not lift the player off the ground");
  // Then track the apex until the landing.
  let highest = s0.y;
  const deadline = Date.now() + 6000;
  for (;;) {
    const s = await readState(page);
    highest = Math.max(highest, s.y);
    if (s.grounded) break;
    assert.ok(Date.now() < deadline, "the jump did not land within 6 s");
    await sleep(40);
  }
  assert.ok(highest >= s0.y + 0.8, `the jump rose ${(highest - s0.y).toFixed(2)}, want at least 0.8`);
  const s1 = await readState(page);
  assert.ok(Math.abs(s1.y - s0.y) <= 0.25, `landed at ${s1.y.toFixed(2)}, started at ${s0.y.toFixed(2)}`);
  assert.deepEqual(await readFlags(page), { phased: false, escaped: false });
});

// Criterion: "Walking into a hill side stops horizontal motion." The player
// walks into the hill side the derivation names and stops against it, never
// phasing through.
test("collide: walking into a hill side stops horizontal motion", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await respawn(page);
  // The longest runway to a stop: the most convincing hill-side walk.
  const hill = features.stops.reduce((a, b) => (b.travel > a.travel ? b : a));
  await face(page, yawOfAngle(hill.angle));
  const p0 = await readState(page);
  // Walk until the hill side stops the player, then bracket the stop: the
  // walk must be fully halted, not merely slow.
  const run = await holdUntilStalled(page, "KeyW", 12000);
  assert.ok(run.stalledMs !== null,
    `the walk into the hill side never stopped within 12 s (ran ${Math.hypot(run.pB.x - p0.x, run.pB.z - p0.z).toFixed(2)} blocks)`);
  const creep = Math.hypot(run.pB.x - run.pA.x, run.pB.z - run.pA.z);
  const advance = Math.hypot(run.pB.x - p0.x, run.pB.z - p0.z);
  assert.ok(advance >= 0.25, `the player advanced only ${advance.toFixed(2)} toward the hill`);
  assert.ok(creep <= 0.08, `horizontal motion did not stop: crept ${creep.toFixed(3)} in 0.6 s`);
  // The cell in front of the chest is the hill side: solid, and the column
  // stands above the feet — a wall, not a dip.
  const front = await page.evaluate(() => {
    const mw = window.mineworld;
    const fx = -Math.sin(mw.yaw);
    const fz = -Math.cos(mw.yaw);
    const cx = Math.floor(mw.player.x + fx * 0.6);
    const cz = Math.floor(mw.player.z + fz * 0.6);
    let top = 0;
    for (let y = 0; y < 40; y++) if (mw.get(cx, y, cz) !== "air") top = y + 1;
    return { chest: mw.get(cx, Math.floor(mw.player.y + 0.9), cz), top, feet: mw.player.y };
  });
  assert.notEqual(front.chest, "air", "the cell in front of the chest must be solid");
  assert.ok(front.top >= front.feet + 1,
    `the blocking column top ${front.top} must stand above the feet ${front.feet.toFixed(2)}`);
  assert.deepEqual(await readFlags(page), { phased: false, escaped: false });
});

// Criterion: "Walking off a ledge falls and lands on a block top. During
// that fall, sample the hook y at two mid-air moments. Assert the second
// drop is larger than the first. This proves the fall accelerates under
// gravity."
test("fall: walking off a ledge lands on a block top and the fall accelerates", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  // The deepest ledge the derivation found first, then shallower ones: a
  // ledge the simulation reads as a drop can read on the page as a slope
  // the walker slides down without leaving the ground, so the proof walks
  // the pool in order and keeps the first edge that actually drops. The
  // criterion — leaving a ledge accelerates the fall onto a block top —
  // is unchanged; only the choice of edge is empirical.
  const ordered = [...features.ledges].sort((a, b) => b.drop - a.drop);
  const attempt = async (angle) => {
    await respawn(page);
    await page.evaluate(() => window.__startFall());
    await face(page, yawOfAngle(angle));
    await page.keyboard.down("KeyW");
    // Walk the whole derivation window, not just to the first landing: a
    // path can carry a shallow stumble onto a bench and the true ledge drop
    // a few blocks beyond it. Holding through the window lets the recorder
    // capture every airborne stretch, and the deepest segment is the ledge.
    await sleep(2600);
    await page.keyboard.up("KeyW");
    await sleep(150); // let the recorder close the landing frame
    await page.evaluate(() => window.__stopFall());
    const raw = await page.evaluate(() =>
      window.__fallRecord.segments.map((s) => s.samples.map((p) => [p.t, p.y, p.grounded])));
    // A fall can log as neighbouring segments when the grounded flag flickers
    // on the landing frame boundary: stitch segments whose gap is under 0.15 s
    // so the drop measures the whole fall, not one fragment of it.
    const segments = [];
    for (const seg of raw) {
      const prev = segments.at(-1);
      if (prev && seg.length && seg[0][0] - prev.at(-1)[0] < 0.15) {
        segments[segments.length - 1] = prev.concat(seg.filter((p) => !p[2]));
      } else segments.push(seg);
    }
    if (!segments.length) return null;
    const dropOf = (seg) => seg[0][1] - seg.at(-1)[1];
    const fall = segments.reduce((a, b) => (dropOf(b) > dropOf(a) ? b : a));
    const air = fall.filter(([, , g]) => !g);
    let landing = await readState(page);
    for (let i = 0; i < 10; i++) {
      await sleep(120);
      const next = await readState(page);
      if (Math.abs(next.y - landing.y) < 0.001 && Math.abs(next.x - landing.x) < 0.001 && Math.abs(next.z - landing.z) < 0.001) {
        landing = next;
        break;
      }
      landing = next;
    }
    const below = await page.evaluate(() => {
      const mw = window.mineworld;
      return mw.get(Math.floor(mw.player.x), Math.round(mw.player.y) - 1, Math.floor(mw.player.z));
    });
    return { drop: dropOf(fall), air, landing, below };
  };
  let won = null;
  let bestDrop = 0;
  for (const ledge of ordered) {
    const res = await attempt(ledge.angle);
    if (res && res.drop > bestDrop) bestDrop = res.drop;
    if (res && res.drop >= 1.5 && res.air.length >= 4) { won = res; break; }
  }
  assert.ok(won, `no ledge in the pool dropped far enough: best ${bestDrop.toFixed(2)} of 1.5`);
  const { drop, air, landing, below } = won;
  const t0 = air[0][0];
  const t1 = air.at(-1)[0];
  assert.ok(t1 - t0 >= 0.2, `the airborne window was ${(t1 - t0).toFixed(2)} s, want at least 0.2`);
  const mid = (t0 + t1) / 2;
  const firstHalf = air.filter((s) => s[0] <= mid);
  const secondHalf = air.filter((s) => s[0] > mid);
  assert.ok(firstHalf.length >= 2 && secondHalf.length >= 2, "both halves need samples");
  const dropA = firstHalf[0][1] - firstHalf.at(-1)[1];
  const dropB = firstHalf.at(-1)[1] - air.at(-1)[1];
  assert.ok(dropB > dropA * 1.3,
    `the second drop ${dropB.toFixed(3)} must exceed the first ${dropA.toFixed(3)}: the fall accelerates`);
  // The landing is on a block top: the feet sit on an integer plane and the
  // cell below is solid.
  assert.ok(Math.abs(landing.y - Math.round(landing.y)) <= 0.02,
    `landed at y=${landing.y.toFixed(3)}, not on a block top plane`);
  assert.notEqual(below, "air", "the cell below the landing must be solid");
  // The phase-invariance read the sibling proofs keep (walk, bounds): the
  // fall is still a walk off a ledge — it must never phase through a block
  // nor leave the world.
  assert.deepEqual(await readFlags(page), { phased: false, escaped: false },
    "the fall must never phase through a block nor leave the world");
});

// Criterion: "Holding W toward the world edge keeps the player inside the
// world bounds." The player walks at the nearest edge and is held inside:
// the watcher flags no escape, the player makes real progress toward the
// edge and is finally stopped by the world's own geometry.
test("bounds: holding W toward the world edge keeps the player inside the world", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await respawn(page);
  const edge = findNearestEdge();
  await face(page, yawOfAngle(edge.angle));
  const p0 = await readState(page);
  const edgeDist = (s) => {
    switch (edge.angle) {
      case 180: return s.x;
      case 0: return GRID - s.x;
      case 270: return s.z;
      default: return GRID - s.z;
    }
  };
  // Walk until the world's own geometry or the bounds clamp stops the
  // approach, then bracket the stop.
  const run = await holdUntilStalled(page, "KeyW", 12000, edgeDist);
  const pA = run.pA;
  const pB = run.pB;
  assert.ok(run.stalledMs !== null, "the edge walk never came to a stop");
  assert.deepEqual(await readFlags(page), { phased: false, escaped: false },
    "the walk must never leave the world bounds");
  assert.ok(edgeDist(pB) <= edgeDist(p0) - 2,
    `the player must approach the edge: ${edgeDist(p0).toFixed(2)} -> ${edgeDist(pB).toFixed(2)}`);
  const creep = Math.hypot(pB.x - pA.x, pB.z - pA.z);
  assert.ok(creep <= 0.15, `the player was not stopped at the edge: crept ${creep.toFixed(3)}`);
  for (const s of [pA, pB]) {
    assert.ok(s.x >= 0.25 && s.x <= GRID - 0.25 && s.z >= 0.25 && s.z <= GRID - 0.25,
      `the player left the world bounds at (${s.x.toFixed(2)}, ${s.z.toFixed(2)})`);
  }
});
