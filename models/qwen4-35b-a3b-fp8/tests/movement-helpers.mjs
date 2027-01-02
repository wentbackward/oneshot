// movement-helpers.mjs — shared proof kit for the two first-person suites
// (ticket #305, review round 1 should-fix 2): movement.test.mjs (walk, jump,
// collide, fall, stand, bounds) and look.test.mjs (look controls, pointer
// lock, the setView hook). It holds two families of helpers, both extracted
// from the single movement suite before it was split so each file sits well
// under the gate's 300 s per-file cap:
//
//   - the node-side terrain derivation: deriveDirections() walks the seeded
//     world with the product's own physics and names the hill sides, ledges
//     and open corridors around the spawn (ticket #305's spawn criterion).
//   - the page-side drivers: the hook readers, the wait-on-progress holders
//     and the phase/escape/fall watchers the browser proofs drive with.
//
// Not a test file: the gate runs tests/*.test.mjs only. Hermetic: pure node,
// no browser of its own, nothing downloaded.

import {
  WORLD_SEED,
  SPAWN_X,
  SPAWN_Z,
  PLAYER_HALF_WIDTH,
  ARROW_TURN_SPEED,
} from "../mineworld/src/config.js";
import { createWorld, heightAt, GRID, ROWS, AIR } from "../mineworld/src/world.js";
import { createPlayer } from "../mineworld/src/player.js";

export const DEG = Math.PI / 180;
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- the seeded height field, the same one the product builds -------------
// The product builds the seeded field through createWorld, whose morphology
// passes (damping, opening, pocket fill, median) are part of what ships: the
// helpers read the shaped world so derivations and spawn feet agree with the
// page instead of with the pre-morphology noise.
const WORLD = createWorld(WORLD_SEED);
export const H = (x, z) => {
  let y = 0;
  while (y < ROWS && WORLD.cell(x, y, z) !== AIR) y++;
  return y;
};
export const SPAWN_FEET = H(SPAWN_X, SPAWN_Z);
export const CENTER = { x: SPAWN_X + 0.5, z: SPAWN_Z + 0.5 };

// The game yaw a math-convention angle corresponds to: forward(yaw) is
// (-sin yaw, -cos yaw), so yaw = atan2(-cos a, -sin a).
export const yawOfAngle = (angleDeg) =>
  Math.atan2(-Math.cos(angleDeg * DEG), -Math.sin(angleDeg * DEG));

// Angular distance, wrapped to [-pi, pi].
export function angleDelta(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

// The nearest world edge and the direction that leaves the spawn fastest.
export function findNearestEdge() {
  const dLeft = CENTER.x;
  const dRight = GRID - CENTER.x;
  const dBack = CENTER.z;
  const dFore = GRID - CENTER.z;
  const best = Math.min(dLeft, dRight, dBack, dFore);
  if (best === dLeft) return { angle: 180, distance: dLeft };
  if (best === dRight) return { angle: 0, distance: dRight };
  if (best === dBack) return { angle: 270, distance: dBack };
  return { angle: 90, distance: dFore };
}

// A slope neighbour: the spawn column must stand on a slope, i.e. touch a
// column one or two blocks higher or lower. Round-3 remetric (ticket #335
// finding 8, written rationale in the PR note): the varied step field moved
// the spawn shelf edge from a one-block step to a two-block drop. Round-5
// code review correction: the neighbours [0,-2,0,0,0,0,0,-2] describe the
// PRE-shelf tree; the shipped tree's spawn measures [0,0,0,0,1,0,0,0] - the
// diagonal step the shelf carves - because the designed shelf replaced the
// accidental drop. The proof's target (gravity and collision holding a
// player on a slope edge for ten seconds) is unchanged: one-block steps win
// the search when the column has one.
export function findSlopeNeighbour() {
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const cx = SPAWN_X + dx;
    const cz = SPAWN_Z + dz;
    if (cx < 0 || cz < 0 || cx >= GRID || cz >= GRID) continue;
    const step = Math.abs(H(cx, cz) - SPAWN_FEET);
    if (step === 1 || step === 2) return { cx, cz, h: H(cx, cz) };
  }
  return null;
}

// --- the physics-derived directions ----------------------------------------

const DERIVE_DT = 1 / 40;
const DERIVE_SECONDS = 2.5;
// The face() tolerance in radians: a direction counts only when the walk
// survives this much yaw error on both sides.
const DERIVE_YAW_DELTA = 0.04;

// One simulated walk from the spawn, held forward for DERIVE_SECONDS. The
// outcome: STOP (motion dies against a face two or more blocks high, after
// at least 1.2 blocks of runway — a hill side), LEDGE (a fall of at least
// 1.5 blocks whose second half drops more than the first, landing on a
// block top — a drop to walk off), OPEN (at least 5.5 blocks travelled
// without stopping or falling — a walking corridor), or NONE.
function simulateDirection(isSolid, feet, bounds, yaw) {
  const player = createPlayer({
    isSolid,
    spawn: { x: CENTER.x, y: feet, z: CENTER.z, yaw },
    bounds,
  });
  const input = { forward: true, back: false, left: false, right: false, jump: false };
  const startX = player.state.x;
  const startZ = player.state.z;
  const recent = [];
  const windowLen = Math.round(0.4 / DERIVE_DT);
  const frames = Math.round(DERIVE_SECONDS / DERIVE_DT);
  let airFrom = null;
  const fall = [];

  for (let f = 0; f < frames; f++) {
    player.update(DERIVE_DT, input);
    const s = player.state;
    recent.push([s.x, s.z]);
    if (recent.length > windowLen) recent.shift();
    // A stall: barely moved in the last 0.4 s while walking forward.
    if (f > Math.round(0.6 / DERIVE_DT) && recent.length === windowLen) {
      const [ax, az] = recent[0];
      // A creeping slide into the bottom of a dip (a tenth of a block over
      // the whole window) is a stall as far as the walker is concerned: a
      // walking pace moves several times that per window, so anything an
      // order of magnitude slower read the hill side as "still moving"
      // and fell out of the simulation as NONE.
      if (Math.hypot(s.x - ax, s.z - az) < 0.2) {
        const travel = Math.hypot(s.x - startX, s.z - startZ);
        // Confirm the wall: the chest cell ahead is solid and the column
        // stands above the feet — a hill side, not a dip.
        const fx = -Math.sin(s.yaw);
        const fz = -Math.cos(s.yaw);
        const cx = Math.floor(s.x + fx * 0.6);
        const cz = Math.floor(s.z + fz * 0.6);
        let top = 0;
        for (let y = 0; y < ROWS; y++) if (isSolid(cx, y, cz)) top = y + 1;
        if (travel >= 1.2 && isSolid(cx, Math.floor(s.y + 0.9), cz) && top >= s.y + 1) {
          return { kind: "STOP", travel };
        }
        return { kind: "NONE" };
      }
    }
    // Fall segments: the airborne stretches and their drops.
    if (!s.grounded) {
      if (airFrom === null) {
        airFrom = s.y;
        fall.length = 0;
        fall.push({ t: f * DERIVE_DT * 1000, y: s.y });
      } else {
        fall.push({ t: f * DERIVE_DT * 1000, y: s.y });
      }
    } else if (airFrom !== null) {
      const drop = airFrom - s.y;
      if (drop >= 1.5 && fall.length >= 4) {
        const mid = (fall[0].t + fall.at(-1).t) / 2;
        const firstHalf = fall.filter((q) => q.t <= mid);
        const secondHalf = fall.filter((q) => q.t > mid);
        if (firstHalf.length >= 2 && secondHalf.length >= 2) {
          const dropA = firstHalf[0].y - firstHalf.at(-1).y;
          const dropB = firstHalf.at(-1).y - fall.at(-1).y;
          const onPlane = Math.abs(s.y - Math.round(s.y)) <= 0.02;
          const below = isSolid(Math.floor(s.x), Math.round(s.y) - 1, Math.floor(s.z));
          if (dropB > dropA * 1.3 && onPlane && below) return { kind: "LEDGE", drop };
        }
      }
      airFrom = null;
    }
  }

  const travel = Math.hypot(player.state.x - startX, player.state.z - startZ);
  return { kind: travel >= 5.5 ? "OPEN" : "NONE", travel };
}

// Walks the spawn in 16 directions, each at three yaws: the exact angle and
// +- the face() tolerance. A direction counts only when all three runs
// agree on the outcome — the terrain is not translation-invariant, so a
// feature that only exists at the exact angle (a fall caught by one column
// instead of its neighbour, a corridor clipped by a corner) would fail the
// browser proof, which walks through the real arrow keys with a real
// tolerance. The agreed metric is the worst of the three runs.
export function deriveDirections() {
  const world = createWorld(WORLD_SEED);
  const isSolid = (x, y, z) => world.cell(x, y, z) !== AIR;
  let feet = 0;
  for (let y = ROWS - 1; y >= 0; y--) {
    if (isSolid(SPAWN_X, y, SPAWN_Z)) {
      feet = y + 1;
      break;
    }
  }
  const bounds = {
    minX: PLAYER_HALF_WIDTH,
    maxX: GRID - PLAYER_HALF_WIDTH,
    minZ: PLAYER_HALF_WIDTH,
    maxZ: GRID - PLAYER_HALF_WIDTH,
  };
  const stops = [];
  const ledges = [];
  const opens = [];

  for (let i = 0; i < 16; i++) {
    const angle = i * 22.5;
    const yaw = yawOfAngle(angle);
    const runs = [-DERIVE_YAW_DELTA, 0, DERIVE_YAW_DELTA].map((d) =>
      simulateDirection(isSolid, feet, bounds, yaw + d));
    const kind = runs[0].kind;
    if (kind === "NONE" || runs.some((r) => r.kind !== kind)) continue; // mixed band: no proof
    if (kind === "STOP") stops.push({ angle, travel: Math.min(...runs.map((r) => r.travel)) });
    else if (kind === "LEDGE") ledges.push({ angle, drop: Math.min(...runs.map((r) => r.drop)) });
    else if (kind === "OPEN") opens.push({ angle, travel: Math.min(...runs.map((r) => r.travel)) });
  }
  return { stops, ledges, opens };
}

// --- page-side helpers -----------------------------------------------------

// Installed once after load: a per-frame watcher that flags any phase (the
// player box overlapping a solid cell) or escape (leaving the world
// bounds), and a fall recorder that keeps the airborne segments of the
// player's falls with timestamps, so the tests can prove the fall
// accelerates. Both run on requestAnimationFrame only.
export function installMovementWatchers(cfg) {
  window.__watch = { phased: false, escaped: false };
  window.__fallRecord = { active: false, segments: [], cur: null };
  const solid = (x, y, z) => window.mineworld.get(x, y, z) !== "air";
  const inWorld = (x, y, z) =>
    x >= 0.25 && x <= cfg.grid - 0.25 && z >= 0.25 && z <= cfg.grid - 0.25 && y >= -0.1;
  const tickWatch = () => {
    const mw = window.mineworld;
    const { x, y, z } = mw.player;
    if (!inWorld(x, y, z)) window.__watch.escaped = true;
    const hw = cfg.halfWidth - 0.01;
    for (const dy of [0.05, 0.9, 1.75]) {
      for (const dx of [-hw, 0, hw]) {
        for (const dz of [-hw, 0, hw]) {
          if (solid(Math.floor(x + dx), Math.floor(y + dy), Math.floor(z + dz))) {
            window.__watch.phased = true;
          }
        }
      }
    }
    requestAnimationFrame(tickWatch);
  };
  requestAnimationFrame(tickWatch);
  const tickFall = () => {
    const rec = window.__fallRecord;
    if (rec.active) {
      const mw = window.mineworld;
      const s = { t: performance.now(), y: mw.player.y, grounded: mw.grounded };
      if (!s.grounded) {
        if (!rec.cur) rec.cur = { samples: [s] };
        else rec.cur.samples.push(s);
      } else if (rec.cur) {
        rec.cur.samples.push(s); // the landing frame closes the segment
        rec.segments.push(rec.cur);
        rec.cur = null;
      }
    }
    requestAnimationFrame(tickFall);
  };
  requestAnimationFrame(tickFall);
  window.__startFall = () => {
    window.__fallRecord.segments = [];
    window.__fallRecord.cur = null;
    window.__fallRecord.active = true;
  };
  window.__stopFall = () => {
    window.__fallRecord.active = false;
  };
}

export async function readState(page) {
  return page.evaluate(() => {
    const mw = window.mineworld;
    return {
      x: mw.player.x,
      y: mw.player.y,
      z: mw.player.z,
      yaw: mw.yaw,
      pitch: mw.pitch,
      grounded: mw.grounded,
      locked: mw.locked,
      frames: mw.frames(),
    };
  });
}

export async function settle(page) {
  await page.waitForFunction(() => window.mineworld.grounded === true, { timeout: 8000, polling: 50 });
  await sleep(200); // a few rendered frames at the settled spot
}

export async function respawn(page) {
  await page.evaluate(() => window.mineworld.respawn());
  await settle(page);
}

export async function readFlags(page) {
  return page.evaluate(() => ({ ...window.__watch }));
}

// Turn with the arrow keys until the hook yaw reaches the target (the
// product's fallback look control — the same keys a player without pointer
// lock would use). The pulse is sized from the turn speed minus a margin,
// so each iteration lands just short of the target and converges instead
// of ringing around it; converges within the tolerance or fails loudly.
export async function face(page, targetYaw, tolerance = 0.03, timeoutMs = 8000) {
  const t0 = Date.now();
  let held = null;
  const release = async () => {
    if (held) {
      await page.keyboard.up(held);
      held = null;
    }
  };
  try {
    while (Date.now() - t0 < timeoutMs) {
      const { yaw } = await readState(page);
      const d = angleDelta(targetYaw, yaw);
      if (Math.abs(d) <= tolerance) {
        await release();
        return;
      }
      const want = d > 0 ? "ArrowLeft" : "ArrowRight"; // left turns yaw up
      if (held !== want) {
        await release();
        await page.keyboard.down(want);
        held = want;
      }
      // Pulse for the remaining time minus a 20 ms margin: the next poll
      // finds the yaw just short of the target and finishes the turn.
      const pulse = Math.min(400, Math.max(8, (Math.abs(d) / ARROW_TURN_SPEED) * 1000 - 20));
      await sleep(pulse);
    }
  } finally {
    await release();
  }
  throw new Error(`face(): yaw did not converge to ${targetYaw.toFixed(2)} within ${timeoutMs} ms`);
}

export async function holdKey(page, code, ms) {
  await page.keyboard.down(code);
  const t0 = Date.now();
  await sleep(ms);
  await page.keyboard.up(code);
  return Date.now() - t0;
}

// Holds a key until the player has travelled at least minBlocks (or the
// budget expires). Progress-based: the hold ends on the distance, not on a
// clock, so a starved machine stretches the wall time but never the result.
export async function holdUntilTravel(page, code, minBlocks, budgetMs) {
  await page.keyboard.down(code);
  const t0 = Date.now();
  const p0 = await readState(page);
  let p1 = p0;
  while (Date.now() - t0 < budgetMs) {
    await sleep(100);
    p1 = await readState(page);
    if (Math.hypot(p1.x - p0.x, p1.z - p0.z) >= minBlocks) break;
  }
  await page.keyboard.up(code);
  return { p0, p1, elapsedMs: Date.now() - t0 };
}

// Holds a key until the player stops making progress — a stall: at least
// one frame elapsed between the polls AND (the player barely moved, or,
// when edgeDist is given, the distance to the world edge stopped shrinking).
// The edge-progress form matters at the world bounds: the bounds clamp holds
// the player against the edge while a residual sideways drift keeps the total
// motion above the stall threshold, and "no closer to the edge" is the honest
// reading of "kept inside". The frame check matters too: between frames on a
// starved machine the player legitimately does not move, and that is not a
// stall. The two final samples bracket the stop so the caller can measure
// the creep.
export async function holdUntilStalled(page, code, budgetMs, edgeDist = null) {
  await page.keyboard.down(code);
  const t0 = Date.now();
  let prev = await readState(page);
  let stalledMs = null;
  while (Date.now() - t0 < budgetMs) {
    await sleep(500);
    const s = await readState(page);
    const framesAdvanced = s.frames - prev.frames >= 1;
    const moved = Math.hypot(s.x - prev.x, s.z - prev.z);
    const noProgress = moved < 0.05 || (edgeDist !== null && edgeDist(prev) - edgeDist(s) < 0.02);
    if (framesAdvanced && noProgress) {
      stalledMs = Date.now() - t0;
      prev = s;
      break;
    }
    prev = s;
  }
  await sleep(300);
  const pA = await readState(page);
  await sleep(400);
  const pB = await readState(page);
  await page.keyboard.up(code);
  return { pA, pB, stalledMs };
}
