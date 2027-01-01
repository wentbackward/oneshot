// sound.test.mjs — ticket #311: the break and place sounds.
//
// The suite drives the real product through its controls and reads the
// state back through the window.mineworld hook, in the ticket's proof
// order: no audio context exists before the first user gesture and the
// Play click creates it; a gesture-driven place starts the click cue and a
// gesture-driven break starts the thud cue, each lone cue wearing exactly
// the token gain (token level × effects level × the stored volume); ten
// rapid breaks keep the summed cue gain at or under the master ceiling
// from tokens.css; halving the stored volume through the settings screen
// halves the summed cue gain; with the stored sound off neither action
// starts a source; and the product loads no audio file — every cue is
// synthesised in code.
//
// The arena is carved once, after Play: a nine-by-nine field of stone
// filled to the top solid row around the spawn, with the player posed
// straight down over it. Every proof then digs the same one-wide shaft,
// so the geometry is deterministic whatever the terrain seed.
//
// Hermetic: a local static server on an ephemeral port, the system Chrome
// binary, nothing downloaded at run time. Run from the sandbox folder:
//   node tests/sound.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createWorldSession, BROWSER_SKIP_REASON } from "./world-harness.mjs";
import {
  EYE_HEIGHT,
  PITCH_CLAMP,
  SETTINGS_DEFAULTS,
  SPAWN_X,
  SPAWN_Z,
} from "../mineworld/src/config.js";
import { ROWS } from "../mineworld/src/world.js";

// The sound levels: the proofs read the same token file the product reads,
// so the expected gains are never copied numbers (STANDARDS.md §2).
const TOKENS_CSS = readFileSync(new URL("../mineworld/style/tokens.css", import.meta.url), "utf8");
function token(name) {
  const match = new RegExp(`${name}\\s*:\\s*([0-9.]+)`).exec(TOKENS_CSS);
  assert.ok(match, `tokens.css must define ${name}`);
  return Number(match[1]);
}
const MASTER = token("--sound-master");
const EFFECTS = token("--sound-effects");
const BREAK_GAIN = token("--sound-break-gain");
const PLACE_GAIN = token("--sound-place-gain");
const DEFAULT_VOLUME = SETTINGS_DEFAULTS.volume;

// The arena: the plateau fills every row up to the top solid row, the feet
// rest on the row above it, and the half-width names the nine-by-nine field
// carved around the spawn column.
const PLATEAU_HALF = 4;
const TOP_ROW = ROWS - 2;
const FEET_ROW = ROWS - 1;

// Yaw/pitch that aim the camera from (ex, ey, ez) at (tx, ty, tz), the
// product's own FPS convention (forward = (-sin yaw cos pitch, sin pitch,
// -cos yaw cos pitch)) — the break-place suite's helper, copied verbatim.
function aimAngles(ex, ey, ez, tx, ty, tz) {
  const dx = tx - ex;
  const dy = ty - ey;
  const dz = tz - ez;
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.asin(dy / Math.hypot(dx, dy, dz)),
  };
}

// The shared session state the sequential tests build up.
let session;

// Poses the body and waits until physics has settled on it (grounded) and
// two frames have rendered — the break-place suite's settle, copied.
async function poseAndSettle(pose) {
  await session.page.evaluate((p) => window.mineworld.pose(p), pose);
  await session.page.waitForFunction(() => window.mineworld.grounded === true, {
    timeout: 10_000,
    polling: 50,
  });
  const f0 = await session.page.evaluate(() => window.mineworld.frames());
  await session.page.waitForFunction((n) => window.mineworld.frames() >= n + 2, {
    timeout: 15_000,
    polling: 50,
  }, f0);
}

// Waits until no cue is live, so a gain read measures the cue the next
// press starts and nothing else.
async function waitSilence() {
  await session.page.waitForFunction(() => window.mineworld.audio.cueGain === 0, {
    timeout: 5_000,
    polling: 50,
  });
}

// Carves the stone plateau around the spawn and poses the player straight
// down over its top. Called after Play (the physics only run in play).
async function buildPlateau() {
  await session.page.evaluate(({ sx, sz, rows, half, clamp }) => {
    const mw = window.mineworld;
    const changes = [];
    for (let x = sx - half; x <= sx + half; x++) {
      for (let z = sz - half; z <= sz + half; z++) {
        for (let y = 0; y <= rows - 2; y++) changes.push([x, y, z, "stone"]);
      }
    }
    mw.setAll(changes);
    mw.pose({ x: sx + 0.5, y: rows - 1, z: sz + 0.5, yaw: 0, pitch: -clamp });
  }, { sx: SPAWN_X, sz: SPAWN_Z, rows: ROWS, half: PLATEAU_HALF, clamp: PITCH_CLAMP });
  await poseAndSettle({
    x: SPAWN_X + 0.5, y: FEET_ROW, z: SPAWN_Z + 0.5, yaw: 0, pitch: -PITCH_CLAMP,
  });
}

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  session = await createWorldSession({ width: 900, height: 540 });
  // Simulation-only run, like the movement and break/place suites: the
  // proofs are state-based (the hook's counters and gain), never pixels.
  await session.openWorld({ presentation: false });
  // The canvas press helper the proofs dispatch through (the break-place
  // suite's helper, copied): a synthetic MouseEvent on the canvas element,
  // so every proof rides the product's own listener path.
  await session.page.evaluate(() => {
    window.__press = (button) => {
      const canvas = document.getElementById("scene");
      canvas.dispatchEvent(new MouseEvent("mousedown", {
        button,
        bubbles: true,
        cancelable: true,
      }));
    };
  });
});

after(async () => {
  if (session) await session.close();
});

// --------------------------------------------------------------------------

// Criterion: "The audio context is created or resumed on the first user
// gesture." Before any gesture the engine holds no context and no cue has
// started; the Play click — the first gesture of the run — creates it, and
// the context reaches the running state.
test("sound: the audio context waits for the first user gesture and the gesture creates it", { skip: BROWSER_SKIP_REASON }, async () => {
  const pre = await session.page.evaluate(() => window.mineworld.audio);
  assert.equal(pre.created, false, "no audio context may exist before the first user gesture");
  assert.equal(pre.breaks, 0, "no break cue may have started");
  assert.equal(pre.places, 0, "no place cue may have started");
  assert.equal(pre.cueGain, 0, "no cue gain may be live before the first gesture");

  await session.play();

  const post = await session.page.evaluate(() => window.mineworld.audio);
  assert.equal(post.created, true, "the first user gesture must create the audio context");
  await session.page.waitForFunction(() => window.mineworld.audio.state === "running", {
    timeout: 5_000,
    polling: 50,
  });
});

// Criterion: "WebAudio synthesises two short cues in code: a dull thud for
// break and a dry click for place. No audio file is loaded." proved here as
// the two counters: a gesture-driven place starts exactly one cue whose
// summed gain is the place token level scaled by effects and the stored
// volume, and a gesture-driven break starts exactly one cue at the break
// token level.
test("sound: a gesture-driven place and break each start their cue at the token gain", { skip: BROWSER_SKIP_REASON }, async () => {
  await buildPlateau();

  // The premise: straight down, the ray meets the plateau top under the
  // feet through its top face.
  const down = await session.page.evaluate(([sx, sz, top]) => {
    const mw = window.mineworld;
    return { aim: mw.aim(), cell: mw.get(sx, top, sz) };
  }, [SPAWN_X, SPAWN_Z, TOP_ROW]);
  assert.equal(down.cell, "stone", "the plateau must hold stone under the feet");
  assert.ok(down.aim, "the downward aim must select the plateau top");
  assert.deepEqual([down.aim.x, down.aim.y, down.aim.z], [SPAWN_X, TOP_ROW, SPAWN_Z],
    "the aim must select the plateau top under the feet");
  assert.deepEqual([down.aim.nx, down.aim.ny, down.aim.nz], [0, 1, 0],
    "the ray must enter the plateau top through its top face");

  // The place: aim at the top face of the plateau's east edge four blocks
  // out — a cell clear of the player box — and right click.
  const eye = [SPAWN_X + 0.5, FEET_ROW + EYE_HEIGHT, SPAWN_Z + 0.5];
  const target = [SPAWN_X + 4.5, TOP_ROW + 1, SPAWN_Z + 0.5];
  const angles = aimAngles(eye[0], eye[1], eye[2], target[0], target[1], target[2]);
  await poseAndSettle({ x: eye[0], y: FEET_ROW, z: eye[2], yaw: angles.yaw, pitch: angles.pitch });
  const aimed = await session.page.evaluate(() => window.mineworld.aim());
  assert.ok(aimed, "the edge aim must select a block");
  assert.deepEqual([aimed.x, aimed.y, aimed.z], [SPAWN_X + 4, TOP_ROW, SPAWN_Z],
    "the edge aim must select the plateau's east edge top");
  assert.deepEqual([aimed.nx, aimed.ny, aimed.nz], [0, 1, 0],
    "the placement must anchor to the edge's top face");

  // ONE evaluate: dispatch the right click, then read the counters, the
  // summed gain and the placed cell in the same turn.
  const placed = await session.page.evaluate(([px, py, pz]) => {
    const mw = window.mineworld;
    const before = mw.audio;
    window.__press(2);
    return { before, after: mw.audio, cell: mw.get(px, py, pz) };
  }, [SPAWN_X + 4, FEET_ROW, SPAWN_Z]);
  assert.equal(placed.after.places, placed.before.places + 1,
    "a gesture-driven place must start exactly one cue");
  assert.notEqual(placed.cell, "air", "the placed cell must hold a block");
  assert.ok(Math.abs(placed.after.cueGain - PLACE_GAIN * EFFECTS * DEFAULT_VOLUME) < 1e-9,
    `the lone place cue must wear the token gain, read ${placed.after.cueGain}`);

  // Back to the downward pose, in silence, then the break.
  await waitSilence();
  await poseAndSettle({
    x: SPAWN_X + 0.5, y: FEET_ROW, z: SPAWN_Z + 0.5, yaw: 0, pitch: -PITCH_CLAMP,
  });
  const broke = await session.page.evaluate(([sx, sz, top]) => {
    const mw = window.mineworld;
    const before = mw.audio;
    window.__press(0);
    return { before, after: mw.audio, cell: mw.get(sx, top, sz) };
  }, [SPAWN_X, SPAWN_Z, TOP_ROW]);
  assert.equal(broke.after.breaks, broke.before.breaks + 1,
    "a gesture-driven break must start exactly one cue");
  assert.equal(broke.cell, "air", "the broken cell must be empty in the same turn");
  assert.ok(Math.abs(broke.after.cueGain - BREAK_GAIN * EFFECTS * DEFAULT_VOLUME) < 1e-9,
    `the lone break cue must wear the token gain, read ${broke.after.cueGain}`);
});

// Criterion: "Rapid repeated actions stay under the master ceiling from the
// token file." Ten left clicks in quick succession: however many cues the
// mixer admits, the summed gain of the live cues never crosses the master
// token.
test("sound: ten rapid breaks keep the summed cue gain at or under the master ceiling", { skip: BROWSER_SKIP_REASON }, async () => {
  await poseAndSettle({
    x: SPAWN_X + 0.5, y: FEET_ROW, z: SPAWN_Z + 0.5, yaw: 0, pitch: -PITCH_CLAMP,
  });
  await waitSilence();

  const burst = await session.page.evaluate(async (count) => {
    const mw = window.mineworld;
    const before = mw.audio.breaks;
    let maxGain = 0;
    for (let i = 0; i < count; i++) {
      window.__press(0);
      maxGain = Math.max(maxGain, mw.audio.cueGain);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return { started: mw.audio.breaks - before, maxGain };
  }, 10);
  assert.ok(burst.started >= 2,
    `the burst must start several cues, started ${burst.started} of 10`);
  assert.ok(burst.maxGain > 0, "the burst must leave a live cue");
  assert.ok(burst.maxGain <= MASTER + 1e-9,
    `the summed cue gain crossed the master ceiling: ${burst.maxGain} > ${MASTER}`);
});

// Criterion: "Playback obeys the stored sound on/off and volume
// preference." The volume half through the settings screen, and the summed
// gain of the next lone break cue halves with it.
test("sound: halving the stored volume halves the summed cue gain", { skip: BROWSER_SKIP_REASON }, async () => {
  await waitSilence();
  const g1 = await session.page.evaluate(() => {
    const mw = window.mineworld;
    window.__press(0);
    return mw.audio.cueGain;
  });
  assert.ok(g1 > 0, "the first cue must be live");
  assert.ok(Math.abs(g1 - BREAK_GAIN * EFFECTS * DEFAULT_VOLUME) < 1e-9,
    `the lone break cue at the default volume must wear the token gain, read ${g1}`);

  // Halve the stored volume through the real settings screen.
  await session.page.keyboard.press("Escape");
  await session.page.waitForFunction(() => window.mineworld.phase === "paused", {
    timeout: 10_000, polling: 50,
  });
  await session.page.click("#pause-settings");
  await session.page.waitForFunction(() => document.getElementById("settings").hidden === false, {
    timeout: 5_000, polling: 50,
  });
  const half = DEFAULT_VOLUME / 2;
  await session.page.evaluate((value) => {
    const volume = document.getElementById("setting-volume");
    volume.value = String(value);
    volume.dispatchEvent(new Event("input", { bubbles: true }));
  }, half);
  assert.equal(await session.page.evaluate(() => window.mineworld.volume), half,
    "the stored volume must follow the slider");
  await session.page.click("#settings-close");
  await session.page.click("#resume");
  await session.page.waitForFunction(() => window.mineworld.phase === "playing", {
    timeout: 10_000, polling: 50,
  });

  await waitSilence();
  const g2 = await session.page.evaluate(() => {
    const mw = window.mineworld;
    window.__press(0);
    return mw.audio.cueGain;
  });
  assert.ok(g2 > 0, "the halved cue must still be live");
  assert.ok(Math.abs(g2 - g1 / 2) < 1e-9,
    `halving the stored volume must halve the summed cue gain (${g1} -> ${g2})`);
});

// Criterion: "Playback obeys the stored sound on/off" — with the stored
// sound off, a break and a place start no source and leave no cue gain.
test("sound: with sound off nothing starts", { skip: BROWSER_SKIP_REASON }, async () => {
  await session.page.keyboard.press("Escape");
  await session.page.waitForFunction(() => window.mineworld.phase === "paused", {
    timeout: 10_000, polling: 50,
  });
  await session.page.click("#pause-settings");
  await session.page.waitForFunction(() => document.getElementById("settings").hidden === false, {
    timeout: 5_000, polling: 50,
  });
  await session.page.evaluate(() => {
    const toggle = document.getElementById("setting-sound");
    toggle.checked = false;
    toggle.dispatchEvent(new Event("change", { bubbles: true }));
  });
  assert.equal(await session.page.evaluate(() => window.mineworld.sound), false,
    "the stored sound preference must follow the toggle");
  await session.page.click("#settings-close");
  await session.page.click("#resume");
  await session.page.waitForFunction(() => window.mineworld.phase === "playing", {
    timeout: 10_000, polling: 50,
  });

  const before = await session.page.evaluate(() => window.mineworld.audio);
  await session.page.evaluate(() => {
    window.__press(0);
    window.__press(2);
  });
  const after = await session.page.evaluate(() => window.mineworld.audio);
  assert.equal(after.breaks, before.breaks, "a break with sound off starts no source");
  assert.equal(after.places, before.places, "a place with sound off starts no source");
  assert.equal(after.cueGain, 0, "no cue gain may be live with sound off");
});

// Criterion: "No audio file is loaded." The resource list carries no audio
// extension, and the whole run left no page or console error.
test("sound: no audio file is loaded and the run leaves no errors", { skip: BROWSER_SKIP_REASON }, async () => {
  const audioFiles = await session.page.evaluate(() =>
    performance.getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((name) => /\.(mp3|wav|ogg|m4a|aac|flac|opus)(\?|#|$)/i.test(name)),
  );
  assert.deepEqual(audioFiles, [], "the product must load no audio file");
  assert.deepEqual(session.pageErrors, [], `page errors: ${session.pageErrors.join("; ")}`);
  assert.deepEqual(session.consoleErrors, [], `console errors: ${session.consoleErrors.join("; ")}`);
});