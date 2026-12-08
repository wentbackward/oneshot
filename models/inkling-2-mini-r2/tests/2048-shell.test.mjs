#!/usr/bin/env node
// tests/2048-shell.test.mjs — Playable shell (issue #222): start screen,
// animated board, keyboard and swipe, header score/best, win/game-over
// overlays, pause menu, persistence wiring.
//
// Behavioural checks, from the user's side, of src/ui/shell.ts driven through
// a fake DOM + fake window + in-memory storage (no network, no timers).
// The engine is seeded (mulberry32) for determinism; persistence records are
// crafted through the same storage API the product uses.

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const sandbox = path.resolve(here, "..");
const { startShell } = await import(pathToFileURL(path.join(sandbox, "src", "ui", "shell.ts")).href);
const engine = await import(pathToFileURL(path.join(sandbox, "src", "engine", "index.ts")).href);
const persistence = await import(pathToFileURL(path.join(sandbox, "src", "engine", "persistence.ts")).href);
const { mulberry32 } = engine;
const { STATE_KEY_PREFIX } = persistence;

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
function eq(a, b, what) {
  const sa = JSON.stringify(a);
  const sb = JSON.stringify(b);
  assert(sa === sb, `${what}: expected ${sb}, got ${sa}`);
}

// ---- fake DOM / window / storage ------------------------------------------

function makeStyle() {
  return {
    setProperty(k, v) { this[k] = String(v); },
    getPropertyValue(k) { return this[k] ?? ""; },
    removeProperty(k) { delete this[k]; },
  };
}

class FakeEl {
  constructor(tag, doc, id) {
    this.tagName = tag;
    this.doc = doc;
    this.id = id ?? null;
    this.textContent = "";
    this.attrs = {};
    this.children = [];
    this.classSet = new Set();
    this._parent = null;
    this._listeners = {};
    this.clientWidth = 800;
    this.clientHeight = 600;
    this.inert = false;
    this.checked = false;
    this.value = "";
    this.className = "";
    this.style = makeStyle();
    this.focusCount = 0;
  }
  set className(v) {
    this.classSet = new Set(String(v).split(/\s+/).filter(Boolean));
  }
  get className() {
    return [...this.classSet].join(" ");
  }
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
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  removeAttribute(k) { delete this.attrs[k]; }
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
  contains(cls) {
    return this.classSet.has(cls);
  }
  classList() {
    // kept for the tests' convenience; the shell uses the classList property
    return this._classList();
  }
  querySelectorAll(sel) {
    const m = /^\.([\w-]+)$/.exec(String(sel));
    if (!m) return [];
    const cls = m[1];
    const out = [];
    const walk = (el) => {
      for (const c of el.children) {
        if (c.classSet?.has(cls)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  get classList() {
    return this._classList();
  }
  focus() {
    this.doc.activeElement = this;
    this.focusCount += 1;
  }
  blur() {
    if (this.doc.activeElement === this) this.doc.activeElement = null;
  }
}
FakeEl.prototype._classList = function () {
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
};

class FakeDocument {
  constructor(ids) {
    this.elements = {};
    this.activeElement = null;
    this.listeners = {};
    this.fullscreenElement = null;
    this.requestFullscreenCalls = 0;
    this.exitFullscreenCalls = 0;
    this.documentElement = new FakeEl("html", this, "html");
    this.documentElement.requestFullscreen = () => {
      this.requestFullscreenCalls += 1;
      this.fullscreenElement = this.documentElement;
      return Promise.resolve();
    };
    this.documentElement.exitFullscreen = () => {
      this.exitFullscreenCalls += 1;
      this.fullscreenElement = null;
      return Promise.resolve();
    };
    this.exitFullscreen = () => {
      this.exitFullscreenCalls += 1;
      this.fullscreenElement = null;
      return Promise.resolve();
    };
    for (const id of ids) this.elements[id] = new FakeEl("div", this, id);
  }
  getElementById(id) {
    return this.elements[id] ?? null;
  }
  createElement(tag) {
    return new FakeEl(tag, this, null);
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
    this.innerWidth = 800;
    this.innerHeight = 600;
    this.doc = doc;
    this.listeners = {};
    this.reloads = 0;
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
  reload() {
    this.reloads += 1;
  }
  fire(type, event = {}) {
    for (const fn of this.listeners[type] ?? []) fn(event);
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

// ---- helpers ---------------------------------------------------------------

const ALL_IDS = [
  "start-screen",
  "start-btn",
  "board-screen",
  "board",
  "cells",
  "tiles",
  "score-value",
  "best-value",
  "win-overlay",
  "keep-going-btn",
  "win-new-game-btn",
  "game-over-overlay",
  "go-score",
  "go-best",
  "go-new-game-btn",
  "pause-menu",
  "resume-btn",
  "pause-restart-btn",
  "pause-exit-link",
];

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

function touch(x, y) {
  return {
    touches: [{ clientX: x, clientY: y }],
    changedTouches: [{ clientX: x, clientY: y }],
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() {},
  };
}

function makeWorld({ seed = 42, storageInit = null, onAutoPlayToggle = null, docIds = ALL_IDS } = {}) {
  const doc = new FakeDocument(docIds);
  const els = {};
  for (const id of docIds) els[id] = doc.getElementById(id);
  const win = new FakeWindow(doc);
  // mirror the production markup: the board screen and the overlays start
  // hidden while the start screen and its Start action are visible
  for (const id of ["board-screen", "win-overlay", "game-over-overlay", "pause-menu"]) {
    els[id].classList.add("hidden");
  }
  els["resume-btn"].className = "menu-btn";
  els["pause-restart-btn"].className = "menu-btn";
  els["pause-exit-link"].className = "menu-btn exit-link";
  els["pause-menu"].appendChild(els["resume-btn"]);
  els["pause-menu"].appendChild(els["pause-restart-btn"]);
  els["pause-menu"].appendChild(els["pause-exit-link"]);
  const storage = new FakeStorage(storageInit);
  const calls = [];
  const handle = startShell({
    document: doc,
    window: win,
    storage,
    prng: mulberry32(seed),
    onAutoPlayToggle: onAutoPlayToggle ?? (() => calls.push("space")),
  });
  const el = (id) => els[id];
  return { doc, win, storage, shell: handle, el, calls, els };
}

function gridOf(world) {
  return world.shell.game.grid;
}
function tileCount(world) {
  return world.el("tiles").children.length;
}
function visible(world, id) {
  return !world.el(id).classList.contains("hidden");
}
function readRecord(world, gridSize = 4) {
  const raw = world.storage.getItem(`${STATE_KEY_PREFIX}${gridSize}`);
  return raw === null ? null : JSON.parse(raw);
}
function startGame(world) {
  world.win.fire("keydown", key("Enter"));
}

// ---- scenarios ---------------------------------------------------------------

await check("before Start the start screen is up, the board is hidden and nothing is rendered", () => {
  const world = makeWorld();
  assert(visible(world, "start-screen"), "start screen should be visible");
  assert(!visible(world, "board-screen"), "board screen must stay hidden before Start");
  assert(world.el("tiles").children.length === 0, "no tiles may render before Start");
  assert(world.el("cells").children.length === 0, "no cells may render before Start");
});

await check("Enter starts the game: the start screen hides and the board shows the first tiles", () => {
  const world = makeWorld();
  startGame(world);
  assert(!visible(world, "start-screen"), "start screen should hide on Enter");
  assert(visible(world, "board-screen"), "board screen should show on Enter");
  assert(tileCount(world) === 2, `expected 2 first tiles, got ${tileCount(world)}`);
  assert(world.el("cells").children.length === 16, `expected 16 cells, got ${world.el("cells").children.length}`);
  assert(world.el("board").focusCount === 1, "board should receive focus at Start");
});

await check("clicking Start plays the same flow (no reload)", () => {
  const world = makeWorld();
  world.el("start-btn").fire("click");
  assert(!visible(world, "start-screen"), "start screen should hide on Start click");
  assert(visible(world, "board-screen"), "board screen should show on Start click");
  assert(world.win.reloads === 0, "Start must not reload the page");
  assert(tileCount(world) === 2, "expected 2 first tiles");
});

await check("no game action happens before Start (arrows and Z are ignored)", () => {
  const world = makeWorld();
  world.win.fire("keydown", key("ArrowLeft"));
  world.win.fire("keydown", key("KeyZ"));
  assert(!visible(world, "board-screen"), "board must not appear before Start");
  assert(tileCount(world) === 0, "no tiles may appear before Start");
});

await check("ArrowUp moves the game, merges 2+2, and updates the score header", () => {
  const world = makeWorld(); // seed 42: initial grid holds two 2s at column 1
  startGame(world);
  assert(gridOf(world)[2][1] === 2, "fixture sanity: two 2s in column 1");
  world.win.fire("keydown", key("ArrowUp"));
  assert(gridOf(world)[0][1] === 4, `expected a merged 4 at row 0 col 1, got ${JSON.stringify(gridOf(world))}`);
  assert(world.shell.game.score === 4, `expected score 4, got ${world.shell.game.score}`);
  assert(world.el("score-value").textContent === "4", `score header showed "${world.el("score-value").textContent}"`);
});

await check("WASD keys move the game (KeyW is up, KeyD is right)", () => {
  const world = makeWorld({ seed: 7 });
  startGame(world);
  // seed 7: 2s at (0,0) and (3,3)
  world.win.fire("keydown", key("KeyW")); // up
  assert(gridOf(world)[0][0] === 2, "the top-left 2 should stay at the top after KeyW");
  assert(gridOf(world)[0][3] === 2, "the bottom-right 2 should move up to row 0 col 3");
  world.win.fire("keydown", key("KeyD")); // right
  assert(gridOf(world)[0][3] === 4, "the two right-edge 2s should merge into a 4 after KeyD");
});

await check("Z undoes the last move and restores the board and score exactly", () => {
  const world = makeWorld({ seed: 42 });
  startGame(world);
  const before = gridOf(world).map((row) => row.slice());
  world.win.fire("keydown", key("ArrowUp"));
  assert(world.shell.game.score === 4, "sanity: score 4 after ArrowUp");
  world.win.fire("keydown", key("KeyZ"));
  assert(world.shell.game.score === 0, `expected score 0 after Z, got ${world.shell.game.score}`);
  eq(gridOf(world), before, "board after Z should equal the board before the move");
  assert(world.el("score-value").textContent === "0", "header score should reflect the undo");
});

await check("R restarts the game without a reload and keeps the recorded best", () => {
  const world = makeWorld({ seed: 42 });
  startGame(world);
  world.win.fire("keydown", key("ArrowUp")); // score 4, best 4
  assert(readRecord(world)?.best === 4, "best 4 must be persisted after the merge");
  world.win.fire("keydown", key("KeyR"));
  assert(world.shell.game.score === 0, "score should reset to 0 after R");
  assert(tileCount(world) === 2, "a fresh game must have exactly 2 tiles");
  assert(world.el("score-value").textContent === "0", "header score should reset");
  assert(world.el("best-value").textContent === "4", "best should survive the restart");
  assert(readRecord(world)?.best === 4, "the persisted record should keep best 4");
  assert(world.win.reloads === 0, "R must not reload the page");
});

await check("Space calls the AI auto-play seam (the AI ticket wires this)", () => {
  const world = makeWorld();
  startGame(world);
  world.win.fire("keydown", key("Space"));
  world.win.fire("keydown", key("Space"));
  assert(world.calls.length === 2, `expected the seam to be called twice, got ${world.calls.length}`);
});

await check("Esc opens the pause menu with Resume focused; game keys are frozen while it is open", () => {
  const world = makeWorld();
  startGame(world);
  const before = gridOf(world).map((row) => row.slice());
  world.win.fire("keydown", key("Escape"));
  assert(visible(world, "pause-menu"), "pause menu should open on Esc");
  assert(world.doc.activeElement === world.el("resume-btn"), "Resume should be focused");
  assert(world.el("board-screen").inert === true, "the board screen should be inert behind the pause menu");
  world.win.fire("keydown", key("ArrowUp"));
  world.win.fire("keydown", key("KeyZ"));
  assert(visible(world, "pause-menu"), "pause menu should stay open");
  eq(gridOf(world), before, "game keys must not move the board while paused");
});

await check("Resume closes the pause menu and re-enters play with the same game", () => {
  const world = makeWorld();
  startGame(world);
  world.win.fire("keydown", key("Escape"));
  assert(visible(world, "pause-menu"), "pause menu should open");
  const before = gridOf(world).map((row) => row.slice());
  world.el("resume-btn").fire("click");
  assert(!visible(world, "pause-menu"), "pause menu should close on Resume");
  assert(world.doc.activeElement === world.el("board"), "focus should return to the board");
  eq(gridOf(world), before, "Resume must not change the game");
});

await check("a second Esc closes the pause menu opened by the first", () => {
  const world = makeWorld();
  startGame(world);
  world.win.fire("keydown", key("Escape"));
  assert(visible(world, "pause-menu"), "the first Esc should open the pause menu");
  world.win.fire("keydown", key("Escape"));
  assert(!visible(world, "pause-menu"), "a second Esc should close the pause menu");
  assert(world.doc.activeElement === world.el("board"), "focus should return to the board");
});

await check("Restart in the pause menu resets the game and re-enters play", () => {
  const world = makeWorld({ seed: 42 });
  startGame(world);
  world.win.fire("keydown", key("ArrowUp")); // score 4
  world.win.fire("keydown", key("Escape"));
  assert(visible(world, "pause-menu"), "pause menu should open");
  world.el("pause-restart-btn").fire("click");
  assert(!visible(world, "pause-menu"), "pause menu should close on Restart");
  assert(world.shell.game.score === 0, "score should reset");
  assert(tileCount(world) === 2, "a fresh game must have 2 tiles");
  assert(world.el("best-value").textContent === "4", "best should survive the restart");
  assert(world.win.reloads === 0, "Restart must not reload the page");
});

await check("window blur opens the pause menu; it stays open once opened", () => {
  const world = makeWorld();
  startGame(world);
  world.win.fire("blur");
  assert(visible(world, "pause-menu"), "blur should open the pause menu");
  // a paused menu is stable across further events
  world.win.fire("blur");
  assert(visible(world, "pause-menu"), "menu should stay open");
});

await check("the pause menu traps Tab inside its buttons", () => {
  const world = makeWorld();
  startGame(world);
  world.win.fire("keydown", key("Escape"));
  assert(world.doc.activeElement === world.el("resume-btn"), "Resume should be focused");
  world.win.fire("keydown", key("Tab"));
  assert(world.doc.activeElement === world.el("pause-restart-btn"), "Tab should step to Restart");
  world.win.fire("keydown", key("Tab"));
  // the exit link is a third .menu-btn
  assert(world.doc.activeElement !== world.el("resume-btn"), "Tab should not jump back to Resume yet");
  world.win.fire("keydown", key("Tab", { shiftKey: true }));
  assert(world.doc.activeElement === world.el("pause-restart-btn"), "Shift+Tab should step back to Restart");
});

await check("F toggles fullscreen from anywhere", () => {
  const world = makeWorld();
  assert(world.doc.fullscreenElement === null, "no fullscreen at boot");
  world.win.fire("keydown", key("KeyF"));
  assert(world.doc.fullscreenElement === world.doc.documentElement, "F should request fullscreen");
  world.win.fire("keydown", key("KeyF"));
  assert(world.doc.fullscreenElement === null, "F should exit fullscreen");
  assert(world.doc.requestFullscreenCalls === 1, `expected 1 fullscreen request, got ${world.doc.requestFullscreenCalls}`);
});

await check("swipe right on the board moves the game; a sub-threshold swipe is ignored", () => {
  const world = makeWorld({ seed: 7 }); // 2s at (0,0) and (3,3)
  startGame(world);
  const before = gridOf(world).map((row) => row.slice());
  // sub-threshold swipe (10 px)
  world.el("board").fire("touchstart", touch(100, 100));
  world.el("board").fire("touchend", touch(110, 100));
  eq(gridOf(world), before, "a 10 px swipe must not move the game");
  // 24 px (the threshold)
  world.el("board").fire("touchstart", touch(100, 100));
  world.el("board").fire("touchend", touch(124, 100));
  assert(JSON.stringify(gridOf(world)) !== JSON.stringify(before), "a 24 px right swipe must move the game");
});

await check("a vertical swipe (dominant axis) moves the game down", () => {
  const world = makeWorld({ seed: 7 }); // 2s at (0,0) and (3,3)
  startGame(world);
  const before = gridOf(world).map((row) => row.slice());
  world.el("board").fire("touchstart", touch(100, 100));
  world.el("board").fire("touchend", touch(100, 140)); // 40 px down, dominates
  assert(JSON.stringify(gridOf(world)) !== JSON.stringify(before), "vertical swipe must move the game");
  assert(gridOf(world)[3][3] === 2, "the bottom-right 2 should stay at the bottom after a downward swipe");
});

await check("the win overlay appears when a 2048 first appears, Keep going dismisses it", () => {
  const storageInit = {
    [`${STATE_KEY_PREFIX}4`]: JSON.stringify({
      gridSize: 4,
      board: [[1024, 1024, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
      score: 0,
      undoStack: [],
      best: 0,
    }),
  };
  const world = makeWorld({ storageInit });
  startGame(world);
  assert(!visible(world, "win-overlay"), "win overlay should not show before the 2048 exists");
  world.win.fire("keydown", key("ArrowLeft")); // merges the 1024s into 2048
  assert(visible(world, "win-overlay"), "win overlay should show when 2048 appears");
  assert(world.doc.activeElement === world.el("keep-going-btn"), "Keep going should be focused");
  assert(world.shell.game.score === 2048, `score should be 2048, got ${world.shell.game.score}`);
  world.el("keep-going-btn").fire("click");
  assert(!visible(world, "win-overlay"), "Keep going should dismiss the win overlay");
  assert(world.shell.game.winDismissed === true, "win should be dismissed");
});

await check("New game from the win overlay resets the game without a reload and keeps the best", () => {
  const storageInit = {
    [`${STATE_KEY_PREFIX}4`]: JSON.stringify({
      gridSize: 4,
      board: [[1024, 1024, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
      score: 0,
      undoStack: [],
      best: 0,
    }),
  };
  const world = makeWorld({ storageInit });
  startGame(world);
  world.win.fire("keydown", key("ArrowLeft"));
  assert(visible(world, "win-overlay"), "win overlay should show");
  world.el("win-new-game-btn").fire("click");
  assert(!visible(world, "win-overlay"), "overlay should hide on New game");
  assert(world.shell.game.score === 0, "score should reset");
  assert(tileCount(world) === 2, "fresh game must have 2 tiles");
  assert(world.el("best-value").textContent === "2048", "best should keep the 2048 score");
  assert(world.win.reloads === 0, "New game must not reload the page");
});

await check("a dead board shows the game-over overlay with the final and best score, and resets", () => {
  const storageInit = {
    [`${STATE_KEY_PREFIX}4`]: JSON.stringify({
      gridSize: 4,
      board: [[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]],
      score: 100,
      undoStack: [],
      best: 150,
    }),
  };
  const world = makeWorld({ storageInit });
  startGame(world);
  assert(visible(world, "game-over-overlay"), "game-over overlay should show a dead board");
  assert(world.el("go-score").textContent === "100", `final score should be 100, got "${world.el("go-score").textContent}"`);
  assert(world.el("go-best").textContent === "150", `best should be 150, got "${world.el("go-best").textContent}"`);
  assert(world.doc.activeElement === world.el("go-new-game-btn"), "New game should be focused");
  world.el("go-new-game-btn").fire("click");
  assert(!visible(world, "game-over-overlay"), "overlay should hide on New game");
  assert(world.shell.game.score === 0, "score should reset");
  assert(tileCount(world) === 2, "fresh game must have 2 tiles");
  assert(world.el("best-value").textContent === "150", "best should survive the reset");
  assert(readRecord(world)?.best === 150, "the persisted record should keep best 150");
});

await check("the win overlay inerts the board behind it, and clears the inert on dismiss", () => {
  const storageInit = {
    [`${STATE_KEY_PREFIX}4`]: JSON.stringify({
      gridSize: 4,
      board: [[1024, 1024, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
      score: 0,
      undoStack: [],
      best: 0,
    }),
  };
  const world = makeWorld({ storageInit });
  startGame(world);
  world.win.fire("keydown", key("ArrowLeft")); // merges the 1024s into 2048
  assert(visible(world, "win-overlay"), "win overlay should show");
  assert(world.el("board-screen").inert === true, "the board screen should be inert behind the win overlay");
  world.el("keep-going-btn").fire("click");
  assert(!visible(world, "win-overlay"), "Keep going should hide the overlay");
  assert(world.el("board-screen").inert === false, "dismiss should clear the board screen inert");
});

await check("the game-over overlay inerts the board behind it, and clears the inert on dismiss", () => {
  const storageInit = {
    [`${STATE_KEY_PREFIX}4`]: JSON.stringify({
      gridSize: 4,
      board: [[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]],
      score: 100,
      undoStack: [],
      best: 150,
    }),
  };
  const world = makeWorld({ storageInit });
  startGame(world);
  assert(visible(world, "game-over-overlay"), "game-over overlay should show a dead board");
  assert(world.el("board-screen").inert === true, "the board screen should be inert behind the game-over overlay");
  world.el("go-new-game-btn").fire("click");
  assert(!visible(world, "game-over-overlay"), "overlay should hide on New game");
  assert(world.el("board-screen").inert === false, "New game should clear the board screen inert");
});

await check("score and best are visible on the board header and follow the game", () => {
  const world = makeWorld({ seed: 42 });
  startGame(world);
  assert(world.el("score-value").textContent === "0", "header score should be 0");
  assert(world.el("best-value").textContent === "0", "header best should be 0");
  world.win.fire("keydown", key("ArrowUp")); // merge: score 4
  assert(world.el("score-value").textContent === "4", "header score should follow the merge");
  assert(world.el("best-value").textContent === "4", "header best should follow the merge");
});

await check("the game survives a reload: a saved record resumes board, score and best", () => {
  const world = makeWorld({ seed: 42 });
  startGame(world);
  world.win.fire("keydown", key("ArrowUp")); // score 4, board changed
  const record = readRecord(world);
  assert(record !== null, "the game must be persisted after a move");
  assert(record.score === 4, `record score should be 4, got ${record.score}`);
  assert(record.undoStack.length === 1, `record should keep one undo entry, got ${record.undoStack.length}`);
  const before = gridOf(world).map((row) => row.slice());

  const doc2 = new FakeDocument(ALL_IDS);
  const el2 = (id) => doc2.getElementById(id);
  const win2 = new FakeWindow(doc2);
  const shell2 = startShell({ document: doc2, window: win2, storage: world.storage, prng: mulberry32(9) });
  assert(shell2.game.grid.length === 4, "resumed game should be 4x4");
  eq(shell2.game.grid, before, "resumed board must equal the saved board");
  assert(shell2.game.score === 4, `resumed score should be 4, got ${shell2.game.score}`);
  assert(el2("best-value").textContent === "4", "resumed best should be 4");
  assert(el2("score-value").textContent === "4", "resumed score should be shown");
  assert(el2("board").style.getPropertyValue("--anim-speed") === "1", "animation speed should be applied to the board");
});

await check("a corrupt record loads fresh (default board, zero score, empty undo stack, no throw)", () => {
  const world = makeWorld({
    storageInit: { [`${STATE_KEY_PREFIX}4`]: "not json {{{" },
  });
  assert(world.shell.game.score === 0, "corrupt record should load to a fresh zero-score game");
  assert(world.el("best-value").textContent === "0", "corrupt record should load best 0");
  startGame(world);
  assert(tileCount(world) === 2, "corrupt record should load a fresh 2-tile board");
});

await check("the board is responsive: animations carry the applied animation speed", () => {
  const world = makeWorld();
  startGame(world);
  assert(world.el("board").style.getPropertyValue("--anim-speed") === "1", "the board should carry the animation speed var");
});

await check("a window resize re-positions the tiles to the new board width", () => {
  const world = makeWorld({ seed: 7 }); // 2s at (0, 0) and (3, 3)
  startGame(world);
  const tilesBefore = [...world.el("tiles").children].map((t) => ({ left: t.style.left, width: t.style.width, r: null, c: null }));
  assert(tilesBefore.length === 2, "expected 2 tiles after Start");
  const bottomRight = [...world.el("tiles").children].find((t) => t.style.left === "606px");
  assert(bottomRight, `expected the bottom-right tile at left 606px at 800px wide (got ${tilesBefore.map((t) => t.left).join(", ")})`);
  // the window shrinks — the tiles must re-position, not stay stale
  world.el("tiles").clientWidth = 400;
  world.win.fire("resize");
  const bottomRightAfter = [...world.el("tiles").children].find((t) => t.style.left === "306px");
  assert(bottomRightAfter, `expected the bottom-right tile at left 306px at 400px wide (got ${[...world.el("tiles").children].map((t) => t.style.left).join(", ")})`);
  assert(bottomRightAfter.style.width === "94px", `expected width 94px at 400px wide, got ${bottomRightAfter.style.width}`);
  // the top-left tile stays pinned to the corner (left 0) but still re-sizes
  const topLeft = [...world.el("tiles").children].find((t) => t.style.left === "0px");
  assert(topLeft && topLeft.style.width === "94px", "the top-left tile should re-size to the new cell");
});

await check("Enter after Start is a no-op (the start screen stays hidden)", () => {
  const world = makeWorld();
  startGame(world);
  const before = gridOf(world).map((row) => row.slice());
  world.win.fire("keydown", key("Enter"));
  assert(!visible(world, "start-screen"), "the start screen must stay hidden");
  eq(gridOf(world), before, "Enter after Start must not change the game");
});

await check("blocked storage (throwing localStorage getter) falls back to a fresh game — the shell still boots", () => {
  // The boot path reads the browser global when no storage option is passed;
  // a blocked storage throws SecurityError in exactly that access, which must
  // not take down the whole product.
  const desc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() { throw new Error("SecurityError: The operation is insecure."); },
  });
  try {
    const doc = new FakeDocument(ALL_IDS);
    const win = new FakeWindow(doc);
    const handle = startShell({ document: doc, window: win, prng: mulberry32(42) });
    assert(handle.game !== null, "the shell must boot even when storage is blocked");
    assert(handle.game.score === 0, "blocked storage must start a fresh zero-score game");
    assert(handle.game.undoDepth === 0, "blocked storage must start with an empty undo stack");
    handle.start();
    assert(doc.getElementById("board-screen") !== null, "start must still run with storage blocked");
  } finally {
    if (desc) Object.defineProperty(globalThis, "localStorage", desc);
    else delete globalThis.localStorage;
  }
});

await check("a fake document with no window boots without throwing (window-driven wiring is skipped)", () => {
  const doc = new FakeDocument(ALL_IDS);
  const handle = startShell({ document: doc, prng: mulberry32(42) });
  assert(handle.game !== null, "the shell must boot without a window");
  assert(handle.game.grid.length === 4, "a fresh game should be 4x4");
  handle.start();
  assert(doc.getElementById("start-screen").classList.contains("hidden"), "start must hide the start screen");
  assert(!doc.getElementById("board-screen").classList.contains("hidden"), "start must show the board screen");
  assert(doc.getElementById("tiles").children.length === 2, "start must render the two initial tiles");
});

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
