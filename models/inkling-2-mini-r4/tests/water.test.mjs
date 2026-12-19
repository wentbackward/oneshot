#!/usr/bin/env node
// ================================================================
// Unit tests — assets/water.js (ticket #257: the lake)
//
// The lake is a reflection pass at the token waterLevel. The Fresnel
// term grows toward grazing angles, the ripple amplitude equals the
// token waveSize and the ripple phase animates from the time.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/water.test.mjs
// ================================================================
import path from "node:path";
import { fileURLToPath } from "node:url";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let tokens;
let water;
try {
  ({ tokens } = await import(path.join(sandbox, "assets", "tokens.js")));
  water = await import(path.join(sandbox, "assets", "water.js"));
} catch (err) {
  console.error(`water.test: cannot load the water module: ${err.message}`);
  process.exit(1);
}

const { createLake, fresnel, rippleAmplitude, ripplePhase } = water;

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

check("the plane sits at the token water level", () => {
  const lake = createLake();
  assert(lake && typeof lake === "object", "createLake did not return a mesh");
  assert(lake.position.y === tokens.waterLevel, `lake plane at y=${lake.position.y} (expected ${tokens.waterLevel})`);
  assert(Number.isFinite(lake.position.y), "lake plane has a non-finite y");
});

check("the lake reflects the sky and the hills through a reflection pass", () => {
  const lake = createLake();
  assert(lake.isReflector === true, "the lake is not a reflection pass (no isReflector)");
});

check("the Fresnel term is larger at a grazing angle than at a steep angle", () => {
  const grazing = fresnel(0.05);   // view nearly perpendicular to the surface (grazing)
  const steep = fresnel(0.95);     // view looking steeply down
  assert(grazing > steep, `fresnel(grazing) ${grazing} is not larger than fresnel(steep) ${steep}`);
  assert(grazing - steep > 0.4, `fresnel grazing-vs-steep gap is too small (${grazing} - ${steep})`);
});

check("the ripple amplitude equals the token waveSize", () => {
  assert(rippleAmplitude() === tokens.waveSize, `ripple amplitude ${rippleAmplitude()} is not the token waveSize ${tokens.waveSize}`);
  assert(rippleAmplitude() > 0, "ripple amplitude is zero");
});

check("the ripple phase animates from the time", () => {
  assert(ripplePhase(0) !== ripplePhase(1), "the phase does not move with the time");
  assert(ripplePhase(5) !== ripplePhase(3), "the phase does not animate at a later time");
  assert(ripplePhase(2) > ripplePhase(1), "the phase does not advance with the time");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
