#!/usr/bin/env node
// tests/pause.test.mjs — the pause menu and exit/fullscreen behaviour for MineWorld,
// hermetic (fake DOM + fake THREE, no network, no real browser).
//
// Covers the shell criteria for "Add pause menu and exit with fullscreen":
//   - Esc in the world opens the pause menu and releases the pointer lock
//     (both via the Escape key and via the browser exiting the lock);
//   - Resume closes the menu and re-captures the mouse;
//   - New world closes the menu, re-captures the mouse and re-renders a DIFFERENT
//     world (fresh seed — the block-type counts of the new instanced meshes differ
//     from boot's, a DEFAULT_SEED regression is caught here, not only by the smoke);
//   - focus loss (window blur) opens the pause menu and freezes the world;
//   - the world keeps rendering frozen behind the menu (physics does not advance);
//   - F toggles fullscreen both ways;
//   - the start screen never shows the pause menu (Escape/blur before Play).
//
// Run: node tests/pause.test.mjs
let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok   - ${name}`);
  } catch (err) {
    failures += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

// ---- fake DOM -------------------------------------------------------------
class FakeEl {
  constructor(tag, id) {
    this.tagName = tag;
    this.id = id ?? null;
    this.textContent = "";
    this.attrs = {};
    this.children = [];
    this.classSet = new Set();
    this._parent = null;
    this._listeners = {};
    this.clientWidth = 800;
    this.clientHeight = 600;
    this._pos = null;
    this.pointerLockCalls = 0;
  }
  set className(v) {
    this.classSet = new Set(String(v).split(/\s+/).filter(Boolean));
  }
  get className() {
    return [...this.classSet].join(" ");
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  getAttribute(k) {
    return this.attrs[k];
  }
  appendChild(child) {
    child._parent = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (this._parent) {
      const i = this._parent.children.indexOf(this);
      if (i >= 0) this._parent.children.splice(i, 1);
      this._parent = null;
    }
  }
  querySelectorAll(sel) {
    const m = /^\.([\w-]+)$/.exec(String(sel));
    if (!m) return [];
    const out = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.classSet && child.classSet.has(m[1])) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  addEventListener(type, fn) {
    this._listeners[type] = fn;
  }
  attachClassList() {
    this.classList = {
      add: (...cs) => cs.forEach((c) => this.classSet.add(c)),
      remove: (...cs) => cs.forEach((c) => this.classSet.delete(c)),
      contains: (c) => this.classSet.has(c),
      toggle: (c, force) => {
        const on = force === undefined ? !this.classSet.has(c) : force;
        if (on) this.classSet.add(c); else this.classSet.delete(c);
        return on;
      },
    };
  }
  focus() {
    globalThis.document.activeElement = this;
  }
  blur() {
    if (globalThis.document.activeElement === this) globalThis.document.activeElement = null;
  }
}

// ---- fake THREE -------------------------------------------------------------
function makeFakeTHREE(env) {
  class FakeRenderer {
    constructor() {
      this.disposed = false;
      this.contextLossCalled = false;
      env.renderers.push(this);
    }
    setPixelRatio() {}
    setSize() {}
    render() {}
    dispose() { this.disposed = true; }
    forceContextLoss() { this.contextLossCalled = true; }
  }
  class FakeScene {
    constructor() { this.children = []; }
    add(obj) { this.children.push(obj); }
    remove(obj) {
      const i = this.children.indexOf(obj);
      if (i >= 0) this.children.splice(i, 1);
    }
  }
  class FakeColor {
    constructor(v) { this.v = v; }
  }
  class FakeFog {
    constructor(color, near, far) { this.color = color; this.near = near; this.far = far; }
  }
  class FakePerspectiveCamera {
    constructor(fov, aspect, near, far) {
      this.fov = fov; this.aspect = aspect; this.near = near; this.far = far;
      this.rotation = { order: "XYZ", x: 0, y: 0, z: 0 };
      this.position = {
        set: (x, y, z) => { this._pos = { x, y, z }; },
      };
      this.updateProjectionMatrix = () => {};
      env.cameras.push(this);
    }
  }
  class FakeLight {
    constructor() {
      this.position = { set: () => {} };
    }
  }
  class FakeGeometry {
    constructor(w, h, d) { this.w = w; this.h = h; this.d = d; }
  }
  class FakeMaterial {
    constructor(opts) { this.opts = opts; }
    dispose() {}
  }
  class FakeObject3D {
    constructor() {
      this.position = { set: () => {} };
      this.matrix = {};
      this.updateMatrix = () => {};
    }
  }
  class FakeInstancedMesh {
    constructor(geometry, material, count) {
      this.geometry = geometry;
      this.material = material;
      this.count = count;
      this.instanceMatrix = { needsUpdate: false, setUsage: () => {} };
      env.meshes.push(this);
    }
    setMatrixAt() {}
    dispose() { this.disposed = true; }
  }
  class FakeLineSegments {
    constructor(geometry, material) {
      this.geometry = geometry;
      this.material = material;
      this.position = { set: () => {} };
      this.visible = true;
    }
  }
  class FakeEdgesGeometry {
    constructor(geometry) { this.sourceGeometry = geometry; }
  }
  class FakeLineBasicMaterial {
    constructor(opts) { this.opts = opts; }
    dispose() {}
  }
  return {
    THREE: {
      WebGLRenderer: FakeRenderer,
      Scene: FakeScene,
      Color: FakeColor,
      Fog: FakeFog,
      PerspectiveCamera: FakePerspectiveCamera,
      HemisphereLight: FakeLight,
      DirectionalLight: FakeLight,
      BoxGeometry: FakeGeometry,
      MeshLambertMaterial: FakeMaterial,
      Object3D: FakeObject3D,
      InstancedMesh: FakeInstancedMesh,
      LineSegments: FakeLineSegments,
      EdgesGeometry: FakeEdgesGeometry,
      LineBasicMaterial: FakeLineBasicMaterial,
      StaticDrawUsage: 512,
    },
  };
}

// ---- environment -------------------------------------------------------------
function installGlobals() {
  const env = {
    elements: {},
    byId: null,
    renderers: [],
    cameras: [],
    meshes: [],
    rafQueue: [],
    rafTicks: 0,
    windowListeners: {},
    documentListeners: {},
  };
  let nowMs = 0;
  const rafQueue = env.rafQueue;

  globalThis.window = {
    innerWidth: 800,
    innerHeight: 600,
    devicePixelRatio: 1,
    addEventListener: (type, fn) => { env.windowListeners[type] = fn; },
  };
  globalThis.requestAnimationFrame = (cb) => { rafQueue.push(cb); };
  globalThis.performance = { now: () => (nowMs += 16) };

  const documentElement = new FakeEl("html", null);
  documentElement.attachClassList();
  const document = {
    activeElement: null,
    fullscreenElement: null,
    pointerLockElement: null,
    documentElement,
    addEventListener: (type, fn) => { env.documentListeners[type] = fn; },
    removeEventListener: () => {},
    exitFullscreen: () => { document.fullscreenElement = null; },
    exitPointerLock: () => { document.pointerLockElement = null; },
    getElementById: (id) => {
      if (!env.elements[id]) {
        env.elements[id] = new FakeEl("div", id);
        env.elements[id].attachClassList();
        // Mirror the static markup of the pause overlay: hidden until the menu opens,
        // with its five menu items nested inside the ul exactly as shipped.
        if (id === "pause") {
          env.elements[id].setAttribute("aria-modal", "true");
          env.elements[id].setAttribute("aria-hidden", "true");
          const card = new FakeEl("div", null);
          card.classSet.add("pause-card");
          card.attachClassList();
          const heading = new FakeEl("h2", "pause-heading");
          heading.classSet.add("pause-title");
          heading.attachClassList();
          const menu = new FakeEl("ul", null);
          menu.classSet.add("pause-menu");
          menu.attachClassList();
          const resumeLi = new FakeEl("li", null);
          const newWorldLi = new FakeEl("li", null);
          const helpLi = new FakeEl("li", null);
          const settingsLi = new FakeEl("li", null);
          const exitLi = new FakeEl("li", null);
          // Same cached instances the tests drive by id — nested inside the menu.
          const resumeBtn = document.getElementById("resume-btn");
          resumeBtn.classSet.add("menu-btn", "primary");
          resumeLi.appendChild(resumeBtn);
          const newWorldBtn = document.getElementById("new-world-btn");
          newWorldBtn.classSet.add("menu-btn");
          newWorldLi.appendChild(newWorldBtn);
          const helpBtn = document.getElementById("pause-help-btn");
          helpBtn.classSet.add("menu-btn");
          helpLi.appendChild(helpBtn);
          const settingsBtn = document.getElementById("pause-settings-btn");
          settingsBtn.classSet.add("menu-btn");
          settingsLi.appendChild(settingsBtn);
          const exitLink = document.getElementById("pause-exit-link");
          exitLink.classSet.add("menu-btn", "exit-link");
          exitLi.appendChild(exitLink);
          menu.appendChild(resumeLi);
          menu.appendChild(newWorldLi);
          menu.appendChild(helpLi);
          menu.appendChild(settingsLi);
          menu.appendChild(exitLi);
          card.appendChild(heading);
          card.appendChild(menu);
          env.elements[id].appendChild(card);
        }
        if (id === "scene") {
          env.elements[id].requestPointerLock = () => {
            env.elements[id].pointerLockCalls += 1;
            document.pointerLockElement = env.elements[id];
            return Promise.resolve();
          };
        }
      }
      return env.elements[id];
    },
    createElement: (tag) => {
      const el = new FakeEl(tag, null);
      el.attachClassList();
      return el;
    },
  };
  documentElement.requestFullscreen = () => {
    document.fullscreenElement = documentElement;
    return Promise.resolve();
  };
  env.document = document;
  env.documentElement = documentElement;
  env.byId = document.getElementById;
  globalThis.document = document;

  env.rafQueue = rafQueue;
  env.fireWindow = (type, event = {}) => {
    const fn = env.windowListeners[type];
    assert(fn, `no window listener registered for "${type}"`);
    fn(event);
  };
  env.fireDocument = (type, event = {}) => {
    const fn = env.documentListeners[type];
    assert(fn, `no document listener registered for "${type}"`);
    fn(event);
  };
  env.runTicks = (n = 1) => {
    for (let i = 0; i < n; i++) {
      const cb = rafQueue.shift();
      assert(cb, "no animation frame was queued");
      cb();
      env.rafTicks += 1;
    }
  };

  const { THREE } = makeFakeTHREE(env);
  globalThis.THREE = THREE;
  return env;
}

let importSeq = 0;
async function importMain() {
  await import(`../mineworld/main.js?scenario=${++importSeq}`);
}

function fireKeyDown(code, env) {
  return env.fireWindow("keydown", { code, preventDefault: () => {} });
}

function play(env) {
  env.elements["play-btn"]._listeners.click();
}

// Per-type block-count signature of the instanced meshes created in the slice
// [from, to). One mesh per non-empty block type, keyed by the material's palette
// color — reads the observable render, not the world data.
function meshSummary(env, from, to = env.meshes.length) {
  const sig = {};
  for (const m of env.meshes.slice(from, to)) {
    const color = m.material && m.material.opts ? m.material.opts.color : null;
    sig[color] = (sig[color] || 0) + m.count;
  }
  return sig;
}

// ---- scenarios ---------------------------------------------------------------
const scenarios = [
  ["Esc in the world opens the pause menu, releases the pointer lock and focuses Resume", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    // the world is live: the game runs a frame
    env.runTicks(1);
    env.document.pointerLockElement = env.byId("scene");
    fireKeyDown("Escape", env);
    const pause = env.byId("pause");
    assert(pause.classList.contains("active"), "pause menu did not open on Esc");
    assert(pause.getAttribute("aria-hidden") === "false", "pause menu aria-hidden was not set to false");
    assert(env.document.pointerLockElement === null,
      "pointer lock was not released by Esc");
    assert(env.document.activeElement === env.byId("resume-btn"),
      "Resume was not focused when the menu opened");
    const world = env.byId("world");
    assert(world.classList.contains("active"), "world was hidden by the pause menu");
  }],
  ["the browser exiting the pointer lock (Esc inside a lock) opens the pause menu", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    env.runTicks(1);
    env.document.pointerLockElement = env.byId("scene");
    // browser behaviour: the lock is lost, the page's keydown may never arrive
    env.document.pointerLockElement = null;
    env.fireDocument("pointerlockchange");
    const pause = env.byId("pause");
    assert(pause.classList.contains("active"), "pause menu did not open on pointer-lock exit");
    assert(pause.getAttribute("aria-hidden") === "false", "pause menu aria-hidden was not set to false");
  }],
  ["Resume closes the pause menu and re-captures the mouse", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    env.runTicks(1);
    env.document.pointerLockElement = env.byId("scene");
    fireKeyDown("Escape", env);
    assert(env.byId("pause").classList.contains("active"), "pause menu did not open");
    env.elements["resume-btn"]._listeners.click();
    assert(!env.byId("pause").classList.contains("active"), "pause menu stayed open after Resume");
    assert(env.byId("pause").getAttribute("aria-hidden") === "true", "pause menu aria-hidden was not set to true");
    assert(env.byId("scene").pointerLockCalls === 1,
      `canvas was not re-captured after Resume (${env.byId("scene").pointerLockCalls} calls)`);
    assert(env.document.pointerLockElement === env.byId("scene"),
      "pointer lock was not re-captured after Resume");
  }],
  ["New world closes the menu, re-captures the mouse and re-renders a DIFFERENT world", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    env.runTicks(1);
    const meshesBefore = env.meshes.length;
    assert(meshesBefore > 0, "no instanced meshes were rendered at boot");
    // The boot-time per-type block counts — the observation the New-world click
    // must change. Reverting newWorld() to the fixed DEFAULT_SEED renders exactly
    // this same signature, so this is the one assertion that catches that regression.
    const bootSummary = meshSummary(env, 0, meshesBefore);
    env.document.pointerLockElement = env.byId("scene");
    fireKeyDown("Escape", env);
    assert(env.byId("pause").classList.contains("active"), "pause menu did not open");
    // Deterministic rng: the New-world action mints a known seed, so the fresh
    // world differs from boot exactly as designed (not by chance).
    const realRandom = Math.random;
    Math.random = () => 0.5;
    try {
      env.elements["new-world-btn"]._listeners.click();
    } finally {
      Math.random = realRandom;
    }
    assert(!env.byId("pause").classList.contains("active"), "pause menu stayed open after New world");
    assert(env.byId("scene").pointerLockCalls === 1,
      `canvas was not re-captured after New world (${env.byId("scene").pointerLockCalls} calls)`);
    assert(env.meshes.length > meshesBefore,
      "New world did not re-render (no new instanced meshes created)");
    const newSummary = meshSummary(env, meshesBefore);
    assert(JSON.stringify(newSummary) !== JSON.stringify(bootSummary),
      `New world rendered the same world as boot (${JSON.stringify(newSummary)}) — the fresh-seed mint regressed to the fixed default seed`);
  }],
  ["focus loss opens the pause menu and freezes the world", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    env.runTicks(1);
    const camera = env.cameras.at(-1);
    // the player walks forward (yaw=0 → -z) while the window is focused
    fireKeyDown("KeyW", env);
    env.runTicks(1);
    const zBefore = camera._pos.z;
    assert(zBefore !== 0, "the camera did not move while walking");
    // losing focus pauses the product: the menu opens and the world freezes
    fireWindowBlur(env);
    const pause = env.byId("pause");
    assert(pause.classList.contains("active"), "pause menu did not open on focus loss");
    assert(env.document.pointerLockElement === null, "pointer lock was not released on focus loss");
    env.runTicks(1);
    assert(camera._pos.z === zBefore, "the world advanced while paused");
    // no held key survives the blur: after Resume, with no fresh key press
    // the world must still be still
    env.elements["resume-btn"]._listeners.click();
    env.runTicks(1);
    assert(camera._pos.z === zBefore, "a stuck key kept the world moving after Resume");
  }],
  ["the world resumes after Resume closes the menu", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    env.runTicks(1);
    const camera = env.cameras.at(-1);
    fireKeyDown("KeyW", env);
    env.runTicks(1);
    const zStart = camera._pos.z;
    fireWindowBlur(env);
    assert(env.byId("pause").classList.contains("active"), "pause menu did not open on focus loss");
    env.runTicks(2);
    assert(camera._pos.z === zStart, "the world advanced while paused");
    // resume and walk again within the same session — the game keeps running
    env.elements["resume-btn"]._listeners.click();
    fireKeyDown("KeyW", env);
    env.runTicks(1);
    assert(camera._pos.z !== zStart, "the world did not advance after Resume");
  }],
  ["F toggles fullscreen both ways (from the world, paused or not)", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    assert(!env.document.fullscreenElement, "started in fullscreen");
    fireKeyDown("KeyF", env);
    assert(env.document.fullscreenElement === env.documentElement,
      "F did not enter fullscreen");
    // F works while the pause menu is open too
    fireKeyDown("Escape", env);
    assert(env.byId("pause").classList.contains("active"), "pause menu did not open");
    fireKeyDown("KeyF", env);
    assert(env.document.fullscreenElement === null,
      "F did not exit fullscreen from the pause menu");
    assert(env.byId("pause").classList.contains("active"),
      "the fullscreen toggle disturbed the pause menu");
    assert(env.document.pointerLockElement === null, "pointer lock was not released by Esc");
  }],
  ["Escape and blur do nothing before Play (start screen)", async () => {
    const env = installGlobals();
    await importMain();
    // the listeners exist (registered at module import time), but the game is not active
    fireKeyDown("Escape", env);
    fireWindowBlur(env);
    const pause = env.byId("pause");
    assert(!pause.classList.contains("active"), "pause menu opened before Play");
    assert(pause.getAttribute("aria-hidden") === "true",
      "pause menu aria-hidden was not true before Play");
  }],
  ["a focus loss while already paused does not duplicate anything", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    env.runTicks(1);
    fireKeyDown("Escape", env);
    assert(env.byId("pause").classList.contains("active"), "pause menu did not open");
    // a second blur while paused must not throw or re-open anything
    fireWindowBlur(env);
    assert(env.byId("pause").classList.contains("active"), "pause menu vanished on blur while paused");
  }],
  ["Tab from the last menu item wraps focus to the first (focus trap)", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    env.runTicks(1);
    fireKeyDown("Escape", env);
    assert(env.byId("pause").classList.contains("active"), "pause menu did not open");
    env.byId("pause-exit-link").focus();
    const { prevented } = fireMenuKeyDown(env, "Tab");
    assert(prevented, "Tab on the last menu item was not prevented");
    assert(env.document.activeElement === env.byId("resume-btn"),
      "Tab did not wrap focus from the Exit link back to Resume");
  }],
  ["Shift+Tab from the first menu item wraps focus to the last (focus trap)", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    env.runTicks(1);
    fireKeyDown("Escape", env);
    assert(env.document.activeElement === env.byId("resume-btn"),
      "Resume was not focused when the menu opened");
    const { prevented } = fireMenuKeyDown(env, "Tab", { shiftKey: true });
    assert(prevented, "Shift+Tab on the first menu item was not prevented");
    assert(env.document.activeElement === env.byId("pause-exit-link"),
      "Shift+Tab did not wrap focus from Resume to the Exit link");
  }],
  ["Tab moves focus through the menu in order and ignores non-Tab keys", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    env.runTicks(1);
    fireKeyDown("Escape", env);
    assert(env.document.activeElement === env.byId("resume-btn"),
      "Resume was not focused when the menu opened");
    // non-Tab keys pass through untouched (no preventDefault, focus unchanged)
    const nonTab = fireMenuKeyDown(env, "Space");
    assert(!nonTab.prevented, "a non-Tab key was intercepted by the trap");
    assert(env.document.activeElement === env.byId("resume-btn"),
      "focus moved on a non-Tab key");
    // then Tab steps through the menu in order:
    // Resume → New world → Help → Settings → Exit
    fireMenuKeyDown(env, "Tab");
    assert(env.document.activeElement === env.byId("new-world-btn"),
      "Tab did not move focus to New world");
    fireMenuKeyDown(env, "Tab");
    assert(env.document.activeElement === env.byId("pause-help-btn"),
      "Tab did not move focus to Help");
    fireMenuKeyDown(env, "Tab");
    assert(env.document.activeElement === env.byId("pause-settings-btn"),
      "Tab did not move focus to Settings");
    fireMenuKeyDown(env, "Tab");
    assert(env.document.activeElement === env.byId("pause-exit-link"),
      "Tab did not move focus to the Exit link");
    // and reverses: Exit → Settings via Shift+Tab
    fireMenuKeyDown(env, "Tab", { shiftKey: true });
    assert(env.document.activeElement === env.byId("pause-settings-btn"),
      "Shift+Tab did not step focus back to Settings");
  }],
  ["Tab with focus outside the menu pulls focus back into it", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    env.runTicks(1);
    fireKeyDown("Escape", env);
    assert(env.byId("pause").classList.contains("active"), "pause menu did not open");
    // focus escaped (e.g. a click landed outside): the trap must pull it back in
    env.byId("play-btn").focus();
    const { prevented } = fireMenuKeyDown(env, "Tab");
    assert(prevented, "Tab with focus outside the menu was not prevented");
    assert(env.document.activeElement === env.byId("resume-btn"),
      "Tab did not pull focus back into the pause menu");
  }],
];

function fireWindowBlur(env) {
  return env.fireWindow("blur", {});
}

// Fire a keydown on the pause overlay itself (bubbles from the focused item). Returns
// whether the handler called preventDefault, so tests can assert the browser's default
// focus movement is suppressed.
function fireMenuKeyDown(env, key, extra = {}) {
  const fn = env.elements["pause"] && env.elements["pause"]._listeners.keydown;
  assert(fn, "no keydown listener registered on the pause overlay");
  let prevented = false;
  fn({
    key,
    code: key === "Tab" ? "Tab" : key,
    shiftKey: false,
    preventDefault: () => { prevented = true; },
    ...extra,
  });
  return { prevented };
}

(async () => {
  for (const [name, fn] of scenarios) await check(name, fn);
  console.log(`\n${failures === 0 ? "ALL PASSED" : "FAILURES"} — ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
