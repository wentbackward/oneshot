// boot.mjs — a stub-DOM boot harness for the Stillwater shell tests.
//
// boots the shipped stillwater.html: the page's inline <script> is
// imported from a temp copy in the sandbox (the same import idiom as
// the other boot tests, since a node:vm boot needs
// --experimental-vm-modules, which the gate cannot set). The stub
// document answers getElementById from the ids of the shipped markup,
// so the shell can only be driven against elements that exist.
//
// No network, no timers: the scene registers its animation loop via a
// counted stub, never runs it, and the test drives ticks manually.

import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { createFakeCanvas } from "./fake-gl.mjs";

export const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const htmlPath = path.join(sandbox, "stillwater.html");

const SCRIPT_RE = /<script>([\s\S]*?)<\/script>/i;

// Map an attribute-less tag to a stub element. The skeleton parser
// pulls the id (and the type attribute) off the HTML; the stub
// mirrors the shipped markup, so the shell can only bind what shipped.
function makeStubElement(tag, attrs = {}) {
  const listeners = new Map();
  const attributes = {};
  for (const [k, v] of Object.entries(attrs)) attributes[k] = v;
  const el = {
    tagName: tag.toLowerCase(),
    id: attrs.id ?? "",
    type: attrs.type ?? "",
    style: {},
    textContent: "",
    children: [],
    attributes,
    value: attrs.value ?? "",
    checked: attrs.checked !== undefined ? true : false,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i !== -1) arr.splice(i, 1);
    },
    click() {
      for (const fn of [...(listeners.get("click") ?? [])]) fn({ type: "click" });
    },
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) {
        fn(Object.assign({ type }, event));
      }
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    getAttribute(name) {
      return this.attributes[name] ?? null;
    },
  };
  return el;
}

// Pull the id-bearing tags from the shipped markup, in order.
export function parseSkeleton(html) {
  const cleaned = html.replace(/<script\b[\s\S]*?<\/script>/gi, "");
  const skeleton = [];
  for (const m of cleaned.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*?)>/gi)) {
    const tag = m[1].toLowerCase();
    if (tag === "script") continue;
    const attrs = {};
    for (const a of m[2].matchAll(/([a-zA-Z][a-zA-Z0-9-]*)(?:\s*=\s*"([^"]*)")?/g)) {
      attrs[a[1]] = a[2] ?? "";
    }
    if (attrs.id) skeleton.push({ tag, id: attrs.id, attrs });
  }
  return skeleton;
}

// The Map-backed localStorage stub: the shell and the module under
// test can never touch a real storage backend.
export function makeStorage(seed) {
  const store = seed instanceof Map ? seed : new Map(seed ?? []);
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); },
    clear: () => store.clear(),
    key: (index) => [...store.keys()][index] ?? null,
    get length() { return store.size; },
    _store: store,
  };
}

// Boot the shipped page once. Returns the stub windows, the app, the
// skeleton elements and the counters. Cleanup happens with the caller.
export async function bootPage({ motionAnswer = false, storage = null, windowProps = {} } = {}) {
  const html = readFileSync(htmlPath, "utf8");
  const inlineMatch = html.match(SCRIPT_RE);
  if (!inlineMatch) throw new Error("stillwater.html holds no inline <script>");

  const consoleErrors = [];
  const originalError = console.error;
  console.error = (...args) => { consoleErrors.push(args.join(" ")); };

  const storageMap = storage instanceof Map ? storage : new Map(storage ?? []);
  const localStorage = makeStorage(storageMap);
  const pointerLock = { requests: 0, exits: 0 };
  const skeleton = parseSkeleton(html);
  const byId = new Map();
  for (const { tag, id, attrs } of skeleton) {
    if (id === "scene") {
      const canvas = createFakeCanvas(800, 600);
      // The Pointer Lock API — stubbed and test-driven: requestPointerLock
      // records the call; pointerLockElement is set by the test to
      // simulate the browser granting or dropping the lock.
      canvas.requestPointerLock = () => { pointerLock.requests += 1; };
      byId.set("scene", canvas);
    }
    else byId.set(id, makeStubElement(tag, attrs));
  }

  const listeners = new Map();
  const raf = { calls: 0 };
  const fullscreen = { requests: 0, exits: 0 };

  const documentElementStub = {
    style: {},
    requestFullscreen: () => { fullscreen.requests += 1; },
  };
  const bodyStub = {
    style: {},
    children: [],
    appendChild(child) { this.children.push(child); return child; },
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i !== -1) this.children.splice(i, 1);
      return child;
    },
  };
  const documentStub = {
    documentElement: documentElementStub,
    body: bodyStub,
    fullscreenElement: null,
    pointerLockElement: null,
    getElementById: (id) => byId.get(id) ?? null,
    createElement: (tag) => makeStubElement(tag, {}),
    exitFullscreen: () => { fullscreen.exits += 1; },
    exitPointerLock: () => { pointerLock.exits += 1; documentStub.pointerLockElement = null; },
  };
  const windowStub = {
    innerWidth: 800,
    innerHeight: 600,
    devicePixelRatio: 1,
    document: documentStub,
    listeners,
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener: () => {},
    matchMedia: (query) => ({ matches: motionAnswer, media: query }),
    requestAnimationFrame: () => { raf.calls += 1; return raf.calls; },
    cancelAnimationFrame: () => {},
    localStorage,
    location: { href: "https://example.invalid/stillwater.html" },
    ...windowProps,
  };

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = windowStub;
  globalThis.document = documentStub;

  const tempPath = path.join(sandbox, `.shell-inline-${process.pid}-${Date.now()}.mjs`);
  writeFileSync(tempPath, inlineMatch[1]);
  let app = null;
  let bootError = null;
  try {
    await import(pathToFileURL(tempPath).href);
    app = await windowStub.__boot;
  } catch (err) {
    bootError = err;
  } finally {
    if (existsSync(tempPath)) rmSync(tempPath, { force: true });
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    console.error = originalError;
  }

  return {
    window: windowStub,
    document: documentStub,
    documentElement: documentElementStub,
    app,
    bootError,
    consoleErrors,
    elements: byId,
    listeners,
    raf,
    fullscreen,
    pointerLock,
    storage: localStorage,
    html,
  };
}

// Dispatch a keydown through the stub's window-level listeners (the
// same path the scene and the shell take).
export function keydown(window, key, event = {}) {
  for (const fn of [...(window.listeners.get("keydown") ?? [])]) {
    fn(Object.assign({ key }, event));
  }
}

// The temp-file boot is over: the globalThis is restored, so tests
// read the real stub back through the boot result.
export function dispatchKeydownWindow(boot) {
  return (key, event = {}) => keydown(boot.window, key, event);
}

// Dispatch a keydown on an element through its own listeners.
export function elementKeydown(el, key, event = {}) {
  if (!el) throw new Error("element not found");
  el.dispatch("keydown", Object.assign({ key }, event));
}

// Dispatch a control change on an element (the settings controls and
// the slider use it), mirroring a browser's change event.
export function dispatchChange(el, event = {}) {
  if (!el) throw new Error("element not found");
  el.dispatch("change", event);
}

export default { bootPage, parseSkeleton, makeStorage, sandbox, htmlPath };
