#!/usr/bin/env node
// ================================================================
// Tests — the lake region rule (ticket #281).
//
// The rule, stated once in stillwater/src/lake.js: the lake is
// { (x, z) : heightAt(x, z) < waterLevel }. The water plane fills the
// basin at that level; the visible shore is the level set
// heightAt(x, z) == waterLevel. This suite proves the rule against the
// real height field and pins the shared predicate the walker reads:
//  1. the region is non-empty;
//  2. along the camera axis x = 0 the region straddles the basin centre —
//     a boundary crossing at z < 0 and another at z > 0, found by a 0.5 m
//     scan over z from -100 to 100, then bisected to |heightAt - waterLevel|
//     < 0.01;
//  3. the basin centre (0, 0) is inside the region;
//  4. a coarse grid over the water plane extent (2 m steps over x and z
//     from -150 to 150) holds no grid point beyond 45 m from the basin
//     centre inside the region — the ripple troughs outside the basin
//     stay dry;
//  5. isInLake agrees with the rule at every sampled point.
//
// Hermetic: pure modules only. No network, no browser, no clock.
// Run: node tests/water-region.test.mjs
// ================================================================
import { heightAt } from "../stillwater/src/height.js";
import { isInLake } from "../stillwater/src/lake.js";
import { tokens } from "../stillwater/src/design/tokens.js";

const waterLevel = tokens.waterLevel;
let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

// --- 1. the region is non-empty -------------------------------------------
// A 10 m sweep of the water plane extent: at least one point is lake.
let wetCount = 0;
for (let x = -150; x <= 150; x += 10) {
  for (let z = -150; z <= 150; z += 10) {
    if (isInLake(x, z)) wetCount++;
  }
}
check("the lake region is non-empty", wetCount > 0, `wet points: ${wetCount}`);

// --- 2. the region straddles the basin centre along x = 0 ------------------
// Scan z from -100 to 100 at 0.5 m steps, collect every sign change of
// (heightAt - waterLevel), bisect each to a 0.01 m boundary.
function shoreCrossings() {
  const found = [];
  const step = 0.5;
  let prevZ = -100;
  let prevIn = isInLake(0, prevZ);
  for (let z = prevZ + step; z <= 100; z += step) {
    const nowIn = isInLake(0, z);
    if (nowIn !== prevIn) {
      let a = prevZ;
      let b = z;
      // Bisect the sign change; the interval shrinks far below the 0.01 m
      // tolerance within a few dozen halvings.
      for (let i = 0; i < 60 && b - a > 1e-4; i++) {
        const m = (a + b) / 2;
        if (isInLake(0, m) === nowIn) b = m;
        else a = m;
      }
      const zc = (a + b) / 2;
      found.push({ z: zc, error: Math.abs(heightAt(0, zc) - waterLevel) });
    }
    prevIn = nowIn;
    prevZ = z;
  }
  return found;
}

const crossings = shoreCrossings();
const nearSide = crossings.filter((c) => c.z < 0);
const farSide = crossings.filter((c) => c.z > 0);
check("a boundary crossing is found at z < 0 along x = 0",
  nearSide.length > 0,
  `crossings: ${JSON.stringify(crossings.map((c) => c.z.toFixed(2)))}`);
check("a boundary crossing is found at z > 0 along x = 0",
  farSide.length > 0,
  `crossings: ${JSON.stringify(crossings.map((c) => c.z.toFixed(2)))}`);
const worst = crossings.reduce((m, c) => Math.max(m, c.error), 0);
check("every crossing is bisected to |heightAt - waterLevel| < 0.01",
  crossings.length > 0 && worst < 0.01,
  `worst error: ${worst}`);

// --- 3. the basin centre is inside the region ------------------------------
check("the basin centre (0, 0) is inside the lake region",
  isInLake(0, 0) && heightAt(0, 0) < waterLevel,
  `heightAt(0,0)=${heightAt(0, 0)} waterLevel=${waterLevel}`);

// --- 4. outside the basin the ground stays dry -----------------------------
// 2 m steps over the whole water plane extent: no point beyond 45 m from
// the basin centre may be inside the region.
let stray = null;
let strayCount = 0;
for (let x = -150; x <= 150; x += 2) {
  for (let z = -150; z <= 150; z += 2) {
    if (Math.hypot(x, z) > 45 && isInLake(x, z)) {
      strayCount++;
      if (!stray) stray = { x, z, h: heightAt(x, z) };
    }
  }
}
check("no grid point beyond 45 m from the basin centre is inside the region",
  strayCount === 0,
  `${strayCount} stray point(s), first: ${JSON.stringify(stray)}`);

// --- 5. the shared predicate states the rule exactly ------------------------
// isInLake is the one statement of the rule; sample it against the raw
// height comparison so the two can never drift apart.
let drifted = 0;
for (let x = -60; x <= 60; x += 3) {
  for (let z = -60; z <= 60; z += 3) {
    if (isInLake(x, z) !== (heightAt(x, z) < waterLevel)) drifted++;
  }
}
check("isInLake agrees with heightAt < waterLevel at every sampled point",
  drifted === 0,
  `${drifted} disagreement(s)`);

if (failed) console.error(`${failed} check(s) failed`);
else console.log("water-region.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;
