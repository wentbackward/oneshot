// tests/hud.test.mjs — ticket #310: the crosshair and hotbar HUD. The
// proofs drive the real product: the HUD's visibility follows the shell
// phase through the DOM (absent before Play and behind every open menu,
// present in play), the number keys 1-3 write the selection through
// block-state and the DOM highlight follows, and a place through the
// product's own place path writes the selected type. The slot icons are
// read back from the slot canvases' own pixels, so a blank canvas reddens
// the run, and each one ties to the full-tile atlas slice the world wears,
// so a cropped icon reddens it too.
//
// The visibility mechanism is the CSS state coupling of ticket 319
// (body:has(.overlay:not([hidden])) hides the HUD furniture): the start
// screen, the pause menu and Help all hide the HUD through it. These
// proofs guard the coupling across the ticket 310 restructure — the
// crosshair and the hotbar join the same root and keep the same
// menu-aware rules. The first and fourth proofs pass against the pre-310
// tree on purpose: they pin the coupling the restructure must not break.
//
// Hermetic: the shared local static server and system Chrome of
// world-harness.mjs, nothing downloaded at run time. Run from the sandbox
// folder:  node tests/hud.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  createWorldSession,
  BROWSER_SKIP_REASON,
  FRAME_TIMEOUT_MS,
  PHASE_TIMEOUT_MS,
} from "./world-harness.mjs";
import { SPAWN_X, SPAWN_Z, EYE_HEIGHT } from "../mineworld/src/config.js";

// Physics settling on a pose: the wait budget break-place.test.mjs gives
// the same wait. Named once, never a bare number in a proof.
const SETTLE_TIMEOUT_MS = 10_000;

// The three hotbar slots in order: the block type each carries and the
// digit key that selects it (the product's own binding, proved below).
const HOTBAR_ORDER = [
  { block: "grass", digit: "1" },
  { block: "dirt", digit: "2" },
  { block: "stone", digit: "3" },
];

// Yaw/pitch that aim the camera from (ex, ey, ez) at (tx, ty, tz), the
// product's own FPS convention (the break-place.test.mjs helper).
function aimAngles(ex, ey, ez, tx, ty, tz) {
  const dx = tx - ex;
  const dy = ty - ey;
  const dz = tz - ez;
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.asin(dy / Math.hypot(dx, dy, dz)),
  };
}

// Reads the HUD's rendering state in one task. A piece counts as rendered
// only when it generates a box: a display:none ancestor zeroes every
// child's rect, so the rect is the honest witness for the whole subtree.
function readHud(page) {
  return page.evaluate(() => {
    const rendered = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return getComputedStyle(el).display !== "none" && r.width > 0 && r.height > 0;
    };
    const center = (el) => {
      const r = el.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    };
    const root = document.getElementById("hud");
    const crosshair = document.getElementById("crosshair");
    const hotbar = document.getElementById("hotbar");
    const slots = hotbar ? Array.from(hotbar.querySelectorAll(".slot")) : [];
    return {
      phase: window.mineworld.phase,
      viewport: [innerWidth, innerHeight],
      root: { present: Boolean(root), rendered: rendered(root) },
      crosshair: {
        present: Boolean(crosshair),
        rendered: rendered(crosshair),
        center: crosshair ? center(crosshair) : null,
      },
      hotbar: { present: Boolean(hotbar), rendered: rendered(hotbar) },
      slots: slots.map((slot) => {
        const icon = slot.querySelector("canvas, svg, img");
        const key = slot.querySelector("kbd");
        return {
          block: slot.dataset.block ?? null,
          selected: slot.classList.contains("is-selected"),
          iconTag: icon ? icon.tagName : null,
          iconCount: slot.querySelectorAll("canvas, svg").length,
          keyText: key ? key.textContent.trim() : null,
          keyFontPx: key ? parseFloat(getComputedStyle(key).fontSize) : 0,
        };
      }),
      hotbarImgCount: hotbar ? hotbar.querySelectorAll("img").length : 0,
      selectedHook: window.mineworld.selected ?? null,
    };
  });
}

// Waits until an overlay's visibility flips (the hidden attribute is a
// synchronous DOM write; the wait keeps the proof off a fixed sleep).
async function waitForOverlay(page, id, open, timeoutMs = PHASE_TIMEOUT_MS) {
  await page.waitForFunction(
    ([wantId, wantOpen]) =>
      (document.getElementById(wantId).hidden === false) === wantOpen,
    { timeout: timeoutMs, polling: 50 },
    [id, open],
  );
}

// Establishes the suite's shared premise: the start screen is up (the
// help.test.mjs contract: every proof establishes its own premise).
async function resetToStart(page) {
  const helpOpen = await page.evaluate(() => !document.getElementById("help").hidden);
  if (helpOpen) {
    await page.keyboard.press("Escape");
    await waitForOverlay(page, "help", false);
  }
  await page.waitForFunction(() => !document.getElementById("start").hidden, {
    timeout: PHASE_TIMEOUT_MS,
    polling: 50,
  });
}

// Ensures the world runs: enters through the real start screen, or resumes
// through the menu (closing Help first when an earlier proof left it open
// over the pause menu).
async function ensurePlaying(page) {
  const phase = await page.evaluate(() => window.mineworld.phase);
  if (phase === "start") {
    await resetToStart(page);
    await page.click("#play");
    await page.waitForFunction(() => window.mineworld.phase === "playing", {
      timeout: PHASE_TIMEOUT_MS,
      polling: 50,
    });
    return;
  }
  if (phase === "paused") {
    const helpOpen = await page.evaluate(() => !document.getElementById("help").hidden);
    if (helpOpen) {
      await page.keyboard.press("Escape");
      await waitForOverlay(page, "help", false);
    }
    await page.click("#resume");
    await page.waitForFunction(() => window.mineworld.phase === "playing", {
      timeout: PHASE_TIMEOUT_MS,
      polling: 50,
    });
  }
}

let session;

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  session = await createWorldSession({ width: 900, height: 600 });
  await session.openWorld({ presentation: false });
  // The canvas press helper the place proof dispatches through, the one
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

// --- the start screen ---------------------------------------------------------

// Criterion: "The HUD shows only during play: it is absent on the start
// screen ... It opens Help from the start screen and asserts the HUD stays
// absent." The pre-310 tree passes this proof already — the ticket 319
// coupling hides the HUD root on the start screen; the proof pins the
// coupling the ticket 310 restructure must keep.
test("hud: the HUD is absent on the start screen and stays absent through Help opened from it", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await resetToStart(page);
  let hud = await readHud(page);
  assert.equal(hud.phase, "start", "the premise: the start screen owns the session");
  assert.equal(hud.root.rendered, false, "the HUD root must be absent before Play");
  assert.equal(hud.crosshair.rendered, false, "the crosshair must be absent before Play");
  assert.equal(hud.hotbar.rendered, false, "the hotbar must be absent before Play");
  await page.click("#start-help");
  await waitForOverlay(page, "help", true);
  hud = await readHud(page);
  assert.equal(hud.root.rendered, false, "Help from the start screen must keep the HUD absent");
  assert.equal(hud.crosshair.rendered, false, "the crosshair must stay absent behind Help");
  assert.equal(hud.hotbar.rendered, false, "the hotbar must stay absent behind Help");
  await page.keyboard.press("Escape");
  await waitForOverlay(page, "help", false);
  hud = await readHud(page);
  assert.equal(hud.root.rendered, false, "closing Help must not reveal the HUD before Play");
  assert.equal(hud.crosshair.rendered, false, "the crosshair must stay absent on the start screen");
  assert.equal(hud.hotbar.rendered, false, "the hotbar must stay absent on the start screen");
});

// --- play reveals the HUD -----------------------------------------------------

// Criterion: "A DOM HUD above the canvas shows a centred crosshair and
// three hotbar slots for grass, dirt and stone. Each slot shows its digit
// key 1-3, a small icon drawn in code, and a highlighted selected slot."
// "After clicking Play it asserts the HUD root, the crosshair and the
// hotbar are visible. It asserts the crosshair is centred. ... Each of the
// three slots holds one drawn icon: a small canvas or inline svg element;
// an img element fails this check. It reads the computed font size of a
// digit label and requires at least 14 px."
test("hud: Play reveals the HUD root, a centred crosshair and the hotbar with one drawn icon and a legible digit per slot", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePlaying(page);
  const hud = await readHud(page);
  assert.equal(hud.phase, "playing", "the premise: the world runs");
  assert.ok(hud.root.present && hud.root.rendered, "the HUD root must be visible in play");
  assert.ok(hud.crosshair.present && hud.crosshair.rendered, "the crosshair must be visible in play");
  assert.ok(hud.hotbar.present && hud.hotbar.rendered, "the hotbar must be visible in play");
  // The crosshair sits at the literal centre of the view.
  const [vw, vh] = hud.viewport;
  const [cx, cy] = hud.crosshair.center;
  assert.ok(Math.abs(cx - vw / 2) <= 2 && Math.abs(cy - vh / 2) <= 2,
    `the crosshair must be centred, got (${cx}, ${cy}) in a ${vw}x${vh} view`);
  // Three slots in hotbar order, each carrying its digit key.
  assert.deepEqual(hud.slots.map((s) => s.block), HOTBAR_ORDER.map((s) => s.block),
    "the hotbar carries the grass, dirt and stone slots in order");
  assert.deepEqual(hud.slots.map((s) => s.keyText), HOTBAR_ORDER.map((s) => s.digit),
    "each slot shows its digit key");
  // One drawn icon per slot: a canvas or an inline svg, never an img.
  assert.equal(hud.hotbarImgCount, 0, "no img element may sit in the hotbar");
  for (const slot of hud.slots) {
    assert.equal(slot.iconCount, 1, `the ${slot.block} slot holds exactly one drawn icon`);
    assert.ok(slot.iconTag === "CANVAS" || slot.iconTag === "SVG",
      `the ${slot.block} icon must be a canvas or an svg, got ${slot.iconTag}`);
    // The digit label reads at the caption size or larger (the ticket's
    // 14 px floor, the --text-sm token step).
    assert.ok(slot.keyFontPx >= 14,
      `the digit label must be at least 14 px, got ${slot.keyFontPx}px`);
  }
  // The icons are painted, not empty boxes: the atlas tiles are solid, so
  // every sampled pixel carries colour.
  const icons = await page.evaluate(() =>
    Array.from(document.querySelectorAll("#hotbar .slot canvas"), (canvas) => {
      const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      let opaque = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) opaque++;
      return { size: [canvas.width, canvas.height], opaqueRatio: opaque / (data.length / 4) };
    }));
  assert.equal(icons.length, 3, "one painted icon canvas per slot");
  for (const icon of icons) {
    assert.ok(icon.size[0] > 0 && icon.size[0] <= 64,
      `the icon canvas must be small, got ${icon.size[0]}px`);
    assert.ok(icon.opaqueRatio > 0.99, "the icon canvas must be painted, not blank");
  }
  // The icons equal the blocks they place (ticket 310's recorded decision):
  // each slot canvas must tie, pixel for pixel, to the FULL-TILE slice the
  // world's faces wear (review round 2 should-fix 2). The expected slice is
  // recovered from the atlas's own UV contract — atlasRects: face UVs reach
  // the painted tile rect exactly — never from tilePixelRect: a proof that
  // read the product's slice helper would shrink together with it and stay
  // green on a crop. The fresh atlas is rebuilt with the product's own
  // seed; buildAtlas is deterministic and the atlas never rebuilds inside a
  // session (New world replaces terrain only), so the rebuild matches the
  // live canvas byte for byte. This reddens on the four-colour corner crop:
  // the crop differs from the full tile in almost every byte.
  const ties = await page.evaluate(async () => {
    const atlasMod = await import("/mineworld/src/atlas.js");
    const tokensMod = await import("/mineworld/src/tokens.js");
    const configMod = await import("/mineworld/src/config.js");
    const tokens = await tokensMod.loadTokens();
    const fresh = atlasMod.buildAtlas(tokens, configMod.WORLD_SEED);
    // The tile each slot slices: the product's own mapping (main.js).
    const SLOT_TILE = { grass: "grassSide", dirt: "dirt", stone: "stone" };
    const out = [];
    for (const slot of document.querySelectorAll("#hotbar .slot")) {
      const icon = slot.querySelector("canvas");
      const rect = fresh.rects[SLOT_TILE[slot.dataset.block]];
      // CanvasTexture uploads with flipY: canvas row 0 lands at v = 1, so
      // the painted rect's canvas y is (1 - v1) * ATLAS_PX.
      const x = Math.round(rect.u0 * atlasMod.ATLAS_PX);
      const y = Math.round((1 - rect.v1) * atlasMod.ATLAS_PX);
      const w = Math.round((rect.u1 - rect.u0) * atlasMod.ATLAS_PX);
      const h = Math.round((rect.v1 - rect.v0) * atlasMod.ATLAS_PX);
      const expected = document.createElement("canvas");
      expected.width = icon.width;
      expected.height = icon.height;
      const ectx = expected.getContext("2d");
      ectx.imageSmoothingEnabled = false; // the product's own crisp downscale
      ectx.drawImage(fresh.canvas, x, y, w, h, 0, 0, icon.width, icon.height);
      const got = icon.getContext("2d").getImageData(0, 0, icon.width, icon.height).data;
      const want = ectx.getImageData(0, 0, icon.width, icon.height).data;
      let diff = 0;
      for (let i = 0; i < got.length; i++) if (got[i] !== want[i]) diff++;
      out.push({ block: slot.dataset.block, slice: [w, h], diff });
    }
    return { tilePx: atlasMod.TILE_PX, ties: out };
  });
  assert.equal(ties.ties.length, 3, "one tie per hotbar slot");
  for (const tie of ties.ties) {
    assert.deepEqual(tie.slice, [ties.tilePx, ties.tilePx],
      `the ${tie.block} slice must span the full painted tile, got ${tie.slice}`);
    assert.equal(tie.diff, 0,
      `the ${tie.block} icon must equal the full-tile atlas slice, got ${tie.diff} differing bytes`);
  }
  // Exactly one highlighted slot: the named default, grass, at load.
  const selected = hud.slots.filter((s) => s.selected);
  assert.equal(selected.length, 1, "exactly one slot carries the selected highlight");
  assert.equal(selected[0].block, "grass", "the named default selection is grass");
  assert.equal(hud.selectedHook, "grass", "the hook reports the default selection");
});

// --- the number keys and the place path ---------------------------------------

// Criterion: "Number keys 1-3 change the selection. The selection is the
// type right-click places." "Pressing Digit1, Digit2 and Digit3 selects
// grass, dirt and stone in the hook and in the DOM. A place through the
// existing place path after Digit3 yields a stone block."
test("hud: the number keys select grass, dirt and stone in the hook and the DOM, and a place after Digit3 writes stone", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePlaying(page);
  // Each press writes block-state and moves the single highlight.
  for (const [code, type] of [["Digit1", "grass"], ["Digit2", "dirt"], ["Digit3", "stone"]]) {
    await page.keyboard.press(code);
    const hud = await readHud(page);
    assert.equal(hud.selectedHook, type, `${code} must select ${type} in the hook`);
    const selected = hud.slots.filter((s) => s.selected);
    assert.equal(selected.length, 1, `${code} must leave exactly one selected slot`);
    assert.equal(selected[0].block, type, `${code} must highlight the ${type} slot`);
  }
  // The place path. A known stage east of the spawn column: a dirt support
  // one layer under the feet level and an air cell above it, forced through
  // the grid. The spawn view aims at the support's top face; the right
  // click rides the product's own handler; the placed cell must hold the
  // SELECTED type (stone), never the support's (dirt).
  const stage = await page.evaluate(([x, z]) => {
    const mw = window.mineworld;
    let h = 0;
    while (h < 40 && mw.get(x, h, z) !== "air") h++;
    mw.setAll([[x + 1, h - 1, z, "dirt"], [x + 1, h, z, "air"]]);
    return h;
  }, [SPAWN_X, SPAWN_Z]);
  const eye = [SPAWN_X + 0.5, stage + EYE_HEIGHT, SPAWN_Z + 0.5];
  const angles = aimAngles(eye[0], eye[1], eye[2], SPAWN_X + 1.5, stage - 0.5, SPAWN_Z + 0.5);
  await page.evaluate((p) => window.mineworld.pose(p), {
    x: SPAWN_X + 0.5, y: stage, z: SPAWN_Z + 0.5, yaw: angles.yaw, pitch: angles.pitch,
  });
  await page.waitForFunction(() => window.mineworld.grounded === true, {
    timeout: SETTLE_TIMEOUT_MS,
    polling: 50,
  });
  const f0 = await page.evaluate(() => window.mineworld.frames());
  await page.waitForFunction((n) => window.mineworld.frames() >= n + 2, {
    timeout: FRAME_TIMEOUT_MS,
    polling: 50,
  }, f0);
  const aim = await page.evaluate(() => window.mineworld.aim());
  assert.ok(aim, "the forced stage must give the view a block to aim at");
  assert.deepEqual([aim.x, aim.y, aim.z], [SPAWN_X + 1, stage - 1, SPAWN_Z],
    "the ray must meet the forced support");
  assert.deepEqual([aim.nx, aim.ny, aim.nz], [0, 1, 0],
    "the placement must anchor to the support's top face");
  // ONE evaluate: dispatch the right click, then read the cells in the same
  // turn — the product writes the grid synchronously inside the handler.
  const placed = await page.evaluate(([x, y, z]) => {
    const mw = window.mineworld;
    window.__press(2);
    return { cell: mw.get(x, y, z), support: mw.get(x, y - 1, z) };
  }, [SPAWN_X + 1, stage, SPAWN_Z]);
  assert.equal(placed.cell, "stone", "the placed cell must hold the selected type (stone)");
  assert.equal(placed.support, "dirt", "the support stays dirt: the write came from the selection");
});

// --- the menu-aware visibility during play ------------------------------------

// Criterion: "...absent while any menu is open. ... During play it opens
// the pause menu, opens Help and asserts the HUD stays absent, then resumes
// and asserts the HUD returns."
test("hud: the pause menu and Help hide the HUD during play, and Resume brings it back", { skip: BROWSER_SKIP_REASON }, async () => {
  const page = session.page;
  await ensurePlaying(page);
  let hud = await readHud(page);
  assert.ok(hud.root.rendered && hud.crosshair.rendered && hud.hotbar.rendered,
    "the premise: play shows the whole HUD");
  // Escape opens the pause menu: the HUD goes absent with it.
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.mineworld.phase === "paused", {
    timeout: PHASE_TIMEOUT_MS,
    polling: 50,
  });
  await waitForOverlay(page, "pause", true);
  hud = await readHud(page);
  assert.equal(hud.root.rendered, false, "the pause menu must hide the HUD root");
  assert.equal(hud.crosshair.rendered, false, "the pause menu must hide the crosshair");
  assert.equal(hud.hotbar.rendered, false, "the pause menu must hide the hotbar");
  // Help from the pause menu: still absent behind the panel.
  await page.click("#pause-help");
  await waitForOverlay(page, "help", true);
  hud = await readHud(page);
  assert.equal(hud.root.rendered, false, "Help over the pause menu must keep the HUD absent");
  assert.equal(hud.crosshair.rendered, false, "the crosshair must stay absent behind Help");
  assert.equal(hud.hotbar.rendered, false, "the hotbar must stay absent behind Help");
  // Closing Help returns to the pause menu: still absent.
  await page.keyboard.press("Escape");
  await waitForOverlay(page, "help", false);
  await waitForOverlay(page, "pause", true);
  hud = await readHud(page);
  assert.equal(hud.root.rendered, false, "the reopened pause menu must keep the HUD absent");
  // Resume: the HUD returns.
  await page.click("#resume");
  await page.waitForFunction(() => window.mineworld.phase === "playing", {
    timeout: PHASE_TIMEOUT_MS,
    polling: 50,
  });
  hud = await readHud(page);
  assert.ok(hud.root.rendered, "Resume must bring the HUD root back");
  assert.ok(hud.crosshair.rendered, "Resume must bring the crosshair back");
  assert.ok(hud.hotbar.rendered, "Resume must bring the hotbar back");
});

// --- the error guard -----------------------------------------------------------

// No console error and no page error rides the whole run: the HUD wiring,
// the key handlers and the place proof stay clean.
test("hud: the run stays free of console and page errors", { skip: BROWSER_SKIP_REASON }, () => {
  assert.deepEqual(session.pageErrors, [], `page errors: ${session.pageErrors.join("; ")}`);
  assert.deepEqual(session.consoleErrors, [], `console errors: ${session.consoleErrors.join("; ")}`);
});