#!/usr/bin/env node
// tests/2048-help-settings-sound.test.mjs — Help, settings and sound — every
// §4.1 finish, persisted (issue #224).
//
// Behavioural checks, from the user's side, of src/settings.ts, src/ui/sound.ts
// and src/ui/shell.ts driven through a fake DOM + fake window + in-memory
// storage (no network, no real timers, no real AudioContext). The shipped
// 2048.html is booted in a node:vm context (vm-boot, zero console errors).
//
// Covers the ticket's acceptance criteria:
//   - settings: the store round-trips and falls back to documented defaults on
//     corrupt/missing/unreadable storage (per-field), the four values persist
//     and survive a simulated reload, and a grid-size change starts a fresh
//     game (documented behaviour) without touching the other grid sizes' records
//   - sound: procedural blips fire on merge/spawn/undo/win/game-over through the
//     shell's sound handle; the real module is lazy (the context is only created
//     on the first play) and swallows every failure (a throwing factory or a
//     broken context) — no exception ever reaches the game loop
//   - help: reachable from the start screen and the pause menu, keyboard
//     navigable (Tab-trapped, visible focus), Esc/Close returns focus to the
//     opener, reachable without the game running
//   - settings: reachable the same way; every control works with the keyboard
//     alone; values persist across a simulated reload
//   - shell: start screen and pause menu carry Help and Settings plus the exit
//     link; the shipped page boots and runs with zero console errors

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const here = path.dirname(fileURLToPath(import.meta.url));
const sandbox = path.resolve(here, "..");
const { startShell } = await import(pathToFileURL(path.join(sandbox, "src", "ui", "shell.ts")).href);
const settingsModule = await import(pathToFileURL(path.join(sandbox, "src", "settings.ts")).href);
const soundModule = await import(pathToFileURL(path.join(sandbox, "src", "ui", "sound.ts")).href);
const engine = await import(pathToFileURL(path.join(sandbox, "src", "engine", "index.ts")).href);
const { mulberry32 } = engine;
const {
  SETTINGS_KEY,
  defaultSettings,
  loadSettings,
  saveSettings,
  sanitizeGridSize,
  sanitizeAnimationSpeed,
  sanitizeAutoPlaySpeed,
  sanitizeVolume,
} = settingsModule;
const { createSound } = soundModule;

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

// ---- fake DOM / window / storage -------------------------------------------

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
  focus() {
    this.doc.activeElement = this;
    this.focusCount += 1;
  }
  blur() {
    if (this.doc.activeElement === this) this.doc.activeElement = null;
  }
}

// Which tag each id renders as — the real markup carries the tag, the fake
// document mirrors it (buttons, selects, inputs and links are the focusable
// controls; everything else is a plain container).
const TAGS = {
  "start-btn": "button",
  "start-help-btn": "button",
  "start-settings-btn": "button",
  "resume-btn": "button",
  "pause-restart-btn": "button",
  "pause-help-btn": "button",
  "pause-settings-btn": "button",
  "keep-going-btn": "button",
  "win-new-game-btn": "button",
  "go-new-game-btn": "button",
  "ai-hint-btn": "button",
  "ai-toggle-btn": "button",
  "help-close": "button",
  "settings-close": "button",
  "settings-sound": "button",
  "settings-grid": "select",
  "settings-anim": "input",
  "settings-speed": "input",
  "settings-volume": "input",
  "ai-speed": "input",
  "pause-exit-link": "a",
  "start-exit-link": "a",
};

class FakeDocument {
  constructor(ids) {
    this.elements = {};
    this.activeElement = null;
    this.listeners = {};
    this.fullscreenElement = null;
    this.documentElement = new FakeEl("html", this, "html");
    for (const id of ids) this.elements[id] = new FakeEl(TAGS[id] ?? "div", this, id);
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

// ---- helpers ----------------------------------------------------------------

const ALL_IDS = [
  "start-screen", "start-btn", "start-help-btn", "start-settings-btn", "start-exit-link",
  "board-screen", "board", "cells", "tiles",
  "score-value", "best-value",
  "win-overlay", "keep-going-btn", "win-new-game-btn",
  "game-over-overlay", "go-score", "go-best", "go-new-game-btn",
  "pause-menu", "resume-btn", "pause-restart-btn", "pause-help-btn", "pause-settings-btn", "pause-exit-link",
  "ai-bar", "ai-hint-btn", "ai-toggle-btn", "ai-speed", "ai-speed-value",
  "ai-telemetry", "ai-depth", "ai-nodes", "ai-score", "ai-hint-arrow",
  "help-dialog", "help-close",
  "settings-dialog", "settings-grid", "settings-sound", "settings-anim", "settings-anim-value",
  "settings-speed", "settings-speed-value", "settings-close",
  "settings-volume", "settings-volume-value",
];

const HIDDEN_IDS = [
  "board-screen", "win-overlay", "game-over-overlay", "pause-menu",
  "ai-telemetry", "ai-hint-arrow", "help-dialog", "settings-dialog",
];

function fakeSound() {
  const events = [];
  let enabled = true;
  let volume = 1;
  return {
    play(event) { events.push(event); },
    setEnabled(on) { enabled = Boolean(on); },
    isEnabled() { return enabled; },
    setVolume(v) { volume = Number(v); },
    getVolume() { return volume; },
    get log() { return events; },
    get enabled() { return enabled; },
    get volume() { return volume; },
  };
}

function makeWorld({ seed = 42, storageInit = null, sound = null, docIds = ALL_IDS } = {}) {
  const doc = new FakeDocument(docIds);
  const els = {};
  for (const id of docIds) els[id] = doc.getElementById(id);
  const win = new FakeWindow(doc);
  for (const id of HIDDEN_IDS.filter((id) => docIds.includes(id))) {
    els[id].classList.add("hidden");
  }
  els["resume-btn"].className = "menu-btn";
  els["pause-restart-btn"].className = "menu-btn";
  els["pause-help-btn"].className = "menu-btn";
  els["pause-settings-btn"].className = "menu-btn";
  els["pause-exit-link"].className = "menu-btn exit-link";
  els["pause-menu"].appendChild(els["resume-btn"]);
  els["pause-menu"].appendChild(els["pause-restart-btn"]);
  els["pause-menu"].appendChild(els["pause-help-btn"]);
  els["pause-menu"].appendChild(els["pause-settings-btn"]);
  els["pause-menu"].appendChild(els["pause-exit-link"]);
  els["help-close"].className = "menu-btn";
  els["help-dialog"].appendChild(els["help-close"]);
  els["settings-dialog"].appendChild(els["settings-grid"]);
  els["settings-dialog"].appendChild(els["settings-sound"]);
  els["settings-dialog"].appendChild(els["settings-volume"]);
  els["settings-dialog"].appendChild(els["settings-anim"]);
  els["settings-dialog"].appendChild(els["settings-speed"]);
  els["settings-dialog"].appendChild(els["settings-close"]);
  els["settings-close"].className = "menu-btn";
  els["settings-sound"].className = "menu-btn";
  for (const id of ["start-help-btn", "start-settings-btn"]) {
    els[id].className = "link-btn";
  }
  els["ai-speed"].value = "250";
  const storage = new FakeStorage(storageInit);
  const soundHandle = sound === null ? fakeSound() : sound;
  const handle = startShell({
    document: doc,
    window: win,
    storage,
    prng: mulberry32(seed),
    sound: soundHandle,
  });
  const el = (id) => els[id];
  return { doc, win, storage, shell: handle, el, els, sound: soundHandle, committed: els };
}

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
function startGame(world) {
  world.win.fire("keydown", key("Enter"));
}
function readRecord(world, gridSize = 4) {
  const raw = world.storage.getItem(`2048.state.${gridSize}`);
  return raw === null ? null : JSON.parse(raw);
}
function readSettings(world) {
  const raw = world.storage.getItem(SETTINGS_KEY);
  return raw === null ? null : JSON.parse(raw);
}
function gridOf(world) {
  return world.shell.game.grid;
}
function tileCount(world) {
  return world.el("tiles").children.length;
}
function settingsValue(world, id) {
  return world.el(id).value;
}

// ---- settings store (unit) ---------------------------------------------------

await check("settings store: defaults cover every field with no storage", () => {
  const s = loadSettings(null);
  assert(s.gridSize === 4, `grid size should default to 4, got ${s.gridSize}`);
  assert(s.sound === true, `sound should default to on, got ${s.sound}`);
  assert(s.animationSpeed === 1, `animation speed should default to 1, got ${s.animationSpeed}`);
  assert(s.autoPlaySpeed === 250, `auto-play speed should default to 250, got ${s.autoPlaySpeed}`);
});

await check("settings store: a save → load round trip restores every value", () => {
  const storage = new FakeStorage();
  saveSettings(storage, { gridSize: 5, sound: false, animationSpeed: 1.75, autoPlaySpeed: 400, volume: 0.5 });
  const loaded = loadSettings(storage);
  eq(loaded, { gridSize: 5, sound: false, animationSpeed: 1.75, autoPlaySpeed: 400, volume: 0.5 }, "round trip");
});

await check("settings store: a corrupt record loads to the documented defaults", () => {
  const storage = new FakeStorage({ [SETTINGS_KEY]: "not json {{{" });
  const loaded = loadSettings(storage);
  eq(loaded, defaultSettings(), "corrupt record");
});

await check("settings store: per-field fallback — a garbage field falls back, a good field survives", () => {
  const storage = new FakeStorage({
    [SETTINGS_KEY]: JSON.stringify({ gridSize: 2, sound: "yes", animationSpeed: 99, autoPlaySpeed: 400, volume: "loud" }),
  });
  const loaded = loadSettings(storage);
  assert(loaded.gridSize === 4, `garbage grid size should fall back to 4, got ${loaded.gridSize}`);
  assert(loaded.sound === true, `garbage sound flag should fall back to true, got ${loaded.sound}`);
  assert(loaded.animationSpeed === 1, `out-of-range animation speed should fall back to 1, got ${loaded.animationSpeed}`);
  assert(loaded.autoPlaySpeed === 400, `a valid auto-play speed should survive, got ${loaded.autoPlaySpeed}`);
  assert(loaded.volume === 1, `a garbage volume should fall back to the default, got ${loaded.volume}`);
});

await check("settings store: throwing storage falls back to defaults and never throws", () => {
  const throwing = {
    getItem() { throw new Error("SecurityError: blocked"); },
    setItem() { throw new Error("SecurityError: blocked"); },
  };
  const loaded = loadSettings(throwing);
  eq(loaded, defaultSettings(), "unreadable storage");
  const saved = saveSettings(throwing, { gridSize: 3, sound: false, animationSpeed: 2, autoPlaySpeed: 100, volume: 0.5 });
  eq(saved, { gridSize: 3, sound: false, animationSpeed: 2, autoPlaySpeed: 100, volume: 0.5 }, "an unwritable save returns the intended record");
});

await check("settings sanitize: out-of-range or non-numeric values fall back to defaults; valid values pass through", () => {
  assert(sanitizeAnimationSpeed(99) === 1, `an out-of-range animation speed should fall back to 1, got ${sanitizeAnimationSpeed(99)}`);
  assert(sanitizeAnimationSpeed(0.1) === 1, `an out-of-range animation speed should fall back to 1, got ${sanitizeAnimationSpeed(0.1)}`);
  assert(sanitizeAnimationSpeed(1.2) === 1.25, `a valid animation speed should snap to the 0.25 grid, got ${sanitizeAnimationSpeed(1.2)}`);
  assert(sanitizeAutoPlaySpeed(1) === 250, `an out-of-range auto-play speed should fall back to 250, got ${sanitizeAutoPlaySpeed(1)}`);
  assert(sanitizeAutoPlaySpeed(10_000) === 250, `an out-of-range auto-play speed should fall back to 250, got ${sanitizeAutoPlaySpeed(10_000)}`);
  assert(sanitizeAutoPlaySpeed(400) === 400, "a valid auto-play speed survives");
  assert(sanitizeAutoPlaySpeed(333) === 350, `a stale auto-play speed should snap to the 50 ms grid, got ${sanitizeAutoPlaySpeed(333)}`);
  assert(sanitizeAutoPlaySpeed(77) === 100, `a sub-grid auto-play speed should snap to the nearest 50 ms, got ${sanitizeAutoPlaySpeed(77)}`);
  assert(sanitizeVolume(0.5) === 0.5, "a valid volume survives");
  assert(sanitizeVolume(99) === 1, `an out-of-range volume should clamp to 1, got ${sanitizeVolume(99)}`);
  assert(sanitizeVolume(-1) === 0, `a negative volume should clamp to 0, got ${sanitizeVolume(-1)}`);
  assert(sanitizeVolume("loud") === 1, `a garbage volume should fall back to the default, got ${sanitizeVolume("loud")}`);
  assert(sanitizeVolume(0.03) === 0.05, `a volume should snap to the 0.05 grid, got ${sanitizeVolume(0.03)}`);
  assert(sanitizeGridSize(4) === 4, "a valid grid size survives");
  assert(sanitizeGridSize(7) === 4, `an out-of-range grid size should fall back to 4, got ${sanitizeGridSize(7)}`);
  assert(sanitizeGridSize(3.5) === 4, `a non-integer grid size should fall back to 4, got ${sanitizeGridSize(3.5)}`);
});

await check("settings store: a stale auto-play speed snaps to the 50 ms grid — on load and on save", () => {
  const storage = new FakeStorage({
    [SETTINGS_KEY]: JSON.stringify({ gridSize: 4, sound: true, animationSpeed: 1, autoPlaySpeed: 333, volume: 1 }),
  });
  const loaded = loadSettings(storage);
  assert(loaded.autoPlaySpeed === 350, `a stale record should load as 350 ms, got ${loaded.autoPlaySpeed}`);
  const saved = saveSettings(storage, loaded);
  assert(saved.autoPlaySpeed === 350, `a stale save should persist as 350 ms, got ${saved.autoPlaySpeed}`);
  eq(JSON.parse(storage.getItem(SETTINGS_KEY)).autoPlaySpeed, 350, "the stored record should carry 350 ms");
});

await check("settings store: the default record carries the default volume", () => {
  const s = defaultSettings();
  assert(s.volume === 1, `the default volume should be 1 (full), got ${s.volume}`);
});

// ---- sound module (unit) ------------------------------------------------------

function makeFakeContext() {
  const log = [];
  const gains = [];
  const ctx = {
    currentTime: 0,
    destination: {},
    createOscillator() {
      const osc = {
        type: null,
        frequency: { value: 0 },
        connect() { log.push({ frequency: osc.frequency.value, type: osc.type }); },
        start() {},
        stop() {},
      };
      return osc;
    },
    createGain() {
      const gain = { gain: { value: 0 }, connect() {} };
      gains.push(gain);
      return gain;
    },
  };
  return { ctx, log, gains };
}

await check("sound: the context is created lazily — only on the first play", () => {
  let factoryCalls = 0;
  const { ctx, log } = makeFakeContext();
  const sound = createSound({ createContext: () => { factoryCalls += 1; return ctx; } });
  assert(factoryCalls === 0, "the context factory must not run before the first play");
  sound.play("merge");
  assert(factoryCalls === 1, `the factory must run on the first play, got ${factoryCalls} calls`);
  assert(log.length >= 1, "the play must schedule at least one tone");
  sound.play("spawn");
  assert(factoryCalls === 1, `the context must be reused, got ${factoryCalls} calls`);
});

await check("sound: the volume scales the peak of every blip", () => {
  const { ctx, gains } = makeFakeContext();
  const sound = createSound({ createContext: () => ctx });
  gains.length = 0;
  sound.play("merge"); // at the default (full) volume
  assert(gains.length === 2, `the merge should schedule two gains, got ${gains.length}`);
  for (const g of gains) assert(g.gain.value === 0.16, `an undivided full-volume blip should carry peak 0.16, got ${g.gain.value}`);
  gains.length = 0;
  sound.setVolume(0.5);
  sound.play("merge");
  for (const g of gains) assert(g.gain.value === 0.08, `half volume should halve the peak, got ${g.gain.value}`);
  gains.length = 0;
  sound.setVolume(0);
  sound.play("merge");
  for (const g of gains) assert(g.gain.value === 0, `zero volume should silence the peak, got ${g.gain.value}`);
});

await check("sound: setVolume clamps and never throws", () => {
  const { ctx, gains } = makeFakeContext();
  const sound = createSound({ createContext: () => ctx });
  gains.length = 0;
  sound.setVolume(99);
  sound.play("merge");
  assert(gains[0].gain.value === 0.16, `an over-range volume should clamp to full, got ${gains[0].gain.value}`);
  gains.length = 0;
  sound.setVolume(-1);
  sound.play("merge");
  assert(gains[0].gain.value === 0, `a negative volume should clamp to silence, got ${gains[0].gain.value}`);
  gains.length = 0;
  sound.setVolume(NaN); // garbage must not crash the game loop
  sound.play("merge");
  assert(gains[0].gain.value === 0.16, `a garbage volume should fall back to full, got ${gains[0].gain.value}`);
});

await check("sound: every event schedules a blip, the win schedules several", () => {
  const { ctx, log } = makeFakeContext();
  const sound = createSound({ createContext: () => ctx });
  for (const event of ["merge", "spawn", "undo", "win", "over"]) {
    log.length = 0;
    sound.play(event);
    assert(log.length >= 1, `the ${event} event must schedule at least one tone`);
  }
  log.length = 0;
  sound.play("win");
  assert(log.length >= 2, `the win must sound like an arpeggio (>= 2 tones), got ${log.length}`);
});

await check("sound: a disabled handle schedules nothing and never creates a context", () => {
  let factoryCalls = 0;
  const { ctx, log } = makeFakeContext();
  const sound = createSound({
    enabled: false,
    createContext: () => { factoryCalls += 1; return ctx; },
  });
  sound.play("merge");
  sound.play("win");
  assert(log.length === 0, "a disabled handle must schedule no tones");
  assert(factoryCalls === 0, "a disabled handle must never create the context");
  sound.setEnabled(true);
  sound.play("merge");
  assert(log.length >= 1, "a re-enabled handle must schedule tones");
});

await check("sound: a throwing factory is swallowed — the game loop sees no exception", () => {
  const sound = createSound({
    createContext: () => { throw new Error("AudioContext blocked"); },
  });
  sound.play("merge");
  sound.play("win");
  sound.setEnabled(false);
  sound.setEnabled(true);
});

await check("sound: a broken context (methods that throw or lie) is swallowed", () => {
  const sound = createSound({
    createContext: () => ({
      currentTime: 0,
      destination: {},
      createOscillator: () => { throw new Error("nope"); },
      createGain: () => ({ gain: {}, connect() {} }),
    }),
  });
  sound.play("merge");
  sound.play("over");
  const lying = createSound({
    createContext: () => ({
      currentTime: 0,
      destination: {},
      createOscillator: () => ({ type: "triangle", frequency: { value: 440 } }), // no connect/start/stop
      createGain: () => { throw new Error("no gain"); },
    }),
  });
  lying.play("merge");
  lying.play("win");
});

// ---- shell: start screen + help (reachable without the game running) ----------

await check("Help opens from the start screen and traps Tab; Esc returns focus to the opener; the game stays unstarted", () => {
  const world = makeWorld();
  world.el("start-help-btn").fire("click");
  assert(visible(world, "help-dialog"), "the help dialog should open from the start screen");
  assert(world.doc.activeElement === world.el("help-close"), "the close button should receive focus");
  assert(visible(world, "start-screen"), "the start screen should stay visible (inert) behind the dialog");
  assert(world.el("start-screen").inert === true, "the start screen should be inert behind the dialog");
  world.win.fire("keydown", key("Tab")); // wrap: only the close button is focusable
  assert(world.doc.activeElement === world.el("help-close"), "Tab must wrap inside the dialog");
  world.win.fire("keydown", key("Escape"));
  assert(!visible(world, "help-dialog"), "Esc should close the help dialog");
  assert(world.doc.activeElement === world.el("start-help-btn"), "focus should return to the start-screen Help button");
  assert(world.el("start-screen").inert === false, "the start screen should be un-inert on close");
  assert(world.el("board-screen").classList.contains("hidden"), "the board must stay hidden before Start");
  assert(world.el("tiles").children.length === 0, "no tiles may render before Start");
});

await check("Help opens from the pause menu; the pause menu stays open behind it; Esc hands focus back to the pause-menu Help button", () => {
  const world = makeWorld();
  startGame(world);
  world.win.fire("keydown", key("Escape")); // the pause menu opens
  assert(visible(world, "pause-menu"), "the pause menu should open");
  world.el("pause-help-btn").fire("click");
  assert(visible(world, "help-dialog"), "the help dialog should open from the pause menu");
  assert(visible(world, "pause-menu"), "the pause menu should stay open behind the help dialog");
  assert(world.doc.activeElement === world.el("help-close"), "focus should land inside the help dialog");
  world.win.fire("keydown", key("Escape"));
  assert(!visible(world, "help-dialog"), "Esc should close the help dialog");
  assert(visible(world, "pause-menu"), "the pause menu must stay open after Esc");
  assert(world.doc.activeElement === world.el("pause-help-btn"), "focus should return to the pause-menu Help button");
  world.win.fire("keydown", key("Escape"));
  assert(!visible(world, "pause-menu"), "the second Esc should close the pause menu");
  assert(world.doc.activeElement === world.el("board"), "focus should return to the board");
});

// ---- shell: settings dialog (reachable from start screen and pause menu) -------

await check("Settings opens from the start screen; the dialog traps Tab through its controls and Esc returns focus to the opener", () => {
  const world = makeWorld();
  world.el("start-settings-btn").fire("click");
  assert(visible(world, "settings-dialog"), "the settings dialog should open from the start screen");
  assert(world.el("start-screen").inert === true, "the start screen should be inert behind the dialog");
  assert(world.doc.activeElement === world.el("settings-grid"), "focus should land on the first control");
  const controls = ["settings-grid", "settings-sound", "settings-volume", "settings-anim", "settings-speed", "settings-close"];
  const seen = new Set();
  for (let i = 0; i < controls.length; i += 1) {
    world.win.fire("keydown", key("Tab"));
    seen.add(world.doc.activeElement?.id);
  }
  for (const id of controls) assert(seen.has(id), `Tab should cycle through ${id}`);
  // wrapped back to the first control
  assert(world.doc.activeElement === world.el("settings-grid"), "Tab should wrap back to the first control");
  world.win.fire("keydown", key("Escape"));
  assert(!visible(world, "settings-dialog"), "Esc should close the settings dialog");
  assert(world.doc.activeElement === world.el("start-settings-btn"), "focus should return to the start-screen Settings button");
});

await check("Settings opens from the pause menu; the pause menu stays open behind it; Esc returns focus to the opener", () => {
  const world = makeWorld();
  startGame(world);
  world.win.fire("keydown", key("Escape"));
  assert(visible(world, "pause-menu"), "the pause menu should open");
  world.el("pause-settings-btn").fire("click");
  assert(visible(world, "settings-dialog"), "the settings dialog should open from the pause menu");
  assert(world.el("pause-menu").inert === true, "the pause menu should be inert behind the dialog");
  world.win.fire("keydown", key("Escape"));
  assert(!visible(world, "settings-dialog"), "Esc should close the settings dialog");
  assert(visible(world, "pause-menu"), "the pause menu should stay open");
  assert(world.doc.activeElement === world.el("pause-settings-btn"), "focus should return to the pause-menu Settings button");
});

// ---- shell: sound events --------------------------------------------------------

await check("a merge plays the merge blip through the sound handle", () => {
  const world = makeWorld({ seed: 42 });
  startGame(world);
  world.win.fire("keydown", key("ArrowUp")); // merges the two 2s into a 4
  eq(world.sound.log, ["merge"], "the merge event should fire exactly once");
});

await check("a pure slide (no merge) plays the spawn blip, and an undo plays the undo blip", () => {
  const world = makeWorld({ seed: 42 });
  startGame(world);
  world.win.fire("keydown", key("ArrowLeft")); // a slide with no merge
  eq(world.sound.log, ["spawn"], "a pure slide should play the spawn blip");
  world.win.fire("keydown", key("KeyZ"));
  eq(world.sound.log, ["spawn", "undo"], "a successful undo should play the undo blip");
  world.win.fire("keydown", key("KeyZ"));
  assert(world.sound.log[world.sound.log.length - 1] === "undo", "the second undo should also play the undo blip");
});

await check("an undo on an empty stack plays nothing", () => {
  const world = makeWorld({ seed: 42 });
  startGame(world);
  world.win.fire("keydown", key("KeyZ"));
  assert(world.sound.log.length === 0, `no undo blip may fire on an empty stack, got [${world.sound.log.join(", ")}]`);
});

await check("the win overlay plays the win blip (not the merge blip)", () => {
  const storageInit = {
    "2048.state.4": JSON.stringify({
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
  assert(visible(world, "win-overlay"), "the win overlay should open");
  eq(world.sound.log, ["win"], "the win blip should replace the merge blip");
});

await check("a dead board plays the game-over blip", () => {
  const storageInit = {
    "2048.state.4": JSON.stringify({
      gridSize: 4,
      board: [[8, 16, 2, 128], [32, 2, 64, 8], [4, 128, 32, 16], [16, 0, 8, 4]],
      score: 100,
      undoStack: [],
      best: 150,
    }),
  };
  const world = makeWorld({ storageInit });
  startGame(world);
  world.win.fire("keydown", key("ArrowLeft"));
  assert(visible(world, "game-over-overlay"), "the game-over overlay should open");
  eq(world.sound.log, ["over"], "the game-over blip should fire once");
});

await check("sound off persists and disables the master handle; the confirmation blip plays only when sound turns on", () => {
  const world = makeWorld();
  assert(world.sound.isEnabled() === true, "the handle should start enabled");
  world.el("start-settings-btn").fire("click");
  world.el("settings-sound").fire("click"); // toggle off
  assert(world.sound.isEnabled() === false, "toggling sound off should disable the handle");
  assert(world.sound.log.length === 0, "no confirmation blip should play when sound turns off");
  eq(readSettings(world), { gridSize: 4, sound: false, animationSpeed: 1, autoPlaySpeed: 250, volume: 1 }, "the sound flag must persist");
  world.el("settings-sound").fire("click"); // toggle on — confirm with a blip
  assert(world.sound.isEnabled() === true, "toggling sound on should re-enable the handle");
  eq(world.sound.log, ["spawn"], "turning sound on should confirm with a blip");
});

// ---- shell: settings — grid size ----------------------------------------------

await check("changing the grid size persists the setting, starts a fresh 3x3 game and leaves the other sizes' records untouched", () => {
  const world = makeWorld({ seed: 42 });
  startGame(world);
  world.win.fire("keydown", key("ArrowUp")); // score 4, best 4 in the 4x4 record
  const before = readRecord(world, 4);
  world.el("start-settings-btn").fire("click");
  world.el("settings-grid").value = "3";
  world.el("settings-grid").fire("change");
  assert(world.shell.game.size === 3, `the game should be 3x3, got ${world.shell.game.size}`);
  assert(world.shell.game.score === 0, "a grid change must start a fresh game");
  assert(tileCount(world) === 2, `a fresh game must render 2 tiles, got ${tileCount(world)}`);
  assert(world.el("cells").children.length === 9, `cells should re-render as 9, got ${world.el("cells").children.length}`);
  assert(world.el("board").style.getPropertyValue("--size") === "3", "the board must carry --size 3");
  assert(readSettings(world).gridSize === 3, "the grid-size setting must persist");
  assert(readRecord(world, 4)?.best === before.best, "the untouched 4x4 record must keep its best");
  assert(readRecord(world, 3) !== null, "a fresh 3x3 record must be written");
  assert(readRecord(world, 3).best === 0, "a fresh game starts with a fresh best");
});

await check("a grid change before Start re-creates the game behind the start screen (the fresh game shows at Start)", () => {
  const world = makeWorld();
  world.el("start-settings-btn").fire("click");
  world.el("settings-grid").value = "5";
  world.el("settings-grid").fire("change");
  assert(world.shell.game.size === 5, `the game should be 5x5, got ${world.shell.game.size}`);
  assert(!visible(world, "board-screen"), "the board must stay hidden until Start");
  world.win.fire("keydown", key("Escape")); // close the settings dialog
  startGame(world);
  assert(world.shell.game.size === 5, "the fresh 5x5 game shows at Start");
  assert(world.el("cells").children.length === 25, `cells should render as 25, got ${world.el("cells").children.length}`);
  assert(tileCount(world) === 2, `a fresh 5x5 game renders 2 tiles, got ${tileCount(world)}`);
});

// ---- shell: settings — animation speed and default Auto-Play speed --------------

await check("the animation speed slider updates the board, the readout and the persisted settings", () => {
  const world = makeWorld();
  startGame(world);
  world.el("start-settings-btn").fire("click");
  world.el("settings-anim").value = "2";
  world.el("settings-anim").fire("input");
  assert(world.el("board").style.getPropertyValue("--anim-speed") === "2", `the board should carry --anim-speed 2, got ${world.el("board").style.getPropertyValue("--anim-speed")}`);
  assert(readSettings(world).animationSpeed === 2, `the animation speed must persist, got ${readSettings(world).animationSpeed}`);
  assert(/2/.test(world.el("settings-anim-value").textContent), "the readout should show the new speed");
});

await check("the Auto-Play speed slider persists as the default and re-arms the HUD readout", () => {
  const world = makeWorld();
  startGame(world);
  world.el("start-settings-btn").fire("click");
  world.el("settings-speed").value = "400";
  world.el("settings-speed").fire("input");
  assert(world.el("ai-speed").value === "400", "the HUD slider should reflect the new default");
  assert(world.el("ai-speed-value").textContent === "400 ms", "the HUD readout should show the new default");
  assert(readSettings(world).autoPlaySpeed === 400, `the default auto-play speed must persist, got ${readSettings(world).autoPlaySpeed}`);
});

await check("the volume slider updates the handle, the readout and the persisted settings", () => {
  const world = makeWorld();
  startGame(world);
  world.el("start-settings-btn").fire("click");
  world.el("settings-volume").value = "0.5";
  world.el("settings-volume").fire("input");
  assert(world.sound.volume === 0.5, `the handle should carry the new volume, got ${world.sound.volume}`);
  assert(readSettings(world).volume === 0.5, `the volume must persist, got ${readSettings(world).volume}`);
  assert(world.el("settings-volume-value").textContent === "50%", "the readout should show the new volume");
});

await check("every setting survives a simulated reload and re-applies at boot", () => {
  const world = makeWorld({ seed: 42 });
  startGame(world);
  world.win.fire("keydown", key("ArrowUp")); // score 4
  world.el("start-settings-btn").fire("click");
  world.el("settings-grid").value = "5";
  world.el("settings-grid").fire("change"); // fresh 5x5 game
  world.el("settings-anim").value = "1.5";
  world.el("settings-anim").fire("input");
  world.el("settings-speed").value = "400";
  world.el("settings-speed").fire("input");
  world.el("settings-volume").value = "0.5";
  world.el("settings-volume").fire("input");
  world.el("settings-sound").fire("click"); // off
  const saved = readSettings(world);
  eq(saved, { gridSize: 5, sound: false, animationSpeed: 1.5, autoPlaySpeed: 400, volume: 0.5 }, "the saved settings record");

  // simulated reload — a fresh shell over the same storage
  const doc2 = new FakeDocument(ALL_IDS);
  const win2 = new FakeWindow(doc2);
  const sound2 = fakeSound();
  const els2 = {};
  for (const id of ALL_IDS) els2[id] = doc2.getElementById(id);
  for (const id of HIDDEN_IDS) els2[id].classList.add("hidden");
  const shell2 = startShell({
    document: doc2,
    window: win2,
    storage: world.storage,
    prng: mulberry32(9),
    sound: sound2,
  });
  assert(shell2.game.size === 5, `the resumed game should be 5x5, got ${shell2.game.size}`);
  assert(doc2.getElementById("board").style.getPropertyValue("--anim-speed") === "1.5", "the board should carry the saved animation speed");
  assert(doc2.getElementById("board").style.getPropertyValue("--size") === "5", "the board should carry the saved grid size");
  assert(doc2.getElementById("ai-speed").value === "400", "the HUD slider should carry the saved default");
  assert(doc2.getElementById("ai-speed-value").textContent === "400 ms", "the HUD readout should carry the saved default");
  assert(sound2.isEnabled() === false, "the sound handle should be disabled from the saved flag");
  assert(sound2.volume === 0.5, `the sound handle should carry the saved volume, got ${sound2.volume}`);
  doc2.getElementById("start-settings-btn").fire("click");
  assert(doc2.getElementById("settings-grid").value === "5", "the settings dialog should show the saved grid size");
  assert(doc2.getElementById("settings-anim").value === "1.5", "the settings dialog should show the saved animation speed");
  assert(doc2.getElementById("settings-speed").value === "400", "the settings dialog should show the saved default");
  assert(doc2.getElementById("settings-sound").getAttribute("aria-pressed") === "false", "the settings dialog should show the saved sound state");
  assert(doc2.getElementById("settings-volume").value === "0.5", "the settings dialog should show the saved volume");
  assert(doc2.getElementById("settings-volume-value").textContent === "50%", "the volume readout should show the saved volume");
});

// ---- vm-boot: the shipped page boots and runs with zero console errors ---------

await check("the shipped 2048.html boots and runs with zero console errors (start screen, help, settings, play)", () => {
  const html = readFileSync(path.join(sandbox, "2048.html"), "utf8");
  const m = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert(m, "2048.html must contain an inline script");
  const consoleCalls = { error: [], warn: [], log: [], info: [], debug: [] };
  const consoleFake = {
    error: (...a) => consoleCalls.error.push(a),
    warn: (...a) => consoleCalls.warn.push(a),
    log: (...a) => consoleCalls.log.push(a),
    info: (...a) => consoleCalls.info.push(a),
    debug: (...a) => consoleCalls.debug.push(a),
  };
  const doc = new FakeDocument(ALL_IDS);
  const win = new FakeWindow(doc);
  const els = {};
  for (const id of ALL_IDS) {
    els[id] = doc.getElementById(id);
    if (HIDDEN_IDS.includes(id)) els[id].classList.add("hidden");
  }
  els["pause-menu"].appendChild(els["resume-btn"]);
  els["pause-menu"].appendChild(els["pause-restart-btn"]);
  els["pause-menu"].appendChild(els["pause-help-btn"]);
  els["pause-menu"].appendChild(els["pause-settings-btn"]);
  els["pause-menu"].appendChild(els["pause-exit-link"]);
  els["help-dialog"].appendChild(els["help-close"]);
  els["settings-dialog"].appendChild(els["settings-grid"]);
  els["settings-dialog"].appendChild(els["settings-sound"]);
  els["settings-dialog"].appendChild(els["settings-volume"]);
  els["settings-dialog"].appendChild(els["settings-anim"]);
  els["settings-dialog"].appendChild(els["settings-speed"]);
  els["settings-dialog"].appendChild(els["settings-close"]);
  els["ai-speed"].value = "250";
  const storage = new FakeStorage();
  const ctx = vm.createContext({ document: doc, window: win, console: consoleFake, localStorage: storage });
  vm.runInContext(m[1], ctx, { filename: "2048.html" });
  assert(!els["start-screen"].classList.contains("hidden"), "the start screen must be visible after boot");
  assert(els["board-screen"].classList.contains("hidden"), "the board must stay hidden before Start");
  // help from the start screen — before any game — the focus contract too
  els["start-help-btn"].fire("click");
  assert(!els["help-dialog"].classList.contains("hidden"), "Help should open from the start screen");
  win.fire("keydown", key("Escape"));
  assert(els["help-dialog"].classList.contains("hidden"), "Esc should close Help");
  // settings from the start screen — and a grid change, then back
  els["start-settings-btn"].fire("click");
  assert(!els["settings-dialog"].classList.contains("hidden"), "Settings should open from the start screen");
  els["settings-grid"].value = "5";
  els["settings-grid"].fire("change");
  assert(els["start-screen"].inert === true, "the start screen should stay inert behind the dialog");
  win.fire("keydown", key("Escape"));
  assert(els["settings-dialog"].classList.contains("hidden"), "Esc should close Settings");
  // play the game through the real product: start, then a move (merge + sound)
  els["start-btn"].fire("click");
  win.fire("keydown", key("ArrowUp"));
  assert(consoleCalls.error.length === 0, `console errors: ${JSON.stringify(consoleCalls.error)}`);
  assert(consoleCalls.warn.length === 0, `console warnings: ${JSON.stringify(consoleCalls.warn)}`);
});

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
