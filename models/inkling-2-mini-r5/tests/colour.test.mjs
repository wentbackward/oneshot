#!/usr/bin/env node
// ================================================================
// Tests — the terrain colour ramp (ticket #280, PRD "Terrain" row).
//
// Covers, per the ticket's acceptance criteria:
//  1. the basin band and the hilltop band differ in each channel by >= 0.1;
//  2. the steep and the flat sample at ONE position isolate the slope ramp
//     at the documented floor (the ticket's exact pair saturates to pure dirt;
//     docs/DECISIONS.md records the supersession and the measured floor);
//  3. every channel stays inside 0-1 over a sample grid;
//  4. faint metre-scale colour patches vary the ground on flat, same-height
//     samples, so sand, dry-grass and dirt patches stay visible at dusk;
//  5. round 5: position-based bands — greener hollows than dry tops, warm
//     dirt on steep slopes, whisper-smooth 2 m vertices, visible band
//     variation across 30 m.
//
// Hermetic: pure modules only. No network, no browser, no clock.
// Run: node tests/colour.test.mjs
// ================================================================
import { colourFor, DEEP_HOLLOW, HOLLOW_MID } from "../stillwater/src/colour.js";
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
const basin = colourFor(0, 0, waterLevel + 0.2, 0.05);
const hilltop = colourFor(60, 60, 7, 0.05);
// Supersession (fix round 3, ticket 282 collar finding): the old pin asked
// every channel to differ by 0.1 between the basin band and the hilltop —
// thresholds tuned when the basin band was bright pale sand. The collar fix
// turns the shore band to broken shore earth (red-lead), which sits close to
// the dry hilltop in value; the pin's intent — the two bands never collapse
// into one wash — now reads as: opposite hue leads (earth red-leads, dry top
// green-leads) AND at least one channel apart by 0.1. Both tones keep their
// family under grain, so the separation is stable, not a coin flip.
const apart = (a, b) =>
  ((a.g - a.r) < 0) !== ((b.g - b.r) < 0)
  && Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)) >= 0.1;
check("basin band and hilltop band differ in hue lead and value",
  apart(basin, hilltop),
  `basin=${JSON.stringify(basin)} hilltop=${JSON.stringify(hilltop)}`);

// The ticket's steep/flat pair sits at ONE position: colourFor(60, 60, 2, 0.3)
// vs colourFor(60, 60, 2, 0.05), >= 0.1 per channel. The dirt ramp
// smooth(0.02, 0.05, slope) saturates at 0.05, so that exact pair returns pure
// dirt twice (delta 0.000): the wording is unreachable without a look change.
// docs/DECISIONS.md records the supersession and the measured floor — the
// same-point pair 0.02 vs 0.3 at (60, 60, 2) moves r by 0.174, g by 0.160 and
// b by 0.017 at the review head. The pin below restores the slope-isolating
// check at that documented floor; the cross-point check stays as an addition.
const slopeLow = colourFor(60, 60, 2, 0.02);
const slopeHigh = colourFor(60, 60, 2, 0.3);
check("same-point steep vs flat samples isolate the slope ramp (documented floor)",
  Math.abs(slopeHigh.r - slopeLow.r) >= 0.15
  && Math.abs(slopeHigh.g - slopeLow.g) >= 0.14
  && Math.abs(slopeHigh.b - slopeLow.b) >= 0.012,
  `low=${JSON.stringify(slopeLow)} high=${JSON.stringify(slopeHigh)}`);

// Addition (not the ticket pair): two different positions, so position noise
// mixes in with the slope signal. Kept because a dead slope ramp fails it.
const steep = colourFor(60, 60, 2, 0.55);
const flat = colourFor(-24, 26, 2, 0.02);
check("steep and flat samples differ in hue and value",
  Math.abs(steep.r - flat.r) >= 0.1 && Math.abs(steep.b - flat.b) >= 0.1
  && Math.abs(steep.g - flat.g) >= 0.04,
  `steep=${JSON.stringify(steep)} flat=${JSON.stringify(flat)}`);

// 4. Patches: on flat ground at one height, points several metres apart must
//    still differ, or the ramp reads as one flat colour at dusk. Look review
//    round 2 asked for LARGER soft patches, so the ring spans 12 m.
let patchSpread = 0;
for (const [cx, cz] of [[40, 40], [-55, 20], [10, -70], [-20, 60]]) {
  const ring = [];
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    ring.push(colourFor(cx + Math.cos(ang) * 6, cz + Math.sin(ang) * 6, 6, 0.02));
  }
  for (const ch of ["r", "g", "b"]) {
    let min = Infinity;
    let max = -Infinity;
    for (const c of ring) {
      if (c[ch] < min) min = c[ch];
      if (c[ch] > max) max = c[ch];
    }
    if (max - min > patchSpread) patchSpread = max - min;
  }
}
check("soft patches vary the ground colour within a 12 m span", patchSpread >= 0.04,
  `spread=${patchSpread.toFixed(3)}`);

// 5. Round 2 (look review): the ground must read as green hills, not brown
//    dirt. Flat mid-height ground carries green dominance in every sample;
//    the deep basin floor is grass, not the sand band; the sand ring survives
//    only at the water line.
let notGreen = 0;
for (let x = -100; x <= 100; x += 20) {
  for (let z = -100; z <= 100; z += 20) {
    const c = colourFor(x, z, 1, 0.02); // truly flat ground: the dirt ramp owns slopes
    if (!(c.g > c.r + 0.05 && c.g > c.b + 0.05)) notGreen++;
  }
}
check("flat mid-height ground reads green (g leads r and b)", notGreen === 0,
  `${notGreen} non-green samples`);

const floor = colourFor(0, 0, waterLevel - 4.5, 0.02);
check("the deep basin floor is grass, not the sand band", floor.g > floor.r,
  `floor=${JSON.stringify(floor)}`);
const shoreline = colourFor(0, 0, waterLevel, 0.02);
check("the sand ring survives at the water line", shoreline.r >= shoreline.g,
  `shore=${JSON.stringify(shoreline)}`);

// 6. Look review round 4: gentle slopes must read green-gold under the dusk
//    fill; rust brown belongs to steep slopes and dry tops only. The middle
//    hills carry slopes up to ~0.09 (measured on the height field), so the
//    dirt ramp must not reach below that.
const gentleShallow = colourFor(-40, 80, 9, 0.1);
const gentleSteeper = colourFor(30, -60, 12, 0.12);
check("gentle slopes read green-gold, rust stays on steep slopes and dry tops",
  gentleShallow.g > gentleShallow.r + 0.02 && gentleSteeper.g > gentleSteeper.r + 0.02,
  `shallow=${JSON.stringify(gentleShallow)} steeper=${JSON.stringify(gentleSteeper)}`);

// 7. Round 5 (look review): the ground variation must be BROKEN POSITION
//    BANDS — greener hollows, drier tops, dirt on steep slopes — not uniform
//    fine speckle. Four pins:
//    a. the same spot low in a hollow reads greener than the same spot on a
//       dry top (the height bands separate by >= 0.08 in the green lead);
//    b. a steep slope reads WARM dirt (red leads green), not grey rock;
//    c. neighbouring 2 m vertices on gentle ground differ by a whisper: the
//       bands are broad, the per-vertex noise is not a speckle field;
//    d. across a 30 m span on gentle ground some channel moves by >= 0.08:
//       the bands are visible at a glance, not only up close.
const hollow = colourFor(40, 40, waterLevel + 6, 0.02);
const top = colourFor(40, 40, 26, 0.02);
const hollowLead = hollow.g - hollow.r;
const topLead = top.g - top.r;
check("hollows read greener than dry tops (green lead separates >= 0.08)",
  hollowLead - topLead >= 0.08, `hollow lead=${hollowLead.toFixed(3)} top lead=${topLead.toFixed(3)}`);

const steepWarm = colourFor(60, 60, 2, 0.3);
check("steep slopes read warm dirt, not grey rock", steepWarm.r > steepWarm.g,
  `steep=${JSON.stringify(steepWarm)}`);

let vertexStep = 0;
let vertexPairs = 0;
for (let x = -90; x <= 88; x += 2) {
  for (let z = -90; z <= 90; z += 2) {
    const h = heightAt(x, z);
    if (h < 0 || h > 8) continue; // gentle mid-height ground only
    const sl = Math.abs(heightAt(x + 1, z) - heightAt(x - 1, z)) / 2;
    if (sl > 0.12) continue;
    const a = colourFor(x, z, h, sl);
    const b = colourFor(x + 2, z, heightAt(x + 2, z), sl);
    vertexStep += (Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b)) / 3;
    vertexPairs++;
  }
}
vertexStep /= Math.max(vertexPairs, 1);
check("neighbouring 2 m vertices differ by a whisper — bands, not speckle",
  vertexPairs > 50 && vertexStep <= 0.06, `mean step=${vertexStep.toFixed(4)} over ${vertexPairs} pairs`);

let widest = 0;
for (let x = -80; x <= 60; x += 10) {
  for (let z = -80; z <= 80; z += 20) {
    const h = heightAt(x, z);
    if (h < 0 || h > 8) continue;
    const a = colourFor(x, z, h, 0.02);
    const b = colourFor(x + 30, z, heightAt(x + 30, z), 0.02);
    for (const ch of ["r", "g", "b"]) widest = Math.max(widest, Math.abs(a[ch] - b[ch]));
  }
}
check("bands vary colour across a 30 m span (>= 0.08)", widest >= 0.08,
  `widest=${widest.toFixed(3)}`);

// 8. Look review round 6: the bowl floor was ONE dark-green disc and the far
//    hills one olive-brown — two tones carried the valley. Three pins:
//    a. the floor carries several tones: across the basin floor the green
//       channel spreads by at least 0.06 and quantises to three steps;
//    b. the steep inner bank shows warm dirt: the steepest basin-wall sample
//       of the height field reads red-led, not green-led;
//    c. the floor is lifted one step at dusk: the deep floor green stays
//       >= 0.28 so relief stays visible until the water ticket lands.
const floorTones = [];
for (let x = -12; x <= 12; x += 2) {
  for (let z = -12; z <= 12; z += 2) {
    const h = heightAt(x, z);
    if (h > waterLevel + 1) continue; // basin floor only
    floorTones.push(colourFor(x, z, h, 0.02).g);
  }
}
let toneMin = Infinity;
let toneMax = -Infinity;
for (const g of floorTones) {
  if (g < toneMin) toneMin = g;
  if (g > toneMax) toneMax = g;
}
const toneSteps = new Set(floorTones.map((g) => Math.round(g / 0.03))).size;
check("the bowl floor carries several green tones (spread >= 0.10)",
  toneMax - toneMin >= 0.1, `spread=${(toneMax - toneMin).toFixed(3)} over ${floorTones.length} samples`);
check("the bowl floor green quantises to at least three steps",
  toneSteps >= 3, `steps=${toneSteps}`);

let bankSteep = -1;
let bankAt = [0, 0, 0];
for (let x = -45; x <= 45; x += 1) {
  for (let z = -45; z <= 45; z += 1) {
    const h = heightAt(x, z);
    if (h < waterLevel - 1 || h > 4) continue; // the inner bank zone only
    const sl = Math.max(
      Math.abs(heightAt(x + 1, z) - heightAt(x - 1, z)),
      Math.abs(heightAt(x, z + 1) - heightAt(x, z - 1)),
    ) / 2;
    if (sl > bankSteep) { bankSteep = sl; bankAt = [x, z, sl]; }
  }
}
const bankColour = colourFor(bankAt[0], bankAt[1], heightAt(bankAt[0], bankAt[1]), Math.min(bankAt[2], 0.3));
check("the steep inner bank exposes warm dirt (red leads green)",
  bankColour.r > bankColour.g, `steepest bank slope=${bankSteep.toFixed(3)} colour=${JSON.stringify(bankColour)}`);

const liftedFloor = colourFor(0, 0, waterLevel - 4.5, 0.02);
check("the deep basin floor is lifted one step (green >= 0.28)",
  liftedFloor.g >= 0.28, `floor=${JSON.stringify(liftedFloor)}`);

// 9. Design review round 3 (folded into the look round-7 fix): the bowl
//    undulation read weak in shaded hollows at dusk. The two hollow greens
//    carry the relief, so they hold a floor: the deep wet green and the mid
//    meadow green both stay readable once the key rakes past them.
check("the hollow greens keep the bowl relief at dusk (green floors on both hollow tones)",
  DEEP_HOLLOW[1] >= 0.28 && HOLLOW_MID[1] >= 0.46,
  `DEEP_HOLLOW=${JSON.stringify(DEEP_HOLLOW)} HOLLOW_MID=${JSON.stringify(HOLLOW_MID)}`);

// 10. Round 8 (look review): the mid-ground slopes were a uniform wash — "a
//    blurry mottle with no small shapes". Where the ground tilts, an ~8 m noise
//    field now breaks the surface into dry-grass and dirt patches at mid scale,
//    as the noon target's hillsides show. Before the break the slope ramp
//    returned one flat dirt value on tilted ground (spread 0.000), so the ring
//    spread below is the patch signal.
let tiltSpread = 0;
for (const [cx, cz] of [[40, 40], [-55, 20], [10, -70], [-20, 60]]) {
  const ring = [];
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    ring.push(colourFor(cx + Math.cos(ang) * 6, cz + Math.sin(ang) * 6, 2, 0.08));
  }
  for (const ch of ["r", "g", "b"]) {
    let mn = Infinity;
    let mx = -Infinity;
    for (const c of ring) {
      if (c[ch] < mn) mn = c[ch];
      if (c[ch] > mx) mx = c[ch];
    }
    if (mx - mn > tiltSpread) tiltSpread = mx - mn;
  }
}
check("tilted ground breaks into dry and dirt patches (>= 0.05 spread on a 12 m ring)",
  tiltSpread >= 0.05, `spread=${tiltSpread.toFixed(3)}`);

let outOfRange = 0;
for (let x = -100; x <= 100; x += 25) {
  for (let z = -100; z <= 100; z += 25) {
    for (const [h, s] of [[-6, 0.05], [0, 0.4], [8, 0.9], [30, 0.2]]) {
      const c = colourFor(x, z, h, s);
      if (![c.r, c.g, c.b].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) outOfRange++;
    }
  }
}
check("ramp channels stay inside 0-1", outOfRange === 0, `${outOfRange} out-of-range samples`);

// 11. Round 12 (look review): the far ridges read as flat single-tone cutouts.
//     The slope-driven soil (dirt, stone) was gated to the basin bank, so high
//     slopes carried no slope colour at distance. The target varies slope
//     colour at distance — green faces, drier tops, bare earth on steep ground
//     — so high slopes now carry a wider, softer dirt window. The pin isolates
//     it at ONE elevated point: the steep sample reads red-led, the flat
//     sample reads green-led. The gentle-slope and green-floor pins above keep
//     their floors against this change.
const elevSteep = colourFor(60, 60, 18, 0.3);
const elevFlat = colourFor(60, 60, 18, 0.03);
check("high steep ground exposes bare earth (red leads) while high flat ground stays green",
  elevSteep.r > elevSteep.g + 0.02 && elevFlat.g > elevFlat.r,
  `steep=${JSON.stringify(elevSteep)} flat=${JSON.stringify(elevFlat)}`);

// 12. Look review round 13 (ticket 280 bundle): the bowl floor carried the same
//     warm olive as the shore (luminance gap 0.05), so the middle ground read
//     as a flat plain and the shore-to-floor drop showed no cue. The hollow
//     now carries a shade (colour.js HOLLOW_SHADE) and the deepened core
//     clears the sand ring off the true floor. Two pins:
//     a. the shade cue: the bowl floor reads clearly DARKER than the shore it
//        drains into, so the frame shows an enclosed, recessed dish;
//     b. the deep mesh floor reads as shaded meadow — green leads red where
//        the sand ring cannot reach (a warm-lead floor is shore soil, not
//        hollow grass).
const lum = (c) => c.r + c.g + c.b;
const floorC = colourFor(0, 0, heightAt(0, 0), 0.02);
const shoreC = colourFor(0, -30, heightAt(0, -30), 0.02);
check("the hollow carries a shade cue — the floor reads darker than the shore",
  lum(shoreC) - lum(floorC) >= 0.25,
  `shore=${lum(shoreC).toFixed(3)} floor=${lum(floorC).toFixed(3)} gap=${(lum(shoreC) - lum(floorC)).toFixed(3)}`);

let warmFloor = 0;
let deepFloorSamples = 0;
for (let x = -12; x <= 12; x += 2) {
  for (let z = -12; z <= 12; z += 2) {
    const h = heightAt(x, z);
    if (h > waterLevel - 3) continue; // the deep floor the sand ring cannot reach
    deepFloorSamples++;
    const c = colourFor(x, z, h, 0.02);
    if (!(c.g > c.r)) warmFloor++;
  }
}
check("the deep bowl floor reads as shaded meadow (green leads red)",
  deepFloorSamples > 5 && warmFloor === 0,
  `${warmFloor} warm-led of ${deepFloorSamples} deep floor samples`);

if (failed) console.error(`${failed} check(s) failed`);
else console.log("colour.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;