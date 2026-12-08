#!/usr/bin/env node
// tests/2048-functional.test.mjs — prove the product from the user's side (issue #225).
//
// Boots the COMMITTED 2048.html in a node:vm context with a recording DOM
// parsed from the shipped markup — the tests drive it the way a user does
// (Enter / Start, keyboard moves, undo, restart, pause, help, settings, a
// simulated reload, the exit link) and assert on what the user sees:
// visibility, text content, animation classes, focus and inert. No engine
// internals are touched, no network, no timers, no real AudioContext.
//
// Covers the ticket's acceptance criteria:
//   - the start screen renders; Enter or the Start control hides it and enters
//     the game; a keyboard-driven move changes the rendered board and the score
//   - undo restores the previous board; restart re-zeros the run
//   - pause/resume, help and settings open and close with visible focus and
//     return focus to the opener
//   - settings survive a simulated reload
//   - the exit link is present and resolves to ../../index.html (start screen
//     and pause menu)
//   - a key press produces visible motion on screen (rendered board changes,
//     the merge/spawn animation runs, feedback lands synchronously inside the
//     100 ms budget)
//   - a simulated reload returns to a fresh, playable game — every §4.2 flow
//     reachable from the start screen with no page reload
//   - no uncaught errors and no console warnings during normal use
//
// The win/game-over overlay proofs are deliberately NOT here: the shell's
// unit suite (tests/2048-shell.test.mjs) proves them via the real UI wiring
// with crafted engine states, and the engine suite locks the boundaries.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const here = path.dirname(fileURLToPath(import.meta.url));
const sandbox = path.resolve(here, "..");
const HTML_PATH = path.join(sandbox, "2048.html");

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
// ---- seeded PRNG (the engine's own generator, vendored for determinism) ----

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- the recording DOM, parsed from the committed 2048.html ----

const VOID_TAGS = new Set([
  "input", "br", "meta", "link", "hr", "img", "area", "base", "col",
  "embed", "source", "track", "wbr",
]);

function makeStyle() {
  const store = {};
  return {
    setProperty(k, v) { store[k] = String(v); },
    getPropertyValue(k) { return store[k] ?? ""; },
    removeProperty(k) { delete store[k]; },
  };
}

class FakeEl {
  constructor(tagName, doc) {
    this.tagName = String(tagName).toLowerCase();
    this.doc = doc;
    this.id = null;
    this.children = [];
    this.classSet = new Set();
    this.className = "";
    this._parent = null;
    this._listeners = {};
    this._ownText = "";
    this.inert = false;
    this.clientWidth = 800;
    this.clientHeight = 600;
    this.value = "";
    this.style = makeStyle();
    this.focusCount = 0;
    this.attrs = {};
  }
  set className(v) {
    this.classSet = new Set(String(v).split(/\s+/).filter(Boolean));
  }
  get className() {
    return [...this.classSet].join(" ");
  }
  get classList() {
    const self = this;
    return {
      add: (...cs) => cs.forEach((c) => self.classSet.add(c)),
      remove: (...cs) => cs.forEach((c) => self.classSet.delete(c)),
      contains: (c) => self.classSet.has(c),
      toggle: (c, force) => {
        const has = self.classSet.has(c);
        const on = force === undefined ? !has : force;
        if (on) self.classSet.add(c); else self.classSet.delete(c);
        return on;
      },
    };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(type, fn) {
    (this._listeners[type] = this._listeners[type] ?? []).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this._listeners[type];
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  fire(type, event = {}) {
    for (const fn of this._listeners[type] ?? []) fn(event);
  }
  appendChild(child) {
    child._parent = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (!this._parent) return;
    const i = this._parent.children.indexOf(this);
    if (i >= 0) this._parent.children.splice(i, 1);
    this._parent = null;
  }
  querySelectorAll(sel) {
    const m = /^\.([\w-]+)$/.exec(String(sel));
    if (!m) return [];
    const cls = m[1];
    const out = [];
    const walk = (el) => {
      for (const c of el.children) {
        if (!c.isText) {
          if (c.classSet?.has(cls)) out.push(c);
          walk(c);
        }
      }
    };
    walk(this);
    return out;
  }
  get textContent() {
    let s = this._ownText ?? "";
    for (const c of this.children) {
      s += c.isText ? c.value : c.textContent;
    }
    return s;
  }
  set textContent(v) {
    this.children = [];
    this._ownText = String(v);
  }
  focus() {
    this.doc.activeElement = this;
    this.focusCount += 1;
  }
  blur() {
    if (this.doc.activeElement === this) this.doc.activeElement = null;
  }
}

function tokenize(html) {
  const tokens = [];
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt === -1) {
      const rest = html.slice(i);
      if (rest) tokens.push({ type: "text", value: rest });
      break;
    }
    if (lt > i) {
      tokens.push({ type: "text", value: html.slice(i, lt) });
    }
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt);
      i = end === -1 ? html.length : end + 3;
      continue;
    }
    const tagEnd = html.indexOf(">", lt);
    if (tagEnd === -1) throw new Error(`unterminated tag at offset ${lt}`);
    const rawTag = html.slice(lt + 1, tagEnd);
    i = tagEnd + 1;
    if (rawTag.startsWith("/")) {
      tokens.push({ type: "end", tagName: rawTag.slice(1).trim().toLowerCase() });
      continue;
    }
    const m = /^([a-z][\w-]*)([\s\S]*?)$/.exec(rawTag);
    if (!m) throw new Error(`bad tag at offset ${lt}: ${rawTag}`);
    const tagName = m[1].toLowerCase();
    let attrSrc = m[2].trim();
    let selfClosing = false;
    if (attrSrc.endsWith("/")) {
      selfClosing = true;
      attrSrc = attrSrc.slice(0, -1).trim();
    }
    const attrs = {};
    const attrRe = /([\w-:]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
    let am;
    while ((am = attrRe.exec(attrSrc)) !== null) {
      const name = am[1].toLowerCase();
      attrs[name] = am[2] ?? am[3] ?? am[4] ?? "";
    }
    tokens.push({ type: "start", tagName, attrs, selfClosing: selfClosing || VOID_TAGS.has(tagName) });
  }
  return tokens;
}

function buildDom(html) {
  const tokens = tokenize(html);
  const root = new FakeEl("#root", null);
  const stack = [root];
  for (const tok of tokens) {
    if (tok.type === "text") {
      if (tok.value.trim()) {
        stack[stack.length - 1].children.push({ isText: true, value: tok.value, _parent: stack[stack.length - 1] });
      }
      continue;
    }
    if (tok.type === "start") {
      const el = new FakeEl(tok.tagName, null);
      el.attrs = { ...tok.attrs };
      el.id = tok.attrs.id ?? null;
      el.className = tok.attrs.class ?? "";
      if (tok.attrs.value !== undefined) el.value = tok.attrs.value;
      el._parent = stack[stack.length - 1];
      stack[stack.length - 1].children.push(el);
      if (!tok.selfClosing) stack.push(el);
      continue;
    }
    const top = stack.pop();
    if (!top || top.isText) throw new Error(`unbalanced end tag </${tok.tagName}>`);
    if (top.tagName !== tok.tagName) {
      throw new Error(`mismatched end tag </${tok.tagName}> (expected </${top.tagName}>)`);
    }
  }
  if (stack.length !== 1) throw new Error("unbalanced document: unclosed elements remain");
  return root;
}

class FakeDocument {
  constructor(root) {
    this.root = root;
    this.activeElement = null;
    this.fullscreenElement = null;
    this.listeners = {};
    this.documentElement = new FakeEl("html", this);
    this.documentElement.requestFullscreen = () => {
      this.fullscreenElement = this.documentElement;
      return Promise.resolve();
    };
    this.exitFullscreenCalls = 0;
  }
  exitFullscreen() {
    this.exitFullscreenCalls += 1;
    this.fullscreenElement = null;
    return Promise.resolve();
  }
  getElementById(id) {
    let found = null;
    const walk = (el) => {
      if (found) return;
      if (!el.isText && el.attrs?.id === id) {
        found = el;
        return;
      }
      for (const c of el.children) if (!c.isText) walk(c);
    };
    walk(this.root);
    return found;
  }
  createElement(tag) {
    return new FakeEl(tag, this);
  }
  addEventListener(type, fn) {
    (this.listeners[type] = this.listeners[type] ?? []).push(fn);
  }
  fire(type, event = {}) {
    for (const fn of this.listeners[type] ?? []) fn(event);
  }
}

class FakeWindow {
  constructor(doc) {
    this.doc = doc;
    this.listeners = {};
    this.reloads = 0;
    this.innerWidth = 800;
    this.innerHeight = 600;
  }
  addEventListener(type, fn) {
    (this.listeners[type] = this.listeners[type] ?? []).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this.listeners[type];
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  fire(type, event = {}) {
    for (const fn of this.listeners[type] ?? []) fn(event);
  }
  reload() {
    this.reloads += 1;
  }
}

class FakeStorage {
  constructor(init) {
    this.map = new Map(Object.entries(init ?? {}));
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}

// ---- the boot: run the committed inline script against the recording DOM ----

function boot({ seed = 7, storageInit = null, storage = null } = {}) {
  const html = readFileSync(HTML_PATH, "utf8");
  const m = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert(m, "2048.html must contain an inline <script>");
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  assert(bodyMatch, "2048.html must have a <body>");
  // the body's <script> is exec'd separately, then stripped so the parser
  // only sees the markup
  const bodyHtml = bodyMatch[1].replace(/<script[\s\S]*?<\/script>/i, "");
  const root = buildDom(bodyHtml);
  const doc = new FakeDocument(root);
  const win = new FakeWindow(doc);
  // re-parent every element onto the real document so focus/createElement work
  const attach = (el) => {
    el.doc = doc;
    for (const c of el.children) {
      if (c.isText) continue;
      attach(c);
    }
  };
  attach(root);
  // a <select> carries its selected <option>'s value, like the browser does
  const attachSelects = (el) => {
    if (el.tagName === "select") {
      const option = el.children.find((c) => !c.isText && c.tagName === "option" && c.attrs?.selected !== undefined);
      if (option) el.value = option.attrs?.value ?? "";
    }
    for (const c of el.children) if (!c.isText) attachSelects(c);
  };
  attachSelects(root);
  const consoleCalls = { error: [], warn: [], log: [], info: [], debug: [] };
  const consoleFake = {
    error: (...a) => consoleCalls.error.push(a),
    warn: (...a) => consoleCalls.warn.push(a),
    log: (...a) => consoleCalls.log.push(a),
    info: (...a) => consoleCalls.info.push(a),
    debug: (...a) => consoleCalls.debug.push(a),
  };
  const storageObj = storage ?? new FakeStorage(storageInit);
  const rng = mulberry32(seed);
  const seededMath = Object.create(Math);
  seededMath.random = () => rng();
  // The product never schedules timers in these flows (auto-play is not
  // driven here); the default clock is only ever constructed, never called.
  const fakeSetTimeout = () => 0;
  const fakeClearTimeout = () => {};
  const ctx = vm.createContext({
    document: doc,
    window: win,
    console: consoleFake,
    localStorage: storageObj,
    Math: seededMath,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
  });
  vm.runInContext(m[1], ctx, { filename: "2048.html" });
  return {
    doc,
    win,
    storage: storageObj,
    consoleCalls,
    el: (id) => doc.getElementById(id),
  };
}

// ---- helpers ----

function key(code, opts = {}) {
  return {
    code,
    key: opts.key ?? code,
    shiftKey: opts.shiftKey ?? false,
    repeat: opts.repeat ?? false,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() {},
  };
}

function visible(world, id) {
  return !world.el(id).classList.contains("hidden");
}

function tileNodes(world) {
  return world.el("tiles").children.filter((c) => !c.isText);
}

function textOf(el) {
  return String(el.textContent).replace(/\s+/g, " ").trim();
}

function tileSet(world) {
  return tileNodes(world).map((t) => textOf(t)).sort().join("|");
}

function startViaEnter(world) {
  world.win.fire("keydown", key("Enter"));
}

function expectCleanConsole(world, what) {
  assert(world.consoleCalls.error.length === 0, `${what}: console errors: ${JSON.stringify(world.consoleCalls.error)}`);
  assert(world.consoleCalls.warn.length === 0, `${what}: console warnings: ${JSON.stringify(world.consoleCalls.warn)}`);
}

const EXIT_HREF = "../../index.html";

function exitHref(world, id) {
  const link = world.el(id);
  assert(link, `${id} must be present in the shipped markup`);
  assert(link.tagName === "a", `${id} must be a link, got <${link.tagName}>`);
  assert(link.getAttribute("href") === EXIT_HREF, `${id} href must resolve to ../../index.html, got "${link.getAttribute("href")}"`);
  return link;
}

// A crafted fixture whose only move is a deterministic merge: two 2s on the
// left edge, nothing else, so ArrowLeft must merge them into a 4.
const MERGE_FIXTURE = {
  gridSize: 4,
  board: [[2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
  score: 0,
  undoStack: [],
  best: 0,
};

function mergeWorld({ seed = 7 } = {}) {
  return boot({
    seed,
    storageInit: { "2048.state.4": JSON.stringify(MERGE_FIXTURE) },
  });
}

// ---- the checks ----

await check("the start screen renders: title, Start action, controls summary and both exit links", () => {
  const world = boot();
  assert(visible(world, "start-screen"), "the start screen must be visible after boot");
  assert(!visible(world, "board-screen"), "the board must stay hidden before Start");
  assert(!visible(world, "win-overlay"), "the win overlay must be hidden before Start");
  assert(!visible(world, "game-over-overlay"), "the game-over overlay must be hidden before Start");
  assert(!visible(world, "pause-menu"), "the pause menu must be hidden before Start");
  const title = world.el("start-screen").querySelectorAll(".title")[0];
  assert(title && textOf(title) === "2048", "the start screen must show the title");
  const summary = world.el("start-screen").querySelectorAll(".controls-summary")[0];
  assert(summary && textOf(summary).includes("Arrows / WASD"), "the start screen must summarise the controls");
  const start = world.el("start-btn");
  assert(start && textOf(start) === "Start", "the start screen must carry a Start action");
  exitHref(world, "start-exit-link");
  exitHref(world, "pause-exit-link");
  assert(tileNodes(world).length === 0, "no tiles may render before Start");
  assert(world.el("cells").children.filter((c) => !c.isText).length === 0, "no cells may render before Start");
  expectCleanConsole(world, "boot");
});

await check("Enter hides the start screen and enters the game (no reload)", () => {
  const world = boot();
  startViaEnter(world);
  assert(!visible(world, "start-screen"), "Enter must hide the start screen");
  assert(visible(world, "board-screen"), "Enter must show the board screen");
  assert(world.win.reloads === 0, "Enter must not reload the page");
  assert(tileNodes(world).length === 2, `the first game must render exactly 2 tiles, got ${tileNodes(world).length}`);
  assert(world.el("cells").children.filter((c) => !c.isText).length === 16, "the board must render 16 cells");
  assert(world.doc.activeElement === world.el("board"), "the board must receive focus at Start");
  assert(textOf(world.el("score-value")) === "0", `the score header must start at 0, got "${textOf(world.el("score-value"))}"`);
  assert(textOf(world.el("best-value")) === "0", `the best header must start at 0, got "${textOf(world.el("best-value"))}"`);
  expectCleanConsole(world, "Enter start");
});

await check("clicking the Start control does the same (no reload)", () => {
  const world = boot();
  world.el("start-btn").fire("click");
  assert(!visible(world, "start-screen"), "Start click must hide the start screen");
  assert(visible(world, "board-screen"), "Start click must show the board screen");
  assert(world.win.reloads === 0, "Start must not reload the page");
  assert(tileNodes(world).length === 2, `the first game must render exactly 2 tiles, got ${tileNodes(world).length}`);
  assert(world.doc.activeElement === world.el("board"), "the board must receive focus at Start");
  expectCleanConsole(world, "Start click");
});

await check("a keyboard-driven move changes the rendered board and the score, synchronously (< 100 ms), with the merge/spawn animation running", () => {
  const world = mergeWorld();
  startViaEnter(world);
  const before = tileSet(world);
  const beforeScore = textOf(world.el("score-value"));
  assert(before === "2|2", `fixture sanity: two 2s must render, got "${before}"`);
  assert(beforeScore === "0", "score must start at 0");
  const t0 = performance.now();
  world.win.fire("keydown", key("ArrowLeft"));
  const elapsed = performance.now() - t0;
  assert(elapsed < 100, `the move must answer within the 100 ms feedback budget, took ${elapsed.toFixed(1)} ms`);
  assert(tileSet(world) !== before, "the rendered board must change on a move");
  assert(textOf(world.el("score-value")) === "4", `the score header must show 4 after the merge, got "${textOf(world.el("score-value"))}"`);
  assert(tileNodes(world).length === 2, `one 4 (merged) + one spawn = 2 tiles, got ${tileNodes(world).length}`);
  const merged = tileNodes(world).find((t) => textOf(t) === "4");
  assert(merged, "the merged 4 must render");
  assert(merged.classList.contains("tile-merge"), "the merged tile must carry the merge animation");
  assert(tileNodes(world).some((t) => t.classList.contains("tile-spawn")), "the spawned tile must carry the spawn animation");
  expectCleanConsole(world, "keyboard move");
});

await check("undo (Z) restores the previous board and score", () => {
  const world = mergeWorld();
  startViaEnter(world);
  world.win.fire("keydown", key("ArrowLeft"));
  assert(textOf(world.el("score-value")) === "4", "sanity: score 4 after the merge");
  const afterMove = tileSet(world);
  assert(afterMove !== "2|2", "sanity: the move must have changed the board");
  world.win.fire("keydown", key("KeyZ"));
  assert(tileSet(world) === "2|2", `undo must restore the two-2 board, got "${tileSet(world)}"`);
  assert(textOf(world.el("score-value")) === "0", `undo must restore the score, got "${textOf(world.el("score-value"))}"`);
  expectCleanConsole(world, "undo");
});

await check("restart (R) re-zeros the run and keeps the recorded best", () => {
  const world = mergeWorld();
  startViaEnter(world);
  world.win.fire("keydown", key("ArrowLeft"));
  assert(textOf(world.el("score-value")) === "4", "sanity: score 4 after the merge");
  assert(textOf(world.el("best-value")) === "4", "sanity: best recorded as 4");
  world.win.fire("keydown", key("KeyR"));
  assert(textOf(world.el("score-value")) === "0", `restart must zero the score, got "${textOf(world.el("score-value"))}"`);
  assert(textOf(world.el("best-value")) === "4", `restart must keep the recorded best, got "${textOf(world.el("best-value"))}"`);
  assert(tileNodes(world).length === 2, `a fresh run must render exactly 2 tiles, got ${tileNodes(world).length}`);
  assert(world.win.reloads === 0, "restart must not reload the page");
  expectCleanConsole(world, "restart");
});

await check("pause (Esc) and resume with visible focus and focus return (pause menu to board)", () => {
  const world = boot();
  startViaEnter(world);
  world.win.fire("keydown", key("Escape"));
  assert(visible(world, "pause-menu"), "Esc must open the pause menu");
  assert(world.doc.activeElement === world.el("resume-btn"), "the pause menu must focus its Resume action");
  world.win.fire("keydown", key("Escape"));
  assert(!visible(world, "pause-menu"), "Esc must close the pause menu");
  assert(world.doc.activeElement === world.el("board"), "closing the pause menu must return focus to the board");
  expectCleanConsole(world, "pause/resume");
});

await check("pause menu carries Restart, Help, Settings and the exit link with visible focus", () => {
  const world = boot();
  startViaEnter(world);
  world.win.fire("keydown", key("Escape"));
  const focusables = world.el("pause-menu").querySelectorAll(".menu-btn");
  const byId = Object.fromEntries(focusables.map((f) => [f.id, f]));
  for (const id of ["resume-btn", "pause-restart-btn", "pause-help-btn", "pause-settings-btn", "pause-exit-link"]) {
    assert(byId[id], `the pause menu must offer ${id}`);
  }
  exitHref(world, "pause-exit-link");
  assert(visible(world, "pause-menu"), "the pause menu must be visible");
});

await check("help opens from the start screen with visible focus and returns focus to the opener", () => {
  const world = boot();
  world.el("start-help-btn").fire("click");
  assert(visible(world, "help-dialog"), "Help must open from the start screen");
  assert(world.doc.activeElement === world.el("help-close"), "the dialog must focus its first control");
  assert(world.el("start-screen").inert === true, "the start screen must be inert behind the dialog");
  world.win.fire("keydown", key("Escape"));
  assert(!visible(world, "help-dialog"), "Esc must close the Help dialog");
  assert(world.doc.activeElement === world.el("start-help-btn"), "closing Help must return focus to the opener");
  assert(world.el("start-screen").inert === false, "closing Help must restore the start screen");
  expectCleanConsole(world, "help");
});

await check("settings opens with visible focus, changes persist, and survive a simulated reload", () => {
  const world = boot();
  world.el("start-settings-btn").fire("click");
  assert(visible(world, "settings-dialog"), "Settings must open from the start screen");
  assert(world.doc.activeElement === world.el("settings-grid"), "the dialog must focus its first control");
  assert(world.el("start-screen").inert === true, "the start screen must be inert behind the dialog");
  world.el("settings-sound").fire("click");
  assert(world.el("settings-sound").getAttribute("aria-pressed") === "false", "Sound must show off after the toggle");
  assert(textOf(world.el("settings-sound")) === "Sound off", "the Sound button must read Sound off");
  world.el("settings-volume").value = "0.5";
  world.el("settings-volume").fire("input");
  assert(textOf(world.el("settings-volume-value")) === "50%", `the volume readout must show 50%, got "${textOf(world.el("settings-volume-value"))}"`);
  assert(textOf(world.el("settings-anim-value")) === "1.00×", `the animation speed readout must show 1.00×, got "${textOf(world.el("settings-anim-value"))}"`);
  assert(textOf(world.el("settings-speed-value")) === "250 ms", `the speed readout must show 250 ms, got "${textOf(world.el("settings-speed-value"))}"`);
  const stored = JSON.parse(world.storage.getItem("2048.settings"));
  assert(stored.sound === false, `the persisted settings must record sound off, got ${JSON.stringify(stored)}`);
  assert(stored.volume === 0.5, `the persisted settings must record volume 0.5, got ${JSON.stringify(stored)}`);
  world.win.fire("keydown", key("Escape"));
  assert(!visible(world, "settings-dialog"), "Esc must close the Settings dialog");
  assert(world.doc.activeElement === world.el("start-settings-btn"), "closing Settings must return focus to the opener");
  // simulate the reload: a fresh boot over the same storage must show the same
  // settings through the real product, no engine internals
  const world2 = boot({ storage: world.storage });
  assert(visible(world2, "start-screen"), "the reloaded page must return to the start screen");
  assert(!visible(world2, "board-screen"), "the reloaded page must keep the board hidden before Start");
  world2.el("start-settings-btn").fire("click");
  assert(visible(world2, "settings-dialog"), "Settings must open after the simulated reload");
  assert(world2.el("settings-grid").value === "4", `the saved grid size must survive the reload, got "${world2.el("settings-grid").value}"`);
  assert(world2.el("settings-sound").getAttribute("aria-pressed") === "false", "the saved sound state must survive the reload");
  assert(world2.el("settings-volume").value === "0.5", `the saved volume must survive the reload, got "${world2.el("settings-volume").value}"`);
  assert(textOf(world2.el("settings-volume-value")) === "50%", `the saved volume must be readable as 50%, got "${textOf(world2.el("settings-volume-value"))}"`);
  assert(world2.el("settings-anim").value === "1", `the saved animation speed must survive the reload, got "${world2.el("settings-anim").value}"`);
  assert(world2.el("settings-speed").value === "250", `the saved auto-play speed must survive the reload, got "${world2.el("settings-speed").value}"`);
  world2.win.fire("keydown", key("Escape"));
  assert(world2.doc.activeElement === world2.el("start-settings-btn"), "closing Settings after reload must return focus to the opener");
  expectCleanConsole(world2, "settings reload");
});

await check("a simulated reload with no saved games returns to a fresh, playable game", () => {
  const world = boot();
  assert(visible(world, "start-screen"), "the reloaded page must return to the start screen");
  assert(!visible(world, "board-screen"), "the reloaded page must keep the board hidden");
  assert(tileNodes(world).length === 0, "the reloaded page must not render stale tiles");
  startViaEnter(world);
  assert(visible(world, "board-screen"), "the reloaded page must be playable");
  assert(tileNodes(world).length === 2, `a fresh run must render exactly 2 tiles, got ${tileNodes(world).length}`);
  world.win.fire("keydown", key("ArrowDown"));
  // seed 7's fresh board: 2s at (0,0) and (3,3) — both slide down, one spawns
  assert(tileNodes(world).length === 3, `a fresh run must render 3 tiles after one move, got ${tileNodes(world).length}`);
  assert(textOf(world.el("score-value")) === "0", `the score header must reflect the run, got "${textOf(world.el("score-value"))}"`);
  expectCleanConsole(world, "reload fresh");
});

await check("the exit link is present and resolves to ../../index.html on the start screen and in the pause menu", () => {
  const world = boot();
  exitHref(world, "start-exit-link");
  exitHref(world, "pause-exit-link");
  startViaEnter(world);
  world.win.fire("keydown", key("Escape"));
  assert(visible(world, "pause-menu"), "the pause menu must open");
  exitHref(world, "pause-exit-link");
});

await check("every §4.2 flow is reachable from the start screen with no page reload (start → play → undo → restart → pause → resume)", () => {
  const world = boot();
  startViaEnter(world);
  world.win.fire("keydown", key("ArrowDown")); // seed 7: the board changes
  assert(visible(world, "board-screen"), "the board must stay visible through the flow");
  world.win.fire("keydown", key("KeyZ"));
  world.win.fire("keydown", key("KeyR"));
  assert(textOf(world.el("score-value")) === "0", `restart must re-zero the run, got "${textOf(world.el("score-value"))}"`);
  assert(visible(world, "best-value"), "the best score must stay visible");
  world.win.fire("keydown", key("Escape"));
  assert(visible(world, "pause-menu"), "Esc must pause the game");
  world.win.fire("keydown", key("Escape"));
  assert(!visible(world, "pause-menu"), "Esc must resume the game");
  expectCleanConsole(world, "§4.2 flow");
  assert(world.win.reloads === 0, "no part of the flow may reload the page");
});

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
