#!/usr/bin/env node
// ================================================================
// Unit tests — the terrain module (stillwater/src/terrain.js)
//
// Proves the pure terrain math (no WebGL, no clock, no network):
//  1. heightAt is a pure deterministic function of (x, z);
//  2. ground height varies across the world — span >= 5 m;
//  3. the lake basin centre sits below the token-file water level;
//  4. colorRamp returns an RGB tuple in [0, 1];
//  5. adjacent height bands differ visibly (euclidean > 0.15);
//  6. two sampled points whose heights agree but whose gradients differ
//     produce colours > 0.15 apart (a height-only colouring fails this).
//
// Run: node tests/terrain.test.mjs
// ================================================================
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let terrain = null;
let tokens = null;
let loadError = null;
try {
  terrain = await import(path.join(root, "stillwater/src/terrain.js"));
  tokens = (await import(path.join(root, "stillwater/src/tokens.js"))).tokens;
} catch (err) {
  loadError = err;
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok   - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}

function requireModules() {
  if (loadError) throw new Error(`terrain module did not load: ${loadError.message}`);
  assert.ok(terrain && typeof terrain === "object", "terrain module did not load");
  assert.equal(typeof terrain.heightAt, "function", "terrain module must export heightAt");
  assert.equal(typeof terrain.colorRamp, "function", "terrain module must export colorRamp");
  assert.equal(typeof terrain.slopeAt, "function", "terrain module must export slopeAt");
  assert.ok(tokens && typeof tokens === "object", "tokens module did not load");
}

function euclidean(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function sampleSlopes(points) {
  // points: [[x, z], ...] — returns [x, z, h, slope] rows
  return points.map(([x, z]) => [x, z, terrain.heightAt(x, z), terrain.slopeAt(x, z)]);
}

// 1. determinism ──────────────────────────────────────────────────────────────
check("heightAt is deterministic — same world point gives the same height", () => {
  requireModules();
  const h = terrain.heightAt(12.5, -8.25);
  assert.equal(terrain.heightAt(12.5, -8.25), h);
  assert.equal(terrain.heightAt(12.5, -8.25), h);
});

// 2. world variation ──────────────────────────────────────────────────────────
check("ground height varies across the world — spans at least 5 m", () => {
  requireModules();
  const { minX, maxX, minZ, maxZ } = tokens.world;
  let min = Infinity;
  let max = -Infinity;
  for (let x = minX; x <= maxX; x += 12) {
    for (let z = minZ; z <= maxZ; z += 12) {
      const h = terrain.heightAt(x, z);
      assert.ok(Number.isFinite(h), `heightAt(${x}, ${z}) must be finite, got ${h}`);
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }
  assert.ok(
    max - min >= 5,
    `heightAt across the world spans ${(max - min).toFixed(2)} m (min ${min.toFixed(2)}, max ${max.toFixed(2)}), expected >= 5 m`
  );
});

// 3. the lake basin ────────────────────────────────────────────────────────────
check("the lake basin centre sits below the lake water level", () => {
  requireModules();
  const { minX, maxX, minZ, maxZ, waterLevel } = tokens.lake;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const h = terrain.heightAt(cx, cz);
  assert.ok(
    h < waterLevel,
    `heightAt at lake centre (${cx}, ${cz}) is ${h.toFixed(3)} m, expected below the water level ${waterLevel.toFixed(3)} m`
  );
});

// 4. colour tuple ──────────────────────────────────────────────────────────────
check("colorRamp returns an RGB tuple with every component in [0, 1]", () => {
  requireModules();
  const samples = [
    [0.2, 0.0], [1.0, 0.3], [4.5, 0.7], [8.0, 0.15], [12.0, 1.4], [12.8, 0.2], [-1.0, 0.3], [13.5, 1.1],
  ];
  for (const [h, s] of samples) {
    const c = terrain.colorRamp(h, s);
    assert.ok(Array.isArray(c) && c.length === 3, `colorRamp(${h}, ${s}) must return an array of 3 components`);
    for (const v of c) {
      assert.ok(Number.isFinite(v) && v >= 0 && v <= 1, `colorRamp(${h}, ${s}) component ${v} must be in [0, 1]`);
    }
  }
});

// 5. adjacent height bands ─────────────────────────────────────────────────────
check("adjacent height bands produce visibly different colours (> 0.15)", () => {
  requireModules();
  // Four bands spread across the terrain's height range, evaluated at a
  // constant slope so only the height drives the difference.
  const bands = [1, 4.5, 8, 11.5];
  const colours = bands.map((h) => terrain.colorRamp(h, 0.15));
  for (let i = 0; i < bands.length - 1; i += 1) {
    const d = euclidean(colours[i], colours[i + 1]);
    assert.ok(
      d > 0.15,
      `colours at height ${bands[i]} m and ${bands[i + 1]} m are ${d.toFixed(3)} apart, expected > 0.15`
    );
  }
});

// 6. slope-driven colouring ────────────────────────────────────────────────────
check("points with agreeing heights but differing gradients produce colours > 0.15 apart", () => {
  requireModules();
  const { minX, maxX, minZ, maxZ } = tokens.world;
  const grid = [];
  for (let x = minX; x <= maxX; x += 8) {
    for (let z = minZ; z <= maxZ; z += 8) {
      grid.push([x, z]);
    }
  }
  const points = sampleSlopes(grid);
  let best = null;
  for (let i = 0; i < points.length; i += 1) {
    for (let j = 0; j < points.length; j += 1) {
      if (i === j) continue;
      const dh = Math.abs(points[i][2] - points[j][2]);
      const ds = Math.abs(points[i][3] - points[j][3]);
      if (dh < 0.5 && ds > 0.3 && (!best || ds > best.ds)) {
        best = { dh, ds, i, j };
      }
    }
  }
  assert.ok(best, "no two sampled world points agree in height with meaningfully different gradients (sampled 8 m grid)");
  const cA = terrain.colorRamp(points[best.i][2], points[best.i][3]);
  const cB = terrain.colorRamp(points[best.j][2], points[best.j][3]);
  const d = euclidean(cA, cB);
  assert.ok(
    d > 0.15,
    `sampled points at heights ${points[best.i][2].toFixed(2)} m and ${points[best.j][2].toFixed(2)} m (slopes ${points[best.i][3].toFixed(2)} vs ${points[best.j][3].toFixed(2)}) produce colours ${d.toFixed(3)} apart, expected > 0.15`
  );
});

// 7. the basin / shore three-zone read ─────────────────────────────────────────
check("the still basin floor reads as the darkest zone — below the lit shore band and the hillside", () => {
  requireModules();
  const waterLevel = tokens.lake.waterLevel;
  const T = tokens.terrain;
  const floor = terrain.relativeShade(waterLevel - 0.4, 0.05);
  const shoreMid = terrain.relativeShade(waterLevel + T.shoreBand * 0.5, 0.05);
  const hillside = terrain.relativeShade(T.bandOrigin + T.bandScale * 0.5, 0.05);
  assert.ok(floor < hillside, `basin floor shade ${floor.toFixed(3)} must read darker than the hillside ${hillside.toFixed(3)}`);
  assert.ok(
    floor <= shoreMid - 0.2,
    `basin floor shade ${floor.toFixed(3)} must read at least 0.2 below the lit shore band ${shoreMid.toFixed(3)}`
  );
});

check("the shore band reads lit across its full range — every height inside it clears the floor", () => {
  requireModules();
  const waterLevel = tokens.lake.waterLevel;
  const T = tokens.terrain;
  const floor = terrain.relativeShade(waterLevel - 0.4, 0.05);
  const samples = [0.2, 0.5, 0.8, 0.95];
  for (const u of samples) {
    const h = waterLevel + T.shoreBand * u;
    const shade = terrain.relativeShade(h, 0.05);
    assert.ok(
      shade > floor + 0.3,
      `shore-band height ${h.toFixed(2)} m (u=${u}) reads ${shade.toFixed(3)}, expected at least ${(floor + 0.3).toFixed(3)} — lift the whole band, not just the rim edge`
    );
  }
});

// 7b. the floor-blend range is tokenised and honoured ──────────────────────
check("the basin floor tone holds at/below the token floor-blend offset", () => {
  requireModules();
  const waterLevel = tokens.lake.waterLevel;
  const T = tokens.terrain;
  const atOffset = terrain.relativeShade(waterLevel - T.floorBlendOffset, 0.05);
  const expected = T.shadeFloor * T.basinFloorShade;
  assert.ok(
    Math.abs(atOffset - expected) < 1e-12,
    `basin floor shade at the floor-blend offset (${atOffset.toFixed(4)}) must equal shadeFloor × basinFloorShade (${expected.toFixed(4)}) — the blend must be fully at the floor tone there`
  );
  // a height strictly inside the blend range reads strictly above the floor tone
  const inside = terrain.relativeShade(waterLevel - T.floorBlendOffset + T.floorBlendWidth * 0.5, 0.05);
  assert.ok(inside > expected, `floor-blend midpoint (${inside.toFixed(4)}) must read above the floor tone (${expected.toFixed(4)}) — the blend must be partial there`);
});

// 8. the basin rim descends on a smooth path — no plateau edge ─────────────
check("the basin floor is reached smoothly — the height rises gently outward, no hard plateau edge", () => {
  requireModules();
  const { minX, maxX, minZ, maxZ, waterLevel, floorDrop } = tokens.lake;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const floor = waterLevel - floorDrop;
  const h0 = terrain.heightAt(cx, cz);
  assert.ok(
    h0 <= floor + 1e-9,
    `the basin centre is the smooth minimum (expected ~${floor.toFixed(3)} m, got ${h0.toFixed(3)} m)`
  );
  // Along the centre line and the two axis diagonals — the height moves
  // gently sample to sample; a rectangular plateau edge would jump.
  for (const ang of [0, Math.PI / 4, Math.PI / 2]) {
    let prev = h0;
    let maxStep = 0;
    for (let r = 2; r <= 55; r += 2) {
      const h = terrain.heightAt(cx + Math.cos(ang) * r, cz + Math.sin(ang) * r);
      const step = Math.abs(h - prev);
      if (step > maxStep) maxStep = step;
      prev = h;
    }
    assert.ok(
      maxStep <= 1.0,
      `height rises gently along the basin (heading ${ang.toFixed(2)} rad, max step ${maxStep.toFixed(3)} m per 2 m — a plateau-edge step would blow past this)`
    );
  }
});

// Summary ─────────────────────────────────────────────────────────────────────
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
