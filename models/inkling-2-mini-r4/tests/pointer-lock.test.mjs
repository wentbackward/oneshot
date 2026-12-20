#!/usr/bin/env node
// ================================================================
// Pointer lock test — the shipped stillwater.html (ticket #266)
//
// Boots the shipped page (stub DOM, stub Pointer Lock API — no
// network, no timers, fixed dt) and drives the pointer-lock behaviour
// from the user's side: clicking the canvas calls requestPointerLock();
// mouse deltas accumulate yaw without bound (past ±180°) while the
// pitch clamps to a comfortable ±80°; Esc releases the pointer lock
// (the product calls exitPointerLock()) and opens the pause menu; a
// pointerlockchange event opens the menu; a window blur pauses the
// walk and opens the menu; and the Help dialog names photo mode.
// Zero console errors are recorded across the whole run.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/pointer-lock.test.mjs
// ================================================================
import { bootPage, keydown } from "./boot.mjs";

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try { await fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) {
    failed += 1;
    process.stderr.write(`FAIL - ${name}\n       ${err.message}\n`);
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

// Capture console.error across the whole run.
const consoleErrors = [];
const originalConsoleError = console.error;
console.error = (...args) => { consoleErrors.push(args.join(" ")); };

let boot;
try {
  boot = await bootPage({ motionAnswer: false });
} catch (err) {
  console.error(`pointer-lock.test: the page did not boot: ${err.message}`);
  process.exit(1);
}
if (boot.bootError) {
  console.error(`pointer-lock.test: the page did not boot: ${boot.bootError.message}`);
  process.exit(1);
}
const { window: win, document, app, elements, html, pointerLock } = boot;
const consoleErrorsAtBoot = boot.consoleErrors;

const canvas = elements.get("scene");
const startScreen = elements.get("start-screen");
const hint = elements.get("hint");
const walk = elements.get("walk");
const pauseMenu = elements.get("pause-menu");
const stillwater = win.__stillwater;

const DEG = Math.PI / 180;
const PITCH_LIMIT = 80 * DEG;

function dispatchMouseMove(dx, dy) {
  for (const fn of [...(win.listeners.get("mousemove") ?? [])]) {
    fn({ movementX: dx, movementY: dy });
  }
}
function dispatchBlur() {
  for (const fn of [...(win.listeners.get("blur") ?? [])]) fn({ type: "blur" });
}
function dispatchPointerLockChange() {
  for (const fn of [...(win.listeners.get("pointerlockchange") ?? [])]) {
    fn({ type: "pointerlockchange" });
  }
}

await check("the page boots and hands the app back", () => {
  assert(app && typeof app === "object", "the page did not return an app");
  assert(app.camera && app.walker && app.scene && app.renderer, "the app is missing scene/renderer/camera/walker");
});

await check("zero console errors are recorded at boot", () => {
  assert(consoleErrors.length === 0, `console.error called: ${consoleErrors.slice(0, 3).join(" | ")}`);
  assert(consoleErrorsAtBoot.length === 0, `console.error called during boot: ${consoleErrorsAtBoot.slice(0, 3).join(" | ")}`);
});

await check("clicking the canvas before Walk does not capture the mouse", () => {
  const before = pointerLock.requests;
  canvas.click();
  assert(pointerLock.requests === before,
    `requestPointerLock fired ${pointerLock.requests - before} times before the walk started`);
});

await check("clicking #walk leaves the walk live", () => {
  walk.click();
  assert(startScreen.style.display === "none", `the start screen is not hidden (display ${startScreen.style.display})`);
  assert(hint && hint.style.display === "block", `the hint is not visible after Walk (${hint && hint.style.display})`);
});

await check("clicking the canvas while the walk runs captures the mouse", () => {
  const before = pointerLock.requests;
  canvas.click();
  assert(pointerLock.requests === before + 1,
    `requestPointerLock fired ${pointerLock.requests - before} times, expected 1`);
});

await check("re-clicking the canvas while the lock is held does not re-capture the mouse", () => {
  // The stub browser holds the lock once it is granted — the product
  // must not ask for a second capture.
  document.pointerLockElement = canvas;
  const before = pointerLock.requests;
  canvas.click();
  assert(pointerLock.requests === before,
    `requestPointerLock fired ${pointerLock.requests - before} times while the lock is held`);
});

await check("mouse deltas accumulate yaw past ±180° while the pitch stays within ±80°", () => {
  dispatchMouseMove(6000, 4000);
  const look = stillwater.look();
  assert(look && typeof look.yaw === "number" && typeof look.pitch === "number",
    `window.__stillwater.look() did not return { yaw, pitch } (got ${JSON.stringify(look)})`);
  assert(Math.abs(look.yaw) > Math.PI,
    `yaw ${look.yaw} stayed within ±180° — the yaw does not accumulate`);
  assert(Math.abs(look.pitch) <= PITCH_LIMIT + 1e-9,
    `pitch ${look.pitch} (${(look.pitch / DEG).toFixed(1)}°) escaped the ±80° clamp`);
  assert(Math.abs(look.pitch) >= PITCH_LIMIT - 0.02,
    `pitch ${look.pitch} (${(look.pitch / DEG).toFixed(1)}°) never reached the clamp — the mouse delta was not honoured`);
});

await check("the look exposure reads the camera's rotation", () => {
  const look = stillwater.look();
  assert(Math.abs(look.yaw - app.camera.rotation.y) < 1e-9,
    `look().yaw ${look.yaw} disagrees with the camera ${app.camera.rotation.y}`);
  assert(Math.abs(look.pitch - app.camera.rotation.x) < 1e-9,
    `look().pitch ${look.pitch} disagrees with the camera ${app.camera.rotation.x}`);
});

await check("Esc while the lock is held releases it (exitPointerLock) and opens the pause menu", () => {
  document.pointerLockElement = canvas; // the stub browser granted the lock
  const before = pointerLock.exits;
  keydown(win, "Escape");
  assert(pointerLock.exits === before + 1,
    `exitPointerLock fired ${pointerLock.exits - before} times, expected 1`);
  assert(stillwater.menuOpen === true, "the pause menu is not open after Esc");
  assert(pauseMenu.style.display === "flex", `the pause menu is not visible (display ${pauseMenu.style.display})`);
  assert(stillwater.walkPaused === true, "the walk is not paused after Esc");
});

await check("Esc while nothing is held does not release anything and closes the menu", () => {
  // Esc opened the menu above; a second press closes it (the shell's
  // existing behaviour) and the walk resumes.
  document.pointerLockElement = null; // the stub browser already released
  const before = pointerLock.exits;
  keydown(win, "Escape");
  assert(pointerLock.exits === before,
    `exitPointerLock fired ${pointerLock.exits - before} times with no lock held`);
  assert(stillwater.menuOpen === false, "the pause menu did not close");
  assert(stillwater.walkPaused === false, "the walk is not resumed after the menu closed");
});

await check("a pointerlockchange event that loses the lock opens the pause menu", () => {
  // Simulate the browser dropping the lock mid-walk (e.g. a browser-
  // initiated release) — no keydown, no exitPointerLock.
  document.pointerLockElement = null;
  dispatchPointerLockChange();
  assert(stillwater.menuOpen === true, "the pause menu did not open on lock loss");
  assert(stillwater.walkPaused === true, "the walk is not paused on lock loss");
  assert(pauseMenu.style.display === "flex", `the pause menu is not visible (display ${pauseMenu.style.display})`);
});

await check("a pointerlockchange event that acquires the lock keeps the menu closed", () => {
  keydown(win, "Escape"); // close the menu — the run resumes
  assert(stillwater.menuOpen === false, "the menu did not close");
  document.pointerLockElement = canvas;
  dispatchPointerLockChange();
  assert(stillwater.menuOpen === false, "the menu opened on lock acquisition");
  assert(stillwater.walkPaused === false, "the walk paused on lock acquisition");
  document.pointerLockElement = null;
  dispatchPointerLockChange(); // the lock is dropped below
  assert(stillwater.menuOpen === true, "the menu did not reopen on lock loss");
  keydown(win, "Escape"); // close — the run resumes cleanly
  assert(stillwater.menuOpen === false, "the menu did not close");
});

await check("a window blur pauses the walk and opens the pause menu", () => {
  assert(stillwater.menuOpen === false, "the menu is open — blur must start from the walk");
  const before = app.camera.position.z;
  dispatchBlur();
  assert(stillwater.menuOpen === true, "the pause menu did not open on blur");
  assert(stillwater.walkPaused === true, "the walk is not paused on blur");
  keydown(win, "w");
  for (let i = 0; i < 8; i++) app.tick(0.016);
  for (const fn of [...(win.listeners.get("keyup") ?? [])]) fn({ key: "w" });
  assert(Math.abs(app.camera.position.z - before) < 1e-9,
    "the camera moved while the walk is paused on blur — the walk did not pause");
});

await check("Esc after the blur closes the menu and resumes the walk", () => {
  keydown(win, "Escape");
  assert(stillwater.menuOpen === false, "the menu did not close after blur");
  assert(stillwater.walkPaused === false, "the walk did not resume after the menu closed");
});

await check("photo mode exited via P restores the walk after a blur pauses it", () => {
  assert(stillwater.walkPaused === false, "the walk is not live before photo mode");
  keydown(win, "p");
  assert(stillwater.photoMode === true, "photo mode did not turn on");
  // Ordinary photo-mode entry leaves the walk running — the scene's own
  // WASD listener still fires; only a lock loss or blur in photo mode pauses it.
  assert(stillwater.walkPaused === false,
    "ordinary photo-mode entry paused the walk — the scene's own WASD listener must keep the walk live");
  dispatchBlur();
  assert(stillwater.walkPaused === true, "the walk did not pause on blur while photo mode was live");
  keydown(win, "p");
  assert(stillwater.photoMode === false, "photo mode did not turn off");
  assert(stillwater.walkPaused === false,
    `the walk stayed frozen after P exited photo mode (walkPaused ${stillwater.walkPaused}) — the P-restore path must return the walk to its default state`);
});

await check("a denied requestPointerLock does not surface as an unhandled rejection", async () => {
  const unhandled = [];
  const handler = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", handler);
  const original = canvas.requestPointerLock;
  try {
    canvas.requestPointerLock = () => Promise.reject(new Error("denied by the browser"));
    canvas.click(); // denied — the same call the shell makes on a canvas click
    await new Promise((r) => setTimeout(r, 20));
    assert(unhandled.length === 0,
      `${unhandled.length} unhandled rejection(s) surfaced: ${unhandled.map(String).join(" | ")}`);
  } finally {
    canvas.requestPointerLock = original;
    process.removeListener("unhandledRejection", handler);
  }
});

await check("a denied exitPointerLock does not surface as an unhandled rejection", async () => {
  const unhandled = [];
  const handler = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", handler);
  const original = document.exitPointerLock;
  try {
    document.pointerLockElement = canvas; // the lock is held
    document.exitPointerLock = () => Promise.reject(new Error("denied by the browser"));
    keydown(win, "Escape"); // releases the lock (denied) and opens the menu
    await new Promise((r) => setTimeout(r, 20));
    assert(unhandled.length === 0,
      `${unhandled.length} unhandled rejection(s) surfaced: ${unhandled.map(String).join(" | ")}`);
  } finally {
    document.exitPointerLock = original;
    document.pointerLockElement = null; // the stub would null the lock on a real release
    process.removeListener("unhandledRejection", handler);
  }
  keydown(win, "Escape"); // close the menu the first press opened — restore the run
  assert(stillwater.menuOpen === false, "the pause menu did not close after the denied release");
  assert(stillwater.walkPaused === false, "the walk did not resume after the denied release");
});

await check("the Help dialog names photo mode — P toggles, C saves", () => {
  const m = /<ul id="help-list">([\s\S]*?)<\/ul>/.exec(html);
  const text = (m ? m[1] : "").toLowerCase();
  assert(/photo/.test(text), `Help does not mention photo mode (has ${JSON.stringify(text)})`);
  assert(/\bp\b/.test(text), `Help does not name P (has ${JSON.stringify(text)})`);
  assert(/\bc\b/.test(text), `Help does not name C (has ${JSON.stringify(text)})`);
  assert(/toggle/.test(text) || /hide/.test(text), `Help does not say P toggles (has ${JSON.stringify(text)})`);
  assert(/save/.test(text), `Help does not say C saves (has ${JSON.stringify(text)})`);
});

await check("the Help dialog names the time slider and its keys — arrows, Home and End", () => {
  const m = /<ul id="help-list">([\s\S]*?)<\/ul>/.exec(html);
  const list = (m ? m[1] : "").toLowerCase();
  assert(/slider/.test(list), `Help does not mention the time slider (has ${JSON.stringify(list)})`);
  assert(/key/.test(list), `Help does not name the slider's keys (has ${JSON.stringify(list)})`);
  assert(/arrow/.test(list), `Help does not name the arrow keys (has ${JSON.stringify(list)})`);
  assert(/home/.test(list), `Help does not name Home (has ${JSON.stringify(list)})`);
  assert(/end/.test(list), `Help does not name End (has ${JSON.stringify(list)})`);
});

await check("zero console errors are recorded across the whole run", () => {
  assert(consoleErrors.length === 0, `console.error called: ${consoleErrors.slice(0, 3).join(" | ")}`);
  assert(consoleErrorsAtBoot.length === 0, `console.error called during boot: ${consoleErrorsAtBoot.slice(0, 3).join(" | ")}`);
});

console.error = originalConsoleError;
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
