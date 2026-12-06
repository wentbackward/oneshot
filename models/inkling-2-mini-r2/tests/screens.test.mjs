#!/usr/bin/env node
// tests/screens.test.mjs — Help/Settings screens wired into main.js, hermetic
// (fake DOM + fake THREE + a fake localStorage, no network). Covers the
// acceptance criteria for the shell: Help and Settings open from the start
// screen and from the pause menu, keyboard-close via Esc, live FOV apply,
// and persistence across a reload.
// Run: node tests/screens.test.mjs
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

// ---- fake DOM ---------------------------------------------------------------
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
    this.inert = false;
    this.checked = false;
    this.value = "";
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
  removeAttribute(k) {
    delete this.attrs[k];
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
    const parts = String(sel).split(",").map((s) => s.trim()).filter(Boolean);
    const out = [];
    const matches = (child) => parts.some((s) => {
      const classMatch = /^\.([\w-]+)$/.exec(s);
      if (classMatch) return child.classSet && child.classSet.has(classMatch[1]);
      return child.tagName && child.tagName.toLowerCase() === s.toLowerCase();
    });
    const walk = (node) => {
      for (const child of node.children) {
        if (matches(child)) out.push(child);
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

// ---- fake THREE --------------------------------------------------------------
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
  class FakeColor { constructor(v) { this.v = v; } }
  class FakeFog { constructor(color, near, far) { this.color = color; this.near = near; this.far = far; } }
  class FakePerspectiveCamera {
    constructor(fov, aspect, near, far) {
      this.fov = fov; this.aspect = aspect; this.near = near; this.far = far;
      this.rotation = { order: "XYZ", x: 0, y: 0, z: 0 };
      this.position = { set: (x, y, z) => { this._pos = { x, y, z }; } };
      this.updateProjectionMatrix = () => {};
      env.cameras.push(this);
    }
  }
  class FakeLight { constructor() { this.position = { set: () => {} }; } }
  class FakeGeometry { constructor(w, h, d) { this.w = w; this.h = h; this.d = d; } }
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
  class FakeEdgesGeometry { constructor(geometry) { this.sourceGeometry = geometry; } }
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

// ---- environment ────────────────────────────────────────────────────────────
// Tags of the Help/Settings dialog's focusable controls (index.html).
const dialogTags = {
  "help-credit-link": "a",
  "help-done-btn": "button",
  "sens-input": "input",
  "invert-y-input": "input",
  "fov-input": "input",
  "sound-input": "input",
  "volume-input": "input",
  "settings-done-btn": "button",
};
// Which dialog each control lives in, and the real DOM order of that dialog's
// controls (index.html) — the fake nests each control inside its wrapper and
// sorts the card's children by this order, so querySelectorAll sees the walk
// order the browser would.
const dialogParents = {
  "help-credit-link": "help",
  "help-done-btn": "help",
  "sens-input": "settings",
  "invert-y-input": "settings",
  "fov-input": "settings",
  "sound-input": "settings",
  "volume-input": "settings",
  "settings-done-btn": "settings",
};
const dialogOrder = {
  "help": ["help-credit-link", "help-done-btn"],
  "settings": ["sens-input", "invert-y-input", "fov-input", "sound-input", "volume-input", "settings-done-btn"],
};
function installGlobals() {
  const env = {
    elements: {},
    renderers: [],
    cameras: [],
    meshes: [],
    windowListeners: {},
    documentListeners: {},
    storage: new Map(),
  };

  globalThis.window = {
    innerWidth: 800,
    innerHeight: 600,
    devicePixelRatio: 1,
    addEventListener: (type, fn) => { env.windowListeners[type] = fn; },
  };

  // Nest a dialog's control inside its wrapper, mirroring the shipped markup
  // (index.html): the Help link lives in a .help-credits <p>, the Help Back
  // button is a direct child of the card, each Settings input in a
  // <label class="setting-row"> and the Settings Done button in a
  // <div class="settings-actions"> row — all inside the .screen-card. The card's
  // children are sorted by the dialog's real control order on every nesting.
  function nestControl(el, id) {
    const dialogId = dialogParents[id];
    if (!dialogId) return;
    const dialog = env.elements[dialogId]; // main.js always creates the dialog first
    if (!dialog) return;
    const card = dialog.children[0]; // the .screen-card created with the dialog
    if (!card) return;
    const key = (dialogOrder[dialogId] ?? []).indexOf(id);
    let wrapper;
    if (dialogId === "help" && id === "help-credit-link") {
      wrapper = card.children.find((c) => c._wrapperFor === id);
      if (!wrapper) {
        wrapper = new FakeEl("p", null);
        wrapper.attachClassList();
        wrapper.classSet.add("help-credits");
        wrapper._wrapperFor = id;
        wrapper._sortKey = key;
        card.appendChild(wrapper);
      }
      wrapper.appendChild(el);
    } else if (dialogId === "help" && id === "help-done-btn") {
      el._sortKey = key; // the Back button is a direct child of the card
      card.appendChild(el);
      sortCard();
      return;
    } else if (dialogId === "settings" && id === "settings-done-btn") {
      wrapper = card.children.find((c) => c._wrapperFor === id);
      if (!wrapper) {
        wrapper = new FakeEl("div", null);
        wrapper.attachClassList();
        wrapper.classSet.add("settings-actions");
        wrapper._wrapperFor = id;
        wrapper._sortKey = key;
        card.appendChild(wrapper);
      }
      wrapper.appendChild(el);
    } else {
      wrapper = card.children.find((c) => c._wrapperFor === id);
      if (!wrapper) {
        wrapper = new FakeEl("label", null);
        wrapper.attachClassList();
        wrapper.classSet.add("setting-row");
        wrapper._wrapperFor = id;
        wrapper._sortKey = key;
        card.appendChild(wrapper);
      }
      wrapper.appendChild(el);
    }
    sortCard();
    function sortCard() {
      card.children.sort((a, b) => (a._sortKey ?? 0) - (b._sortKey ?? 0));
    }
  }

  globalThis.document = {
    activeElement: null,
    fullscreenElement: null,
    pointerLockElement: null,
    documentElement: new FakeEl("html", null),
    addEventListener: (type, fn) => { env.documentListeners[type] = fn; },
    removeEventListener: () => {},
    exitFullscreen: () => { globalThis.document.fullscreenElement = null; },
    exitPointerLock: () => { globalThis.document.pointerLockElement = null; },
    getElementById: (id) => {
      if (!env.elements[id]) {
        env.elements[id] = new FakeEl(dialogTags[id] ?? "div", id);
        env.elements[id].attachClassList();
        if (id === "pause") env.elements[id].setAttribute("aria-hidden", "true");
        if (id === "help" || id === "settings") {
          env.elements[id].setAttribute("aria-hidden", "true");
          const card = new FakeEl("div", null);
          card.attachClassList();
          card.classSet.add("screen-card");
          if (id === "help") card.classSet.add("help-card");
          else card.classSet.add("settings-card");
          env.elements[id].appendChild(card);
        }
        if (id === "scene") {
          env.elements[id].requestPointerLock = () => {
            env.elements[id].pointerLockCalls += 1;
            globalThis.document.pointerLockElement = env.elements[id];
            return Promise.resolve();
          };
        }
        nestControl(env.elements[id], id);
      }
      return env.elements[id];
    },
    createElement: (tag) => {
      const el = new FakeEl(tag, null);
      el.attachClassList();
      return el;
    },
  };
  globalThis.document.documentElement.attachClassList();
  // The settings persist — share one fake localStorage across re-imports.
  globalThis.localStorage = {
    getItem: (k) => (env.storage.has(k) ? env.storage.get(k) : null),
    setItem: (k, v) => { env.storage.set(k, String(v)); },
  };
  globalThis.requestAnimationFrame = () => {};
  globalThis.performance = { now: () => 0 };

  env.fireWindow = (type, event = {}) => {
    const fn = env.windowListeners[type];
    assert(fn, `no window listener registered for "${type}"`);
    fn(event);
  };
  env.runTicks = () => {}; // tick() is browser-only; the screens never need it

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
// Fire a keydown on the dialog itself (bubbling from the focused control), the
// same way the pause trap is driven in pause.test.mjs. Returns whether the
// handler called preventDefault.
function fireDialogKeyDown(env, name, key, extra = {}) {
  const el = env.elements[name];
  const fn = el && el._listeners.keydown;
  assert(fn, `no keydown listener registered on the ${name} dialog`);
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
function play(env) {
  env.elements["play-btn"]._listeners.click();
}
function pause(env) {
  fireKeyDown("Escape", env);
}

// ---- scenarios ───────────────────────────────────────────────────────────────
const scenarios = [
  ["Help opens from the start screen; Back closes it and returns focus to Help", async () => {
    const env = installGlobals();
    await importMain();
    const startScreen = env.elements["start"];
    env.elements["help-btn"]._listeners.click();
    assert(env.elements["help"].classList.contains("active"), "Help did not open from the start screen");
    assert(env.elements["help"].getAttribute("aria-hidden") === "false", "Help aria-hidden was not set to false");
    assert(env.elements["help"].inert === false, "Help itself is a dialog, not inert");
    assert(startScreen.inert === true, "the start screen should be inert while Help is open");
    env.elements["help-done-btn"]._listeners.click();
    assert(!env.elements["help"].classList.contains("active"), "Help stayed open after Back");
    assert(env.elements["help"].getAttribute("aria-hidden") === "true", "Help aria-hidden was not set to true");
    assert(startScreen.inert === false, "the start screen was not restored after Back");
    assert(globalThis.document.activeElement === env.elements["help-btn"], "focus did not return to the Help opener");
  }],
  ["Settings opens from the start screen; Done closes it and returns focus", async () => {
    const env = installGlobals();
    await importMain();
    env.elements["settings-btn"]._listeners.click();
    assert(env.elements["settings"].classList.contains("active"), "Settings did not open from the start screen");
    assert(env.elements["settings"].getAttribute("aria-hidden") === "false", "Settings aria-hidden was not set to false");
    assert(globalThis.document.activeElement === env.elements["sens-input"], "the first control was not focused");
    env.elements["settings-done-btn"]._listeners.click();
    assert(!env.elements["settings"].classList.contains("active"), "Settings stayed open after Done");
    assert(globalThis.document.activeElement === env.elements["settings-btn"], "focus did not return to the Settings opener");
  }],
  ["changing the volume persists, and survives a reload whose readouts reflect it", async () => {
    const env = installGlobals();
    await importMain();
    env.elements["settings-btn"]._listeners.click();
    const volumeInput = env.elements["volume-input"];
    volumeInput.value = "0.3";
    volumeInput._listeners.input();
    assert(env.storage.get("mineworld.settings") !== undefined, "no settings were written to storage");
    const saved = JSON.parse(env.storage.get("mineworld.settings"));
    assert(saved.volume === 0.3, `stored volume was ${saved.volume}`);
    assert(saved.sensitivity === 1.0 && saved.fov === 60 && saved.sound === true && saved.invertY === false,
      `stored settings differ from the defaults (${JSON.stringify(saved)})`);
    // a reload: fresh main.js, same storage — the screen must reflect it
    await importMain();
    env.elements["settings-btn"]._listeners.click();
    assert(env.elements["volume-value"].textContent === "30%",
      `the persisted volume did not survive a reload (readout: "${env.elements["volume-value"].textContent}")`);
    assert(env.elements["volume-input"].value === "0.3", "the persisted volume did not reload into the control");
  }],
  ["Help and Settings open from the pause menu and close back to it", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    pause(env);
    assert(env.elements["pause"].classList.contains("active"), "pause menu did not open");
    env.elements["pause-help-btn"]._listeners.click();
    const help = env.elements["help"];
    assert(help.classList.contains("active"), "Help did not open from the pause menu");
    assert(env.elements["pause"].inert === true, "the pause menu should be inert under the Help screen");
    env.elements["help-done-btn"]._listeners.click();
    assert(!help.classList.contains("active"), "Help stayed open after Back");
    assert(env.elements["pause"].classList.contains("active"), "the pause menu vanished after closing Help");
    assert(env.elements["pause"].inert === false, "the pause menu was not restored after Back");
    assert(globalThis.document.activeElement === env.elements["pause-help-btn"], "focus did not return to the Help opener");
    // same path for Settings, closed with Escape
    env.elements["pause-settings-btn"]._listeners.click();
    assert(env.elements["settings"].classList.contains("active"), "Settings did not open from the pause menu");
    fireKeyDown("Escape", env);
    assert(!env.elements["settings"].classList.contains("active"), "Settings stayed open after Escape");
    assert(env.elements["pause"].classList.contains("active"), "the pause menu vanished after Esc closed Settings");
    assert(globalThis.document.activeElement === env.elements["pause-settings-btn"],
      "focus did not return to the Settings opener after Escape");
  }],
  ["Esc with a screen open closes the screen, not the pause menu", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    pause(env);
    env.elements["pause-help-btn"]._listeners.click();
    assert(env.elements["help"].classList.contains("active"), "Help did not open");
    fireKeyDown("Escape", env);
    assert(!env.elements["help"].classList.contains("active"), "Escape did not close Help");
    assert(env.elements["pause"].classList.contains("active"), "the pause menu closed when Escape closed Help");
    // a second Escape does not disturb the pause menu — it closes via Resume
    fireKeyDown("Escape", env);
    assert(env.elements["pause"].classList.contains("active"), "Esc closed the pause menu while the screen was open");
  }],
  ["opening Help focuses the credits link, its first focusable control — not Back", async () => {
    const env = installGlobals();
    await importMain();
    const link = globalThis.document.getElementById("help-credit-link");
    env.elements["help-btn"]._listeners.click();
    assert(globalThis.document.activeElement === link,
      "the credits link (first focusable control) was not focused");
  }],
  ["closing Help from the start screen restores the original markup (no aria-hidden)", async () => {
    const env = installGlobals();
    await importMain();
    const startScreen = env.elements["start"];
    assert(startScreen.getAttribute("aria-hidden") === undefined,
      "the start screen should carry no aria-hidden before Help opens");
    env.elements["help-btn"]._listeners.click();
    assert(startScreen.getAttribute("aria-hidden") === "true",
      "the start screen was not marked aria-hidden while Help was open");
    env.elements["help-done-btn"]._listeners.click();
    assert(startScreen.getAttribute("aria-hidden") === undefined,
      `the start screen was not restored to its original markup (aria-hidden=${startScreen.getAttribute("aria-hidden")})`);
    assert(startScreen.inert === false, "the start screen was not un-inert after Back");
  }],
  ["the settings inputs listen for input only — one firing per interaction", async () => {
    const env = installGlobals();
    await importMain();
    for (const id of ["sens-input", "invert-y-input", "fov-input", "sound-input", "volume-input"]) {
      const el = env.elements[id];
      assert(typeof el._listeners.input === "function", `${id} has no input listener`);
      assert(el._listeners.change === undefined,
        `${id} still wires change alongside input (two firings per interaction)`);
    }
  }],
  ["Settings dialog traps Tab focus inside it — steps, wraps, ignores non-Tab keys, pulls escaped focus back", async () => {
    const env = installGlobals();
    await importMain();
    env.elements["settings-btn"]._listeners.click();
    const first = env.elements["sens-input"];
    const done = env.elements["settings-done-btn"];
    assert(globalThis.document.activeElement === first,
      "the first control was not focused when Settings opened");
    // non-Tab keys pass through untouched — no preventDefault, no focus move
    const nonTab = fireDialogKeyDown(env, "settings", "Space");
    assert(!nonTab.prevented, "a non-Tab key was intercepted by the trap");
    assert(globalThis.document.activeElement === first, "focus moved on a non-Tab key");
    // Tab steps through the dialog's controls in order
    fireDialogKeyDown(env, "settings", "Tab");
    assert(globalThis.document.activeElement === env.elements["invert-y-input"],
      "Tab did not move focus to Invert Y");
    fireDialogKeyDown(env, "settings", "Tab");
    assert(globalThis.document.activeElement === env.elements["fov-input"],
      "Tab did not move focus to FOV");
    fireDialogKeyDown(env, "settings", "Tab");
    assert(globalThis.document.activeElement === env.elements["sound-input"],
      "Tab did not move focus to Sound");
    fireDialogKeyDown(env, "settings", "Tab");
    assert(globalThis.document.activeElement === env.elements["volume-input"],
      "Tab did not move focus to Volume");
    fireDialogKeyDown(env, "settings", "Tab");
    assert(globalThis.document.activeElement === done, "Tab did not move focus to Done");
    // Tab from the last control wraps back to the first
    fireDialogKeyDown(env, "settings", "Tab");
    assert(globalThis.document.activeElement === first,
      "Tab did not wrap focus from Done back to the sensitivity input");
    // Shift+Tab from the first control wraps to the last
    const shiftBack = fireDialogKeyDown(env, "settings", "Tab", { shiftKey: true });
    assert(shiftBack.prevented, "Shift+Tab on the first control was not prevented");
    assert(globalThis.document.activeElement === done,
      "Shift+Tab did not wrap focus from the sensitivity input back to Done");
    // focus escaped the dialog (e.g. a click landed outside) — Tab must pull it back in
    env.elements["settings-btn"].focus();
    const { prevented } = fireDialogKeyDown(env, "settings", "Tab");
    assert(prevented, "Tab with focus outside the dialog was not prevented");
    assert(globalThis.document.activeElement === first,
      "Tab did not pull focus back into the dialog");
  }],
  ["Help dialog traps Tab focus inside it — steps, wraps and pulls escaped focus back", async () => {
    const env = installGlobals();
    await importMain();
    env.elements["help-btn"]._listeners.click();
    const link = env.elements["help-credit-link"];
    const back = env.elements["help-done-btn"];
    assert(globalThis.document.activeElement === link,
      "the credits link (first control) was not focused when Help opened");
    // non-Tab keys pass through untouched
    const nonTab = fireDialogKeyDown(env, "help", "ArrowRight");
    assert(!nonTab.prevented, "a non-Tab key was intercepted by the trap");
    assert(globalThis.document.activeElement === link, "focus moved on a non-Tab key");
    // Tab steps to Back, then wraps back to the link
    fireDialogKeyDown(env, "help", "Tab");
    assert(globalThis.document.activeElement === back, "Tab did not move focus to Back");
    fireDialogKeyDown(env, "help", "Tab");
    assert(globalThis.document.activeElement === link,
      "Tab did not wrap focus from Back back to the credits link");
    // Shift+Tab from the first control wraps to the last
    fireDialogKeyDown(env, "help", "Tab", { shiftKey: true });
    assert(globalThis.document.activeElement === back,
      "Shift+Tab did not wrap focus from the credits link back to Back");
    // focus escaped the dialog (e.g. a click landed outside) — Tab must pull it back in
    env.elements["help-btn"].focus();
    const { prevented } = fireDialogKeyDown(env, "help", "Tab");
    assert(prevented, "Tab with focus outside the dialog was not prevented");
    assert(globalThis.document.activeElement === link,
      "Tab did not pull focus back into the dialog");
  }],
  ["changing the field of view applies it to the camera live", async () => {
    const env = installGlobals();
    await importMain();
    play(env);
    const camera = env.cameras.at(-1);
    assert(camera, "no camera was created");
    assert(camera.fov === 60, `default camera fov was ${camera.fov}`);
    pause(env);
    env.elements["pause-settings-btn"]._listeners.click();
    env.elements["fov-input"].value = "80";
    env.elements["fov-input"]._listeners.input();
    assert(camera.fov === 80, `camera.fov was not applied live (${camera.fov})`);
    const saved = JSON.parse(env.storage.get("mineworld.settings"));
    assert(saved.fov === 80, `the live fov was not persisted (${JSON.stringify(saved)})`);
    assert(env.elements["fov-value"].textContent === "80°",
      `the readout did not follow the live apply (${env.elements["fov-value"].textContent})`);
  }],
];

(async () => {
  for (const [name, fn] of scenarios) await check(name, fn);
  console.log(`\n${failures === 0 ? "ALL PASSED" : "FAILURES"} — ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
