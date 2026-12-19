#!/usr/bin/env node
// ================================================================
// Unit tests — assets/terrain.js (ticket #257: the seeded height field)
//
// The field is deterministic (seeded) and driven by the token file:
// its amplitude and wavelength come from the tokens, the measured relief
// stays within 0.4x..1.4x of the token terrainAmplitude, and the field
// gives a low basin below the token waterLevel. The colour band is
// chosen from the height and the slope at every sample, for each of
// the four palettes. Both token drivers are pinned by a mutation fixture:
// the shipped terrain.js is imported against a copy of the token file
// with the amplitude halved and with the wavelength doubled.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/terrain.test.mjs
// ================================================================
import { readFileSync, copyFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as THREE from "three";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let tokens;
let terrain;
try {
  ({ tokens } = await import(path.join(sandbox, "assets", "tokens.js")));
  terrain = await import(path.join(sandbox, "assets", "terrain.js"));
} catch (err) {
  console.error(`terrain.test: cannot load the field: ${err.message}`);
  process.exit(1);
}

const { heightAt, slopeAt, bandColor } = terrain;
const { terrainAmplitude, terrainWavelength, waterLevel, worldSize } = tokens;

const GRID_N = 40;
const half = worldSize / 2;
function gridSamples() {
  const rows = [];
  for (let i = 0; i < GRID_N; i++) {
    for (let j = 0; j < GRID_N; j++) {
      const x = -half + (worldSize * i) / (GRID_N - 1);
      const z = -half + (worldSize * j) / (GRID_N - 1);
      rows.push({ x, z, height: heightAt(x, z), slope: slopeAt(x, z) });
    }
  }
  return rows;
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

// Mutation fixture — the shipped field measured against a copy of its
// token file with the amplitude halved. Built once at module load;
// imports the shipped terrain.js byte-for-byte against the mutated
// tokens, so a hardcoded amplitude cannot pass.
const tmpDir = mkdtempSync(path.join(sandbox, ".terrain-mutation-"));
let mutatedField = null;
let mutationError = null;
try {
  const tokensSrc = readFileSync(path.join(sandbox, "assets", "tokens.js"), "utf8");
  const halved = tokensSrc.replace(/terrainAmplitude:\s*[\d.]+/, `terrainAmplitude: ${terrainAmplitude / 2}`);
  writeFileSync(path.join(tmpDir, "tokens.js"), halved);
  copyFileSync(path.join(sandbox, "assets", "terrain.js"), path.join(tmpDir, "terrain.js"));
  const mutated = await import(pathToFileURL(path.join(tmpDir, "terrain.js")).href);
  mutatedField = mutated;
} catch (err) {
  mutationError = err;
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}

// Mutation fixture — the shipped field measured against a copy of its
// token file with the wavelength doubled. Built once at module load;
// imports the shipped terrain.js byte-for-byte against the mutated
// tokens, so a hardcoded wavelength cannot pass.
const tmpWavelength = mkdtempSync(path.join(sandbox, ".terrain-wavelength-"));
let wavelengthMutatedField = null;
let wavelengthMutationError = null;
try {
  const tokensSrc = readFileSync(path.join(sandbox, "assets", "tokens.js"), "utf8");
  const doubled = tokensSrc.replace(/terrainWavelength:\s*[\d.]+/, `terrainWavelength: ${terrainWavelength * 2}`);
  writeFileSync(path.join(tmpWavelength, "tokens.js"), doubled);
  copyFileSync(path.join(sandbox, "assets", "terrain.js"), path.join(tmpWavelength, "terrain.js"));
  wavelengthMutatedField = await import(pathToFileURL(path.join(tmpWavelength, "terrain.js")).href);
} catch (err) {
  wavelengthMutationError = err;
} finally {
  rmSync(tmpWavelength, { recursive: true, force: true });
}

let samples;
check("the field is finite and deterministic", () => {
  samples = gridSamples();
  for (const r of samples) {
    assert(Number.isFinite(r.height), `height is not finite at (${r.x}, ${r.z})`);
    assert(Number.isFinite(r.slope), `slope is not finite at (${r.x}, ${r.z})`);
    assert(r.slope >= 0, `slope is negative at (${r.x}, ${r.z})`);
  }
  assert(heightAt(12, 34) === heightAt(12, 34), "height differs on a repeat call");
});

check("the amplitude and wavelength come from the token file", () => {
  const max = Math.max(...samples.map((r) => r.height));
  assert(max <= terrainAmplitude, `max height ${max} exceeds the token amplitude ${terrainAmplitude}`);
  // The measured amplitude sits in the same band as the relief check — a
  // field driven by a different amplitude would not.
  assert(max >= terrainAmplitude * 0.4, `max height ${max} is below the 0.4x band of the token amplitude ${terrainAmplitude}`);
  assert(max <= terrainAmplitude * 1.4, `max height ${max} is above the 1.4x band of the token amplitude ${terrainAmplitude}`);
  // The field varies across the domain (not a flat plane): the range of
  // heights is driven by the amplitude and wavelength of the tokens.
  const heights = samples.map((r) => r.height);
  const range = Math.max(...heights) - Math.min(...heights);
  assert(range > terrainAmplitude * 0.2, `heights barely vary (${range}) — the token field cannot drive it`);
  assert(terrainWavelength > 0, "terrainWavelength must be positive");
});

check("the field amplitude follows the token amplitude (changing the token changes the field)", () => {
  assert(!mutationError, `the mutation fixture failed: ${mutationError && mutationError.message}`);
  const baseMax = Math.max(...samples.map((r) => r.height));
  const mutantMax = Math.max(...samples.map((r) => mutatedField.heightAt(r.x, r.z)));
  assert(mutantMax < baseMax * 0.7, `halved amplitude still reaches ${mutantMax.toFixed(2)} (original peak ${baseMax.toFixed(2)}) — the field is not driven by the token amplitude`);
  assert(mutantMax > 0, `halved amplitude field is flat (max ${mutantMax})`);
});

check("the field follows the token wavelength (changing the token changes the field)", () => {
  assert(!wavelengthMutationError, `the wavelength mutation fixture failed: ${wavelengthMutationError && wavelengthMutationError.message}`);
  let maxDiff = 0;
  for (const r of samples) {
    maxDiff = Math.max(maxDiff, Math.abs(r.height - wavelengthMutatedField.heightAt(r.x, r.z)));
  }
  assert(maxDiff > 0.5, `doubled wavelength moved the field by at most ${maxDiff.toFixed(2)} m — the field is not driven by the token wavelength`);
});

check("the measured relief is between 0.4x and 1.4x of the token amplitude", () => {
  const heights = samples.map((r) => r.height);
  const relief = Math.max(...heights) - Math.min(...heights);
  const lo = 0.4 * terrainAmplitude;
  const hi = 1.4 * terrainAmplitude;
  assert(relief >= lo && relief <= hi, `relief ${relief.toFixed(2)} not within [${lo.toFixed(2)}, ${hi.toFixed(2)}] m`);
});

check("the field gives a low basin below the token water level", () => {
  assert(samples.some((r) => r.height < waterLevel), "no sample is below the water level");
  const centre = heightAt(0, 0);
  assert(centre < waterLevel, `centre height ${centre.toFixed(2)} is not below the water level ${waterLevel}`);
});

check("the colour band is chosen from the height and slope at every sample, for each palette", () => {
  for (const palette of tokens.palettes) {
    const choices = new Set();
    for (const r of samples) {
      const colour = bandColor(r.height, r.slope, palette);
      assert(
        colour === palette.grass || colour === palette.terrain,
        `band "${colour}" is not a grass or terrain colour for ${palette.name}`
      );
      choices.add(colour);
    }
    assert(choices.size >= 2, `only ${choices.size} band(s) chosen for ${palette.name}: ${[...choices]}`);
  }
});

check("the band changes with height and slope (not a constant)", () => {
  const gate = (h, s) => bandColor(h, s, tokens.palettes[2]);
  const gentleHigh = gate(waterLevel + 1, 0);           // above water, gentle
  const steepHigh = gate(waterLevel + 1, 1);            // above water, steep
  const lowBed = gate(waterLevel - 1, 0);               // lake bed, gentle
  assert(gentleHigh !== steepHigh, `gentle "${gentleHigh}" equals steep "${steepHigh}"`);
  assert(gentleHigh !== lowBed, `gentle high "${gentleHigh}" equals low bed "${lowBed}"`);
});


check("the mesh is built from the palette the caller passes, not a fixed one", () => {
  const noon = tokens.palettes.find((p) => p.name === "noon");
  const dusk = tokens.palettes.find((p) => p.name === "dusk");
  const mesh = terrain.createTerrainMesh(noon);
  const colourAttr = mesh.geometry.attributes.color;
  assert(colourAttr && colourAttr.count > 0, "the mesh carries no colour attribute");
  const colours = new Set();
  for (let i = 0; i < colourAttr.count; i++) {
    const c = new THREE.Color(colourAttr.getX(i), colourAttr.getY(i), colourAttr.getZ(i));
    colours.add(c.getHexString().toLowerCase());
  }
  const noonGrass = new THREE.Color(noon.grass).getHexString().toLowerCase();
  const noonTerrain = new THREE.Color(noon.terrain).getHexString().toLowerCase();
  const duskGrass = new THREE.Color(dusk.grass).getHexString().toLowerCase();
  assert(colours.has(noonGrass) && colours.has(noonTerrain), `mesh colours ${[...colours]} miss the noon grass and terrain bands`);
  assert(!colours.has(duskGrass), `the mesh leaked a dusk grass colour (${duskGrass}) — it was built from the fixed dusk palette`);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
