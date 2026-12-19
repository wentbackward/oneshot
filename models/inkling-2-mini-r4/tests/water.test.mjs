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
import { readFileSync, copyFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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
const dusk = tokens.palettes.find((p) => p.name === "dusk");

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

check("the plane sits at the token water level", () => {
  const lake = createLake(dusk);
  assert(lake && typeof lake === "object", "createLake did not return a mesh");
  assert(lake.position.y === tokens.waterLevel, `lake plane at y=${lake.position.y} (expected ${tokens.waterLevel})`);
  assert(Number.isFinite(lake.position.y), "lake plane has a non-finite y");
});

check("the lake reflects the sky and the hills through a reflection pass", () => {
  const lake = createLake(dusk);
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

// Mutation fixture — the shipped water module measured against a copy of
// its token file with the wind speed doubled. Built once at module load;
// imports the shipped water.js byte-for-byte against the mutated tokens,
// so a hardcoded multiplier cannot pass.
const tmpWater = mkdtempSync(path.join(sandbox, ".water-mutation-"));
let mutatedWater = null;
let waterMutationError = null;
try {
  const tokensSrc = readFileSync(path.join(sandbox, "assets", "tokens.js"), "utf8");
  const doubled = tokensSrc.replace(/windSpeed:\s*[\d.]+/, `windSpeed: ${tokens.windSpeed * 2}`);
  writeFileSync(path.join(tmpWater, "tokens.js"), doubled);
  copyFileSync(path.join(sandbox, "assets", "water.js"), path.join(tmpWater, "water.js"));
  mutatedWater = await import(pathToFileURL(path.join(tmpWater, "water.js")).href);
} catch (err) {
  waterMutationError = err;
} finally {
  rmSync(tmpWater, { recursive: true, force: true });
}

check("the ripple phase tracks the token wind speed", () => {
  assert(!waterMutationError, `the wind-speed mutation fixture failed: ${waterMutationError && waterMutationError.message}`);
  assert(ripplePhase(2) === 2 * tokens.windSpeed, `phase at t=2 is ${ripplePhase(2)} — expected ${2 * tokens.windSpeed} (time times the token wind speed)`);
  assert(ripplePhase(0.5) === 0.5 * tokens.windSpeed, `phase at t=0.5 is ${ripplePhase(0.5)} — expected ${0.5 * tokens.windSpeed}`);
  const mutatedPhase = mutatedWater.ripplePhase(5);
  const expected = 5 * tokens.windSpeed * 2;
  assert(mutatedPhase === expected, `doubled wind speed gives phase ${mutatedPhase} (expected ${expected}) — the phase is not driven by the token wind speed`);
  assert(mutatedPhase > ripplePhase(5) * 1.5, `doubled wind speed barely moved the phase (${mutatedPhase} vs ${ripplePhase(5)}) — the phase is not driven by the token wind speed`);
});

check("the ripple phase animates from the time", () => {
  assert(ripplePhase(0) !== ripplePhase(1), "the phase does not move with the time");
  assert(ripplePhase(5) !== ripplePhase(3), "the phase does not animate at a later time");
  assert(ripplePhase(2) > ripplePhase(1), "the phase does not advance with the time");
});


check("the lake tints itself from the palette it is built with", () => {
  const dawn = tokens.palettes.find((p) => p.name === "dawn");
  const lake = createLake(dawn);
  const tint = lake.material.uniforms.color.value;
  assert(tint && typeof tint.getHexString === "function", "the lake has no colour uniform");
  assert(tint.getHexString().toLowerCase() === dawn.water.replace(/^#/, "").toLowerCase(), `lake tint is ${tint.getHexString()} (expected ${dawn.water})`);
});

check("the lake carries ripple and Fresnel uniforms wired from the tokens", () => {
  const lake = createLake(dusk);
  const uniforms = lake.material.uniforms;
  assert(uniforms && typeof uniforms === "object", "the lake has no material uniforms");
  assert(uniforms.uRippleAmplitude && Number.isFinite(uniforms.uRippleAmplitude.value), "no uRippleAmplitude uniform");
  assert(uniforms.uRippleAmplitude.value === tokens.waveSize, `ripple amplitude ${uniforms.uRippleAmplitude.value} is not the token waveSize ${tokens.waveSize}`);
  assert(Number.isFinite(uniforms.uRipplePhase && uniforms.uRipplePhase.value), "uRipplePhase is missing or not a finite number");
  assert(Number.isFinite(uniforms.uFresnel && uniforms.uFresnel.value), "uFresnel is missing or not a finite number");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
