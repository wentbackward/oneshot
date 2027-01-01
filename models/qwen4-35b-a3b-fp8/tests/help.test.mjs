// tests/help.test.mjs — ticket #307: the Help screen. The proofs drive the
// real product: the start screen's Help button and the pause menu's Help
// item open the panel, the lists render from the product's own declarations
// (the controls registry via the hook, the block lines in the panel), Esc
// and the Close button return to the origin screen with the focus back on
// the control that opened Help, and the F key toggles full screen from the
// start screen through the hook's fullscreen flag.
//
// Scope, per the pinned PR brief: the number-keys row arrived with ticket
// 310 (the hotbar keys 1-3 gained their writer), and the fragments below
// carry it. Break (left click) and place (right click) are in: ticket 309
// merged, and the proof ties each row to the binding the product's real
// click handler acts on (a dispatched left press breaks the aimed cell, a
// right press places one back).
//
// Every string assertion is scoped to the #help panel: a document-wide
// search would also match the start screen's control summary.
//
// Full screen: the gate's headless Chrome GRANTS requestFullscreen
// (fullscreen.test.mjs measured it), so the primary branch asserts
// document.fullscreenElement; the refusal branch — the ticket's fallback
// clause — asserts the F key toggles the hook's fullscreen flag instead.
// The product catches the rejected promise either way, and the run's error
// guard at the end proves the console stays clean on both routes.
//
// Hermetic: the shared local static server and system Chrome of
// world-harness.mjs, nothing downloaded at run time. Run from the sandbox
// folder:  node tests/help.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createWorldSession, BROWSER_SKIP_REASON, PAGE, READY_TIMEOUT_MS, FRAME_TIMEOUT_MS } from "./world-harness.mjs";
import { SPAWN_X, SPAWN_Z, EYE_HEIGHT } from "../mineworld/src/config.js";

const TAGLINE = "Explore, break and build";
const BEGIN_LINE = "Press Play to enter the world, then walk, jump and build with the keys listed below.";
const EXIT_HREF = "../../../index.html";

// The strings the ticket names, hard-coded: the panel must carry the exact
// copy, and each registry row must carry its control's fragments.
const CONTROL_FRAGMENTS = {
  walk: ["W A S D"],
  jump: ["Space"],
  look: ["mouse", "arrow keys"],
  break: ["left click"],
  place: ["right click"],
  select: ["1 2 3"],
  pause: ["Esc"],
  fullscreen: ["F"],
  "touch-pause": ["Pause button"],
};

// One line per block type, the exact copy the panel renders.
const BLOCK_LABELS = {
  grass: "Grass: the green surface layer of the hills",
  dirt: "Dirt: the brown soil layer under the grass",
  stone: "Stone: the grey rock layer under the dirt",
};

// Waits until the Help panel's visibility flips (the transition is a DOM
// attribute write; the wait keeps the proof off a fixed sleep).
async function waitForHelp(page, open, timeoutMs = 8000) {
  await page.waitForFunction(
    (want) => (document.getElementById("help").hidden === false) === want,
    { timeout: timeoutMs, polling: 50 },
    open,
  );
}

// Waits for the hook's fullscreen flag to equal `want` (ticket #328): the
// flag is the signal the fullscreenchange handler reconciles, and it lands
// after the DOM state — measured lag 2-488 ms in the bounded reproduction,
// ~500 ms under the reviewers' load. The F-key proof reads the flag only
// after this wait, never off the DOM settle alone.
async function waitForFullscreenFlag(page, want, timeoutMs = 8000) {
  await page.waitForFunction(
    (w) => window.mineworld.fullscreen === w,
    { timeout: timeoutMs, polling: 50 },
    want,
  );
}

// --- the fullscreen-flag wait guards (ticket #328) ----------------------------

// The F-key proof reads the hook's fullscreen flag off the DOM settle
// alone; the fullscreenchange handler reconciles the flag later (measured
// lag 2-488 ms in the bounded reproduction, ~500 ms under the reviewers'
// load). These guards pin the replacement wait — poll the flag until it
// reconciles, bounded — node-side, without a browser. The fake page's
// waitForFunction polls the real predicate against the shimmed window and
// honours the wait's bound, so a single stale read fails the guard for the
// right reason.
function fakeFlagPage(onPoll) {
  return {
    waitForFunction: async (pred, opts, arg) => {
      const start = Date.now();
      for (;;) {
        if (onPoll) onPoll();
        if (pred(arg) === true) return;
        if (Date.now() - start >= opts.timeout) throw new Error("TimeoutError: signal never landed");
        await new Promise((resolve) => setTimeout(resolve, 1));
      }
    },
  };
}

test("help: the fullscreen-flag wait polls until the flag reconciles instead of reading it once", async () => {
  globalThis.window = { mineworld: { fullscreen: false } };
  let polls = 0;
  const fakePage = fakeFlagPage(() => {
    polls += 1;
    if (polls === 4) globalThis.window.mineworld.fullscreen = true; // the reconciliation lands on the fourth poll
  });
  try {
    await waitForFullscreenFlag(fakePage, true, 5000);
    assert.ok(polls >= 4, `the wait must poll until the flag reconciles, it polled ${polls} time(s)`);
  } finally {
    delete globalThis.window;
  }
});

test("help: the fullscreen-flag wait fails at its bound when the flag never reconciles", async () => {
  globalThis.window = { mineworld: { fullscreen: false } };
  try {
    await assert.rejects(() => waitForFullscreenFlag(fakeFlagPage(), true, 20), /TimeoutError/);
  } finally {
    delete globalThis.window;
  }
});

// Establishes the suite's shared premise: the start screen is up. A proof
// that crashed mid-panel must not poison the next one (the suite's
// contract: every proof establishes its own premise).
async function resetToStart(page) {
  const helpOpen = await page.evaluate(() => !document.getElementById("help").hidden);
  if (helpOpen) {
    await page.keyboard.press("Escape");
    await waitForHelp(page, false);
  }
  await page.waitForFunction(() => !document.getElementById("start").hidden, {
    timeout: 8000,
    polling: 50,
  });
}

// Ensures the world runs for the playing-phase proofs: enters through the
// real start screen, or resumes through the menu (closing Help first when
// an earlier proof left it open over the pause menu).
async function ensurePlaying(page) {
  let phase = await page.evaluate(() => window.mineworld.phase);
  if (phase === "start") {
    await resetToStart(page);
    await page.click("#play");
    await page.waitForFunction(() => window.mineworld.phase === "playing", { timeout: 10_000, polling: 50 });
    return;
  }
  if (phase === "paused") {
    const helpOpen = await page.evaluate(() => !document.getElementById("help").hidden);
    if (helpOpen) {
      await page.keyboard.press("Escape");
      await waitForHelp(page, false);
    }
    await page.click("#resume");
    await page.waitForFunction(() => window.mineworld.phase === "playing", { timeout: 10_000, polling: 50 });
  }
}

let session;

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  session = await createWorldSession({ width: 900, height: 600 });
  await session.openWorld({ presentation: false });
  // The canvas press helper the binding proof dispatches through, the one
  // break-place.test.mjs installs: a synthetic MouseEvent on the canvas,
  // so the proof rides the product's own listener path.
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

// --- the panel's content, opened from the start screen ----------------------

// Criteria: "A Help screen opens with the tagline ... and one line that says
// how to begin ... It lists WASD, mouse look, arrow keys, Space, left-click
// break, right-click place, ... Esc pause, F full screen, and one line
// describing each of grass, dirt and stone." Plus the brief's anti-
// duplication proof: every registry row renders in Help, and the panel's
// rows ARE the registry — a row added to the registry appears without help
// markup changes, because the list renders from the declaration.
test("help: the start screen's Help button opens the panel with every control row, the block lines, the tagline and the begin line", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await resetToStart(page);
  await page.waitForSelector("#start-help", { visible: true, timeout: 10_000 });
  const helpTag = await page.evaluate(() => document.getElementById("start-help")?.tagName ?? null);
  assert.equal(helpTag, "BUTTON", "the start screen carries a Help button");
  await page.click("#start-help");
  await waitForHelp(page, true);
  const panel = await page.evaluate(() => {
    const help = document.getElementById("help");
    const text = (el) => (el ? el.textContent.trim() : null);
    return {
      tagline: text(help.querySelector(".tagline")),
      begin: text(help.querySelector("#help-begin")),
      controlRows: Array.from(help.querySelectorAll("[data-control]"), (el) => ({
        id: el.dataset.control,
        text: el.textContent.trim(),
      })),
      blockRows: Array.from(help.querySelectorAll("[data-block]"), (el) => ({
        id: el.dataset.block,
        text: el.textContent.trim(),
      })),
      registry: window.mineworld.controls.map((c) => ({ id: c.id, label: c.label })),
      touchDisplay: getComputedStyle(help.querySelector("#help-touch")).display,
      active: document.activeElement ? document.activeElement.id : null,
      startHidden: document.getElementById("start").hidden,
      phase: window.mineworld.phase,
    };
  });
  assert.ok(panel.startHidden, "Help replaces the start screen while it is open");
  assert.equal(panel.phase, "start", "opening Help from the start screen keeps the phase");
  assert.equal(panel.tagline, TAGLINE, "the panel carries the exact tagline");
  assert.equal(panel.begin, BEGIN_LINE, "the panel carries the exact how-to-begin line");
  // Every control string the ticket names, scoped to the panel.
  const byId = Object.fromEntries(panel.controlRows.map((r) => [r.id, r.text]));
  for (const [id, fragments] of Object.entries(CONTROL_FRAGMENTS)) {
    assert.ok(byId[id], `the panel lists the ${id} control`);
    for (const fragment of fragments) {
      assert.ok(byId[id].includes(fragment),
        `the ${id} row must carry "${fragment}", got "${byId[id]}"`);
    }
  }
  // The anti-duplication tie: the panel's rows are the registry's entries,
  // ids and labels alike, in both directions — no second list to drift.
  assert.deepEqual(panel.controlRows.map((r) => r.id).sort(), panel.registry.map((c) => c.id).sort(),
    "the panel's rows are exactly the registry's entries");
  for (const control of panel.registry) {
    assert.equal(byId[control.id], control.label,
      `the ${control.id} row renders the registry's own label`);
  }
  // One line per block type, the exact copy.
  const blockById = Object.fromEntries(panel.blockRows.map((r) => [r.id, r.text]));
  for (const [id, label] of Object.entries(BLOCK_LABELS)) {
    assert.equal(blockById[id], label, `the panel carries the ${id} block line`);
  }
  // The touch-only rows stay hidden on this fine-pointer page (the brief's
  // gate, the pause button's coarse-pointer pattern; the emulated coarse
  // proof rides the touch test below).
  assert.equal(panel.touchDisplay, "none",
    "the touch-only rows stay hidden on a fine pointer");
  // Criterion: "It asserts document.activeElement is the Close button when
  // Help opens."
  assert.equal(panel.active, "help-close", "Help opens with the focus on the Close button");
  // Criterion: "It activates the Close button with the keyboard and asserts
  // focus returns to the control that opened Help." Enter is the native
  // button activation; the focus lands back on the start screen's Help.
  await page.keyboard.press("Enter");
  await waitForHelp(page, false);
  const after = await page.evaluate(() => ({
    startHidden: document.getElementById("start").hidden,
    active: document.activeElement ? document.activeElement.id : null,
  }));
  assert.ok(!after.startHidden, "the Close button returns to the start screen");
  assert.equal(after.active, "start-help",
    "the focus returns to the control that opened Help");
});

// --- the keyboard-only contract ---------------------------------------------

// Criterion: "The Close button and the static exit link are the only
// focusable items. List lines stay plain text. ... It tabs through the open
// panel and asserts the only tab stops are the Close button and the static
// exit link, then focus wraps. It asserts no element inside the list holds a
// tabindex or is an interactive tag."
test("help: the Close button and the static exit link are the only tab stops in the open panel and focus wraps", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await resetToStart(page);
  await page.click("#start-help");
  await waitForHelp(page, true);
  const audit = await page.evaluate(() => {
    const help = document.getElementById("help");
    return {
      focusable: Array.from(
        help.querySelectorAll("a[href], button, input, select, textarea, [tabindex]"),
      ).map((el) => el.id || el.tagName),
      tabIndexAttrs: help.querySelectorAll("[tabindex]").length,
      rows: Array.from(help.querySelectorAll(".controls li"), (li) => ({
        tag: li.tagName,
        interactive: li.querySelectorAll("a[href], button, input, select, textarea").length,
        tabindex: li.querySelectorAll("[tabindex]").length,
      })),
      exitHref: document.getElementById("help-exit").getAttribute("href"),
    };
  });
  assert.deepEqual(audit.focusable.slice().sort(), ["help-close", "help-exit"],
    `the Close button and the static exit link are the only focusable items, got ${audit.focusable.join(", ")}`);
  assert.equal(audit.exitHref, EXIT_HREF, "the panel's exit link is the static site-picker href");
  assert.equal(audit.tabIndexAttrs, 0, "no element inside the panel holds a tabindex");
  assert.ok(audit.rows.length > 0, "the panel's lists carry rows");
  for (const row of audit.rows) {
    assert.equal(row.tag, "LI", "list lines stay plain text");
    assert.equal(row.interactive, 0, "no interactive tag inside a list line");
    assert.equal(row.tabindex, 0, "no tabindex inside a list line");
  }
  const focusedId = () => page.evaluate(() => document.activeElement ? document.activeElement.id : null);
  assert.equal(await focusedId(), "help-close", "the panel opens with the focus on Close");
  await page.keyboard.press("Tab");
  assert.equal(await focusedId(), "help-exit", "Tab from Close reaches the exit link");
  await page.keyboard.press("Tab");
  assert.equal(await focusedId(), "help-close",
    "Tab past the last stop wraps to Close: the panel stays keyboard-usable");
  // Shift+Tab is a held modifier, not a key name: the trap walks both ways.
  await page.keyboard.down("Shift");
  await page.keyboard.press("Tab");
  await page.keyboard.up("Shift");
  assert.equal(await focusedId(), "help-exit", "Shift+Tab from Close walks back to the exit link");
  await page.keyboard.down("Shift");
  await page.keyboard.press("Tab");
  await page.keyboard.up("Shift");
  assert.equal(await focusedId(), "help-close", "Shift+Tab wraps the other way");
  await page.keyboard.press("Enter");
  await waitForHelp(page, false);
  assert.equal(await focusedId(), "start-help", "the focus returns to the opener after the tour");
});

// --- Esc returns to the origin ----------------------------------------------

// Criterion: "Esc or a Close button returns to the screen it came from. ...
// It opens Help and presses Esc, and asserts the origin screen returns with
// focus restored." The start-screen origin; the pause origin rides its own
// proof below.
test("help: Escape closes Help from the start screen and returns the focus to the Help button", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await resetToStart(page);
  await page.click("#start-help");
  await waitForHelp(page, true);
  await page.keyboard.press("Escape");
  await waitForHelp(page, false);
  const state = await page.evaluate(() => ({
    startHidden: document.getElementById("start").hidden,
    phase: window.mineworld.phase,
    active: document.activeElement ? document.activeElement.id : null,
  }));
  assert.ok(!state.startHidden, "Esc returns to the start screen");
  assert.equal(state.phase, "start", "the phase never moved while Help was open");
  assert.equal(state.active, "start-help", "the focus returns to the control that opened Help");
});

// --- the F key from the start screen ----------------------------------------

// Criterion: "On the start screen it presses F once and asserts
// document.fullscreenElement is set, then presses F again and asserts it
// clears. The product catches a rejected requestFullscreen promise so a
// refusal logs no console error. If the headless browser refuses the full
// screen request, the test asserts the F key toggles the hook fullscreen
// flag and the console stays clean." The error guard at the end of the run
// is the console-clean witness on both branches.
test("help: the F key toggles full screen from the start screen and the hook flag follows, or rides the toggle on a refusal", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await resetToStart(page);
  assert.equal(await page.evaluate(() => window.mineworld.phase), "start",
    "the premise: the start screen is up");
  const flagBefore = await page.evaluate(() => window.mineworld.fullscreen);
  await page.keyboard.press("KeyF");
  let granted = true;
  try {
    await page.waitForFunction(() => Boolean(document.fullscreenElement), { timeout: 8000, polling: 50 });
  } catch {
    granted = false; // the browser refused the request (the ticket's fallback clause)
  }
  if (granted) {
    // The flag is the reconciled signal: the fullscreenchange handler
    // writes it after the DOM state lands (measured lag 2-488 ms, ticket
    // #328). Wait for the flag itself before reading it, in both
    // directions; the DOM waits above stay as the branch decision and the
    // state witness. The assertions are unchanged.
    await waitForFullscreenFlag(page, true);
    assert.equal(await page.evaluate(() => window.mineworld.fullscreen), true,
      "the hook's fullscreen flag follows the full screen state");
    await page.keyboard.press("KeyF");
    await page.waitForFunction(() => !document.fullscreenElement, { timeout: 8000, polling: 50 });
    await waitForFullscreenFlag(page, false);
    assert.equal(await page.evaluate(() => window.mineworld.fullscreen), false,
      "the second F clears both the state and the flag");
  } else {
    // Refusal: the caught promise keeps the console clean, and the flag
    // rides the toggle's word so the F key still visibly toggles it.
    assert.equal(await page.evaluate(() => window.mineworld.fullscreen), !flagBefore,
      "a refused request still toggles the hook's fullscreen flag");
    await page.keyboard.press("KeyF");
    assert.equal(await page.evaluate(() => window.mineworld.fullscreen), flagBefore,
      "the second press toggles the flag back");
  }
});

// --- the play route after a Help visit --------------------------------------

// Brief proof 3, second half: "starting Play from help enters the game."
// The Help visit must leave the start route intact.
test("help: starting Play after a Help visit enters the world", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await resetToStart(page);
  await page.click("#start-help");
  await waitForHelp(page, true);
  await page.keyboard.press("Escape");
  await waitForHelp(page, false);
  await session.play();
  assert.equal(await page.evaluate(() => window.mineworld.phase), "playing",
    "the world enters play after the Help visit");
});

// --- the break/place rows match the real bindings ---------------------------

// Brief proof 4: "Break and place rows match the product's real bindings
// (click handlers from #309)." The proof acts the bindings the rows name:
// a dispatched LEFT press breaks the aimed cell, a RIGHT press places one
// back — through the product's own mousedown handler, in one synchronous
// turn (physics cannot interrupt a task, the break-place pattern). The row
// texts are read from the panel and must name the button the click used.
test("help: the break and place rows name the bindings the product's click handlers act on", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePlaying(page);
  const result = await page.evaluate(([sx, sz, eye]) => {
    const mw = window.mineworld;
    const total = (counts) => counts.grass + counts.dirt + counts.stone;
    const h = (x, z) => {
      let y = 0;
      while (y < 40 && mw.get(x, y, z) !== "air") y++;
      return y;
    };
    // The capture plan's aim geometry: the spawn eye looks at the top block
    // of the east neighbour column — proven to meet within the reach, so a
    // reshuffled terrain would fail the capture loudly, not silently here.
    const hs = h(sx, sz);
    const hn = h(sx + 1, sz);
    mw.setView([sx + 0.5, hs + eye, sz + 0.5], [sx + 1.5, hn - 0.5, sz + 0.5]);
    const aim = mw.aim();
    if (!aim) return { error: "the pose aims at nothing" };
    const cell = [aim.x, aim.y, aim.z];
    const typeBefore = mw.get(cell[0], cell[1], cell[2]);
    const totalBefore = total(mw.counts());
    window.__press(0); // left click: break
    const afterBreak = mw.get(cell[0], cell[1], cell[2]);
    window.__press(2); // right click: place on the entered face
    const totalPlaced = total(mw.counts());
    return { cell, typeBefore, afterBreak, totalBefore, totalPlaced };
  }, [SPAWN_X, SPAWN_Z, EYE_HEIGHT]);
  assert.equal(result.error, undefined, result.error ?? "the pose must aim at a block");
  assert.notEqual(result.typeBefore, "air", "the aimed cell must hold a block to break");
  assert.equal(result.afterBreak, "air",
    "the LEFT click broke the aimed cell — the row must name left click");
  assert.equal(result.totalPlaced, result.totalBefore,
    "the RIGHT click placed a block back — the row must name right click");
  const rows = await page.evaluate(() => ({
    break: document.querySelector('#help [data-control="break"]').textContent.trim(),
    place: document.querySelector('#help [data-control="place"]').textContent.trim(),
  }));
  assert.ok(rows.break.includes("left click"),
    `the break row names left click, got "${rows.break}"`);
  assert.ok(rows.place.includes("right click"),
    `the place row names right click, got "${rows.place}"`);
});

// --- the pause-menu origin ---------------------------------------------------

// Criteria: "Help opens from the start screen and from the pause menu. ...
// This ticket adds the Help item to the pause menu." And: "It opens Help and
// presses Esc, and asserts the origin screen returns with focus restored."
// The menu origin: Esc returns to the menu (not to the game), the focus
// lands on the menu's Help item, and Resume still works afterwards.
test("help: Help opens from the pause menu, Escape returns to the menu with the focus on the Help item", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePlaying(page);
  // The lock settles before the Escape so the menu opens through one clean
  // route (the shell suite's premise pattern; the grant lands or the refusal
  // leaves the arrow-key mode — both reach the same menu).
  await page
    .waitForFunction(() => window.mineworld.locked === true, { timeout: 2500, polling: 50 })
    .catch(() => {});
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => window.mineworld.phase === "paused" && !document.getElementById("pause").hidden,
    { timeout: 8000, polling: 50 },
  );
  const pauseHelpTag = await page.evaluate(() => document.getElementById("pause-help")?.tagName ?? null);
  assert.equal(pauseHelpTag, "BUTTON", "the pause menu carries a Help item");
  await page.click("#pause-help");
  await waitForHelp(page, true);
  const state = await page.evaluate(() => ({
    phase: window.mineworld.phase,
    pauseHidden: document.getElementById("pause").hidden,
    active: document.activeElement ? document.activeElement.id : null,
  }));
  assert.equal(state.phase, "paused", "Help from the menu keeps the paused phase");
  assert.ok(state.pauseHidden, "Help replaces the pause menu while it is open");
  assert.equal(state.active, "help-close", "Help opens with the focus on the Close button");
  await page.keyboard.press("Escape");
  await waitForHelp(page, false);
  const back = await page.evaluate(() => ({
    phase: window.mineworld.phase,
    pauseHidden: document.getElementById("pause").hidden,
    active: document.activeElement ? document.activeElement.id : null,
  }));
  assert.equal(back.phase, "paused", "Esc on Help returns to the menu, not to the game");
  assert.ok(!back.pauseHidden, "the pause menu is back");
  assert.equal(back.active, "pause-help", "the focus returns to the menu's Help item");
  await page.click("#resume");
  await page.waitForFunction(() => window.mineworld.phase === "playing", { timeout: 8000, polling: 50 });
});

// --- the touch-only rows' gate ------------------------------------------------

// Brief proof 2: "Touch-only rows hidden on fine pointer, visible on
// emulated coarse pointer" — the same gate the pause button uses. The fine
// half is re-read here on the main page; the coarse half rides an emulated
// touch device (the fullscreen suite's pattern), whose console and page
// errors join the run's collectors.
test("help: the touch-only row is hidden on a fine pointer and visible on an emulated coarse pointer", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  // Fine-pointer half: a fresh load opens the start screen again.
  await session.reloadWorld({ presentation: false });
  await page.click("#start-help");
  await waitForHelp(page, true);
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.getElementById("help-touch")).display),
    "none",
    "the touch-only rows stay hidden on a fine pointer");
  await page.keyboard.press("Enter"); // Close: back to the start screen
  await waitForHelp(page, false);
  // Coarse-pointer half: the emulated touch device flips (pointer: coarse),
  // the CSS gate opens the rows, and the row carries a visible box.
  const aux = await session.browser.newPage();
  aux.on("console", (msg) => {
    if (msg.type() === "error") session.consoleErrors.push(msg.text());
  });
  aux.on("pageerror", (err) => session.pageErrors.push(String(err)));
  try {
    await aux.emulate({
      name: "touch-device",
      userAgent:
        "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
      viewport: { width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
    });
    await aux.goto(session.baseUrl + PAGE, { waitUntil: "load", timeout: 30_000 });
    await aux.waitForFunction("window.mineworld && window.mineworld.ready === true", {
      timeout: READY_TIMEOUT_MS,
    });
    await aux.evaluate(() => window.mineworld.setPresentation(false));
    await aux.waitForFunction("window.mineworld.frames() >= 2", { timeout: FRAME_TIMEOUT_MS });
    assert.equal(await aux.evaluate(() => matchMedia("(pointer: coarse)").matches), true,
      "the premise: the emulated device reports a coarse pointer");
    await aux.click("#start-help");
    await waitForHelp(aux, true);
    const touch = await aux.evaluate(() => {
      const section = document.getElementById("help-touch");
      const row = section.querySelector('[data-control="touch-pause"]');
      const box = row.getBoundingClientRect();
      return { display: getComputedStyle(section).display, height: box.height };
    });
    assert.notEqual(touch.display, "none",
      "the touch-only rows appear on a coarse pointer");
    assert.ok(touch.height > 0, `the touch-only row must carry a visible box, got ${touch.height}`);
  } finally {
    await aux.close();
  }
});

// --- the error guard ----------------------------------------------------------

// Brief proof 5: "No console or page errors across every route into and out
// of help" — the whole run, both origins, both F branches and the touch
// device included.
test("help: the run stays free of console and page errors", { skip: BROWSER_SKIP_REASON }, () => {
  assert.deepEqual(session.pageErrors, [], `page errors: ${session.pageErrors.join("; ")}`);
  assert.deepEqual(session.consoleErrors, [], `console errors: ${session.consoleErrors.join("; ")}`);
});
