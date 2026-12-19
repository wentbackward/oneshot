#!/usr/bin/env node
// ================================================================
// Boot test — stillwater.html, the walk (ticket #258)
//
// Boots the shipped stillwater.html (the inline module imported from a
// temp file — the same code path as node:vm, stub DOM, no network,
// no timers, fixed dt 16 ms) and drives the
// fixed sequence: hold `w` for 60 ticks, step `a`, `s` and `d` for 10
// ticks each, then move the mouse a +24 px yaw delta and a +12 px
// pitch delta across 12 ticks. Asserts the camera moves with the
// keys, yaw/pitch change with the mouse, the camera stays on land
// and inside the world the whole time, the camera height equals the
// seeded height function plus the eye height at every tick, and zero
// console errors are recorded.
//
// Hermetic: node + file reads only, no network.
// Run: node tests/functional-walk.test.mjs
// ================================================================
import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { tokens } from "../assets/tokens.js";
import { heightAt } from "../assets/terrain.js";
import { createFakeCanvas } from "./fake-gl.mjs";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const htmlPath = path.join(sandbox, "stillwater.html");

let html;
try {
  html = readFileSync(htmlPath, "utf8");
} catch (err) {
  console.error(`functional-walk.test: cannot read stillwater.html: ${err.message}`);
  process.exit(1);
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok   - ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL - ${name}\n       ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

// ---- stub DOM with a real listener registry ------------------------------
const listeners = new Map();
function addListener(type, handler) {
  if (!listeners.has(type)) listeners.set(type, []);
  listeners.get(type).push(handler);
}
function dispatch(type, event) {
  for (const handler of (listeners.get(type) ?? [])) handler(event);
}

const canvas = createFakeCanvas(800, 600);
const byId = new Map([["scene", canvas]]);
const documentStub = {
  documentElement: { style: {} },
  body: { style: {} },
  getElementById(id) { return byId.get(id) ?? null; },
  createElement(tag) {
    return {
      tagName: String(tag).toLowerCase(),
      children: [],
      style: {},
      textContent: "",
      appendChild(child) { this.children.push(child); return child; },
      setAttribute() {},
      addEventListener() {},
      removeEventListener() {},
    };
  },
};
const windowStub = {
  innerWidth: 800,
  innerHeight: 600,
  devicePixelRatio: 1,
  document: documentStub,
  addEventListener: addListener,
  removeEventListener: () => {},
  location: { href: "https://example.invalid/stillwater.html" },
};

const consoleErrors = [];
const origError = console.error;
console.error = (...args) => { consoleErrors.push(args.join(" ")); };

globalThis.window = windowStub;
globalThis.document = documentStub;

const inlineMatch = html.match(/<script>([\s\S]*?)<\/script>/i);
assert(inlineMatch, "stillwater.html holds no inline <script>");
const inlinePath = path.join(sandbox, ".functional-inline.mjs");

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

// The boot must have registered key/mouse listeners on the window.
const hasInput =
  listeners.get("keydown")?.length > 0 &&
  listeners.get("keyup")?.length > 0 &&
  listeners.get("mousemove")?.length > 0;

const half = tokens.worldSize / 2;
const dt = 0.016;
const results = {};
const errors = [];

function onLandAndInWorld() {
  const p = app.camera.position;
  if (Math.abs(p.x) > half || Math.abs(p.z) > half) {
    throw new Error(`the camera escaped the world at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
  }
  const h = heightAt(p.x, p.z);
  if (h < tokens.waterLevel) {
    throw new Error(`the camera is inside the lake at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) — ground ${h.toFixed(3)} < water ${tokens.waterLevel}`);
  }
  if (Math.abs(p.y - (h + tokens.eyeHeight)) > 1e-6) {
    throw new Error(`camera eye is ${p.y.toFixed(3)}, ground + eye height is ${(h + tokens.eyeHeight).toFixed(3)}`);
  }
}

function run() {
  dispatch("keydown", { key: "w" });
  results.startX = app.camera.position.x;
  results.startZ = app.camera.position.z;
  try {
    for (let i = 0; i < 60; i++) {
      app.tick(dt);
      onLandAndInWorld();
    }
  } catch (err) { errors.push(`hold w: ${err.message}`); }
  dispatch("keyup", { key: "w" });
  results.wEndX = app.camera.position.x;
  results.wEndZ = app.camera.position.z;

  for (const key of ["a", "s", "d"]) {
    dispatch("keydown", { key });
    try {
      for (let i = 0; i < 10; i++) {
        app.tick(dt);
        onLandAndInWorld();
      }
    } catch (err) { errors.push(`step ${key}: ${err.message}`); }
    dispatch("keyup", { key });
    results[`${key}EndX`] = app.camera.position.x;
    results[`${key}EndZ`] = app.camera.position.z;
  }

  results.yaw0 = app.camera.rotation.y;
  results.pitch0 = app.camera.rotation.x;
  try {
    for (let i = 0; i < 12; i++) {
      dispatch("mousemove", { movementX: 2, movementY: 1 });
      app.tick(dt);
      onLandAndInWorld();
    }
  } catch (err) { errors.push(`mouse: ${err.message}`); }
  results.yaw = app.camera.rotation.y;
  results.pitch = app.camera.rotation.x;
}

if (app && !bootError) {
  run();
}

// Boot the shipped page once more, with a stub window that registers
// RAF callbacks, and count them. The page must register exactly one —
// the scene's own loop — not a second inline loop on top of it.
let rafLoopCount = -1;
let rafBootError = null;
try {
  const callbacks = [];
  const rafedWindow = Object.assign({}, windowStub, {
    requestAnimationFrame: (cb) => { callbacks.push(cb); return 1; },
  });
  const prevWindow = globalThis.window;
  globalThis.window = rafedWindow;
  const rafPath = path.join(sandbox, ".functional-inline-raf.mjs");
  writeFileSync(rafPath, inlineMatch[1]);
  try {
    await import(pathToFileURL(rafPath).href);
    await rafedWindow.__boot;
    rafLoopCount = callbacks.length;
  } finally {
    if (existsSync(rafPath)) rmSync(rafPath, { force: true });
    globalThis.window = prevWindow;
  }
} catch (err) {
  rafBootError = err;
}

console.error = origError;

check("the page boots and hands the app back", () => {
  assert(!bootError, bootError ? `the page did not boot: ${bootError.message}` : "the page did not boot");
  assert(app && typeof app === "object", "the page did not return an app");
  assert(app.scene && app.renderer && app.camera && app.walker && app.grass, "the app is missing scene/renderer/camera/walker/grass");
});

check("the page registered key and mouse listeners", () => {
  assert(hasInput, "the scene did not register key/mouse listeners");
});

check("the camera moves with the keys", () => {
  assert(errors.length === 0, `sequence error: ${errors[0]}`);
  const moved = Math.hypot(results.wEndX - results.startX, results.wEndZ - results.startZ);
  assert(moved > 0.1, `the camera moved only ${moved} m with the keys`);
});

check("the camera yaw and pitch change with the mouse", () => {
  assert(results.yaw !== results.yaw0, "yaw did not change with the mouse");
  assert(results.pitch !== results.pitch0, "pitch did not change with the mouse");
});

check("the camera stays on land and inside the world the whole time", () => {
  assert(errors.length === 0, `sequence error: ${errors[0]}`);
});

check("the camera height equals the seeded height function plus the eye height at every tick", () => {
  assert(errors.length === 0, `sequence error: ${errors[0]}`);
});

check("zero console errors are recorded", () => {
  assert(consoleErrors.length === 0, `console.error called: ${consoleErrors.slice(0, 3).join(" | ")}`);
});

check("the page boots exactly one animation loop", () => {
  assert(!rafBootError, rafBootError ? `the second boot failed: ${rafBootError.message}` : "the second boot did not run");
  assert(rafLoopCount === 1, `the page registered ${rafLoopCount} animation loops (expected 1)`);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
