#!/usr/bin/env node
// ================================================================
// Playable test — the shipped stillwater.html, end to end (ticket #268)
//
// Boots the shipped page once (the stub-DOM boot of tests/boot.mjs —
// no network, no timers, fixed dt 16 ms) and drives the full flow a
// user can take, from the start screen: Walk, a walk with WASD, a
// mouse-look step, a time-of-day change, the photo keys, the menus —
// all with no page reload.
//
// Proven, from the user's side:
//  - #walk starts the walk and #hint shows in the world
//  - driving w for 60 ticks moves the walker (read through the
//    window.__stillwater.walker() exposure — { x, z } in world metres)
//  - a mouse-look step changes the view (read through
//    window.__stillwater.look() — { yaw, pitch } of the camera)
//  - setTime(t) moves the applied palette to the new time (read
//    through window.__stillwater.getAppliedPalette())
//  - P hides the HUD and flips the photoMode exposure; C downloads
//    the PNG through the photo ticket's temporary link
//  - Esc opens the pause menu and Resume on #resume closes it; Help
//    and Settings open on Enter and close on Escape, returning to
//    the pause menu
//  - the Exit link's href is ../../index.html and no location change
//    is requested anywhere in the flow
//  - zero console errors are recorded across the whole run
//
// Hermetic: node + file reads only, no network.
// Run: node tests/playable.test.mjs
// ================================================================
import path from "node:path";
import { fileURLToPath } from "node:url";

import { bootPage, keydown, elementKeydown } from "./boot.mjs";
import { paletteForTime } from "../assets/sky.js";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) {
    failed += 1;
    process.stderr.write(`FAIL - ${name}\n       ${err.message}\n`);
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

const DT = 0.016; // fixed dt — 16 ms, the same step the scene ticks by
const PALETTE_KEYS = ["sky", "fog", "water", "terrain", "grass", "sun", "light"];

// Capture console.error across the whole run — the zero-error
// assertion at the end is the exact count.
const consoleErrors = [];
const originalConsoleError = console.error;
console.error = (...args) => { consoleErrors.push(args.join(" ")); };

let boot;
try {
  boot = await bootPage({ motionAnswer: false });
} catch (err) {
  process.stderr.write(`playable.test: the page did not boot: ${err.message}\n`);
  process.exit(1);
}
if (boot.bootError) {
  process.stderr.write(`playable.test: the page did not boot: ${boot.bootError.message}\n`);
  process.exit(1);
}

const { window: win, document, app, elements } = boot;
const consoleErrorsAtBoot = boot.consoleErrors;
const stillwater = win.__stillwater;

// Record every request to navigate the page — the exit links are the
// only navigation the product may request, and they are plain anchors
// the test never clicks, so the count must stay zero across the flow.
const locationRequests = [];
const location = win.location;
let currentHref = location.href;
Object.defineProperty(location, "href", {
  configurable: true,
  enumerable: true,
  get: () => currentHref,
  set: (v) => { locationRequests.push(String(v)); currentHref = String(v); },
});

const startScreen = elements.get("start-screen");
const startPanel = elements.get("start-panel");
const walk = elements.get("walk");
const hint = elements.get("hint");
const pauseMenu = elements.get("pause-menu");
const scrim = elements.get("scrim");
const timeSlider = elements.get("time");
const resume = elements.get("resume");
const helpButton = elements.get("help");
const settingsButton = elements.get("settings");
const helpDialog = elements.get("help-dialog");
const settingsDialog = elements.get("settings-dialog");
const startExit = elements.get("start-exit");
const menuExit = elements.get("menu-exit");
const canvas = elements.get("scene");

function dispatchMouseMove(dx, dy) {
  for (const fn of [...(win.listeners.get("mousemove") ?? [])]) {
    fn({ movementX: dx, movementY: dy });
  }
}
function dispatchKeyup(key) {
  for (const fn of [...(win.listeners.get("keyup") ?? [])]) {
    fn({ key, type: "keyup" });
  }
}

// ---- the flow, from the start screen ───────────────────────────────

check("the page boots at the start screen with the walk not started", () => {
  assert(app && typeof app === "object", "the page did not return an app");
  assert(startScreen && startScreen.style.display !== "none",
    `the start screen is not visible (display ${startScreen && startScreen.style.display})`);
  assert(startPanel && startPanel.style.display !== "none",
    "the start panel is not visible");
  assert(hint && hint.style.display === "none",
    `the hint is visible before Walk (display ${hint && hint.style.display})`);
  assert(stillwater.menuOpen === false, "a menu is open before Walk");
  assert(consoleErrorsAtBoot.length === 0,
    `console.error called during boot: ${consoleErrorsAtBoot.slice(0, 3).join(" | ")}`);
});

check("clicking #walk starts the walk and shows the hint in the world", () => {
  walk.click();
  assert(startScreen.style.display === "none",
    `the start screen is not hidden (display ${startScreen.style.display})`);
  assert(hint && hint.style.display === "block",
    `the hint is not visible (display ${hint && hint.style.display})`);
  assert(stillwater.menuOpen === false, "a menu opened behind Walk");
});

check("driving w for 60 ticks moves the walker", () => {
  assert(typeof stillwater.walker === "function",
    "window.__stillwater.walker() is missing — the ticket requires the exposure");
  const before = stillwater.walker();
  assert(before && typeof before.x === "number" && typeof before.z === "number" &&
    Number.isFinite(before.x) && Number.isFinite(before.z),
    `walker() did not return a finite { x, z } object (got ${JSON.stringify(before)})`);
  keydown(win, "w");
  try {
    for (let i = 0; i < 60; i++) app.tick(DT);
  } finally {
    dispatchKeyup("w");
  }
  const after = stillwater.walker();
  const moved = Math.hypot(after.x - before.x, after.z - before.z);
  assert(after && typeof after.x === "number" && typeof after.z === "number",
    `walker() stopped returning a { x, z } object (got ${JSON.stringify(after)})`);
  assert(moved > 0.1,
    `the walker moved only ${moved.toFixed(3)} m in 60 ticks (from ${before.x.toFixed(2)}, ${before.z.toFixed(2)} to ${after.x.toFixed(2)}, ${after.z.toFixed(2)})`);
});

check("a mouse-look step changes the view", () => {
  const lookBefore = stillwater.look();
  assert(lookBefore && typeof lookBefore.yaw === "number" && typeof lookBefore.pitch === "number",
    `window.__stillwater.look() did not return { yaw, pitch } (got ${JSON.stringify(lookBefore)})`);
  dispatchMouseMove(120, 40);
  const lookAfter = stillwater.look();
  assert(lookAfter.yaw !== lookBefore.yaw,
    `yaw did not change with the mouse (${lookBefore.yaw} -> ${lookAfter.yaw})`);
});

check("setTime(t) moves the applied palette to the new time", () => {
  const target = paletteForTime(0);   // dawn
  const dusk = paletteForTime(2 / 3);
  const appliedAtBoot = stillwater.getAppliedPalette();
  assert(appliedAtBoot && appliedAtBoot.sky === dusk.sky,
    `the palette at boot is not the dusk palette (sky ${appliedAtBoot && appliedAtBoot.sky})`);
  stillwater.setTime(0);
  assert(stillwater.time === 0, `setTime did not move the time state (time ${stillwater.time})`);
  const mid = stillwater.getAppliedPalette();
  assert(mid.sky !== target.sky,
    `the palette snapped to dawn before a tick (sky ${mid.sky}) — no lerp in flight`);
  for (let i = 0; i < 25; i++) stillwater.tick(16);
  const applied = stillwater.getAppliedPalette();
  for (const key of PALETTE_KEYS) {
    assert(applied[key] === target[key],
      `the applied ${key} is ${applied[key]} — it does not follow the new time (expected ${target[key]})`);
  }
});

check("pressing P hides the HUD and flips the photo mode exposure", () => {
  keydown(win, "p");
  assert(stillwater.photoMode === true, "P did not flip photoMode to true");
  assert(hint.style.display === "none", `the hint is visible in photo mode (display ${hint.style.display})`);
  assert(pauseMenu.style.display === "none",
    `the pause menu is visible in photo mode (display ${pauseMenu.style.display})`);
  assert(helpDialog.style.display === "none" && settingsDialog.style.display === "none",
    "a dialog is visible in photo mode");
  assert(timeSlider.style.display === "none",
    `the time slider is visible in photo mode (display ${timeSlider.style.display})`);
  assert(canvas && canvas.style.display !== "none",
    "the canvas is hidden in photo mode — it is the one element photo mode must not touch");
});

// Spy the canvas's toDataURL and the document's createElement — the
// photo ticket's seam: C must call toDataURL("image/png") and
// download through a temporary link with a download attribute.
const toDataURLCalls = [];
const canvasToDataURL = canvas.toDataURL;
canvas.toDataURL = (type) => {
  toDataURLCalls.push(type);
  return "data:image/png;base64,AAAA";
};
const createdAnchors = [];
const origCreateElement = document.createElement;
document.createElement = (tag) => {
  const el = origCreateElement(tag);
  if (String(tag).toLowerCase() === "a") {
    const origClick = el.click.bind(el);
    el.click = () => { el.clicked = true; origClick(); };
    createdAnchors.push(el);
  }
  return el;
};

check("pressing C downloads the PNG through the photo ticket's temporary link", () => {
  keydown(win, "c");
  assert(toDataURLCalls.length === 1,
    `toDataURL called ${toDataURLCalls.length} times, expected 1`);
  assert(toDataURLCalls[0] === "image/png",
    `toDataURL called with ${JSON.stringify(toDataURLCalls[0])}, not "image/png"`);
  const anchors = createdAnchors.slice(-1);
  assert(anchors.length === 1, "C did not create a download link");
  const anchor = anchors[0];
  assert(typeof anchor.download === "string" && anchor.download.length > 0,
    "the download link carries no download attribute");
  assert(typeof anchor.href === "string" && /^blob:/.test(anchor.href),
    `the link href is ${JSON.stringify(anchor.href)} — it must be a blob URL, not a page load`);
  assert(anchor.clicked === true, "the download link was not clicked");
  assert(!document.body || !Array.isArray(document.body.children) ||
    !document.body.children.includes(anchor),
    "the download link stays in the body — it is not temporary");
});

check("photo mode is restored by P — the HUD comes back exactly as it was", () => {
  keydown(win, "p");
  assert(stillwater.photoMode === false, "P did not flip photoMode back to false");
  assert(hint.style.display === "block", `the hint did not come back (display ${hint.style.display})`);
});

check("Esc opens the pause menu and Resume on #resume closes it", () => {
  keydown(win, "Escape");
  assert(stillwater.menuOpen === true, "Esc did not open the pause menu (menuOpen reads false)");
  assert(pauseMenu.style.display === "flex",
    `the pause menu did not open (display ${pauseMenu.style.display})`);
  assert(scrim && scrim.style.display === "block",
    `the scrim is not up behind the menu (display ${scrim && scrim.style.display})`);
  elementKeydown(resume, "Enter");
  assert(stillwater.menuOpen === false, "Resume did not close the pause menu (menuOpen reads true)");
  assert(pauseMenu.style.display === "none",
    `the pause menu did not close (display ${pauseMenu.style.display})`);
});

check("Help opens on Enter and Escape returns to the pause menu", () => {
  keydown(win, "Escape");   // open the pause menu
  assert(stillwater.menuOpen === true, "Esc did not open the pause menu");
  elementKeydown(helpButton, "Enter");
  assert(helpDialog.style.display === "flex",
    `the Help dialog did not open (display ${helpDialog.style.display})`);
  assert(stillwater.menuOpen === true,
    "the menu flag moved while the Help dialog was open");
  keydown(win, "Escape");
  assert(helpDialog.style.display === "none",
    `the Help dialog did not close (display ${helpDialog.style.display})`);
  assert(pauseMenu.style.display === "flex",
    `the pause menu did not return beneath the dialog (display ${pauseMenu.style.display})`);
  assert(stillwater.menuOpen === true, "the menu flag did not survive the dialog close");
});

check("Settings opens on Enter and Escape returns to the pause menu", () => {
  elementKeydown(settingsButton, "Enter");
  assert(settingsDialog.style.display === "flex",
    `the Settings dialog did not open (display ${settingsDialog.style.display})`);
  keydown(win, "Escape");
  assert(settingsDialog.style.display === "none",
    `the Settings dialog did not close (display ${settingsDialog.style.display})`);
  assert(pauseMenu.style.display === "flex",
    `the pause menu did not return beneath the dialog (display ${pauseMenu.style.display})`);
  assert(stillwater.menuOpen === true, "the menu flag did not survive the dialog close");
  // Clean up: close the menu — the run resumes from the walk.
  keydown(win, "Escape");
  assert(stillwater.menuOpen === false, "the pause menu did not close on the final Esc");
});

check("the Exit links point back to ../../index.html — and the product requests no navigation", () => {
  assert(startExit && startExit.attributes.href === "../../index.html",
    `the start-screen Exit link href is ${JSON.stringify(startExit && startExit.attributes.href)}`);
  assert(menuExit && menuExit.attributes.href === "../../index.html",
    `the pause-menu Exit link href is ${JSON.stringify(menuExit && menuExit.attributes.href)}`);
  assert(locationRequests.length === 0,
    `the product requested navigation: ${locationRequests.slice(0, 3).join(" | ")}`);
  assert(app === boot.app, "the app instance changed across the flow — a page reload happened");
});

check("zero console errors are recorded across the whole flow", () => {
  assert(consoleErrors.length === 0,
    `console.error called: ${consoleErrors.slice(0, 3).join(" | ")}`);
});

console.error = originalConsoleError;
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
