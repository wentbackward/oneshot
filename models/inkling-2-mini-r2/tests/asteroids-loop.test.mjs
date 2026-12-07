#!/usr/bin/env node
// tests/asteroids-loop.test.mjs — the game loop wired into the shell (issue #215).
// Hermetic: the loop driven by an injected clock/step (tick) and a fake shell —
// no network, no real browser, no unbounded timers.
//
// Part A (asteroids/loop.js) — the loop driven directly:
//   - reset() starts a fresh run: wave 1 spawned, the ship respawned at the spawn
//     point, clock/lasers/particles/launcher cleared;
//   - one tick advances the ship (thrust along the heading, toroid wrap);
//   - lasers fire along the heading, throttled by the cooldown, and play the sound;
//   - a laser hit destroys the hazard (split), spawns the burst, scores the points;
//   - waves spawn and complete: pause -> banner (the wave sound announces) -> next wave;
//   - drones chase the ship;
//   - the ship contacts a hazard: the hit costs 1 HP, the burst spawns, the run
//     ends at 0 hull and the game-over seam fires once;
//   - a full draw renders the scene from state.
//
// Part B (asteroids/main.js, fake DOM + fake canvas + captured rAF) — the shell wiring:
//   - Start (click or Enter) starts the loop: the world activates, one frame is
//     scheduled, the scene is painted, focus moves into the world;
//   - Start is idempotent: a second Start does not schedule another loop;
//   - a held key drives the loop (the ship thrusts and the frame repaints);
//   - pause freezes physics/draw while the scene stays visible;
//   - pause does not double-start, and resume restarts the loop;
//   - Esc/P/blur/visibility loss all pause the same way;
//   - a resize repaints the scene at the current size;
//   - Restart resets everything and the loop keeps running;
//   - game over shows the end state and Enter restarts cleanly.
//
// Run: node tests/asteroids-loop.test.mjs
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

// ---- helpers ────────────────────────────────────────────────────────────────
function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeStorage(seed = {}) {
  const store = new Map(Object.entries(seed));
  return {
    getItem(key) { return store.has(key) ? store.get(key) : null; },
    setItem(key, value) { store.set(key, String(value)); },
    removeItem(key) { store.delete(key); },
    _store: store,
  };
}

const BOUNDS = { w: 800, h: 600 };

// ---- Part A: the loop module ──────────────────────────────────────────────
import { wrapDelta } from "../asteroids/drones.js";
import { createLoop, SHIP_HIT_RADIUS } from "../asteroids/loop.js";
import { createRun } from "../asteroids/damage.js";
import { createShip, DEFAULT_HEADING } from "../asteroids/ship.js";
import { createRock } from "../asteroids/hazards.js";
import { createDrone } from "../asteroids/drones.js";

function freshLoop(seed = 1) {
  const rng = mulberry32(seed);
  const storage = makeStorage({});
  const ship = createShip({ x: 400, y: 300, heading: DEFAULT_HEADING });
  const run = createRun({ storage, ship });
  const played = [];
  const audio = { play: (event) => { played.push(event); return true; } };
  const gameOverCalls = [];
  const loop = createLoop({
    run,
    bounds: { w: BOUNDS.w, h: BOUNDS.h },
    rng,
    audio,
    onGameOver: () => gameOverCalls.push(true),
  });
  return { loop, run, played, gameOverCalls, rng };
}

function countEvent(played, event) {
  return played.filter((e) => e === event).length;
}

await check("reset() starts a fresh run — wave 1 spawned, the ship respawned at the spawn point, clock and entities cleared", () => {
  const { loop, run } = freshLoop();
  loop.reset();
  loop.tick(0.05, { thrust: true, fire: true });   // make things dirty: momentum + a live laser
  loop.tick(0.05, { fire: true });
  const dirtyLasers = loop.lasers.length;
  assert(dirtyLasers > 0, "the dirty run had lasers (so the reset is observable)");
  assert(loop.time > 0, "the clock advanced");
  assert(run.ship.y !== BOUNDS.h / 2, "the ship drifted off the centre (so the reset is observable)");

  loop.reset();
  assert(loop.active === true, "the loop is active after reset");
  assert(run.over === false, "the run is not over");
  assert(loop.wave.number === 1, `wave is ${loop.wave.number}, expected 1`);
  assert(loop.wave.hazards.length === 4, `expected 4 large rocks (3 + wave 1) in wave 1, got ${loop.wave.hazards.length}`);
  assert(loop.wave.drones.length === 0, "no drones in wave 1");
  assert(loop.lasers.length === 0, "no lasers");
  assert(loop.particles.length === 0, "no particles");
  assert(loop.time === 0, "the clock is cleared");
  assert(loop.launcher.cooldown === 0, "the launcher cooldown is cleared");
  assert(run.ship.x === BOUNDS.w / 2 && run.ship.y === BOUNDS.h / 2,
    `the ship is respawned at the centre (${run.ship.x}, ${run.ship.y})`);
  assert(run.hud.wave === 1, `the HUD wave is reset to 1 (got ${run.hud.wave})`);
});

await check("a fresh run never spawns a hazard within contact range of the ship's spawn point", () => {
  for (const seed of [1, 11, 44, 58, 72, 122]) {
    const { loop, run } = freshLoop(seed);
    loop.reset();
    const ship = run.ship;
    assert(ship.x === BOUNDS.w / 2 && ship.y === BOUNDS.h / 2, "the ship respawned at the centre");
    for (const hazard of loop.wave.hazards) {
      const d = Math.hypot(wrapDelta(hazard.x - ship.x, BOUNDS.w), wrapDelta(hazard.y - ship.y, BOUNDS.h));
      assert(d > hazard.radius + SHIP_HIT_RADIUS,
        `seed ${seed}: a wave 1 hazard spawned ${d.toFixed(1)}px of the ship — within contact range (${hazard.radius + SHIP_HIT_RADIUS}px)`);
    }
  }
});

await check("one tick advances the ship along its heading and wraps the position", () => {
  const { loop, run } = freshLoop();
  loop.reset();
  const ship = run.ship;
  const beforeY = ship.y;
  loop.tick(0.016, { thrust: true, rotate: 0, fire: false });
  assert(ship.y < beforeY, `the ship thrust up (y ${beforeY} -> ${ship.y})`);
  assert(Math.hypot(ship.vx, ship.vy) > 0, "the ship has momentum");
  assert(ship.flame === true, "the flame flag is on while thrust is held");

  // the toroid: a ship that crosses an edge reappears on the opposite edge
  loop.reset();
  ship.x = 400;
  ship.y = 0.4;
  loop.tick(0.05, { thrust: true, rotate: 0, fire: false });
  assert(ship.y > BOUNDS.h - 10, `the ship wrapped off the top edge (y ${ship.y})`);
});

await check("lasers fire along the heading, throttled by the cooldown, with a shoot sound", () => {
  const { loop, run, played } = freshLoop();
  loop.reset();
  loop.tick(0.016, { fire: true, thrust: false, rotate: 0 });
  assert(loop.lasers.length === 1, `expected 1 laser, got ${loop.lasers.length}`);
  assert(loop.lasers[0].heading === DEFAULT_HEADING, "the laser fired along the ship heading");
  assert(loop.lasers[0].vy < 0, "the laser travels up");
  assert(countEvent(played, "shoot") === 1, "the shoot sound fired once");

  loop.tick(0.016, { fire: true, thrust: false, rotate: 0 });
  assert(loop.lasers.length === 1, "the cooldown holds the second shot");
  assert(countEvent(played, "shoot") === 1, "no second shot within the cooldown");

  for (let i = 0; i < 6; i += 1) loop.tick(0.05, { fire: true, thrust: false, rotate: 0 });
  assert(loop.lasers.length === 2, `the cooldown expired and the shot fired (got ${loop.lasers.length})`);
  assert(countEvent(played, "shoot") >= 2, "the shoot sound fired again");
});

await check("a laser hit destroys the hazard, spawns the burst, scores the points and consumes the laser", () => {
  const { loop, run, played, rng } = freshLoop();
  loop.reset();
  const ship = run.ship;
  // a stationary large rock directly in front of the ship (heading up)
  const rock = createRock({ size: "large", x: ship.x, y: ship.y - 100, rng: mulberry32(9) });
  rock.vx = 0;
  rock.vy = 0;
  loop.wave.hazards = [rock];
  loop.wave.drones = [];

  loop.tick(0.016, { fire: true, thrust: false, rotate: 0 });
  assert(loop.lasers.length === 1, "the laser spawned");

  let frames = 0;
  while (loop.lasers.length > 0 && frames < 100) {
    loop.tick(0.016, { fire: false, thrust: false, rotate: 0 });
    frames += 1;
  }
  assert(frames < 100, "the laser must be consumed by the hit");
  assert(loop.lasers.length === 0, "the laser is gone after the hit");
  assert(run.hud.score === 20, `the kill scored 20 for a large rock (got ${run.hud.score})`);
  assert(run.best === 20, `the live best recorded it (got ${run.best})`);
  assert(loop.particles.length > 0, "the explosion burst spawned");
  assert(countEvent(played, "explosion") === 1, "the explosion sound fired");
  assert(loop.wave.hazards.length === 2, `the large rock split into 2 medium children (got ${loop.wave.hazards.length})`);
  for (const child of loop.wave.hazards) {
    assert(child.size === "medium", `a child is a medium (got ${child.size})`);
  }
});

await check("waves spawn and complete: pause -> banner (wave sound) -> next wave with drones", () => {
  const { loop, played } = freshLoop();
  loop.reset();
  assert(loop.wave.number === 1, "wave 1 spawned");
  // force completion — all the hazards are destroyed
  loop.wave.hazards = [];
  loop.wave.drones = [];

  loop.tick(0.016, {});
  assert(loop.wave.state === "pause", `the wave completed and paused (state ${loop.wave.state})`);

  let frames = 0;
  while (loop.wave.state !== "banner" && frames < 400) {
    loop.tick(0.05, {});
    frames += 1;
  }
  assert(loop.wave.state === "banner", `the wave entered the banner state (state ${loop.wave.state})`);
  assert(countEvent(played, "wave") === 1, "the wave sound announced the next wave");
  assert(loop.wave.banner && loop.wave.banner.text === "WAVE 2",
    `the banner announces the next wave (got ${loop.wave.banner && loop.wave.banner.text})`);

  frames = 0;
  while (loop.wave.state === "banner" && frames < 200) {
    loop.tick(0.05, {});
    frames += 1;
  }
  assert(loop.wave.number === 2, `the next wave starts (wave ${loop.wave.number})`);
  assert(loop.wave.hazards.length === 5, `wave 2 spawns 5 large rocks (got ${loop.wave.hazards.length})`);
  assert(loop.wave.drones.length === 1, `wave 2 spawns 1 drone (got ${loop.wave.drones.length})`);
  assert(loop.run.hud.wave === 2, `the HUD follows the wave (got ${loop.run.hud.wave})`);
});

await check("the banner is drawn by the loop", () => {
  const { loop } = freshLoop();
  loop.reset();
  loop.wave.hazards = [];
  loop.wave.drones = [];
  // force the banner without waiting the full pause
  loop.wave.state = "banner";
  loop.wave.timer = 1.2;
  loop.wave.banner = { text: "WAVE 2", ttl: 1.2 };
  const ctx = makeFakeCtx();
  loop.draw(ctx);
  const bannerTexts = ctx.calls.filter(([n]) => n === "fillText").map(([, text]) => text);
  assert(bannerTexts.includes("WAVE 2"), `the banner text is drawn (fillText got: ${bannerTexts.join(", ")})`);
});

await check("drones chase the ship along the shortest wrapped path", () => {
  const { loop, run, rng } = freshLoop();
  loop.reset();
  const ship = run.ship;
  const drone = createDrone({ x: ship.x + 80, y: ship.y, rng: mulberry32(42) });
  drone.phase = 1.234; // a fixed phase keeps the assertion honest
  loop.wave.hazards = [];
  loop.wave.drones = [drone];
  const before = Math.hypot(drone.x - ship.x, drone.y - ship.y);
  for (let i = 0; i < 8; i += 1) loop.tick(0.05, {});
  const after = Math.hypot(drone.x - ship.x, drone.y - ship.y);
  assert(after < before, `the drone closed in on the ship (${before} -> ${after})`);
  assert(drone.phase === 1.234, "the drone keeps its own phase");
});

await check("the ship contacts a hazard: it costs 1 HP, and at 0 hull the run ends and the seam fires once", () => {
  const { loop, run, played, gameOverCalls } = freshLoop();
  loop.reset();
  const ship = run.ship;
  // a stationary small rock that tracks the ship (test prop — the loop's contact
  // detection is what is under test, never the rock's behaviour)
  const rock = createRock({ size: "small", x: ship.x, y: ship.y, rng: mulberry32(53) });
  rock.vx = 0;
  rock.vy = 0;
  loop.wave.hazards = [rock];
  loop.wave.drones = [];

  assert(run.hud.hull === 3, "the run starts at 3 HP");

  // drive until the final contact, re-placing the rock on the ship each frame so
  // it stays in contact across the invulnerability window
  let guard = 0;
  while (!run.over && guard < 6000) {
    rock.x = ship.x;
    rock.y = ship.y;
    loop.tick(0.016, {});
    guard += 1;
  }
  assert(run.over === true, "the run entered Game Over at 0 hull");
  assert(run.hud.hull === 0, `the hull is at zero (got ${run.hud.hull})`);
  assert(countEvent(played, "hit") === 3, `the hit sound fired once per contact (got ${countEvent(played, "hit")})`);
  assert(gameOverCalls.length === 1, `the game-over seam fired exactly once (got ${gameOverCalls.length})`);
  assert(countEvent(played, "game-over") === 1, "the game-over sound fired");
});

await check("the ship is blink-invulnerable after a hit — no further contact while the window is open", () => {
  const { loop, run, rng } = freshLoop();
  loop.reset();
  const ship = run.ship;
  const rock = createRock({ size: "small", x: ship.x, y: ship.y, rng: mulberry32(77) });
  rock.vx = 0;
  rock.vy = 0;
  loop.wave.hazards = [rock];
  loop.wave.drones = [];

  loop.tick(0.016, {});
  assert(run.hud.hull === 2, "the first contact cost 1 HP");
  assert(ship.invulnerable > 0, "the invulnerability window is open");

  // a second contact inside the window is refused — no extra damage
  for (let i = 0; i < 5; i += 1) loop.tick(0.016, {});
  assert(run.hud.hull === 2, `hull never drops inside the window (got ${run.hud.hull})`);
});

await check("a stopped loop does not advance (paused) and a stop/resume cycle keeps the state", () => {
  const { loop, run } = freshLoop();
  loop.reset();
  loop.tick(0.05, { thrust: true });
  loop.stop();
  assert(loop.active === false, "the loop is stopped");
  const xStopped = run.ship.x;
  const yStopped = run.ship.y;
  const timeStopped = loop.time;
  loop.tick(0.05, { thrust: true });  // a stalled tick is a no-op
  assert(run.ship.y === yStopped, "a stopped loop does not move the ship");
  assert(loop.time === timeStopped, "a stopped loop does not advance the clock");
  assert(run.ship.x === xStopped, "the ship is still where it was");

  loop.resume();
  assert(loop.active === true, "the loop resumes");
  const yResumed = run.ship.y;
  loop.tick(0.05, { thrust: true });
  assert(run.ship.y < yResumed, "the ship moves again after resume");
});

await check("a full run: the ship drives toward the nearest hazard, fires and the run ends at 0 hull", () => {
  const { loop, run, played, gameOverCalls } = freshLoop(7);
  loop.reset();
  const ship = run.ship;
  let frames = 0;
  while (!run.over && frames < 5000) {
    const hazards = [...loop.wave.hazards, ...loop.wave.drones];
    if (hazards.length === 0) {
      // the banner/pause — the wave is advancing; let the wave machine do its bit
      loop.tick(0.05, {});
      frames += 1;
      continue;
    }
    // aim at the nearest hazard (wrapped delta), thrust toward it and fire
    let nearest = null;
    let nearestDist = Infinity;
    for (const hazard of hazards) {
      const dx = wrapDelta(hazard.x - ship.x, BOUNDS.w);
      const dy = wrapDelta(hazard.y - ship.y, BOUNDS.h);
      const d = Math.hypot(dx, dy);
      if (d < nearestDist) { nearestDist = d; nearest = { dx, dy }; }
    }
    const heading = Math.atan2(nearest.dy, nearest.dx);
    let delta = heading - ship.heading;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    const rotate = delta > 0.05 ? 1 : delta < -0.05 ? -1 : 0;
    loop.tick(0.05, { thrust: true, rotate, fire: true });
    frames += 1;
  }
  assert(run.over === true, `the run ends at 0 hull (over=${run.over}, hull=${run.hud.hull}, frames=${frames})`);
  assert(run.hud.hull === 0, `the hull reached 0 (got ${run.hud.hull})`);
  assert(countEvent(played, "shoot") >= 1, "the lasers fired during the run");
  assert(gameOverCalls.length === 1, `the game-over seam fired once (got ${gameOverCalls.length})`);
  assert(countEvent(played, "game-over") === 1, "the game-over sound fired once");
  // after the run ends the tick is a no-op — the frozen run does not advance
  const timeAtOver = loop.time;
  loop.tick(0.05, { thrust: true, fire: true });
  assert(loop.time === timeAtOver, "a frozen run does not advance (the game-over tick is a no-op)");
});

await check("draw renders the scene from state (backdrop, ship, HUD)", () => {
  const { loop, run } = freshLoop();
  loop.reset();
  const ctx = makeFakeCtx();
  loop.draw(ctx);
  const names = ctx.calls.map(([n]) => n);
  assert(names.includes("fillRect"), "the backdrop is painted");
  assert(names.includes("fillText"), "the HUD is drawn");
  const fillTexts = ctx.calls.filter(([n]) => n === "fillText").map(([, text]) => text);
  assert(fillTexts.some((t) => String(t).includes("SCORE")), "the HUD shows the score");
  loop.draw(null);  // a missing context never throws
});

function makeFakeCtx() {
  const ctx = { calls: [] };
  for (const name of [
    "fillRect", "strokeRect", "beginPath", "moveTo", "lineTo", "stroke",
    "arc", "fill", "closePath", "fillText", "save", "restore",
    "translate", "rotate", "clearRect", "setTransform",
  ]) {
    ctx[name] = (...a) => ctx.calls.push([name, ...a]);
  }
  ctx.fillStyle = "";
  ctx.strokeStyle = "";
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
  ctx.font = "";
  ctx.textAlign = "";
  return ctx;
}

// ---- Part B: the shell wiring (fake DOM + captured rAF) ─────────────────────
class FakeEl {
  constructor(tag, id) {
    this.tagName = tag;
    this.id = id ?? null;
    this._text = "";
    this.attrs = {};
    this.children = [];
    this.classSet = new Set();
    this._parent = null;
    this._listeners = {};
    this.inert = false;
    this.checked = false;
    this.value = "";
    this.clientWidth = 800;
    this.clientHeight = 600;
    this.width = 300;
    this.height = 150;
  }
  get textContent() { return this._text ?? ""; }
  set textContent(v) {
    this._text = String(v);
    for (const child of this.children) child._parent = null;
    this.children = [];
  }
  set className(v) {
    this.classSet = new Set(String(v).split(/\s+/).filter(Boolean));
  }
  get className() { return [...this.classSet].join(" "); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  getAttribute(k) { return this.attrs[k]; }
  appendChild(child) {
    child._parent = this;
    this.children.push(child);
    return child;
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
  querySelectorAll(sel) {
    const parts = String(sel).split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length === 0) return [];
    const out = [];
    const matches = (node) => parts.some((s) => {
      if (s.startsWith(".")) return node.classSet && node.classSet.has(s.slice(1));
      return node.tagName && node.tagName.toLowerCase() === s.toLowerCase();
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
  addEventListener(type, fn) { this._listeners[type] = fn; }
  focus() { globalThis.document.activeElement = this; }
  blur() { if (globalThis.document.activeElement === this) globalThis.document.activeElement = null; }
  getContext() {
    if (!this._ctx) this._ctx = makeFakeCtx();
    return this._ctx;
  }
}

let rafQueue = [];
let rafNextId = 1;
let tNow = 0;
let importSeq = 0;

function installShellGlobals(seed = {}) {
  const elements = {};
  const docHandlers = {};
  const winHandlers = {};
  const storage = makeStorage(seed);
  rafQueue = [];
  rafNextId = 1;
  tNow = 0;

  const DECLARED_IDS = new Set([
    "start", "controls-summary", "best-start", "start-btn", "help-btn", "settings-btn", "exit-link",
    "world", "scene",
    "game-over", "over-score", "over-best",
    "help", "help-heading", "help-body", "help-done-btn",
    "settings", "settings-heading", "sound-input", "volume-input", "volume-value", "settings-done-btn",
    "pause", "pause-heading", "resume-btn", "restart-btn", "pause-help-btn", "pause-settings-btn",
    "pause-exit-link", "pause-btn",
  ]);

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
    location: { reload: () => {} },
  };
  globalThis.requestAnimationFrame = (fn) => {
    const id = rafNextId++;
    rafQueue.push({ id, fn });
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    rafQueue = rafQueue.filter((q) => q.id !== id);
  };
  globalThis.setTimeout = () => {};
  globalThis.localStorage = storage;
  globalThis.performance = { now: () => tNow };

  const documentFake = {
    activeElement: null,
    documentElement,
    addEventListener: (type, fn) => { (docHandlers[type] = docHandlers[type] || []).push(fn); },
    removeEventListener: () => {},
    createElement: (tag) => {
      const el = new FakeEl(tag, null);
      el.attachClassList();
      return el;
    },
    getElementById: (id) => {
      if (elements[id]) return elements[id];
      if (!DECLARED_IDS.has(id)) return null;
      const tag = id === "scene"
        ? "canvas"
        : (id === "pause-exit-link" || id === "exit-link") ? "a"
        : /-btn$/.test(id) ? "button" : "div";
      const el = new FakeEl(tag, id);
      el.attachClassList();
      elements[id] = el;
      if (id === "pause") {
        el.classSet.add("pause");
        el.setAttribute("role", "dialog");
        el.setAttribute("aria-modal", "true");
        el.setAttribute("aria-hidden", "true");
        const card = new FakeEl("div", null);
        card.attachClassList();
        const list = new FakeEl("ul", null);
        list.attachClassList();
        list.classSet.add("pause-menu");
        for (const childId of ["resume-btn", "restart-btn", "pause-help-btn", "pause-settings-btn", "pause-exit-link"]) {
          const li = new FakeEl("li", null);
          li.attachClassList();
          const child = documentFake.getElementById(childId);
          li.appendChild(child);
          list.appendChild(li);
        }
        card.appendChild(list);
        el.appendChild(card);
      }
      return el;
    },
    _fullscreenElement: null,
    exitFullscreen() { this._fullscreenElement = null; return undefined; },
    hidden: false,
  };
  Object.defineProperty(documentFake, "fullscreenElement", {
    configurable: true,
    get() { return this._fullscreenElement; },
  });
  documentElement.requestFullscreen = () => {
    documentFake._fullscreenElement = documentElement;
    return undefined;
  };
  globalThis.document = documentFake;

  return { elements, storage, docHandlers, winHandlers, documentElement, document: documentFake };
}

async function importShell() {
  return await import(`../asteroids/main.js?scenario=${++importSeq}`);
}

function driveFrames(n = 1, dtMs = 16) {
  for (let i = 0; i < n; i += 1) {
    if (rafQueue.length === 0) return;
    const { fn } = rafQueue.shift();
    tNow += dtMs;
    fn(tNow);
  }
}

function pendingFrames() {
  return rafQueue.length;
}

function fireWindowKeydown(env, code) {
  for (const fn of env.winHandlers.keydown || []) {
    fn({ code, key: code, preventDefault() {}, shiftKey: false, repeat: false });
  }
}

function fireWindowKeyup(env, code) {
  for (const fn of env.winHandlers.keyup || []) {
    fn({ code, key: code, preventDefault() {} });
  }
}

function fireKeyDown(env, event) {
  const fns = env.docHandlers.keydown || [];
  assert(fns.length > 0, "no document keydown handler registered");
  const ev = { preventDefault() {}, shiftKey: false, repeat: false, target: null, ...event };
  fns.forEach((fn) => fn(ev));
  return ev;
}

function fireBlur(env) {
  for (const fn of env.winHandlers.blur || []) fn();
}

function fireResize(env) {
  for (const fn of env.winHandlers.resize || []) fn();
}

function fireVisibilityChange(env) {
  for (const fn of env.winHandlers.visibilitychange || []) fn();
}

function startGame(env) {
  env.elements["start-btn"]._listeners.click();
}

// ---- scenarios ────────────────────────────────────────────────────────────

await check("Start starts the loop: the world activates, the scene is painted, one frame is scheduled, focus moves in", async () => {
  const env = installShellGlobals();
  const module = await importShell();
  assert(module.run, "the shell must export the run seam");
  const canvas = env.elements.scene;
  assert(!canvas._ctx, "the canvas was painted before Start");

  startGame(env);
  assert(env.elements.world.classList.contains("active"), "the world activated");
  assert(env.elements.start.classList.contains("hidden"), "the start screen hid");
  assert(canvas._ctx && canvas._ctx.calls.some(([n]) => n === "fillRect"), "the scene was painted");
  assert(pendingFrames() === 1, `exactly one frame is scheduled (got ${pendingFrames()})`);
  assert(env.document.activeElement === env.elements.world, "focus moved into the world");
});

await check("Start is idempotent: a second Start does not schedule another loop and does not repaint", async () => {
  const env = installShellGlobals();
  await importShell();
  startGame(env);
  const canvas = env.elements.scene;
  const fillRectsAfterStart = canvas._ctx.calls.filter(([n]) => n === "fillRect").length;
  const pendingAfterStart = pendingFrames();

  env.elements["start-btn"]._listeners.click();   // a second click — a no-op
  fireKeyDown(env, { key: "Enter", code: "Enter" });  // Enter on the hidden start screen — a no-op

  assert(pendingFrames() === pendingAfterStart, "the loop was double-started");
  assert(canvas._ctx.calls.filter(([n]) => n === "fillRect").length === fillRectsAfterStart,
    "the scene was repainted by a second Start");
  assert(env.elements.world.classList.contains("active"), "the world stayed active");
});

await check("a held key drives the loop forward: the ship thrusts and frames repaint", async () => {
  const env = installShellGlobals();
  const module = await importShell();
  startGame(env);
  const canvas = env.elements.scene;
  const paintsBefore = canvas._ctx.calls.filter(([n]) => n === "fillRect").length;
  const yBefore = module.run.ship.y;

  fireWindowKeydown(env, "KeyW");
  driveFrames(3);

  assert(module.run.ship.y < yBefore, `the ship thrust up (y ${yBefore} -> ${module.run.ship.y})`);
  assert(canvas._ctx.calls.filter(([n]) => n === "fillRect").length > paintsBefore, "the scene repaints each frame");
  fireWindowKeyup(env, "KeyW");
});

await check("pause freezes the loop while the scene stays visible", async () => {
  const env = installShellGlobals();
  const module = await importShell();
  startGame(env);
  fireWindowKeydown(env, "KeyW");
  driveFrames(2);
  const canvas = env.elements.scene;
  const yBefore = module.run.ship.y;
  const paintsBefore = canvas._ctx.calls.length;

  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(env.elements.pause.classList.contains("active"), "the pause menu opened");
  assert(pendingFrames() === 0, "the loop is frozen — no frame is scheduled");
  driveFrames(3);
  assert(module.run.ship.y === yBefore, "the ship did not move behind the menu");
  assert(canvas._ctx.calls.length === paintsBefore, "the scene was not repainted while paused");
  assert(env.elements.world.classList.contains("active"), "the scene stays visible");
  assert(env.elements.world.getAttribute("aria-hidden") === "false", "the world stays aria-hidden=false");
  assert(env.elements.start.classList.contains("hidden"), "the start screen stays hidden");
});

await check("resume restarts the loop without a reload", async () => {
  // Seed the shared RNG the loop draws from before the shell imports it — an
  // unseeded Math.random lets wave 1's rocks spawn at random positions and drift
  // into the ship during the coast, ending the run mid-scenario and failing the
  // pause-menu assert below. Seeding keeps the scenario deterministic (restored
  // in the finally so the other scenarios keep the unseeded global).
  const prevMathRandom = Math.random;
  Math.random = mulberry32(1);
  try {
    const env = installShellGlobals();
    const module = await importShell();
    startGame(env);
    fireWindowKeydown(env, "KeyW");
    driveFrames(2);
    fireWindowKeyup(env, "KeyW");
    driveFrames(75);  // the ship coasts and settles to rest (it rests by ~60 frames)
    const ship = module.run.ship;
    assert(Math.hypot(ship.vx, ship.vy) < 3, "the ship settles to rest before the pause");
    assert(module.run.over === false, "the run is still live after the coast");

    fireKeyDown(env, { key: "Escape", code: "Escape" });
    assert(env.elements.pause.classList.contains("active"), "the pause menu opened");
    const yPaused = ship.y;

    env.elements["resume-btn"]._listeners.click();
    assert(env.elements.pause.classList.contains("active") === false, "the menu closed");
    assert(pendingFrames() === 1, "the loop is scheduled again");
    // held keys were dropped by the pause — the ship does not thrust on its own
    driveFrames(2);
    assert(Math.hypot(ship.vx, ship.vy) < 3, "the ship does not thrust after the resume");
    assert(ship.y === yPaused, "the ship is still where it was");

    // and a re-pressed key thrusts the ship again
    fireWindowKeydown(env, "KeyW");
    driveFrames(2);
    assert(Math.hypot(ship.vx, ship.vy) > 3, "the ship thrusts after the resume");
  } finally {
    Math.random = prevMathRandom;
  }
});

await check("Esc, P, window blur and visibility loss pause the same way", async () => {
  // Esc via the document handler
  const env1 = installShellGlobals();
  await importShell();
  startGame(env1);
  fireKeyDown(env1, { key: "Escape", code: "Escape" });
  assert(env1.elements.pause.classList.contains("active"), "Esc paused");

  // P via the document handler
  const env2 = installShellGlobals();
  await importShell();
  startGame(env2);
  fireKeyDown(env2, { key: "p", code: "KeyP" });
  assert(env2.elements.pause.classList.contains("active"), "P paused");

  // window blur
  const env3 = installShellGlobals();
  await importShell();
  startGame(env3);
  fireBlur(env3);
  assert(env3.elements.pause.classList.contains("active"), "window blur paused");

  // visibility loss
  const env4 = installShellGlobals();
  await importShell();
  startGame(env4);
  env4.document.hidden = true;
  fireVisibilityChange(env4);
  assert(env4.elements.pause.classList.contains("active"), "visibility loss paused");
});

await check("a resize repaints the scene at the current size", async () => {
  const env = installShellGlobals();
  await importShell();
  startGame(env);
  const canvas = env.elements.scene;
  const paintsBefore = canvas._ctx.calls.filter(([n]) => n === "fillRect").length;
  canvas.clientWidth = 1024;
  canvas.clientHeight = 768;
  fireResize(env);
  assert(canvas.width === 1024 && canvas.height === 768,
    `the canvas followed the window (${canvas.width}x${canvas.height})`);
  assert(canvas._ctx.calls.filter(([n]) => n === "fillRect").length > paintsBefore,
    "the scene was repainted at the new size");
});

await check("Restart (via the menu) resets the run, the loop and the scene", async () => {
  const env = installShellGlobals();
  const module = await importShell();
  startGame(env);
  fireWindowKeydown(env, "KeyW");
  driveFrames(3);
  fireKeyDown(env, { key: "Escape", code: "Escape" });
  assert(env.elements.pause.classList.contains("active"), "the pause menu opened");

  env.elements["restart-btn"]._listeners.click();
  assert(env.elements.pause.classList.contains("active") === false, "the menu closed on Restart");
  assert(module.run.hud.score === 0, `the score reset (got ${module.run.hud.score})`);
  assert(module.run.hud.hull === 3, `the hull reset (got ${module.run.hud.hull})`);
  assert(module.run.hud.wave === 1, `the wave reset (got ${module.run.hud.wave})`);
  assert(module.run.over === false, "the run is live again");
  assert(module.run.ship.x === 400 && module.run.ship.y === 300,
    `the ship respawned at the centre (${module.run.ship.x}, ${module.run.ship.y})`);
  assert(pendingFrames() === 1, "the loop is running again");
  const canvas = env.elements.scene;
  assert(canvas._ctx.calls.some(([n]) => n === "fillRect"), "the scene repainted");
  fireWindowKeydown(env, "KeyW");
  const yRestarted = module.run.ship.y;
  driveFrames(2);
  assert(module.run.ship.y < yRestarted, "the ship thrusts in the fresh run");
});

await check("game over shows the end state, and Enter restarts the run cleanly", async () => {
  const env = installShellGlobals();
  const module = await importShell();
  startGame(env);
  const canvas = env.elements.scene;
  const paintsBefore = canvas._ctx.calls.filter(([n]) => n === "fillRect").length;

  module.run.hud.score = 45;
  module.gameOver();
  assert(env.elements["game-over"].classList.contains("hidden") === false, "the Game Over screen showed");
  assert(env.elements["game-over"].getAttribute("aria-hidden") === "false", "the Game Over screen un-aria-hid");
  assert(env.elements["over-score"].textContent === "SCORE 45",
    `the Game Over screen shows the final score (got "${env.elements["over-score"].textContent}")`);
  assert(pendingFrames() === 0, "the loop is stopped after Game Over");

  fireKeyDown(env, { key: "Enter", code: "Enter" });
  assert(env.elements["game-over"].classList.contains("hidden"), "the Game Over screen hid on Enter");
  assert(env.elements["game-over"].getAttribute("aria-hidden") === "true", "the Game Over screen re-aria-hides");
  assert(module.run.hud.score === 0, `the score reset (got ${module.run.hud.score})`);
  assert(module.run.hud.hull === 3, `the hull reset (got ${module.run.hud.hull})`);
  assert(module.run.hud.wave === 1, `the wave reset (got ${module.run.hud.wave})`);
  assert(module.run.over === false, "the run is live again");
  assert(module.run.ship.x === 400 && module.run.ship.y === 300,
    `the ship respawned at the centre (${module.run.ship.x}, ${module.run.ship.y})`);
  assert(pendingFrames() === 1, "the loop is running again");
  assert(canvas._ctx.calls.filter(([n]) => n === "fillRect").length > paintsBefore,
    "the scene repainted for the fresh run");
});

await check("game over → Enter restart drops held keys: the fresh run starts clean, no stale thrust impulse", async () => {
  // The review reproduced the stale-impulse case: start → hold W (3 frames) →
  // gameOver() → Enter → 4 frames → the ship keeps the key's momentum instead of
  // resuming from a clean state (the pause-menu path drops keys via openPauseMenu,
  // but the Game Over path did not). Drive the exact reported scenario.
  const env = installShellGlobals();
  const module = await importShell();
  startGame(env);
  fireWindowKeydown(env, "KeyW");
  driveFrames(3);
  assert(Math.hypot(module.run.ship.vx, module.run.ship.vy) > 3,
    "the ship thrusts while the key is held (so the stale-key case is observable)");

  module.gameOver();
  fireKeyDown(env, { key: "Enter", code: "Enter" });
  assert(module.run.over === false, "the run restarted");
  assert(env.elements["game-over"].classList.contains("hidden"), "the Game Over screen hid");

  driveFrames(4);
  const ship = module.run.ship;
  assert(Math.hypot(ship.vx, ship.vy) < 3,
    `the fresh run does not start with a stale thrust impulse (speed ${Math.hypot(ship.vx, ship.vy)} px/s)`);
});

console.log(`\n${failures === 0 ? "ALL PASSED" : "FAILURES"} — ${failures} failed`);
process.exit(failures ? 1 : 0);
