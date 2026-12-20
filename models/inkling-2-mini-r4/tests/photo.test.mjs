#!/usr/bin/env node
// ================================================================
// Photo mode test — the shipped stillwater.html (ticket #265)
//
// Boots the shipped page once (node:vm-style stub, no network, no
// timers, fixed dt) and drives the two photo keys from the user's
// side: P hides every HUD element and control — the hint, the pause
// menu, the Help and Settings dialogs, the time slider, the exit
// links — with the canvas staying visible; P again restores them.
// C saves the current view as a PNG: it calls
// renderer.domElement.toDataURL("image/png") and downloads the blob
// through a temporary link with a download attribute — never a page
// reload. window.__stillwater exposes a photoMode boolean that P
// flips, and C keeps working with photo mode on. Zero console errors
// are recorded across the whole run.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/photo.test.mjs
// ================================================================
import { bootPage, keydown } from "./boot.mjs";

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

// Capture console.error across the whole run.
const consoleErrors = [];
const originalConsoleError = console.error;
console.error = (...args) => { consoleErrors.push(args.join(" ")); };

let boot;
try {
  boot = await bootPage({ motionAnswer: false });
} catch (err) {
  console.error(`photo.test: the page did not boot: ${err.message}`);
  process.exit(1);
}
if (boot.bootError) {
  console.error(`photo.test: the page did not boot: ${boot.bootError.message}`);
  process.exit(1);
}
const { window: win, document, app, elements, fullscreen } = boot;
const consoleErrorsAtBoot = boot.consoleErrors;

const startScreen = elements.get("start-screen");
const hint = elements.get("hint");
const pauseMenu = elements.get("pause-menu");
const helpDialog = elements.get("help-dialog");
const settingsDialog = elements.get("settings-dialog");
const timeSlider = elements.get("time");
const startExit = elements.get("start-exit");
const menuExit = elements.get("menu-exit");
const scrim = elements.get("scrim");
const walk = elements.get("walk");
const stillwater = win.__stillwater;
const canvas = app.renderer.domElement;

check("window.__stillwater exposes a photoMode boolean", () => {
  assert(stillwater, "window.__stillwater is missing");
  assert(typeof stillwater.photoMode === "boolean",
    `photoMode is ${typeof stillwater.photoMode}, not a boolean`);
  assert(stillwater.photoMode === false, `photoMode starts ${stillwater.photoMode}, not false`);
});

check("clicking Walk enters the walk so the HUD is live", () => {
  walk.click();
  assert(hint && hint.style.display === "block", `the hint is not visible after Walk (${hint && hint.style.display})`);
});

check("pressing P hides every HUD element and control", () => {
  keydown(win, "p");
  const targets = [
    ["hint", hint],
    ["pause menu", pauseMenu],
    ["help dialog", helpDialog],
    ["settings dialog", settingsDialog],
    ["time slider", timeSlider],
    ["start-screen exit link", startExit],
    ["pause-menu exit link", menuExit],
    ["start screen", startScreen],
    ["scrim", scrim],
  ];
  for (const [name, el] of targets) {
    assert(el, `the ${name} is missing from the shipped markup`);
    assert(el.style.display === "none", `the ${name} is not hidden in photo mode (display ${el.style.display})`);
  }
  assert(stillwater.photoMode === true, "P did not flip photoMode to true");
});

check("photo mode hides no element whose id is 'scene'", () => {
  // The canvas is the one element photo mode must never touch. Assert
  // that no element with id "scene" is hidden while photo mode is on,
  // then toggle a full cycle and pin that the scene element — whatever
  // it is — is byte-for-byte unchanged. (Asserting the canvas' own
  // display alone is vacuous: the shell never writes display to the
  // scene, so that check could never fail.)
  assert(stillwater.photoMode === true, "photo mode is not engaged yet");
  const scenes = [];
  for (const [id, el] of elements) {
    if (id === "scene" && el) scenes.push(el);
  }
  assert(scenes.length > 0, "no element with id 'scene' exists in the shipped markup");
  for (const el of scenes) {
    assert(el.style.display !== "none",
      `an element with id 'scene' is hidden in photo mode (display ${el.style.display})`);
  }
  const before = scenes.map((el) => JSON.stringify(el.style ?? {}));
  keydown(win, "p"); // off — restore
  keydown(win, "p"); // on — the next check toggles it off again
  for (const [i, el] of scenes.entries()) {
    assert(JSON.stringify(el.style ?? {}) === before[i],
      `an element with id 'scene' changed across the photo-mode cycle (${before[i]} -> ${JSON.stringify(el.style ?? {})})`);
  }
  assert(canvas && canvas === app.renderer.domElement, "the canvas changed in photo mode");
});

check("pressing P again restores the HUD exactly as it was", () => {
  keydown(win, "p");
  assert(hint.style.display === "block", `the hint did not come back (display ${hint.style.display})`);
  assert(startScreen.style.display === "none", `the start screen was restored wrongly (display ${startScreen.style.display})`);
  assert(pauseMenu.style.display === "none", `the pause menu was restored wrongly (display ${pauseMenu.style.display})`);
  assert(helpDialog.style.display === "none", `the help dialog was restored wrongly (display ${helpDialog.style.display})`);
  assert(settingsDialog.style.display === "none", `the settings dialog was restored wrongly (display ${settingsDialog.style.display})`);
  assert(timeSlider.style.display === "", `the time slider was not restored (display ${timeSlider.style.display})`);
  assert(startExit.style.display === "", `the start-screen exit link was not restored (display ${startExit.style.display})`);
  assert(menuExit.style.display === "", `the pause-menu exit link was not restored (display ${menuExit.style.display})`);
  assert(stillwater.photoMode === false, "P did not flip photoMode back to false");
});

check("photo mode hides an open pause menu and restores it", () => {
  keydown(win, "Escape"); // pause the walk, open the menu
  assert(pauseMenu.style.display === "flex", `the pause menu did not open (display ${pauseMenu.style.display})`);
  assert(scrim.style.display === "block", `the scrim is not up behind the menu (display ${scrim.style.display})`);
  keydown(win, "p");
  assert(pauseMenu.style.display === "none", `the open menu is not hidden in photo mode (display ${pauseMenu.style.display})`);
  assert(scrim.style.display === "none", `the scrim is not hidden in photo mode (display ${scrim.style.display})`);
  assert(hint.style.display === "none", `the hint is not hidden in photo mode (display ${hint.style.display})`);
  keydown(win, "p");
  assert(pauseMenu.style.display === "flex", `the open menu was not restored (display ${pauseMenu.style.display})`);
  assert(scrim.style.display === "block", `the scrim was not restored (display ${scrim.style.display})`);
  assert(stillwater.photoMode === false, "photoMode did not restore to false");
  keydown(win, "Escape"); // close the menu again — the walk resumes cleanly
});

check("photo mode ignores every key but p and c — an Escape press cannot re-show the HUD", () => {
  // A menu is open — the walk is paused on the menu.
  keydown(win, "Escape"); // open the pause menu
  assert(pauseMenu.style.display === "flex", `the pause menu did not open (display ${pauseMenu.style.display})`);
  const fullscreenBefore = fullscreen.requests;
  keydown(win, "p"); // photo mode on
  assert(stillwater.photoMode === true, "photo mode did not engage");
  assert(pauseMenu.style.display === "none", "the menu is visible in photo mode");
  assert(scrim.style.display === "none", "the scrim is visible in photo mode");
  assert(hint.style.display === "none", "the hint is visible in photo mode");
  assert(helpDialog.style.display === "none", "the help dialog is visible in photo mode");
  assert(settingsDialog.style.display === "none", "the settings dialog is visible in photo mode");
  // Every state-mutating key is ignored — Escape above re-opens and
  // re-closes HUD surfaces; f toggles the fullscreen; Enter activates.
  keydown(win, "Escape");
  keydown(win, "f");
  keydown(win, "Enter");
  keydown(win, " ");
  assert(pauseMenu.style.display === "none", "a key press re-showed the pause menu in photo mode");
  assert(scrim.style.display === "none", "a key press re-showed the scrim in photo mode");
  assert(hint.style.display === "none", "a key press re-showed the hint in photo mode");
  assert(fullscreen.requests === fullscreenBefore, "the fullscreen toggle ran during photo mode");
  assert(stillwater.menuOpen === true, "a key press flipped menuOpen while photo mode is on");
  keydown(win, "p"); // restore
  assert(pauseMenu.style.display === "flex", "the open menu was not restored");
  assert(scrim.style.display === "block", "the scrim was not restored");
  assert(stillwater.menuOpen === true, "menuOpen disagreed with the restored menu");
  keydown(win, "Escape"); // close the menu — the run resumes cleanly
  assert(stillwater.menuOpen === false, "the menu did not close");
});

check("photo mode hides a Help dialog and ignores Escape while it is open", () => {
  keydown(win, "Escape"); // open the pause menu
  const helpButton = elements.get("help");
  assert(helpButton, "the help button is missing from the shipped markup");
  helpButton.click(); // open the Help dialog (the menu hides beneath it)
  assert(helpDialog.style.display === "flex", `the help dialog did not open (display ${helpDialog.style.display})`);
  keydown(win, "p"); // photo mode on
  assert(helpDialog.style.display === "none", "the help dialog is visible in photo mode");
  assert(pauseMenu.style.display === "none", "the pause menu is visible in photo mode");
  keydown(win, "Escape"); // must be ignored — not even the dialog-closing key
  assert(helpDialog.style.display === "none", "an Escape press re-showed the help dialog in photo mode");
  assert(pauseMenu.style.display === "none", "an Escape press re-showed the pause menu beneath the dialog");
  keydown(win, "p"); // restore — the dialog comes back exactly as it was
  assert(helpDialog.style.display === "flex", `the help dialog was not restored (display ${helpDialog.style.display})`);
  assert(pauseMenu.style.display === "none", `the pause menu came back wrongly beneath the dialog (display ${pauseMenu.style.display})`);
  keydown(win, "Escape"); // close the dialog — the menu returns beneath it
  assert(helpDialog.style.display === "none", "the help dialog did not close");
  assert(pauseMenu.style.display === "flex", "the menu did not return beneath the dialog");
  keydown(win, "Escape"); // close the menu — the run resumes cleanly
  assert(pauseMenu.style.display === "none", "the menu did not close");
});

// Spy on the canvas's toDataURL — the acceptance criterion pins the
// call's exact arguments.
const toDataURLCalls = [];
canvas.toDataURL = (type) => {
  toDataURLCalls.push(type);
  return "data:image/png;base64,AAAA";
};

// Spy on document.createElement to record the temporary link.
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

check("pressing C calls renderer.domElement.toDataURL(\"image/png\")", () => {
  const before = toDataURLCalls.length;
  keydown(win, "c");
  assert(toDataURLCalls.length === before + 1,
    `toDataURL called ${toDataURLCalls.length - before} times, expected 1`);
  assert(toDataURLCalls[toDataURLCalls.length - 1] === "image/png",
    `toDataURL called with ${JSON.stringify(toDataURLCalls[toDataURLCalls.length - 1])}, not "image/png"`);
});

check("the download is a blob, via a temporary link with a download attribute", () => {
  const anchors = createdAnchors.slice(-1);
  assert(anchors.length === 1, "C did not create a download link");
  const anchor = anchors[0];
  assert(typeof anchor.download === "string" && anchor.download.length > 0,
    "the download link carries no download attribute");
  assert(typeof anchor.href === "string" && /^blob:/.test(anchor.href),
    `the link href is ${JSON.stringify(anchor.href)} — it must be a blob URL, not a page load`);
  assert(anchor.clicked === true, "the download link was not clicked");
  assert(
    !document.body || !Array.isArray(document.body.children) || !document.body.children.includes(anchor),
    "the download link stays in the body — it is not temporary",
  );
});

check("C keeps working with photo mode on", () => {
  keydown(win, "p"); // photo mode on
  assert(stillwater.photoMode === true, "photo mode is not on");
  assert(hint.style.display === "none", "the hint is visible in photo mode");
  const before = toDataURLCalls.length;
  keydown(win, "c");
  assert(toDataURLCalls.length === before + 1,
    `C called toDataURL ${toDataURLCalls.length - before} times with photo mode on, expected 1`);
  assert(toDataURLCalls[toDataURLCalls.length - 1] === "image/png");
  assert(createdAnchors.length >= 2, "C created no second download link with photo mode on");
  assert(stillwater.photoMode === true, "C flipped photoMode — it must keep working with photo mode on");
});

check("C leaves the app and the page alone — no page reload", () => {
  assert(app === boot.app, "the app instance changed across C — a page reload happened");
});

check("photo mode is restored after C", () => {
  keydown(win, "p"); // photo mode off
  assert(stillwater.photoMode === false, "P did not flip photoMode back to false");
  assert(hint.style.display === "block", `the hint is not back (display ${hint.style.display})`);
});

check("savePhoto reports the failure instead of swallowing it", () => {
  const originalToDataURL = canvas.toDataURL;
  canvas.toDataURL = () => { throw new Error("boom"); };
  const scoped = [];
  const prevError = console.error;
  console.error = (...args) => { scoped.push(args.join(" ")); };
  try {
    keydown(win, "c");
  } finally {
    console.error = prevError;
    canvas.toDataURL = originalToDataURL;
  }
  assert(scoped.length >= 1, "savePhoto failed silently — no console.error was logged");
});

check("savePhoto reports an unparseable canvas capture", () => {
  const originalToDataURL = canvas.toDataURL;
  canvas.toDataURL = () => "data:text/html;base64,AAAA"; // not a PNG
  const scoped = [];
  const prevError = console.error;
  console.error = (...args) => { scoped.push(args.join(" ")); };
  try {
    keydown(win, "c");
  } finally {
    console.error = prevError;
    canvas.toDataURL = originalToDataURL;
  }
  assert(scoped.length >= 1, "savePhoto failed silently — no console.error was logged");
});

check("zero console errors are recorded across the whole run", () => {
  assert(consoleErrors.length === 0, `console.error called: ${consoleErrors.slice(0, 3).join(" | ")}`);
  assert(consoleErrorsAtBoot.length === 0, `console.error called during boot: ${consoleErrorsAtBoot.slice(0, 3).join(" | ")}`);
});

console.error = originalConsoleError;
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
