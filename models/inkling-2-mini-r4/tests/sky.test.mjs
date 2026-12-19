#!/usr/bin/env node
// ================================================================
// Unit tests — assets/sky.js (ticket #257: paletteForTime and the sun)
//
// The scene's sky colour, fog colour, light colour and terrain colour
// move together through the palettes as the time of day changes. The
// sun elevation rises to noon and falls below the horizon at night,
// and the stars are on only in the night range.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/sky.test.mjs
// ================================================================
import path from "node:path";
import { fileURLToPath } from "node:url";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let tokens;
let sky;
try {
  ({ tokens } = await import(path.join(sandbox, "assets", "tokens.js")));
  sky = await import(path.join(sandbox, "assets", "sky.js"));
} catch (err) {
  console.error(`sky.test: cannot load the sky module: ${err.message}`);
  process.exit(1);
}

const { paletteForTime, sunElevation, starsOn } = sky;
const { palettes } = tokens;
const dawn = palettes.find((p) => p.name === "dawn");
const noon = palettes.find((p) => p.name === "noon");
const dusk = palettes.find((p) => p.name === "dusk");
const night = palettes.find((p) => p.name === "night");

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

check("paletteForTime returns the exact palette at the four key times", () => {
  for (const [t, palette] of [[0, dawn], [1 / 3, noon], [2 / 3, dusk], [1, night]]) {
    const p = paletteForTime(t);
    for (const key of ["sky", "fog", "water", "terrain", "grass", "sun", "light"]) {
      assert(p[key] === palette[key], `t=${t.toFixed(2)}: ${key} is ${p[key]} (expected ${palette[key]})`);
    }
  }
});

check("the sun elevation rises to noon and falls below the horizon at night", () => {
  assert(sunElevation(0) < sunElevation(1 / 3), "elevation does not rise to noon");
  assert(sunElevation(1 / 3) > sunElevation(2 / 3), "elevation does not fall after noon");
  assert(sunElevation(1) < 0, "the sun is not below the horizon at night");
});

check("the sky, fog, light and terrain colours differ across the four times", () => {
  for (const key of ["sky", "fog", "light", "terrain"]) {
    const values = [0, 1 / 3, 2 / 3, 1].map((t) => paletteForTime(t)[key].toLowerCase());
    assert(new Set(values).size === 4, `${key} is not distinct across the four times: ${values}`);
  }
});

check("the stars are on only in the night range", () => {
  assert(starsOn(0) === false, "stars are on at dawn");
  assert(starsOn(1 / 3) === false, "stars are on at noon");
  assert(starsOn(2 / 3) === false, "stars are on at dusk");
  assert(starsOn(1) === true, "stars are not on at night");
  for (const t of [0.1, 0.2, 0.4, 0.5, 0.6]) {
    assert(starsOn(t) === false, `stars are on at t=${t} (not the night range)`);
  }
});

check("paletteForTime interpolates between key times and clamps the argument", () => {
  const mid = paletteForTime(1 / 6);
  assert(mid.sky !== dawn.sky && mid.sky !== noon.sky, "the sky at a midway time equals a key colour");
  assert(paletteForTime(-5).sky === dawn.sky, "negative t does not clamp to dawn");
  assert(paletteForTime(5).sky === night.sky, "t beyond 1 does not clamp to night");
});

check("the time-of-day elevation comes from the token sunPath", () => {
  for (const [t, key] of [[0, "dawn"], [1 / 3, "noon"], [2 / 3, "dusk"], [1, "night"]]) {
    assert(sunElevation(t) === tokens.sunPath[key], `sunElevation(${t}) is ${sunElevation(t)} (expected ${tokens.sunPath[key]})`);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
