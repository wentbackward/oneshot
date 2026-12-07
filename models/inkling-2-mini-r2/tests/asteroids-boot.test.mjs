#!/usr/bin/env node
// tests/asteroids-boot.test.mjs — the geometric start screen and the canvas world
// shell (issue #198), hermetic: fake DOM + fake canvas, no network.
//
// Covers the boot behaviour:
//   - Start (click or Enter) hides the start screen and shows the canvas world shell;
//   - the world shell is painted once (a static frame) and nothing moves before Start
//     (no animation loop, no timers, nothing painted, start visible, world hidden);
//   - pressing Enter / clicking Start more than once is a harmless no-op;
//   - a window resize after Start repaints the static shell to the current size.
//
// Markup facts (title, description, controls summary, exit link) are review-only:
// verified once at review, not pinned here and not by the sandbox gate (which only
// checks the doctype of top-level pages and the exit link).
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
function makeFakeCtx() {
  const ctx = { calls: [] };
  for (const name of [
    "fillRect", "strokeRect", "beginPath", "moveTo", "lineTo", "stroke",
    "arc", "fill", "closePath", "setTransform", "clearRect",
  ]) {
    ctx[name] = (...a) => ctx.calls.push([name, ...a]);
  }
  return ctx;
}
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
    this.width = 300;
    this.height = 150;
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
      toggle: (c, force) => {
        const on = force === undefined ? !this.classSet.has(c) : force;
        if (on) this.classSet.add(c); else this.classSet.delete(c);
        return on;
      },
    };
  }
  getContext() {
    if (!this._ctx) this._ctx = makeFakeCtx();
    return this._ctx;
  }
  focus() {}
}

let rafCalls = 0;
let timerCalls = 0;
let docHandlers = {};

function installGlobals() {
  const elements = {};
  const winHandlers = {};
  rafCalls = 0;
  timerCalls = 0;
  docHandlers = {};
  const documentElement = {
    tagName: "html",
    style: {
      props: {},
      setProperty(k, v) { this.props[k] = String(v); },
    },
  };
  globalThis.window = {
    innerWidth: 800,
    innerHeight: 600,
    addEventListener: (type, fn) => { (winHandlers[type] = winHandlers[type] || []).push(fn); },
    removeEventListener: () => {},
  };
  globalThis.requestAnimationFrame = () => { rafCalls += 1; return 1; };
  globalThis.setTimeout = () => { timerCalls += 1; return 1; };
  globalThis.document = {
    documentElement,
    getElementById: (id) => {
      if (!elements[id]) {
        elements[id] = new FakeEl(id === "scene" ? "canvas" : "div", id);
        elements[id].attachClassList();
      }
      return elements[id];
    },
    addEventListener: (type, fn) => {
      (docHandlers[type] = docHandlers[type] || []).push(fn);
    },
  };
  return { elements, documentElement, winHandlers };
}

function fireResize(env) {
  for (const fn of env.winHandlers.resize || []) fn();
}

function pressKey(key) {
  for (const fn of docHandlers.keydown || []) {
    fn({ key, preventDefault() {} });
  }
}

// ---- module import (fresh per scenario) ─────────────────────────────────
let importSeq = 0;
async function importMain() {
  await import(`../asteroids/main.js?scenario=${++importSeq}`);
}

function assertShellShown(env, canvas) {
  const startScreen = env.elements["start"];
  const world = env.elements["world"];
  assert(startScreen.classList.contains("hidden"), "start screen was not hidden");
  assert(startScreen.getAttribute("aria-hidden") === "true", "start screen aria-hidden was not true");
  assert(world.classList.contains("active"), "world was not activated");
  assert(world.getAttribute("aria-hidden") === "false", "world aria-hidden was not false");
  const ctx = canvas.getContext("2d");
  assert(ctx.calls.some(([name]) => name === "fillRect"), "the canvas world shell was not painted");
}

// ---- scenarios ──────────────────────────────────────────────────────────
const scenarios = [
  ["nothing moves before Start: start visible, world hidden, no loop, no timers, no paint", async () => {
    const env = installGlobals();
    await importMain();
    const startScreen = env.elements["start"];
    const world = env.elements["world"];
    const canvas = env.elements["scene"];
    assert(!startScreen.classList.contains("hidden"), "start screen was hidden before Start");
    assert(!world.classList.contains("active"), "world was active before Start");
    assert(rafCalls === 0, `expected no requestAnimationFrame calls before Start, got ${rafCalls}`);
    assert(timerCalls === 0, `expected no timers before Start, got ${timerCalls}`);
    assert(!canvas._ctx, "the canvas was painted before Start — gameplay motion cannot exist before Start");
  }],
  ["clicking Start hides the start screen and shows the canvas world shell", async () => {
    const env = installGlobals();
    await importMain();
    env.elements["start-btn"]._listeners.click();
    assertShellShown(env, env.elements["scene"]);
    assert(rafCalls === 0, `expected no requestAnimationFrame calls after Start, got ${rafCalls}`);
    assert(timerCalls === 0, `expected no timers after Start, got ${timerCalls}`);
  }],
  ["pressing Enter hides the start screen and shows the canvas world shell", async () => {
    const env = installGlobals();
    await importMain();
    pressKey("Enter");
    assertShellShown(env, env.elements["scene"]);
  }],
  ["Enter and Start click are idempotent: a second Start is a no-op, frame painted once", async () => {
    const env = installGlobals();
    await importMain();
    env.elements["start-btn"]._listeners.click();
    pressKey("Enter");
    env.elements["start-btn"]._listeners.click();
    const canvas = env.elements["scene"];
    const starts = canvas._ctx.calls.filter(([name]) => name === "fillRect");
    assert(starts.length === 1, `expected exactly one static frame paint, got ${starts.length}`);
    assert(env.elements["start"].classList.contains("hidden"), "start screen was not hidden");
    assert(env.elements["start"].getAttribute("aria-hidden") === "true", "start screen aria-hidden was not true");
    assert(env.elements["world"].classList.contains("active"), "world was not activated");
    assert(env.elements["world"].getAttribute("aria-hidden") === "false", "world aria-hidden was not false");
  }],
  ["a window resize after Start repaints the static shell to the current window size", async () => {
    const env = installGlobals();
    await importMain();
    env.elements["start-btn"]._listeners.click();
    const canvas = env.elements["scene"];
    const before = canvas._ctx.calls.filter(([name]) => name === "fillRect");
    assert(before.length === 1, `expected one static frame paint after Start, got ${before.length}`);
    canvas.clientWidth = 1024;
    canvas.clientHeight = 768;
    fireResize(env);
    const after = canvas._ctx.calls.filter(([name]) => name === "fillRect");
    assert(after.length === 2, `expected a repaint of the static shell on resize, got ${after.length} fillRects`);
    assert(canvas.width === 1024 && canvas.height === 768,
      `canvas backing store did not follow the window (${canvas.width}x${canvas.height})`);
    assert(rafCalls === 0, `expected no requestAnimationFrame calls on resize, got ${rafCalls}`);
    assert(timerCalls === 0, `expected no timers on resize, got ${timerCalls}`);
  }],
  ["the palette is applied to the page's custom properties", async () => {
    const env = installGlobals();
    await importMain();
    const { props } = env.documentElement.style;
    assert(props["--bg"] === "#0a0e1a", `--bg was ${props["--bg"]}`);
    assert(props["--ink"] === "#e3ecf4", `--ink was ${props["--ink"]}`);
    assert(props["--accent"] === "#45f3e8", `--accent was ${props["--accent"]}`);
    assert(props["--ship"] === "#45f3e8", `--ship was ${props["--ship"]}`);
    assert(props["--laser"] === "#ffe066", `--laser was ${props["--laser"]}`);
    assert(props["--asteroid"] === "#e2a04d", `--asteroid was ${props["--asteroid"]}`);
    assert(props["--drone"] === "#ff5e7a", `--drone was ${props["--drone"]}`);
    assert(props["--star"] === "#d8e2ee", `--star was ${props["--star"]}`);
    assert(props["--horizon"] === "#2a3650", `--horizon was ${props["--horizon"]}`);
  }],
];

(async () => {
  for (const [name, fn] of scenarios) await check(name, fn);
  console.log(`\n${failures === 0 ? "ALL PASSED" : "FAILURES"} — ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
