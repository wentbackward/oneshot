#!/usr/bin/env node
// tests/boot.test.mjs — boot-time fallback: if 3D init throws (e.g. WebGL
// unavailable), Play must not leave a silent blank page. The start screen
// stays visible, a short "3D world unavailable" message is shown on it, and
// no world is shown. Successful Play keeps the start screen hidden and shows
// the world. A later successful Play after a failure clears the stale
// message. Hermetic: fake DOM + fake THREE, no network.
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

// ---- fake DOM ----------------------------------------------------------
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
    return this.children.filter((c) => c.classSet && c.classSet.has(m[1]));
  }
  addEventListener(type, fn) {
    this._listeners[type] = fn;
  }
  attachClassList() {
    this.classList = {
      add: (...cs) => cs.forEach((c) => this.classSet.add(c)),
      remove: (...cs) => cs.forEach((c) => this.classSet.delete(c)),
      contains: (c) => this.classSet.has(c),
    };
  }
}

// ---- fake THREE ----------------------------------------------------------
// Options: throwOnRenderer — the WebGLRenderer constructor throws (no
// renderer is ever created). throwOnBoxGeometry — the renderer is created
// and set up, then buildWorld() fails on geometry creation. `renderers`
// tracks every created instance so a test can assert disposal.
function makeFakeTHREE({ throwOnRenderer = false, throwOnBoxGeometry = false } = {}) {
  const renderers = [];
  class FakeRenderer {
    constructor() {
      if (throwOnRenderer) throw new Error("WebGL unavailable (fake)");
      this.disposed = false;
      this.contextLossCalled = false;
      renderers.push(this);
    }
    setPixelRatio() {}
    setSize() {}
    render() {}
    dispose() {
      this.disposed = true;
    }
    forceContextLoss() {
      this.contextLossCalled = true;
    }
  }
  class FakeScene {
    constructor() {
      this.children = [];
    }
    add(obj) {
      this.children.push(obj);
    }
    remove(obj) {
      const i = this.children.indexOf(obj);
      if (i >= 0) this.children.splice(i, 1);
    }
  }
  class FakeColor {
    constructor(v) {
      this.v = v;
    }
  }
  class FakeFog {
    constructor(color, near, far) {
      this.color = color;
      this.near = near;
      this.far = far;
    }
  }
  class FakePerspectiveCamera {
    constructor(fov, aspect, near, far) {
      this.fov = fov;
      this.aspect = aspect;
      this.near = near;
      this.far = far;
      this.position = { set: () => {} };
      this.lookAt = () => {};
      this.updateProjectionMatrix = () => {};
      // The first-person camera drives rotation.order/x/y/z every frame.
      this.rotation = { order: "XYZ", x: 0, y: 0, z: 0 };
    }
  }
  class FakeLight {
    constructor() {
      this.position = { set: () => {} };
    }
  }
  class FakeGeometry {
    constructor(w, h, d) {
      if (throwOnBoxGeometry) throw new Error("geometry creation failed (fake)");
      this.w = w;
      this.h = h;
      this.d = d;
    }
  }
  class FakeMaterial {
    constructor(opts) {
      this.opts = opts;
    }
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
    }
    setMatrixAt() {}
    dispose() {
      this.disposed = true;
    }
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
    constructor(geometry) {
      this.sourceGeometry = geometry;
    }
  }
  class FakeLineBasicMaterial {
    constructor(opts) {
      this.opts = opts;
    }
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
    renderers,
  };
}

// ---- environment ----------------------------------------------------------
function installGlobals(options = {}) {
  const elements = {};
  globalThis.window = {
    innerWidth: 800,
    innerHeight: 600,
    devicePixelRatio: 1,
    addEventListener: () => {},
  };
  // The renderer's animation loop — stubbed: tick() must not run in this
  // hermetic environment, and tick() is browser-only by contract.
  globalThis.requestAnimationFrame = () => {};
  const byId = (id) => {
    if (!elements[id]) {
      elements[id] = new FakeEl("div", id);
      elements[id].attachClassList();
    }
    return elements[id];
  };
  globalThis.document = {
    getElementById: byId,
    addEventListener: () => {},
    createElement: (tag) => {
      const el = new FakeEl(tag, null);
      el.attachClassList();
      return el;
    },
  };
  const { THREE, renderers } = makeFakeTHREE(options);
  globalThis.THREE = THREE;
  return { elements, byId, renderers };
}

let importSeq = 0;
async function importMain() {
  await import(`../mineworld/main.js?scenario=${++importSeq}`);
}

// ---- scenarios ----------------------------------------------------------
const scenarios = [
  ["init failure: start screen stays visible with a short '3D world unavailable' message", async () => {
    const env = installGlobals({ throwOnRenderer: true });
    await importMain();
    const startScreen = env.elements["start"];
    const world = env.elements["world"];
    let threw = false;
    try {
      env.elements["play-btn"]._listeners.click();
    } catch {
      threw = true;
    }
    assert(!threw, "Play click should be handled, not propagate the error");
    assert(!startScreen.classList.contains("hidden"), "start screen was hidden — the blank page would stay blank");
    assert(startScreen.getAttribute("aria-hidden") !== "true", "start screen aria-hidden should not be true");
    assert(!world.classList.contains("active"), "world became active despite failed init");
    const messages = startScreen.querySelectorAll(".unavailable");
    assert(messages.length === 1, `expected one .unavailable message on the start screen, got ${messages.length}`);
    assert(messages[0].textContent.includes("3D world unavailable"), `message text was "${messages[0].textContent}"`);
  }],
  ["successful Play hides the start screen and shows the world", async () => {
    const env = installGlobals({ throwOnRenderer: false });
    await importMain();
    const startScreen = env.elements["start"];
    const world = env.elements["world"];
    env.elements["play-btn"]._listeners.click();
    assert(startScreen.classList.contains("hidden"), "start screen was not hidden");
    assert(startScreen.getAttribute("aria-hidden") === "true", "start screen aria-hidden was not true");
    assert(world.classList.contains("active"), "world was not activated");
    assert(world.getAttribute("aria-hidden") === "false", "world aria-hidden was not false");
    assert(startScreen.querySelectorAll(".unavailable").length === 0, "unexpected .unavailable message after a clean boot");
  }],
  ["partial renderer is disposed before the failure message (buildWorld failure after WebGL setup)", async () => {
    const env = installGlobals({ throwOnBoxGeometry: true });
    await importMain();
    const startScreen = env.elements["start"];
    const world = env.elements["world"];
    let threw = false;
    try {
      env.elements["play-btn"]._listeners.click();
    } catch {
      threw = true;
    }
    assert(!threw, "Play click should be handled, not propagate the error");
    assert(!startScreen.classList.contains("hidden"), "start screen was hidden — the blank page would stay blank");
    assert(!world.classList.contains("active"), "world became active despite the failure");
    const messages = startScreen.querySelectorAll(".unavailable");
    assert(messages.length === 1, `expected one .unavailable message on the start screen, got ${messages.length}`);
    assert(env.renderers.length === 1, `expected exactly one partial renderer, got ${env.renderers.length}`);
    assert(env.renderers[0].disposed, "partial renderer was not disposed");
    assert(env.renderers[0].contextLossCalled, "partial renderer did not force context loss");
    // retry with a working 3D renderer
    globalThis.THREE = makeFakeTHREE().THREE;
    env.elements["play-btn"]._listeners.click();
    assert(startScreen.classList.contains("hidden"), "start screen not hidden after successful retry");
    assert(world.classList.contains("active"), "world not activated after successful retry");
    assert(startScreen.querySelectorAll(".unavailable").length === 0, "stale .unavailable message was not cleared");
  }],
  ["failure then successful retry: stale message is dropped and the world opens", async () => {
    const env = installGlobals({ throwOnRenderer: true });
    await importMain();
    const startScreen = env.elements["start"];
    const world = env.elements["world"];
    let threw = false;
    try {
      env.elements["play-btn"]._listeners.click();
    } catch {
      threw = true;
    }
    assert(!threw, "the first (failing) Play click should be handled");
    assert(startScreen.querySelectorAll(".unavailable").length === 1, "expected a .unavailable message after the failure");
    // swap in a working 3D renderer and retry
    globalThis.THREE = makeFakeTHREE().THREE;
    env.elements["play-btn"]._listeners.click();
    assert(startScreen.classList.contains("hidden"), "start screen not hidden after successful retry");
    assert(world.classList.contains("active"), "world not activated after successful retry");
    assert(startScreen.querySelectorAll(".unavailable").length === 0, "stale .unavailable message was not cleared");
  }],
];

(async () => {
  for (const [name, fn] of scenarios) await check(name, fn);
  console.log(`\n${failures === 0 ? "ALL PASSED" : "FAILURES"} — ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
