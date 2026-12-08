#!/usr/bin/env node
// tests/2048-ai-mode.test.mjs — AI mode: hint, auto-play and live telemetry
// (issue #223).
//
// Behavioural checks, from the user's side, of src/ui/shell.ts driven through
// a fake DOM + fake window + in-memory storage + a fake clock (no network,
// no real timers). The engine is seeded (mulberry32) for determinism; the
// shipped 2048.html is booted in a node:vm context (vm-boot). Auto-play and
// hint are driven through the same seams the product uses (Space -> the
// onAutoPlayToggle seam, the Hint/Start-AI/speed controls, the board).

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const here = path.dirname(fileURLToPath(import.meta.url));
const sandbox = path.resolve(here, "..");
const { startShell } = await import(pathToFileURL(path.join(sandbox, "src", "ui", "shell.ts")).href);
const engine = await import(pathToFileURL(path.join(sandbox, "src", "engine", "index.ts")).href);
const ai = await import(pathToFileURL(path.join(sandbox, "src", "ai", "index.ts")).href);
const { mulberry32 } = engine;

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
  focus() {
    this.doc.activeElement = this;
    this.focusCount += 1;
  }
  blur() {
    if (this.doc.activeElement === this) this.doc.activeElement = null;
  }
}

class FakeDocument {
  constructor(ids) {
    this.elements = {};
    this.activeElement = null;
    this.listeners = {};
    this.fullscreenElement = null;
    this.documentElement = new FakeEl("html", this, "html");
    this.documentElement.requestFullscreen = () => {
      this.documentElement.requestFullscreenCalls += 1;
      this.fullscreenElement = this.documentElement;
      return Promise.resolve();
    };
    this.fullscreenElement = null;
    this.exitFullscreen = () => {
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

// ---- fake clock -----------------------------------------------------------
function makeFakeClock() {
  let now = 0;
  let nextId = 1;
  const pending = new Map();
  return {
    now: 0,
    setTimeout: (fn, ms) => {
      const id = nextId++;
      pending.set(id, { fn, at: now + ms });
      return id;
    },
    clearTimeout: (id) => { pending.delete(id); },
    advance(ms) {
      const target = now + ms;
      for (;;) {
        let earliest = null;
        for (const [id, t] of pending) {
          if (t.at <= target && (!earliest || t.at < earliest.at)) earliest = { id, at: t.at, fn: t.fn };
        }
        if (!earliest) break;
        pending.delete(earliest.id);
        now = earliest.at;
        earliest.fn();
      }
      now = target;
    },
    pendingCount: () => pending.size,
  };
}

// ---- helpers ---------------------------------------------------------------
const ALL_IDS = [
  "start-screen", "start-btn", "board-screen", "board", "cells", "tiles",
  "score-value", "best-value", "win-overlay", "keep-going-btn", "win-new-game-btn",
  "game-over-overlay", "go-score", "go-best", "go-new-game-btn",
  "pause-menu", "resume-btn", "pause-restart-btn", "pause-exit-link",
  "ai-bar", "ai-hint-btn", "ai-toggle-btn", "ai-speed", "ai-speed-value",
  "ai-telemetry", "ai-depth", "ai-nodes", "ai-score", "ai-hint-arrow",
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

function storageInit(board, { score = 0, best = 0 } = {}) {
  return {
    "2048.state.4": JSON.stringify({ gridSize: 4, board, score, undoStack: [], best }),
  };
}

function makeWorld({ seed = 42, storageInit = null, clock = null, onAutoPlayToggle = null } = {}) {
  const doc = new FakeDocument(ALL_IDS);
  const els = {};
  for (const id of ALL_IDS) els[id] = doc.getElementById(id);
  const win = new FakeWindow(doc);
  for (const id of ["board-screen", "win-overlay", "game-over-overlay", "pause-menu", "ai-telemetry", "ai-hint-arrow"]) {
    els[id].classList.add("hidden");
  }
  els["resume-btn"].className = "menu-btn";
  els["pause-restart-btn"].className = "menu-btn";
  els["pause-exit-link"].className = "menu-btn exit-link";
  els["pause-menu"].appendChild(els["resume-btn"]);
  els["pause-menu"].appendChild(els["pause-restart-btn"]);
  els["pause-menu"].appendChild(els["pause-exit-link"]);
  // the speed input starts at the default 250 ms (the shell owns the same default)
  els["ai-speed"].value = "250";
  const storage = new FakeStorage(storageInit);
  const fakeClock = clock ?? makeFakeClock();
  let handle;
  handle = startShell({
    document: doc,
    window: win,
    storage,
    prng: mulberry32(seed),
    clock: fakeClock,
    onAutoPlayToggle: onAutoPlayToggle ?? (() => handle.toggleAutoPlay()),
  });
  const el = (id) => els[id];
  return { doc, win, storage, shell: handle, el, fakeClock, els };
}

function gridOf(world) {
  return world.shell.game.grid;
}
function visible(world, id) {
  return !world.el(id).classList.contains("hidden");
}
function startGame(world) {
  world.win.fire("keydown", key("Enter"));
}

const DIR_CODE = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" };

// ---- scenarios --------------------------------------------------------------

await check("the shipped 2048.html boots in a vm — start screen visible, board hidden", () => {
  const html = readFileSync(path.join(sandbox, "2048.html"), "utf8");
  const m = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert(m, "2048.html must contain an inline script");
  const doc = new FakeDocument(ALL_IDS);
  const win = new FakeWindow(doc);
  // the board screen is hidden and the telemetry area starts hidden, as the
  // production markup does; the start screen must be up
  for (const id of ["board-screen", "win-overlay", "game-over-overlay", "pause-menu", "ai-telemetry", "ai-hint-arrow"]) {
    doc.getElementById(id).classList.add("hidden");
  }
  const ctx = vm.createContext({ document: doc, window: win });
  vm.runInContext(m[1], ctx, { filename: "2048.html" });
  assert(!doc.getElementById("start-screen").classList.contains("hidden"), "start screen must be visible after boot");
  assert(doc.getElementById("board-screen").classList.contains("hidden"), "board screen must stay hidden before Start");
  assert(doc.getElementById("ai-hint-arrow").classList.contains("hidden"), "no hint highlight may render before Start");
});

await check("Hint shows the recommended direction and clears after the next move", () => {
  const world = makeWorld();
  startGame(world);
  const board = gridOf(world);
  const expected = ai.chooseMove(board, ai.DEPTHS.balanced).move;
  assert(expected, "a fresh seeded board must have a legal AI move");
  world.el("ai-hint-btn").fire("click");
  const arrow = world.el("ai-hint-arrow");
  assert(!arrow.classList.contains("hidden"), "the hint arrow must be visible after the Hint press");
  assert(
    arrow.textContent.includes(expected),
    `the hint must name the solver's recommended direction (${expected}) — got "${arrow.textContent}"`,
  );
  // the hint press is not auto-play: telemetry stays hidden
  assert(world.el("ai-telemetry").classList.contains("hidden"), "telemetry must stay hidden when AI is off");
  // a manual move lands — the highlight clears
  world.win.fire("keydown", key(DIR_CODE[expected]));
  assert(arrow.classList.contains("hidden"), "the hint arrow must clear after the move lands");
});

await check("the hint clears after an AI-driven move lands", () => {
  const world = makeWorld();
  startGame(world);
  const board = gridOf(world);
  const expected = ai.chooseMove(board, ai.DEPTHS.balanced).move;
  assert(expected, "a fresh seeded board must have a legal AI move");
  world.el("ai-hint-btn").fire("click");
  const arrow = world.el("ai-hint-arrow");
  assert(!arrow.classList.contains("hidden"), "the hint arrow must be visible before the AI move");
  assert(arrow.textContent.includes(expected), `the hint must name the solver's recommended direction — got "${arrow.textContent}"`);
  world.win.fire("keydown", key("Space")); // the AI takes over — it steps the same board
  world.fakeClock.advance(250);
  assert(JSON.stringify(gridOf(world)) !== JSON.stringify(board), "the AI-driven move must have applied");
  assert(arrow.classList.contains("hidden"), "the hint arrow must clear once the AI-driven move lands");
});

await check("Auto-Play toggles on with Space and steps the board on the fake clock", () => {
  const world = makeWorld();
  startGame(world);
  const board = gridOf(world);
  const expected = ai.chooseMove(board, ai.DEPTHS.balanced).move;
  // reset the default 250 ms speed (the fake clock starts at 0)
  world.win.fire("keydown", key("Space"));
  assert(!world.el("ai-telemetry").classList.contains("hidden"), "telemetry must show once AI is on");
  assert(world.el("ai-depth").textContent === String(ai.DEPTHS.balanced), "telemetry must show the current search depth");
  const nodes = Number(world.el("ai-nodes").textContent);
  const score = Number(world.el("ai-score").textContent);
  assert(Number.isFinite(nodes) && nodes > 0, `telemetry nodes must be finite and positive, got "${world.el("ai-nodes").textContent}"`);
  assert(Number.isFinite(score) && score > 0, `telemetry board score must be finite and positive, got "${world.el("ai-score").textContent}"`);
  const before = JSON.stringify(gridOf(world));
  world.fakeClock.advance(250);
  assert(JSON.stringify(gridOf(world)) !== before, "auto-play must step the board on the fake clock");
  // the telemetry must be refreshed from the step's own computation
  assert(Number(world.el("ai-nodes").textContent) > 0, "telemetry nodes refreshed after the step");
});

await check("the telemetry board score renders as a whole number", () => {
  // this live board's heuristic is fractional (30.676…) — it must not render with decimals
  const board = [[8, 16, 2, 128], [32, 2, 64, 8], [4, 128, 32, 16], [16, 0, 8, 4]];
  const world = makeWorld({ storageInit: storageInit(board), seed: 42 });
  startGame(world);
  world.win.fire("keydown", key("Space")); // arm — the telemetry shows the fractional heuristic
  assert(!world.el("ai-telemetry").classList.contains("hidden"), "telemetry must show once AI is on");
  assert(/^\d+$/.test(world.el("ai-score").textContent), `the board score must render as a whole number of points, got "${world.el("ai-score").textContent}"`);
});

await check("Auto-Play stops on manual input — telemetry hides and the board does not move", () => {
  const world = makeWorld();
  startGame(world);
  world.win.fire("keydown", key("Space"));
  assert(world.fakeClock.pendingCount() === 1, "auto-play must arm exactly one timer");
  const before = JSON.stringify(gridOf(world));
  world.win.fire("keydown", key("ArrowLeft")); // manual input pauses auto-play
  assert(world.el("ai-telemetry").classList.contains("hidden"), "telemetry must hide when auto-play pauses on manual input");
  assert(world.fakeClock.pendingCount() === 0, "auto-play timer must be cancelled on manual input");
  world.fakeClock.advance(1000);
  assert(JSON.stringify(gridOf(world)) !== before, "the manual move must have applied");
  assert(!world.shell.game.won, "sanity: no overlay appeared");
});

await check("Auto-Play opens the end overlay from a step — win and game-over", () => {
  // One shared path (auto-play arms → steps → the run ends → the overlay takes
  // over), exercised in both end-state variants: a win (the AI merges into the
  // 2048) and a game-over (the AI step leaves the board full and dead). The
  // win fixture: a full board with a single mergeable pair of 1024s; the game-
  // over fixture: one empty cell and no orthogonal merges, so the AI's left
  // step fills it and leaves the board dead.
  const variants = [
    {
      label: "win",
      board: [[1024, 1024, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]],
      overlay: "win-overlay",
      score: { score: 0, best: 0 },
      expectedScore: 2048,
      inEndState: (world) => world.shell.game.won,
    },
    {
      label: "game-over",
      board: [[8, 16, 2, 128], [32, 2, 64, 8], [4, 128, 32, 16], [16, 0, 8, 4]],
      overlay: "game-over-overlay",
      score: { score: 100, best: 150 },
      expectedScore: 100,
      inEndState: (world) => world.shell.game.over,
    },
  ];
  for (const v of variants) {
    const world = makeWorld({ storageInit: storageInit(v.board, v.score), seed: 42 });
    startGame(world);
    assert(!world.shell.game.won && !world.shell.game.over, `${v.label}: the fixture board must be alive at arm time`);
    assert(!visible(world, "win-overlay") && !visible(world, "game-over-overlay"), `${v.label}: no overlay may open before the step`);
    world.win.fire("keydown", key("Space"));
    assert(!world.el("ai-telemetry").classList.contains("hidden"), `${v.label}: telemetry must show once AI is on`);
    world.fakeClock.advance(250);
    assert(visible(world, v.overlay), `${v.label}: the ${v.overlay} must open when the AI step ends the run`);
    const other = v.overlay === "win-overlay" ? "game-over-overlay" : "win-overlay";
    assert(!visible(world, other), `${v.label}: the other overlay must stay hidden`);
    assert(world.shell.game.score === v.expectedScore, `${v.label}: score should be ${v.expectedScore}, got ${world.shell.game.score}`);
    assert(v.inEndState(world), `${v.label}: the engine must be in the end state after the step`);
    assert(world.el("ai-telemetry").classList.contains("hidden"), `${v.label}: telemetry must hide once auto-play stops`);
    assert(world.fakeClock.pendingCount() === 0, `${v.label}: the timer must be cancelled on the end state`);
    assert(world.el("ai-toggle-btn").getAttribute("aria-pressed") === "false", `${v.label}: the toggle button must show the off state`);
  }
});

await check("Auto-Play never arms on a dead board — the overlay takes over", () => {
  const board = [[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]];
  const world = makeWorld({ storageInit: storageInit(board, { score: 100, best: 150 }), seed: 42 });
  startGame(world);
  assert(visible(world, "game-over-overlay"), "the dead board must open the game-over overlay");
  world.win.fire("keydown", key("Space"));
  assert(world.fakeClock.pendingCount() === 0, "auto-play must not arm on a dead board");
  assert(world.el("ai-telemetry").classList.contains("hidden"), "telemetry must stay hidden");
  // the manual-input pause path must also be safe here
  world.win.fire("keydown", key("ArrowUp"));
  assert(world.fakeClock.pendingCount() === 0, "still no timer after a key press");
});

await check("the speed control adjusts the step interval", () => {
  const world = makeWorld();
  startGame(world);
  world.win.fire("keydown", key("Space")); // arm at 250 ms
  const before = JSON.stringify(gridOf(world));
  world.el("ai-speed").value = "400";
  world.el("ai-speed").fire("input");
  assert(world.el("ai-speed-value").textContent.includes("400"), "the speed readout must show the new interval");
  world.fakeClock.advance(250); // < 400 ms — the board must not move yet
  assert(JSON.stringify(gridOf(world)) === before, "a shorter interval change must not step the board yet");
  world.fakeClock.advance(150); // 400 ms total — one step lands
  assert(JSON.stringify(gridOf(world)) !== before, "the board must step after the new interval elapses");
});

await check("Resume after the pause menu does not restart auto-play — the user re-toggles", () => {
  const world = makeWorld();
  startGame(world);
  world.win.fire("keydown", key("Space"));
  assert(world.fakeClock.pendingCount() === 1, "auto-play must be armed");
  world.win.fire("keydown", key("Escape")); // pause menu — also stops the auto-play
  assert(visible(world, "pause-menu"), "the pause menu must open on Esc");
  assert(world.el("ai-telemetry").classList.contains("hidden"), "telemetry must hide when auto-play stops on the pause menu");
  assert(world.fakeClock.pendingCount() === 0, "the timer must be cancelled when the pause menu opens");
  world.el("resume-btn").fire("click"); // Resume — must not restart auto-play
  assert(!visible(world, "pause-menu"), "Resume must close the menu");
  assert(world.el("ai-telemetry").classList.contains("hidden"), "Resume must not restart auto-play");
  assert(world.fakeClock.pendingCount() === 0, "no timer may be armed on Resume");
  const before = JSON.stringify(gridOf(world));
  world.fakeClock.advance(1000);
  assert(JSON.stringify(gridOf(world)) === before, "the board must not move after Resume");
  // the user re-toggles by hand — auto-play arms again
  world.win.fire("keydown", key("Space"));
  assert(!world.el("ai-telemetry").classList.contains("hidden"), "Space must re-arm auto-play");
  assert(world.fakeClock.pendingCount() === 1, "the timer must be armed again");
});

await check("hint on a terminal board shows no arrow and no telemetry", () => {
  const board = [[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]];
  const world = makeWorld({ storageInit: storageInit(board, { score: 100, best: 150 }), seed: 42 });
  startGame(world);
  world.el("ai-hint-btn").fire("click");
  assert(world.el("ai-hint-arrow").classList.contains("hidden"), "no highlight may render on a terminal board");
  assert(world.el("ai-telemetry").classList.contains("hidden"), "telemetry must stay hidden");
});

process.exit(failures === 0 ? 0 : 1);
