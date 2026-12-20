#!/usr/bin/env node
// ================================================================
// Shell test — the shipped stillwater.html (ticket #259)
//
// Boots the shipped page (a stub DOM over the shipped markup, no
// network, no timers, fixed dt 16 ms) and drives the shell from the
// user's side: the start screen renders, Walk hides it and shows the
// hint, Esc opens the pause menu, every menu item and the slider are
// keyboard-reachable, Resume closes the menu and the walk resumes, F
// requests full screen, Help and Settings open dialogs that Escape
// closes, the time slider follows window.__stillwater.setTime(t), and
// the start-screen and pause-menu markup carry static exit links.
// Zero console errors are recorded across the whole run.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/shell.test.mjs
// ================================================================
import { execFileSync } from "node:child_process";
import path from "node:path";

import { bootPage, keydown, elementKeydown, sandbox } from "./boot.mjs";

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

const DT = 0.016;
const FIXED_TIME = 0.35;

// Capture console.error across the whole run — the shell test checks
// zero console errors across every step, not just the boot.
const consoleErrors = [];
const originalConsoleError = console.error;
console.error = (...args) => { consoleErrors.push(args.join(" ")); };

let boot;
try {
  boot = await bootPage({ motionAnswer: false });
} catch (err) {
  console.error(`shell.test: the page did not boot: ${err.message}`);
  process.exit(1);
}
const { window: win, document, app, html, elements, fullscreen, raf, consoleErrors: bootConsoleErrors } = boot;

if (boot.bootError) {
  console.error(`shell.test: the page did not boot: ${boot.bootError.message}`);
  process.exit(1);
}

const startScreen = elements.get("start-screen");
const walk = elements.get("walk");
const hint = elements.get("hint");
const pauseMenu = elements.get("pause-menu");
const resume = elements.get("resume");
const timeSlider = elements.get("time");
const help = elements.get("help");
const settingsBtn = elements.get("settings");
const menuExit = elements.get("menu-exit");
const helpDialog = elements.get("help-dialog");
const settingsDialog = elements.get("settings-dialog");
const stillwater = win.__stillwater;

check("the page boots and hands the app back", () => {
  assert(app && typeof app === "object", "the page did not return an app");
  assert(app.camera && app.walker && app.grass && app.scene && app.renderer, "the app is missing scene/renderer/camera/walker/grass");
});

check("zero console errors are recorded at boot", () => {
  assert(consoleErrors.length === 0, `console.error called: ${consoleErrors.slice(0, 3).join(" | ")}`);
  // boot.mjs replaces console.error for the whole inline-script import
  // and hands the boot-time errors back on the boot result — assert the
  // boot window is clean too, not just the post-boot window.
  assert(bootConsoleErrors.length === 0, `console.error called during boot: ${bootConsoleErrors.slice(0, 3).join(" | ")}`);
});

check("the start screen renders the exact title 'Walk the valley'", () => {
  const m = /<h1 id="title">([^<]*)<\/h1>/.exec(html);
  assert(m && m[1] === "Walk the valley",
    `title text is ${JSON.stringify(m && m[1])}`);
});

check("the start screen shows the controls", () => {
  const m = /<ul id="controls">([\s\S]*?)<\/ul>/.exec(html);
  const text = m ? m[1] : "";
  assert(/WASD/i.test(text), `controls do not mention WASD (has ${JSON.stringify(text)})`);
  assert(/mouse/i.test(text), `controls do not mention the mouse (has ${JSON.stringify(text)})`);
});

check("a Walk button (#walk) is on the start screen", () => {
  const m = /<button id="walk"[^>]*>([^<]*)<\/button>/.exec(html);
  assert(m && m[1] === "Walk", `Walk button label is ${JSON.stringify(m && m[1])}`);
});

check("the valley canvas sits behind the title", () => {
  // The canvas is painted first (it comes first in the markup), so
  // the start screen and every later panel sit on top of it.
  const canvasIdx = html.indexOf("<canvas id=\"scene\"");
  const startIdx = html.indexOf("<main id=\"start-screen\"");
  assert(canvasIdx !== -1, "the shipped markup has no <canvas id=\"scene\">");
  assert(startIdx !== -1, "the shipped markup has no start screen");
  assert(canvasIdx < startIdx, "the canvas must come before the start screen in the markup");
});

check("clicking #walk hides the start screen and enters the walk with no page reload", () => {
  const appBefore = app;
  walk.click();
  assert(startScreen.style.display === "none", `the start screen is still visible (display ${startScreen.style.display})`);
  assert(app === appBefore, "the app instance changed across Walk — a page reload happened");
});

check("a hint element (#hint) shows in the world after Walk", () => {
  assert(hint && hint.style.display === "block", `the hint is not visible (display ${hint && hint.style.display})`);
  // The hint text names the controls; static copy in the markup.
  const m = /<span id="hint-text">([^<]*)<\/span>/.exec(html);
  const text = m ? m[1] : "";
  assert(/WASD/.test(text) && /Mouse/.test(text) && /Esc/.test(text),
    `the hint text does not name WASD / Mouse / Esc (has ${JSON.stringify(text)})`);
});

check("the panels fit inside the viewport — border-box and a viewport-bounded width", () => {
  const startPanel = elements.get("start-panel");
  const pauseMenu = elements.get("pause-menu");
  const helpDialog = elements.get("help-dialog");
  const settingsDialog = elements.get("settings-dialog");
  assert(startPanel, "the start panel is missing");
  assert(startPanel.style.boxSizing === "border-box", `the start panel is content-box (${startPanel.style.boxSizing})`);
  assert(/100vw/.test(startPanel.style.maxWidth ?? ""), `the start panel max-width is ${startPanel.style.maxWidth} — it does not bound to the viewport`);
  for (const [name, el] of [["pause menu", pauseMenu], ["help dialog", helpDialog], ["settings dialog", settingsDialog]]) {
    assert(el, `the ${name} is missing`);
    assert(el.style.boxSizing === "border-box", `the ${name} is content-box (${el.style.boxSizing})`);
    assert(/100vw/.test(el.style.width ?? ""), `the ${name} width is ${el.style.width} — it does not bound to the viewport`);
  }
});

check("the scrim stays hidden while the walk runs", () => {
  const scrim = elements.get("scrim");
  assert(scrim, "the shipped markup carries no scrim element");
  assert(scrim.style.display !== "block", `the scrim is visible during the walk (display ${scrim.style.display})`);
});

check("the scrim sits between the scene and the menu", () => {
  const scrim = elements.get("scrim");
  assert(scrim, "the shipped markup carries no scrim element");
  const z = Number(scrim.style.zIndex);
  const menuZ = Number(elements.get("pause-menu").style.zIndex);
  const dialogZ = Number(elements.get("help-dialog").style.zIndex);
  assert(Number.isFinite(z) && z > 0, `the scrim has no usable z-index (${scrim.style.zIndex})`);
  assert(z < menuZ && z < dialogZ, `the scrim z-index ${z} is not below the menu (${menuZ}) and dialog (${dialogZ})`);
});

check("a static exit link rides in the start-screen markup", () => {
  const startRegion = html.slice(html.indexOf("<main id=\"start-screen\""), html.indexOf("</main>"));
  assert(/<a\b[^>]*\bhref\s*=\s*"\.\.\/\.\.\/index\.html"/i.test(startRegion),
    "the start screen carries no static <a href=\"../../index.html\">");
});

check("a static exit link rides in the pause-menu markup", () => {
  const pauseRegion = html.slice(html.indexOf("<nav id=\"pause-menu\""), html.indexOf("</nav>"));
  assert(/<a\b[^>]*\bhref\s*=\s*"\.\.\/\.\.\/index\.html"/i.test(pauseRegion),
    "the pause menu carries no static <a href=\"../../index.html\">");
});

// Esc opens the pause menu and the walk pauses.
check("Esc opens the pause menu and pauses the walk", () => {
  keydown(win, "Escape");
  assert(pauseMenu.style.display === "flex", `the pause menu is not open (display ${pauseMenu.style.display})`);
  assert(stillwater.menuOpen === true, "the pause menu is not reflected in window.__stillwater.menuOpen");
  const before = app.camera.position.z;
  keydown(win, "w");
  for (let i = 0; i < 8; i++) app.tick(DT);
  keyup(win, "w");
  assert(Math.abs(app.camera.position.z - before) < 1e-9,
    "the camera moved while the walk is paused — the walk did not pause");
});

function keyup(win, key) {
  for (const fn of [...(win.listeners.get("keyup") ?? [])]) fn({ key });
}

check("opening the menu shows the scrim and hides the world hint", () => {
  const scrim = elements.get("scrim");
  assert(scrim, "the shipped markup carries no scrim element");
  assert(scrim.style.display === "block", `the scrim is not shown behind the menu (display ${scrim.style.display})`);
  assert(hint.style.display === "none", `the world hint stays visible over the menu (display ${hint.style.display})`);
});

check("the pause menu lists Resume, Time of day (slider), Help, Settings and Exit", () => {
  assert(resume && resume.tagName === "button" && resume.id === "resume", "the Resume button is missing");
  assert(timeSlider && timeSlider.type === "range" && timeSlider.id === "time", "the Time of day slider (#time, range) is missing");
  assert(help && help.tagName === "button" && help.id === "help", "the Help button is missing");
  assert(settingsBtn && settingsBtn.tagName === "button" && settingsBtn.id === "settings", "the Settings button is missing");
  assert(menuExit && menuExit.tagName === "a" && menuExit.id === "menu-exit", "the Exit link in the pause menu is missing");
});

check("every menu item and the slider are keyboard-reachable", () => {
  // Native elements: buttons and an anchor for items, a range for the slider.
  for (const el of [resume, help, settingsBtn, menuExit]) {
    assert(["button", "a"].includes(el.tagName), `${el.id} is not a natively focusable element`);
  }
  assert(timeSlider && timeSlider.type === "range", "the slider is not a native range input");
});

check("the slider moves with the arrow keys", () => {
  const before = stillwater.time;
  elementKeydown(timeSlider, "ArrowRight");
  assert(stillwater.time > before, `the slider did not move (time ${before} -> ${stillwater.time})`);
  assert(parseFloat(timeSlider.value) === stillwater.time, `the slider value does not follow the time (${timeSlider.value})`);
});

check("the Help content names every control the product has at this slice", () => {
  const m = /<ul id="help-list">([\s\S]*?)<\/ul>/.exec(html);
  const text = (m ? m[1] : "").toLowerCase();
  for (const name of ["wasd", "mouse", "time of day", "esc", "full screen", "arrow"]) {
    assert(text.includes(name), `Help does not name ${name} (has ${JSON.stringify(text)})`);
  }
});

check("Enter on Help opens the Help dialog", () => {
  elementKeydown(help, "Enter");
  assert(helpDialog.style.display === "flex", "the Help dialog did not open");
});

check("opening the dialog hides the pause menu and the hint and keeps the scrim up", () => {
  const scrim = elements.get("scrim");
  assert(scrim.style.display === "block", `the scrim is hidden behind the dialog (display ${scrim.style.display})`);
  assert(pauseMenu.style.display === "none", `the pause menu stays stacked behind the dialog (display ${pauseMenu.style.display})`);
  assert(hint.style.display === "none", `the world hint shows over the dialog (display ${hint.style.display})`);
});

check("Escape closes the Help dialog and returns to the pause menu", () => {
  keydown(win, "Escape");
  assert(helpDialog.style.display === "none", "the Help dialog did not close");
  assert(pauseMenu.style.display === "flex", "the pause menu did not stay open behind the dialog");
  assert(stillwater.menuOpen === true, "the pause menu is not reflected in window.__stillwater.menuOpen");
});

check("Enter on Settings opens the Settings dialog", () => {
  elementKeydown(settingsBtn, "Enter");
  assert(settingsDialog.style.display === "flex", "the Settings dialog did not open");
});

check("Escape closes the Settings dialog and returns to the pause menu", () => {
  keydown(win, "Escape");
  assert(settingsDialog.style.display === "none", "the Settings dialog did not close");
  assert(pauseMenu.style.display === "flex", "the pause menu did not stay open behind the dialog");
});

check("Enter on Resume closes the menu and the walk resumes", () => {
  elementKeydown(resume, "Enter");
  assert(pauseMenu.style.display === "none", "the pause menu did not close");
  assert(stillwater.menuOpen === false, "the pause menu is not reflected in window.__stillwater.menuOpen");
  const before = app.camera.position.z;
  keydown(win, "w");
  for (let i = 0; i < 8; i++) app.tick(DT);
  keyup(win, "w");
  assert(Math.abs(app.camera.position.z - before) > 0,
    "the camera did not move holding w after Resume — the walk did not resume");
});

check("Resume hides the scrim and shows the world hint again", () => {
  const scrim = elements.get("scrim");
  assert(scrim.style.display === "none", `the scrim stays up after Resume (display ${scrim.style.display})`);
  assert(hint.style.display === "block", `the world hint is not shown after Resume (display ${hint.style.display})`);
});

check("pressing F while the walk is on requests full screen", () => {
  const requests = fullscreen.requests;
  keydown(win, "f");
  assert(fullscreen.requests === requests + 1, `requestFullscreen fired ${fullscreen.requests - requests} times (expected 1)`);
  assert(fullscreen.exits === 0, "exitFullscreen fired while not in full screen");
});

check("pressing F while in full screen exits full screen", () => {
  document.fullscreenElement = document.documentElement;
  const exits = fullscreen.exits;
  keydown(win, "f");
  assert(fullscreen.exits === exits + 1, "exitFullscreen did not fire while in full screen");
  document.fullscreenElement = null;
});

check("window.__stillwater exposes setTime(t) and a menuOpen boolean", () => {
  assert(stillwater && typeof stillwater.setTime === "function", "window.__stillwater.setTime is missing");
  assert(typeof stillwater.menuOpen === "boolean", "window.__stillwater.menuOpen is not a boolean");
  assert(typeof stillwater.time === "number", "window.__stillwater.time is not a number");
});

check("setTime(t) drives the slider and the time state", () => {
  stillwater.setTime(FIXED_TIME);
  assert(stillwater.time === FIXED_TIME, `the time state is ${stillwater.time}, not ${FIXED_TIME}`);
  assert(parseFloat(timeSlider.value) === FIXED_TIME, `the slider is at ${timeSlider.value}, not ${FIXED_TIME}`);
  stillwater.setTime(1.5);
  assert(stillwater.time === 1, `the time state clamped to ${stillwater.time}, not 1`);
  stillwater.setTime(-0.25);
  assert(stillwater.time === 0, `the time state clamped to ${stillwater.time}, not 0`);
  stillwater.setTime(FIXED_TIME);
  assert(parseFloat(timeSlider.value) === FIXED_TIME, `the slider does not follow setTime (${timeSlider.value})`);
});

check("zero console errors are recorded across the whole run", () => {
  assert(consoleErrors.length === 0, `console.error called: ${consoleErrors.slice(0, 3).join(" | ")}`);
  assert(bootConsoleErrors.length === 0, `console.error called during boot: ${bootConsoleErrors.slice(0, 3).join(" | ")}`);
});

check("check-back-links exits 0 on the shipped product", () => {
  execFileSync(process.execPath, [path.join(sandbox, "..", "..", "scripts", "check-back-links.mjs")], { cwd: sandbox, stdio: "pipe" });
});

console.error = originalConsoleError;
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
