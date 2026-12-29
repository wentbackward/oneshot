// config.test.mjs — ticket #305: the named-constants module.
//
// Criterion: "Speed, jump strength, gravity, reach, eye height and the ±89°
// pitch clamp are named constants in one config module at
// mineworld/src/config.js. The config module is a plain ES module. It does
// not import three. It does not read the DOM at load time. A node test can
// import its defaults directly."
//
// This file is that node test: it imports the defaults directly and pins
// the relationships the product depends on (the jump clears a one-block
// step, the player box fits a one-block corridor, the clamp is 89° in both
// units). Hermetic: pure node, no browser, nothing downloaded.
//
// Run from the sandbox folder:  node tests/config.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as CONFIG from "../mineworld/src/config.js";
import { heightAt, GRID, MIN_HEIGHT, MAX_HEIGHT } from "../mineworld/src/world.js";

const SOURCE = readFileSync(new URL("../mineworld/src/config.js", import.meta.url), "utf8");

// Criterion: plain ES module, no three, no DOM at load time, defaults
// importable from node (the import above already proves the last point).
test("config: node imports the defaults directly — no three import, no DOM use", () => {
  assert.doesNotMatch(SOURCE, /from\s*["']three["']/, "config.js must not import three");
  assert.doesNotMatch(SOURCE, /\b(document|window|navigator|location)\b/, "config.js must stay DOM-free");
  for (const name of [
    "WORLD_SEED",
    "SPAWN_X",
    "SPAWN_Z",
    "SPAWN_YAW_DEGREES",
    "WALK_SPEED",
    "JUMP_SPEED",
    "GRAVITY",
    "REACH",
    "EYE_HEIGHT",
    "PITCH_CLAMP",
    "PITCH_CLAMP_DEGREES",
    "FIELD_OF_VIEW",
  ]) {
    assert.ok(name in CONFIG, `config.js must export ${name}`);
  }
});

// Criterion: "WASD moves the player ... at a named constant speed. Space
// jumps when grounded. Gravity accelerates the fall." The named constants
// must be positive and physically coherent: the jump apex clears the
// one-block step the terrain is built from, and the player box fits a
// one-block corridor.
test("config: the movement constants are positive and the jump clears a one-block step", () => {
  assert.ok(CONFIG.WALK_SPEED > 0, "WALK_SPEED must be positive");
  assert.ok(CONFIG.JUMP_SPEED > 0, "JUMP_SPEED must be positive");
  assert.ok(CONFIG.GRAVITY > 0, "GRAVITY must be positive");
  const apex = (CONFIG.JUMP_SPEED ** 2) / (2 * CONFIG.GRAVITY);
  assert.ok(apex >= 1.0, `jump apex ${apex.toFixed(2)} must clear a one-block step`);
  assert.ok(CONFIG.REACH > 0, "REACH must be positive");
  assert.ok(CONFIG.EYE_HEIGHT > 1 && CONFIG.EYE_HEIGHT < CONFIG.PLAYER_HEIGHT,
    "EYE_HEIGHT must sit inside the player box, above one block");
  assert.ok(2 * CONFIG.PLAYER_HALF_WIDTH < 1, "the player box must fit a one-block corridor");
  assert.ok(CONFIG.MAX_FRAME_DT > 0 && CONFIG.MAX_FRAME_DT <= 0.1,
    "the frame clamp keeps collision steps below one block");
});

// Criterion: "holding W travels at least 4 blocks within a 3 s window."
// The named speed must serve that window: three seconds of walking at
// WALK_SPEED cover at least four blocks. A tuned-down speed fails here,
// on the constant, before any browser proof runs (review round 1,
// should-fix 1: the browser walk proof measures distance inside its
// budget and cannot see a slow constant).
test("config: the walk speed covers four blocks within a three second window", () => {
  assert.ok(CONFIG.WALK_SPEED * 3 >= 4,
    `WALK_SPEED ${CONFIG.WALK_SPEED} blocks/s cannot travel 4 blocks in the 3 s window`);
});

// Criterion: "the ±89° pitch clamp" — one named clamp, exported in degrees
// and radians so the product and the tests never re-derive it.
test("config: the pitch clamp is ±89 degrees in degrees and radians", () => {
  assert.equal(CONFIG.PITCH_CLAMP_DEGREES, 89);
  const expected = (89 * Math.PI) / 180;
  assert.ok(Math.abs(CONFIG.PITCH_CLAMP - expected) < 1e-12,
    "PITCH_CLAMP must equal 89 degrees in radians");
});

// Criterion: "The initial seed, the spawn position and the spawn direction
// are named constants in the same config module." The spawn must name a
// real column of the seeded world.
test("config: the seed and the spawn name a real column and a facing of the seeded world", () => {
  assert.ok(Number.isInteger(CONFIG.WORLD_SEED), "the seed must be an integer");
  assert.ok(Number.isInteger(CONFIG.SPAWN_X) && CONFIG.SPAWN_X >= 0 && CONFIG.SPAWN_X < GRID,
    "SPAWN_X must name a column of the grid");
  assert.ok(Number.isInteger(CONFIG.SPAWN_Z) && CONFIG.SPAWN_Z >= 0 && CONFIG.SPAWN_Z < GRID,
    "SPAWN_Z must name a column of the grid");
  assert.ok(Number.isFinite(CONFIG.SPAWN_YAW_DEGREES), "SPAWN_YAW_DEGREES must be finite");
  const h = heightAt(CONFIG.SPAWN_X, CONFIG.SPAWN_Z, CONFIG.WORLD_SEED);
  assert.ok(Number.isInteger(h) && h >= MIN_HEIGHT && h <= MAX_HEIGHT,
    "the spawn column must exist in the seeded world");
});

// Criterion: "Look speed, invert-Y and field of view have setters that
// later settings work can call. Defaults apply until then."
test("config: the look-speed, invert-Y and field-of-view setters apply over the defaults", () => {
  const defaults = { lookSpeed: 1, invertY: false, fieldOfView: CONFIG.FIELD_OF_VIEW };
  assert.equal(CONFIG.LOOK_SETTINGS.lookSpeed, defaults.lookSpeed, "default look speed is 1");
  assert.equal(CONFIG.LOOK_SETTINGS.invertY, defaults.invertY, "default invert-Y is false");
  assert.equal(CONFIG.LOOK_SETTINGS.fieldOfView, defaults.fieldOfView,
    "the default field of view is the FIELD_OF_VIEW constant");
  try {
    CONFIG.setLookSpeed(1.75);
    CONFIG.setInvertY(true);
    CONFIG.setFieldOfView(70);
    assert.equal(CONFIG.LOOK_SETTINGS.lookSpeed, 1.75);
    assert.equal(CONFIG.LOOK_SETTINGS.invertY, true);
    assert.equal(CONFIG.LOOK_SETTINGS.fieldOfView, 70);
  } finally {
    CONFIG.setLookSpeed(1);
    CONFIG.setInvertY(false);
    CONFIG.setFieldOfView(CONFIG.FIELD_OF_VIEW);
  }
});
