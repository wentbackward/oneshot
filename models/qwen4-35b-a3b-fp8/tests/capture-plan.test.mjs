// capture-plan.test.mjs — the capture plan of ticket #312's acceptance criteria.
//
// Pure node: reads docs/design/mineworld.capture.json and checks the shape
// the capture script and the look stage depend on:
//   - the six ticket screens (start, play, closeup, pause, help, settings)
//     exist, every step carries one of the four schema kinds;
//   - the play step poses the camera at eye height through mw.pose() and
//     holds the pose (the hold guarantee of ticket #312);
//   - the closeup step cuts the layers with setAll, then poses close with
//     hold and throws when mw.aim() reads nothing, so the outline can never
//     be missing from a shipped picture;
//   - every screen captures both viewports (AC: a desktop and a phone
//     picture exist for every screen).
// Run from the sandbox folder: node tests/capture-plan.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const PLAN = JSON.parse(
  readFileSync(path.join(import.meta.dirname, "..", "docs", "design", "mineworld.capture.json"), "utf8"),
);
const SCREENS = Object.fromEntries(PLAN.screens.map((s) => [s.name, s]));
const KINDS = ["click", "press", "wait", "eval"];
const EVALS = (name) => (SCREENS[name]?.steps ?? []).filter((s) => s.eval).map((s) => s.eval).join("\n");

test("plan: the six ticket screens exist and every step carries a schema kind", () => {
  for (const name of ["start", "play", "closeup", "pause", "help", "settings"]) {
    assert.ok(SCREENS[name], `the plan lists no "${name}" screen`);
    assert.ok(SCREENS[name].steps.length > 0, `the "${name}" screen has no steps`);
    for (const step of SCREENS[name].steps) {
      const keys = Object.keys(step).filter((k) => k !== "sizes");
      assert.equal(keys.length, 1, `a "${name}" step carries ${keys.length} kinds: ${JSON.stringify(step)}`);
      assert.ok(KINDS.includes(keys[0]), `"${name}" step kind "${keys[0]}" is not in the capture schema`);
    }
  }
});

test("plan: every screen captures a desktop and a phone picture", () => {
  for (const [name, screen] of Object.entries(SCREENS)) {
    if (!("sizes" in screen)) continue; // no restriction means every size
    assert.ok(screen.sizes.includes("desktop") && screen.sizes.includes("phone"),
      `screen "${name}" restricts sizes to ${JSON.stringify(screen.sizes)}: the ticket wants both viewports`);
  }
});

test("plan: the play step poses the feet at the column top so the camera lands at eye height, and holds", () => {
  const ev = EVALS("play");
  assert.match(ev, /mw\.pose\(/, "the play step does not call window.mineworld.pose()");
  // pose() takes FEET: main.js teleports the body to y and syncCameraFromBody
  // adds EYE_HEIGHT (1.62) for the camera. Posed feet at the column top put
  // the eye at exactly eye height; the round-1 plan added 1.62 to the posed
  // y and floated the camera at twice eye height (review MUST FIX 1). The
  // regex pins the feet expression, so the old text no longer passes it.
  assert.match(
    ev,
    /py\s*=\s*h\(70,\s*70\)\s*;/,
    "the play pose does not put the feet on the column top h(70, 70): pose() adds EYE_HEIGHT itself",
  );
  // The hold rides the pose call itself (pose-hold.test.mjs proves what a
  // held pose does); the text check only pins that this screen asks for it.
  assert.match(
    ev,
    /mw\.pose\(\{[^}]*hold:\s*true/,
    "the play pose does not hold: gravity could shift the frame",
  );
});

test("plan: the closeup step cuts layers, then poses held and fails loudly without an aim", () => {
  const ev = EVALS("closeup");
  assert.match(ev, /mw\.setAll\(/, "the closeup step does not cut the column with setAll()");
  assert.match(ev, /mw\.pose\(/, "the closeup step does not call window.mineworld.pose()");
  assert.match(ev, /hold:\s*true/, "the closeup pose does not hold: gravity could shift the frame");
  assert.match(ev, /mw\.aim\(\)/, "the closeup step never checks mw.aim(): the outline could miss the picture");
  assert.match(ev, /throw new Error/, "the closeup step does not throw when the aim reads nothing");
});

test("plan: the pause step stays self-verifying on the phase hook", () => {
  assert.match(EVALS("pause"), /phase/, "the pause step no longer polls window.mineworld.phase");
});