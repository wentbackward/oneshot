#!/usr/bin/env node
// ================================================================
// Tests — the sand band is a soft ramp, not a hard threshold
// (ticket #280, look review round 3).
//
// Round 3 found two artefacts with one root cause: the sand band switched on
// at a hard vertex-colour threshold. On the 2 m terrain lattice the sand
// factor jumped 0.81 in one cell, so (a) a foreground patch showed a
// stair-stepped jagged boundary and (b) the far shore of the basin drew a
// hard-edged pale horizontal band across the middle of the phone frame.
//
// These checks pin the fix: neighbouring terrain vertices may never differ
// by a hard step inside the band, while the ring still hugs the water line
// and the deep basin floor stays grass.
//
// Hermetic: pure modules only. No network, no browser, no clock.
// Run: node tests/sand-band.test.mjs
// ================================================================
import { colourFor, sandFactor } from "../stillwater/src/colour.js";
import { heightAt } from "../stillwater/src/height.js";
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

// 1. No hard step on the terrain lattice. The mesh is 600 m over 300
//    segments: one cell is 2 m. Inside the band (height within 4 m of the
//    water line) the sand factor of neighbouring vertices may differ by at
//    most 0.65: the hard threshold jumped 0.81 in one cell, the soft ramp
//    stays near half that.
const CELL = 2;
const LIMIT = 0.65;
let worst = 0;
let worstAt = null;
for (let i = -60; i < 60; i++) {
  for (let j = -60; j < 60; j++) {
    const x = i * CELL;
    const z = j * CELL;
    const h = heightAt(x, z);
    if (Math.abs(h - waterLevel) > 4) continue; // only inside the band zone
    const a = sandFactor(x, z, h);
    for (const [nx, nz] of [[x + CELL, z], [x, z + CELL]]) {
      const d = Math.abs(sandFactor(nx, nz, heightAt(nx, nz)) - a);
      if (d > worst) {
        worst = d;
        worstAt = [x, z, d.toFixed(3)];
      }
    }
  }
}
check("the sand band never steps hard between 2 m terrain vertices",
  worst <= LIMIT, `worst sand-factor step=${worst.toFixed(3)} at ${JSON.stringify(worstAt)}`);

// 2. The ring still hugs the water line: sand-dominant at the water line,
//    grass again 4.5 m below it (the deep basin floor of round 2).
const shore = colourFor(0, 0, waterLevel, 0.02);
check("the sand ring still dominates at the water line", shore.r >= shore.g,
  `shore=${JSON.stringify(shore)}`);
const floor = colourFor(0, 0, waterLevel - 4.5, 0.02);
check("the deep basin floor stays grass below the band", floor.g > floor.r,
  `floor=${JSON.stringify(floor)}`);

// 3. Round 12 (look review): the sand/dirt band never read on the far shore.
//     At +-2 m from the water line the band weight was under 0.21, so the
//     stripe dissolved into the slope wash. The band now holds readable half
//     weight at +-2 m (a stripe a shore reads as) and ends by +-4 m (a clean
//     shore line, not a smear up the wall).
check("the shore band holds readable weight 2 m from the water line",
  sandFactor(0, 0, waterLevel + 2) >= 0.45 && sandFactor(0, 0, waterLevel - 2) >= 0.45,
  `above=${sandFactor(0, 0, waterLevel + 2).toFixed(3)} below=${sandFactor(0, 0, waterLevel - 2).toFixed(3)}`);
check("the shore band ends clean by 4 m (no smear up the wall)",
  sandFactor(0, 0, waterLevel + 4) <= 0.05 && sandFactor(0, 0, waterLevel - 4) <= 0.05,
  `above=${sandFactor(0, 0, waterLevel + 4).toFixed(3)} below=${sandFactor(0, 0, waterLevel - 4).toFixed(3)}`);

// 4. Round 14 (look review): the sand bank read as a flat smooth tan fill
//    with faint streaks — plastic. Fine colour breakup now breaks the band at
//    metre scale: neighbouring 2 m lattice samples inside the pure-sand ring
//    differ by at least 0.05 luminance on average (the pre-grain band
//    measured 0.024 — a smooth fill the detail map could not rescue).
{
  const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const at = new Map();
  for (let i = -80; i < 80; i++) {
    for (let j = -80; j < 80; j++) {
      const x = i * CELL;
      const z = j * CELL;
      const h = heightAt(x, z);
      if (Math.abs(h - waterLevel) > 3) continue;
      if (sandFactor(x, z, h) < 0.7) continue;
      at.set(`${x},${z}`, lum(colourFor(x, z, h, 0.02)));
    }
  }
  let sum = 0;
  let n = 0;
  for (const [key, l] of at) {
    const [x, z] = key.split(",").map(Number);
    for (const [dx, dz] of [[CELL, 0], [0, CELL]]) {
      const q = at.get(`${x + dx},${z + dz}`);
      if (q === undefined) continue;
      sum += Math.abs(l - q);
      n++;
    }
  }
  const mean = n ? sum / n : 0;
  check("the sand band breaks colour at metre scale, not a flat fill",
    mean >= 0.05,
    `samples=${n} meanNeighbourDelta=${mean.toFixed(4)}`);
}

if (failed) console.error(`${failed} check(s) failed`);
else console.log("sand-band.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;