#!/usr/bin/env node
// ================================================================
// Boot test — the shipped stillwater.html (ticket #257)
//
// Boots the real product: the HTML is read, its inline module is
// imported from a temp copy in the sandbox (the same mechanism as
// reference.test.mjs) with a stub DOM — no network, no timers. The
// scene holds a terrain mesh and a lake plane at the token
// waterLevel, distance fog whose near and far come from the token
// fogDistances, and a fog colour that equals the palette fog colour
// at dawn, noon, dusk and night. The renderer draws a frame and zero
// console errors are recorded.
//
// Note: the inline module uses a dynamic import, and dynamic import in
// node:vm needs the --experimental-vm-modules flag, which the gate
// cannot set. The boot therefore uses the temp-file import idiom of
// reference.test.mjs — the page's own inline module, against a stub
// DOM, in the test's module system.
//
// The exit link and the import-map version pin are file-content criteria
// checked by the sandbox gate (check-back-links.mjs and
// check-external-refs.mjs), not pinned here. Zero console errors are
// recorded across all three boots (first, reduced motion and normal
// motion).
//
// Hermetic: node + file reads only, no network.
// Run: node tests/scene.test.mjs
// ================================================================
import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { tokens } from "../assets/tokens.js";
import { heightAt } from "../assets/terrain.js";
import { getRipplePhase } from "../assets/water.js";
import { getSwayPhase } from "../assets/grass.js";
import { createFakeCanvas, createFakeDocument } from "./fake-gl.mjs";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const htmlPath = path.join(sandbox, "stillwater.html");

let html;
try {
  html = readFileSync(htmlPath, "utf8");
} catch (err) {
  console.error(`scene.test: cannot read stillwater.html: ${err.message}`);
  process.exit(1);
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

const palette = (name) => tokens.palettes.find((p) => p.name === name);
const fogHex = (name) => palette(name).fog;

const inlineMatch = html.match(/<script>([\s\S]*?)<\/script>/i);
assert(inlineMatch, "stillwater.html holds no inline <script>");

const inlinePath = path.join(sandbox, ".scene-inline.mjs");

// Capture console.error from any module the page pulls in — the
// renderer and the reflection pass are the most likely sources. The
// sink stays armed across all three boots (the first, reduced motion and
// normal motion) so no error escapes unseen; console.error is restored
// once every boot has completed and before the checks run.
const consoleErrors = [];
const originalConsoleError = console.error;
function startConsoleCapture() { console.error = (...args) => { consoleErrors.push(args.join(" ")); }; }
function stopConsoleCapture() { console.error = originalConsoleError; }
startConsoleCapture();

// Boot the page: stub DOM on the globals the inline module reads.
const canvas = createFakeCanvas(800, 600);
const documentStub = createFakeDocument(canvas);
const resizeListeners = [];
const windowStub = {
  innerWidth: 800,
  innerHeight: 600,
  devicePixelRatio: 1,
  document: documentStub,
  addEventListener: (type, fn) => { if (type === "resize") resizeListeners.push(fn); },
  removeEventListener: () => {},
  location: { href: "https://example.invalid/stillwater.html" },
};
globalThis.window = windowStub;
globalThis.document = documentStub;

let app = null;
let bootError = null;
writeFileSync(inlinePath, inlineMatch[1]);
try {
  await import(pathToFileURL(inlinePath).href);
  app = await windowStub.__boot;
} catch (err) {
  bootError = err;
} finally {
  if (existsSync(inlinePath)) rmSync(inlinePath, { force: true });
}

// Reduced-motion gate — a second boot with the preference on and a
// third with it off. Each gets a unique temp module so the page boots
// against a stub window that answers matchMedia() as asked. rAF is counted, not run: one scheduled frame is one
// call. The boot restores the first stub window in finally.
async function bootWithMotion(reducedMotion) {
  const tempPath = path.join(sandbox, `.scene-inline-${reducedMotion ? "reduced" : "normal"}.mjs`);
  writeFileSync(tempPath, inlineMatch[1]);
  const canvas2 = createFakeCanvas(800, 600);
  const document2 = createFakeDocument(canvas2);
  const raf = { calls: 0 };
  const bootWindow = {
    innerWidth: 800,
    innerHeight: 600,
    devicePixelRatio: 1,
    document: document2,
    requestAnimationFrame: () => { raf.calls += 1; return 1; },
    matchMedia: (query) => ({ matches: reducedMotion, media: query }),
    addEventListener: () => {},
    removeEventListener: () => {},
    location: { href: "https://example.invalid/stillwater.html" },
  };
  globalThis.window = bootWindow;
  globalThis.document = document2;
  let bootApp = null;
  let bootErr = null;
  try {
    await import(pathToFileURL(tempPath).href);
    bootApp = await bootWindow.__boot;
  } catch (err) {
    bootErr = err;
  } finally {
    if (existsSync(tempPath)) rmSync(tempPath, { force: true });
    globalThis.window = windowStub;
    globalThis.document = documentStub;
  }
  return { app: bootApp, error: bootErr, raf };
}

const reducedBoot = await bootWithMotion(true);
const normalBoot = await bootWithMotion(false);
stopConsoleCapture();

check("the page boots and hands the app back", () => {
  assert(!bootError, bootError ? `the page did not boot: ${bootError.message}` : "the page did not boot");
  assert(app && typeof app === "object", "the page did not return an app");
  assert(app.scene && app.renderer && app.camera, "the app is missing scene/renderer/camera");
});

check("the scene holds a terrain mesh", () => {
  assert(app.scene.children.includes(app.terrain), "no terrain mesh in the scene");
  assert(app.terrain && app.terrain.type === "Mesh", `terrain is not a mesh (type ${app.terrain && app.terrain.type})`);
});

check("the scene holds a lake plane at the token water level", () => {
  assert(app.scene.children.includes(app.lake), "no lake in the scene");
  assert(app.lake && app.lake.isReflector === true, "the lake is not a reflection pass");
  assert(app.lake.position.y === tokens.waterLevel, `lake at y=${app.lake.position.y} (expected ${tokens.waterLevel})`);
});

check("the scene holds distance fog from the token fogDistances", () => {
  assert(app.scene.fog && typeof app.scene.fog.near === "number", "no distance fog on the scene");
  assert(app.scene.fog.near === tokens.fogDistances.near, `fog near is ${app.scene.fog.near} (expected ${tokens.fogDistances.near})`);
  assert(app.scene.fog.far === tokens.fogDistances.far, `fog far is ${app.scene.fog.far} (expected ${tokens.fogDistances.far})`);
});

check("the fog colour equals the palette fog colour at dawn, noon, dusk and night", () => {
  for (const [name, t] of [["dawn", 0], ["noon", 1 / 3], ["dusk", 2 / 3], ["night", 1]]) {
    app.applyTime(t);
    const hex = "#" + app.scene.fog.color.getHexString();
    assert(hex.toLowerCase() === fogHex(name).toLowerCase(), `fog at ${name} is ${hex} (expected ${fogHex(name)})`);
  }
});

check("the grass fog colour follows the palette at dawn, noon, dusk and night", () => {
  for (const [name, t] of [["dawn", 0], ["noon", 1 / 3], ["dusk", 2 / 3], ["night", 1]]) {
    app.applyTime(t);
    const hex = "#" + app.grass.material.uniforms.fogColor.value.getHexString();
    assert(hex.toLowerCase() === fogHex(name).toLowerCase(), `grass fog at ${name} is ${hex} (expected ${fogHex(name)})`);
  }
});

check("the renderer draws at least one frame", () => {
  assert(app.renderer.info.render.frame >= 1, `only ${app.renderer.info.render.frame} frame(s) drawn`);
  app.render();
  assert(app.renderer.info.render.frame >= 1, "render() did not draw a frame");
});

check("zero console errors are recorded", () => {
  assert(consoleErrors.length === 0, `console.error called: ${consoleErrors.slice(0, 3).join(" | ")}`);
});

check("with reduced motion preferred, the page boots and never schedules the animation loop", () => {
  assert(!reducedBoot.error, reducedBoot.error ? `the page did not boot: ${reducedBoot.error.message}` : "the page did not boot");
  assert(reducedBoot.app && typeof reducedBoot.app === "object", "the page did not return an app");
  assert(reducedBoot.raf.calls === 0, `the animation loop was scheduled ${reducedBoot.raf.calls} time(s) despite reduced motion`);
});

check("with motion allowed, the page schedules the animation loop exactly once", () => {
  assert(!normalBoot.error, normalBoot.error ? `the page did not boot: ${normalBoot.error.message}` : "the page did not boot");
  assert(normalBoot.raf.calls === 1, `the animation loop was scheduled ${normalBoot.raf.calls} time(s) (expected exactly 1)`);
});

check("a live reduced-motion toggle off restarts the loop and resumes sway and ripple", () => {
  // Boot reduced-motion (the loop is dead). Turning motion back on must
  // start the loop and read the live flag — not the stale boot value —
  // so the phases advance again.
  assert(reducedBoot.app, "the reduced-motion boot returned no app");
  const swayBefore = getSwayPhase();
  const rippleBefore = getRipplePhase();
  reducedBoot.app.setReducedMotion(false);
  assert(reducedBoot.raf.calls === 1, `the loop was not scheduled after the toggle off (${reducedBoot.raf.calls})`);
  reducedBoot.app.tick(0.016);
  assert(getSwayPhase() - swayBefore > 0, "the sway did not advance after the live toggle off");
  assert(getRipplePhase() - rippleBefore > 0, "the ripple did not advance after the live toggle off");
  // Toggling back on freezes the scene again (still no advance).
  const swayBack = getSwayPhase();
  const rippleBack = getRipplePhase();
  reducedBoot.app.setReducedMotion(true);
  reducedBoot.app.tick(0.016);
  assert(getSwayPhase() - swayBack === 0, "the sway advanced after the live toggle back on");
  assert(getRipplePhase() - rippleBack === 0, "the ripple advanced after the live toggle back on");
});


check("the stars are unaffected by distance fog", () => {
  assert(app.stars.material.fog === false, `stars material has fog=${app.stars.material.fog} — every star sits beyond the fog far distance and would render as the fog colour`);
});

check("at night the stars are on and render in the palette light colour", () => {
  const night = tokens.palettes.find((p) => p.name === "night");
  app.applyTime(1);
  assert(app.stars.visible === true, "stars are hidden at night");
  const hex = "#" + app.stars.material.color.getHexString();
  assert(hex.toLowerCase() === night.light.toLowerCase(), `stars render ${hex} at night (expected ${night.light})`);
  app.applyTime(2 / 3);
});

check("the far-hill layer rings the valley and recolours with the palette", () => {
  const hills = app.farHills;
  assert(Array.isArray(hills) && hills.length >= 8, "no far-hill layer in the scene");
  for (const h of hills) assert(app.scene.children.includes(h), "a far hill is missing from the scene");
  for (const [name, t] of [["dawn", 0], ["noon", 1 / 3], ["dusk", 2 / 3], ["night", 1]]) {
    app.applyTime(t);
    const hex = "#" + hills[0].material.color.getHexString();
    assert(hex.toLowerCase() === fogHex(name).toLowerCase(), `far hills render ${hex} at ${name} (expected ${fogHex(name)})`);
  }
});

check("at night the moon rides the sky and renders the night palette sun colour", () => {
  const night = tokens.palettes.find((p) => p.name === "night");
  app.applyTime(1);
  assert(app.moon && app.moon.visible === true, "the moon is hidden at night");
  assert(app.moon.position.y > 0, `the moon sits at y=${app.moon.position.y} at night (expected above the horizon)`);
  assert(app.sun.visible === false, "the sun is still visible at night");
  const hex = "#" + app.moon.material.color.getHexString();
  assert(hex.toLowerCase() === night.sun.toLowerCase(), `the moon renders ${hex} at night (expected ${night.sun})`);
  app.applyTime(2 / 3);
  assert(app.moon.visible === false, "the moon is visible at dusk");
  assert(app.sun.visible === true, "the sun is hidden at dusk");
});

check("the spawn keeps the mirroring lake visible from the framing", () => {
  const eye = app.walker.eyePosition();
  const spawnZ = app.walker.z;
  // The lake sits at the world origin, south of the spawn — the sight
  // line from the eye to basin points must clear the terrain.
  for (const lz of [0, -5, -10, -15, -20]) {
    for (let z = spawnZ; z < lz; z += 1) {
      const t = (z - spawnZ) / (lz - spawnZ);
      const lineH = eye.y + (tokens.waterLevel - eye.y) * t;
      const terrain = heightAt(eye.x, z);
      assert(terrain < lineH, `the sight line to the lake at z=${lz} is blocked by terrain at z=${z} (h=${terrain.toFixed(2)}, line=${lineH.toFixed(2)})`);
    }
  }
});

check("the renderer re-fits to the viewport on resize, at device pixel ratio", () => {
  const originalWidth = windowStub.innerWidth;
  const originalHeight = windowStub.innerHeight;
  const originalRatio = windowStub.devicePixelRatio;
  try {
    windowStub.innerWidth = 1200;
    windowStub.innerHeight = 800;
    windowStub.devicePixelRatio = 2;
    for (const fn of resizeListeners) fn();
    assert(canvas.width === 2400, `canvas is ${canvas.width}px wide after resize (expected 2400 at ratio 2)`);
    assert(canvas.height === 1600, `canvas is ${canvas.height}px high after resize (expected 1600 at ratio 2)`);
    assert(Math.abs(app.camera.aspect - 1200 / 800) < 1e-6, `camera aspect is ${app.camera.aspect} (expected ${1200 / 800})`);
  } finally {
    windowStub.innerWidth = originalWidth;
    windowStub.innerHeight = originalHeight;
    windowStub.devicePixelRatio = originalRatio;
    for (const fn of resizeListeners) fn();
  }
});

check("the app re-drives the lake's ripple phase and Fresnel on update", () => {
  assert(app && typeof app.update === "function", "the app exposes no update()");
  app.update();
  assert(app.renderer.info.render.frame >= 1, "update() did not draw a frame");
  const uniforms = app.lake.material.uniforms;
  assert(uniforms && Number.isFinite(uniforms.uRipplePhase && uniforms.uRipplePhase.value), "no uRipplePhase uniform on the lake");
  assert(uniforms.uRipplePhase.value === getRipplePhase(), `uRipplePhase is ${uniforms.uRipplePhase.value} (expected the accumulator ${getRipplePhase()})`);
  const fresnel = uniforms.uFresnel && uniforms.uFresnel.value;
  assert(Number.isFinite(fresnel) && fresnel > 0 && fresnel <= 1, `uFresnel is ${fresnel} (expected in (0, 1])`);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
