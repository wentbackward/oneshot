// tests/playthrough.test.mjs — ticket #313: the full play-through, end to end.
//
// One hermetic browser suite walks a stranger through every feature from
// the start screen, and proves the ledger's Playable row from the user's
// side: "From the start screen, a player can walk, jump, break and place
// blocks, switch blocks, open each menu, start a new world and exit, with
// no page reload."
//
// The chain, in order:
//   1. cold load; the start screen shows and carries the exit link.
//   2. a unique marker is stamped on window BEFORE the Play click.
//   3. Play; hold W to walk; Space to jump.
//   4. a left click breaks the aimed block; a right click places the
//      selected type on the exposed face.
//   5. the number keys switch the block selection.
//   6. Escape pauses; the pause screen carries the exit link; Resume
//      returns to play.
//   7. Help opens from the pause menu and Close returns to it.
//   8. Settings opens from the pause menu; a live control change persists
//      to the storage key; Close returns to the pause menu.
//   9. New world reseeds, respawns and resumes play.
//  10. the new world runs: Space jumps and lands.
//  11. the run ends: the marker is unchanged, the navigation entry count
//      is still 1, and the console ended with zero errors and zero
//      warnings — no filtering, the full message dump rides the failure.
//
// The reload proof: a page reload resets window, so the marker stamped
// before Play is the proof that no reload happened — it is asserted after
// New world and again at the end of the run. The navigation entry count
// staying 1 is the secondary check (STANDARDS.md §4.4).
//
// The exit links are confirmed by their href and where the href resolves
// (the repo-root picker). The suite never navigates: a navigation would
// leave the product and add a navigation entry, breaking the no-reload
// proof it carries.
//
// Real controls drive every step the ticket names: the Play button, the
// keyboard (W, Space, Digit1-3, Escape, Space on the settings switch),
// the menu buttons, and the canvas mousedown handlers for the break and
// the place. The window.mineworld hook is read where the state is not
// visible to the user (the grid, the counts, the selection, the seed).
// The break/place stage is forced through the grid with setAll: the
// geometry is seed-proof, and the aim, break and place still ride the
// product's own raycast and click handlers (break-place.test.mjs proves
// the same path on natural terrain).
//
// Hermetic: the shared local static server and system Chrome of
// world-harness.mjs, nothing downloaded at run time. Simulation-only run
// (presentation off, like the movement and shell suites): software GL
// renders this world below one frame per second and every proof here is
// state-based. Run from the sandbox folder:
//   node tests/playthrough.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  createWorldSession,
  BROWSER_SKIP_REASON,
  PHASE_TIMEOUT_MS,
  FRAME_TIMEOUT_MS,
} from "./world-harness.mjs";
import { EYE_HEIGHT, SPAWN_X, SPAWN_Z } from "../mineworld/src/config.js";
import { SETTINGS_STORAGE_KEY } from "../mineworld/src/settings.js";
import { respawn, holdUntilTravel, readState, sleep } from "./movement-helpers.mjs";

// The static exit link every overlay carries: the repo-root site picker.
const EXIT_HREF = "../../../index.html";
const EXIT_RESOLVES_TO = "/index.html";

// The walk: the spawn faces its open corridor (config.js, measured:
// 10+ blocks of held W stay grounded on the fixed seed). The hold ends
// on the distance, never on a clock, so a starved machine stretches the
// wall time but never the result (movement-helpers.mjs).
const WALK_MIN_BLOCKS = 3;
const WALK_BUDGET_MS = 12_000;

// The jump: JUMP_SPEED and GRAVITY are constants (config.js), so the
// apex sits near 1.26 blocks on every seed. The rise gate is the
// movement suite's 0.8.
const JUMP_MIN_RISE = 0.8;
const JUMP_LIFT_TIMEOUT_MS = 4_000;
const JUMP_LANDING_BUDGET_MS = 6_000;

// Physics settling on a pose: the wait budgets break-place.test.mjs
// gives the same wait. Named once, never a bare number in a proof.
const SETTLE_TIMEOUT_MS = 10_000;

// The console rule of the ticket: the run ends with zero errors and zero
// warnings, no filtering. The collector takes EVERY console message and
// every page error of the run; the failure quotes the full dump.
const NOISY_CONSOLE_TYPES = new Set(["error", "warning", "warn"]);

// The shared scenario state the sequential tests build up.
let session;
let markerId = null; // the unique id stamped before Play (node side: the proofs compare against the source)
let stageH = null; // the spawn column height the break/place stage forces around
let countsBefore = null; // the per-type counts recorded before the break
let countsAfterBreak = null; // the per-type counts the break left behind

const consoleMessages = []; // every console message of the run, unfiltered
const pageErrors = []; // every uncaught page error of the run

// Yaw/pitch that aim the camera from (ex, ey, ez) at (tx, ty, tz), the
// product's own FPS convention (forward = (-sin yaw cos pitch, sin pitch,
// -cos yaw cos pitch)); break-place.test.mjs names the same pair.
function aimAngles(ex, ey, ez, tx, ty, tz) {
  const dx = tx - ex;
  const dy = ty - ey;
  const dz = tz - ez;
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.asin(dy / Math.hypot(dx, dy, dz)),
  };
}

// Poses the body and waits until physics has settled on it (grounded)
// and two frames have rendered: gravity is resolved before the read or
// the click, so the aim ray cannot drift (break-place.test.mjs).
async function poseAndSettle(page, pose) {
  await page.evaluate((p) => window.mineworld.pose(p), pose);
  await page.waitForFunction(() => window.mineworld.grounded === true, {
    timeout: SETTLE_TIMEOUT_MS,
    polling: 50,
  });
  const f0 = await page.evaluate(() => window.mineworld.frames());
  await page.waitForFunction((n) => window.mineworld.frames() >= n + 2, {
    timeout: FRAME_TIMEOUT_MS,
    polling: 50,
  }, f0);
}

// Holds Space until the player has lifted off the ground, releases it,
// then tracks the apex until the landing. The grounded premise comes
// first; maxLandingDrift is checked only when the caller names it (the
// new-world jump lands on terrain the seed chose, so only the landing
// itself is proven there).
async function jumpAndLand(page, { minRise = JUMP_MIN_RISE, maxLandingDrift = null } = {}) {
  const s0 = await readState(page);
  assert.equal(s0.grounded, true, "the jump needs a grounded premise");
  await page.keyboard.down("Space");
  let rose = true;
  try {
    await page.waitForFunction(
      (y0) => window.mineworld.player.y > y0 + 0.15,
      { timeout: JUMP_LIFT_TIMEOUT_MS, polling: 50 },
      s0.y,
    );
  } catch {
    rose = false;
  } finally {
    await page.keyboard.up("Space");
  }
  assert.ok(rose, "Space did not lift the player off the ground");
  let highest = s0.y;
  const deadline = Date.now() + JUMP_LANDING_BUDGET_MS;
  for (;;) {
    const s = await readState(page);
    highest = Math.max(highest, s.y);
    if (s.grounded) break;
    assert.ok(Date.now() < deadline, "the jump did not land within the budget");
    await sleep(40);
  }
  assert.ok(highest >= s0.y + minRise,
    `the jump rose ${(highest - s0.y).toFixed(2)}, want at least ${minRise}`);
  if (maxLandingDrift !== null) {
    const s1 = await readState(page);
    assert.ok(Math.abs(s1.y - s0.y) <= maxLandingDrift,
      `landed at ${s1.y.toFixed(2)}, started at ${s0.y.toFixed(2)}`);
  }
}

// Waits for a phase flip on a timer, never on rAF (which starves with the
// frames under load; movement.test.mjs names the rule).
async function waitPhase(page, phase) {
  await page.waitForFunction(
    (want) => window.mineworld.phase === want,
    { timeout: PHASE_TIMEOUT_MS, polling: 50 },
    phase,
  );
}

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  session = await createWorldSession({ width: 900, height: 600 });
  // The console collector rides the page from the first load: every
  // message of every type joins the dump the final proof quotes.
  session.page.on("console", (msg) => {
    consoleMessages.push({ type: msg.type(), text: msg.text() });
  });
  session.page.on("pageerror", (err) => pageErrors.push(String(err)));
  await session.openWorld({ presentation: false });
});

after(async () => {
  if (session) await session.close();
});

// --- the start screen --------------------------------------------------------

// Criterion: the chain starts at the start screen, and the start screen
// carries the exit link. The link is confirmed by its href and by where
// the href resolves — the repo-root site picker.
test("playthrough: the cold start screen shows and carries the exit link to the site picker", { skip: BROWSER_SKIP_REASON }, async () => {
  const state = await session.page.evaluate(() => ({
    phase: window.mineworld.phase,
    startVisible: !document.getElementById("start").hidden,
    href: document.querySelector("#start a[href]")?.getAttribute("href") ?? null,
    resolves: (() => {
      const a = document.querySelector("#start a[href]");
      return a ? new URL(a.getAttribute("href"), location.href).pathname : null;
    })(),
  }));
  assert.equal(state.phase, "start", "the product must open in the start phase");
  assert.ok(state.startVisible, "the start screen must show on the cold load");
  assert.equal(state.href, EXIT_HREF, "the start screen exit link must be the static site-picker href");
  assert.equal(state.resolves, EXIT_RESOLVES_TO, "the exit href must resolve to the site picker at the repo root");
});

// --- Play, and the marker that proves the no-reload claim --------------------

// Criterion: "Before Play the test stamps a unique marker object on
// window." The id is generated node side, so the later comparisons read
// against the source, not against a snapshot. Then Play enters the world.
test("playthrough: the marker is stamped before Play and Play enters the world", { skip: BROWSER_SKIP_REASON }, async () => {
  markerId = randomUUID();
  await session.page.evaluate((id) => {
    window.__playthroughMarker = { id, before: "play" };
  }, markerId);
  await session.play();
  await waitPhase(session.page, "playing");
  const stamped = await session.page.evaluate(() => window.__playthroughMarker);
  assert.deepEqual(stamped, { id: markerId, before: "play" },
    "the marker must sit on window before Play");
});

// --- walk and jump ------------------------------------------------------------

// Criterion: "plays, walks, jumps" — the hold W step. The player spawns
// facing the open corridor; the hold ends on the distance travelled.
test("playthrough: holding W walks the player along the open corridor", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await respawn(page); // the spawn column, the spawn facing, grounded
  const run = await holdUntilTravel(page, "KeyW", WALK_MIN_BLOCKS, WALK_BUDGET_MS);
  const travelled = Math.hypot(run.p1.x - run.p0.x, run.p1.z - run.p0.z);
  assert.ok(travelled >= WALK_MIN_BLOCKS,
    `travelled ${travelled.toFixed(2)} blocks in ${run.elapsedMs} ms, want at least ${WALK_MIN_BLOCKS}`);
});

// Criterion: "plays, walks, jumps" — the Space step: the rise, the apex,
// the landing back on the surface the jump started from.
test("playthrough: Space jumps off the ground and lands back on the surface", { skip: BROWSER_SKIP_REASON }, async () => {
  await respawn(session.page); // a clean premise: grounded on the spawn column
  await jumpAndLand(session.page, { maxLandingDrift: 0.25 });
});

// --- break and place ----------------------------------------------------------

// Criterion: "breaks" — a left click on the canvas removes the aimed
// block. The stage: the eastern neighbour column is forced to the spawn
// column's height, so the aim geometry is seed-proof. The click rides
// the product's own mousedown handler; the grid and the counts are read
// in the same turn, so the edit must already have landed.
test("playthrough: a left click breaks the aimed block", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  stageH = await page.evaluate(([x, z]) => {
    const mw = window.mineworld;
    let h = 0;
    while (h < 40 && mw.get(x, h, z) !== "air") h++;
    // Force the neighbour column: dirt under the target, a grass target
    // at the spawn top level, air above it. The terrain below stays as
    // generated; the forced span makes the geometry deterministic. The
    // target is the surface type with dirt beneath: the grass count delta
    // of the break is then exact (a buried neighbour inheriting the
    // exposure would move a dirt count, never a grass one).
    const changes = [];
    for (let y = Math.max(0, h - 3); y <= h - 2; y++) changes.push([x + 1, y, z, "dirt"]);
    changes.push([x + 1, h - 1, z, "grass"]);
    for (let y = h; y <= h + 2; y++) changes.push([x + 1, y, z, "air"]);
    mw.setAll(changes);
    return h;
  }, [SPAWN_X, SPAWN_Z]);

  // Stand on the spawn column, aim at the neighbour's top block: the arc
  // clears the player's own column top and enters through the top face
  // (the break-place geometry, forced instead of scanned).
  const eye = [SPAWN_X + 0.5, stageH + EYE_HEIGHT, SPAWN_Z + 0.5];
  const target = [SPAWN_X + 1.5, stageH - 0.5, SPAWN_Z + 0.5];
  const angles = aimAngles(eye[0], eye[1], eye[2], target[0], target[1], target[2]);
  await poseAndSettle(page, { x: eye[0], y: stageH, z: eye[2], yaw: angles.yaw, pitch: angles.pitch });

  const aim = await page.evaluate(() => window.mineworld.aim());
  assert.ok(aim, "the aimed neighbour block must be selected");
  assert.deepEqual([aim.x, aim.y, aim.z], [SPAWN_X + 1, stageH - 1, SPAWN_Z],
    "the aim must select the forced neighbour's top block");
  assert.deepEqual([aim.nx, aim.ny, aim.nz], [0, 1, 0],
    "the ray must enter the top block through its top face");

  countsBefore = await page.evaluate(() => window.mineworld.counts());
  const broke = await page.evaluate(([x, y, z]) => {
    const mw = window.mineworld;
    document.getElementById("scene").dispatchEvent(new MouseEvent("mousedown", {
      button: 0, bubbles: true, cancelable: true,
    }));
    return { cell: mw.get(x, y, z), counts: mw.counts() };
  }, [SPAWN_X + 1, stageH - 1, SPAWN_Z]);
  assert.equal(broke.cell, "air", "the broken cell must be empty in the same turn as the click");
  assert.equal(broke.counts.grass, countsBefore.grass - 1,
    "counts() must reflect the removal: one grass surface block gone");
  countsAfterBreak = broke.counts;
});

// Criterion: "places" — a right click places the selected type (the named
// default, grass) on the exposed face. The player stands on the neighbour
// stump and aims back at the spawn column's top block: the placement
// lands above the spawn top, a cell the break never touched.
test("playthrough: a right click places the selected type on the exposed face", { skip: BROWSER_SKIP_REASON }, async () => {
  assert.ok(stageH !== null && countsAfterBreak, "the break proof must have run");
  const page = session.page;
  const backEye = [SPAWN_X + 1.5, stageH - 1 + EYE_HEIGHT, SPAWN_Z + 0.5];
  const backTarget = [SPAWN_X + 0.5, stageH - 0.5, SPAWN_Z + 0.5];
  const back = aimAngles(backEye[0], backEye[1], backEye[2], backTarget[0], backTarget[1], backTarget[2]);
  await poseAndSettle(page, { x: backEye[0], y: stageH - 1, z: backEye[2], yaw: back.yaw, pitch: back.pitch });

  const aim = await page.evaluate(() => window.mineworld.aim());
  assert.ok(aim, "the spawn column's top block must be selected");
  assert.deepEqual([aim.x, aim.y, aim.z], [SPAWN_X, stageH - 1, SPAWN_Z],
    "the aim must select the spawn column's top block");
  assert.deepEqual([aim.nx, aim.ny, aim.nz], [0, 1, 0],
    "the placement must anchor to the top face");

  const placed = await page.evaluate(([x, y, z, bx, by, bz]) => {
    const mw = window.mineworld;
    document.getElementById("scene").dispatchEvent(new MouseEvent("mousedown", {
      button: 2, bubbles: true, cancelable: true,
    }));
    return { cell: mw.get(x, y, z), broken: mw.get(bx, by, bz), counts: mw.counts() };
  }, [SPAWN_X, stageH, SPAWN_Z, SPAWN_X + 1, stageH - 1, SPAWN_Z]);
  assert.equal(placed.cell, "grass",
    "the placed cell must hold the selected default type (grass)");
  assert.equal(placed.broken, "air", "the broken cell stays broken: the place wrote a different cell");
  assert.equal(placed.counts.grass, countsAfterBreak.grass + 1, "one grass block gained on the exposed face");
});

// --- the block selection ------------------------------------------------------

// Criterion: "switches block with a number key" — Digit1-3 select
// grass, dirt and stone. The proof reads the hook's selection and the
// hotbar's single highlighted slot, and returns the selection to the
// named default.
test("playthrough: the number keys switch the selected block in the hook and the hotbar", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  for (const [code, type] of [["Digit2", "dirt"], ["Digit3", "stone"], ["Digit1", "grass"]]) {
    await page.keyboard.press(code);
    const hud = await page.evaluate(() => ({
      selected: window.mineworld.selected,
      highlighted: Array.from(document.querySelectorAll("#hotbar .slot.is-selected"), (el) => el.dataset.block),
    }));
    assert.equal(hud.selected, type, `${code} must select ${type} in the hook`);
    assert.deepEqual(hud.highlighted, [type], `${code} must highlight exactly the ${type} slot`);
  }
});

// --- pause, resume -------------------------------------------------------------

// Criterion: "pauses" and "confirms the exit link on the start and pause
// screens". Escape opens the pause menu; the menu carries the static exit
// link, confirmed by its href and where it resolves.
test("playthrough: Escape pauses and the pause screen carries the exit link to the site picker", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => window.mineworld.phase === "paused" && !document.getElementById("pause").hidden,
    { timeout: PHASE_TIMEOUT_MS, polling: 50 },
  );
  const links = await page.evaluate(() => {
    const a = document.querySelector("#pause a[href]");
    return a
      ? { href: a.getAttribute("href"), resolves: new URL(a.getAttribute("href"), location.href).pathname }
      : null;
  });
  assert.ok(links, "the pause menu must carry an exit link");
  assert.equal(links.href, EXIT_HREF, "the pause menu exit link must be the static site-picker href");
  assert.equal(links.resolves, EXIT_RESOLVES_TO, "the pause exit href must resolve to the site picker");
});

// Criterion: "resumes" — the Resume button returns to play.
test("playthrough: Resume returns to play", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await page.click("#resume");
  await page.waitForFunction(
    () => window.mineworld.phase === "playing" && document.getElementById("pause").hidden,
    { timeout: PHASE_TIMEOUT_MS, polling: 50 },
  );
});

// --- Help ----------------------------------------------------------------------

// Criterion: "opens Help" — the pause menu's Help item opens the panel
// with the control list; Close returns to the pause menu, one dialog at a
// time (openHelp hides the origin overlay and closeHelp restores it).
test("playthrough: Help opens from the pause menu and Close returns to it", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await page.keyboard.press("Escape");
  await waitPhase(page, "paused");
  await page.click("#pause-help");
  await page.waitForFunction(
    () => !document.getElementById("help").hidden && document.getElementById("pause").hidden,
    { timeout: PHASE_TIMEOUT_MS, polling: 50 },
  );
  const help = await page.evaluate(() => ({
    title: document.getElementById("help-title").textContent.trim(),
    rows: document.querySelectorAll("#help-controls li").length,
  }));
  assert.equal(help.title, "Help", "the panel must be the Help screen");
  assert.ok(help.rows > 0, "Help must list the controls it declares");
  await page.click("#help-close");
  await page.waitForFunction(
    () => document.getElementById("help").hidden && !document.getElementById("pause").hidden,
    { timeout: PHASE_TIMEOUT_MS, polling: 50 },
  );
  assert.equal(await page.evaluate(() => window.mineworld.phase), "paused",
    "closing Help must leave the pause menu open");
});

// --- Settings -------------------------------------------------------------------

// Criterion: "opens Settings, changes a setting" — the pause menu's
// Settings item opens the panel; the Invert Y switch is flipped with the
// keyboard on the focused control; the change lands live and persists to
// the storage key; Close returns to the pause menu.
test("playthrough: Settings opens from the pause menu, a live change persists to the storage key", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await page.click("#pause-settings");
  await page.waitForFunction(
    () => !document.getElementById("settings").hidden && document.getElementById("pause").hidden,
    { timeout: PHASE_TIMEOUT_MS, polling: 50 },
  );
  await page.focus("#setting-invert-y");
  const wasChecked = await page.evaluate(() => document.getElementById("setting-invert-y").checked);
  await page.keyboard.press("Space");
  const want = !wasChecked;
  assert.equal(
    await page.evaluate(() => document.getElementById("setting-invert-y").checked),
    want, "Space on the focused switch must flip it");
  assert.equal(await page.evaluate(() => window.mineworld.invertY), want,
    "the live setting must follow the switch");
  const storedRaw = await page.evaluate((key) => localStorage.getItem(key), SETTINGS_STORAGE_KEY);
  assert.ok(storedRaw, "the settings key must exist after a change");
  assert.equal(JSON.parse(storedRaw).invertY, want,
    "the change must persist under the settings key");
  await page.click("#settings-close");
  await page.waitForFunction(
    () => document.getElementById("settings").hidden && !document.getElementById("pause").hidden,
    { timeout: PHASE_TIMEOUT_MS, polling: 50 },
  );
  assert.equal(await page.evaluate(() => window.mineworld.phase), "paused",
    "closing Settings must leave the pause menu open");
});

// --- New world -------------------------------------------------------------------

// Criterion: "starts a New world" — the pause menu's New world item
// reseeds, respawns the player and resumes play. Then the first reload
// proof: the marker stamped before Play is unchanged (a reload would
// erase it), and the navigation entry count is still 1.
test("playthrough: New world reseeds, respawns and keeps the marker without a reload", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  const seedBefore = await page.evaluate(() => window.mineworld.seed);
  await page.click("#new-world");
  await page.waitForFunction(
    (seed) => window.mineworld.seed !== seed,
    { timeout: 15_000, polling: 50 },
    seedBefore,
  );
  await page.waitForFunction(
    () => window.mineworld.phase === "playing" && document.getElementById("pause").hidden,
    { timeout: PHASE_TIMEOUT_MS, polling: 50 },
  );
  await page.waitForFunction(() => window.mineworld.grounded === true, {
    timeout: SETTLE_TIMEOUT_MS,
    polling: 50,
  });
  const pos = await page.evaluate(() => window.mineworld.player);
  assert.ok(Math.abs(pos.x - (SPAWN_X + 0.5)) < 0.01 && Math.abs(pos.z - (SPAWN_Z + 0.5)) < 0.01,
    `the player must respawn at the spawn column, got (${pos.x.toFixed(2)}, ${pos.z.toFixed(2)})`);
  assert.deepEqual(await page.evaluate(() => window.__playthroughMarker), { id: markerId, before: "play" },
    "the marker must survive New world untouched: a reload would erase it");
  assert.equal(await page.evaluate(() => performance.getEntriesByType("navigation").length), 1,
    "the navigation entry count must stay 1: no reload happened");
  // A reload keeps the entry COUNT at 1 but flips the entry's type to
  // "reload" (review-313 r1): the type is the half of this secondary check
  // that can actually fail on a reload.
  assert.equal(await page.evaluate(() => performance.getEntriesByType("navigation")[0]?.type), "navigate",
    "the navigation entry must be type 'navigate': a reload would have flipped it to 'reload'");
});

// Criterion: the new world is a world the player can play — the new
// world runs: Space lifts the player off the ground and the landing
// closes the jump. The new terrain decides the landing spot, so only the
// landing itself is proven here.
test("playthrough: the new world runs — Space jumps and lands", { skip: BROWSER_SKIP_REASON }, async () => {
  await jumpAndLand(session.page);
});

// --- the run's end ----------------------------------------------------------------

// Criterion: "After ... the end of the run the test asserts the marker is
// unchanged. ... The console ends with zero errors and zero warnings." The
// final proof: the marker, the navigation entry count, and the console
// tally with no filtering — the full message dump rides the failure.
test("playthrough: the run ends with the marker intact, one navigation entry and a clean console", { skip: BROWSER_SKIP_REASON }, async () => {
  assert.deepEqual(await session.page.evaluate(() => window.__playthroughMarker), { id: markerId, before: "play" },
    "the marker must be unchanged at the end of the run: a reload would erase it");
  assert.equal(await session.page.evaluate(() => performance.getEntriesByType("navigation").length), 1,
    "the navigation entry count must stay 1 at the end of the run");
  assert.equal(await session.page.evaluate(() => performance.getEntriesByType("navigation")[0]?.type), "navigate",
    "the navigation entry must still be type 'navigate' at the end of the run: a reload would have flipped it to 'reload'");
  const noisy = consoleMessages.filter((m) => NOISY_CONSOLE_TYPES.has(m.type));
  assert.deepEqual(noisy, [],
    `the console ended with errors or warnings (no filtering); the run's full console dump:\n${
      consoleMessages.map((m) => `  [${m.type}] ${m.text}`).join("\n") || "  (no messages at all)"
    }`);
  assert.deepEqual(pageErrors, [], `page errors: ${pageErrors.join("; ") || "(none)"}`);
});
