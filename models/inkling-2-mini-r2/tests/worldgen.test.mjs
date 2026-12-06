#!/usr/bin/env node
// tests/worldgen.test.mjs — seeded world generation, hermetic (node only, no I/O, no network).
//
// Covers the acceptance criteria for "Boot the sandbox to the start screen":
//   - a seeded world-gen module returns an identical world for the same seed;
//   - different seeds return different worlds;
//   - a grid with at least 2 distinct column heights (hilly);
//   - for every column: grass at the top, dirt directly beneath the grass,
//     stone at the bottom, and no gaps.
// Run: node tests/worldgen.test.mjs
import { generateWorld, freshSeed } from "../mineworld/worldgen.js";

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
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const SEED = 1234;

check("same seed returns an identical world", () => {
  const a = generateWorld(SEED);
  const b = generateWorld(SEED);
  assert(JSON.stringify(a) === JSON.stringify(b), "the two worlds differ");
});

check("different seeds return different worlds", () => {
  const a = generateWorld(SEED);
  const b = generateWorld(SEED + 1);
  assert(JSON.stringify(a) !== JSON.stringify(b), "the two worlds are identical");
});

check("world has at least 2 distinct column heights (hilly)", () => {
  const world = generateWorld(SEED);
  const distinct = new Set(world.columns.map((c) => c.height));
  assert(distinct.size >= 2, `only ${distinct.size} distinct height(s): ${[...distinct].join(", ")}`);
});

check("every column: grass at the top, dirt beneath it, stone at the bottom, no gaps", () => {
  const world = generateWorld(SEED);
  assert(world.columns.length === world.width * world.depth, "column count does not fill the grid");
  for (const col of world.columns) {
    assert(Array.isArray(col.blocks), `column (${col.x}, ${col.y}) has no blocks array`);
    assert(col.blocks.length === col.height, `column (${col.x}, ${col.y}): block count ${col.blocks.length} != height ${col.height}`);
    assert(col.blocks.every((b) => b === "grass" || b === "dirt" || b === "stone"),
      `column (${col.x}, ${col.y}): unknown block type ${[...col.blocks].filter((b) => b !== "grass" && b !== "dirt" && b !== "stone").join(", ")}`);
    assert(col.blocks[0] === "grass", `column (${col.x}, ${col.y}): top block is ${col.blocks[0]}, not grass`);
    assert(col.blocks[1] === "dirt", `column (${col.x}, ${col.y}): block beneath grass is ${col.blocks[1]}, not dirt`);
    assert(col.blocks.at(-1) === "stone", `column (${col.x}, ${col.y}): bottom block is ${col.blocks.at(-1)}, not stone`);
    assert(!col.blocks.slice(1).includes("grass"), `column (${col.x}, ${col.y}): grass below the top layer`);
    // no gaps: the stack is contiguous, top-to-bottom, with exactly one block per cell
    // (every block present, which the length check above already guarantees for a flat array)
    assert(col.height >= 3, `column (${col.x}, ${col.y}): height ${col.height} is too short for grass + dirt + stone`);
  }
});


check("freshSeed() (New world): two creations yield different worlds", () => {
  // A deterministic stub rng gives each call a distinct value, so the two
  // fresh seeds the app would mint differ by construction.
  let call = 0;
  const stubRng = () => (call += 1) / 1_000_000_000;
  const seedA = freshSeed(stubRng);
  const seedB = freshSeed(stubRng);
  assert(seedA !== seedB, `two New world seeds were identical: ${seedA}`);
  const worldA = generateWorld(seedA);
  const worldB = generateWorld(seedB);
  assert(JSON.stringify(worldA) !== JSON.stringify(worldB),
    "the two New world worlds are identical");
});

check("the New world action's exact call — freshSeed() with Math.random — differs from the boot world", () => {
  // main.js calls freshSeed() with no argument, so Math.random is the only
  // source it can draw from. Mint exactly that way (deterministic stub) and
  // lock that the result differs from the boot world — the contract a
  // DEFAULT_SEED regression would silently break.
  let call = 0;
  const realRandom = Math.random;
  Math.random = () => (call += 1) / 1_000_000_000;
  let seed;
  try {
    seed = freshSeed();
  } finally {
    Math.random = realRandom;
  }
  assert(seed !== SEED, `freshSeed() mints the boot seed ${seed} — the fixed default seed regressed into the New world action`);
  assert(JSON.stringify(generateWorld(seed)) !== JSON.stringify(generateWorld(SEED)),
    "the fresh world is identical to the boot world");
});

check("freshSeed(): the same seed always yields an identical world", () => {
  let call = 0;
  const stubRng = () => (call += 1) / 1_000_000_000;
  const seed = freshSeed(stubRng);
  const a = generateWorld(seed);
  const b = generateWorld(seed);
  assert(JSON.stringify(a) === JSON.stringify(b), "the same seed produced different worlds");
});


console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
