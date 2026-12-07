#!/usr/bin/env node
// tests/asteroids-damage.test.mjs — player damage, game over and best score
// for Asteroid Horizon, hermetic: no network, no browser APIs at import time.
//
// Covers the acceptance criteria for "Player damage, game over and best score"
// (#201):
//   pure logic (asteroids/damage.js + asteroids/ship.js + asteroids/hud.js):
//     - a hazard contact costs exactly 1 HP, spawns a bounded particle burst and
//       grants a bounded invulnerability window (blink flag from the ship state)
//       during which further contacts cannot damage the ship;
//     - after the window the ship is vulnerable again;
//     - 0 HP enters Game Over with the final score carried by the run;
//     - a fresh run after Game Over starts at 3 HP, wave 1 and score 0;
//     - the best score is read from browser storage (validated), updated only
//       when it exceeds the stored best, and shown on the start and Game Over
//       screens (DOM half, fake storage).
//   DOM (asteroids/main.js, fake DOM + fake storage):
//     - the start screen and the Game Over screen display the stored best score;
//     - the Game Over screen renders the run's final score and best score and
//       shows it (the shell's Game Over entry point);
//     - Enter or R after Game Over restarts the run in-page (no reload);
//     - the renderer blinks the ship while the physics state reports the flag.
//
// Run: node tests/asteroids-damage.test.mjs
import {
  START_HULL,
  INVULNERABILITY_SECONDS,
  BLINK_HZ,
  BEST_SCORE_KEY,
  readBestScore,
  writeBestScore,
  armShip,
  stepShipDamage,
  contactShip,
  createRun,
  addScore,
  restartRun,
} from "../asteroids/damage.js";
import { createShip } from "../asteroids/ship.js";
import { PARTICLE_COUNT, PARTICLE_MIN_LIFE, PARTICLE_MAX_LIFE } from "../asteroids/particles.js";
import { MAX_HULL } from "../asteroids/hud.js";

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`ok   - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

// Deterministic RNG so the particle spawn is hermetic (not flaky).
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

// A fake localStorage-style object: a fixed store plus a write counter so
// "updated only when it exceeds" is observable.
function makeStorage(seed = {}) {
  const store = new Map(Object.entries(seed));
  return {
    writes: 0,
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
      this.writes += 1;
    },
    removeItem(key) {
      store.delete(key);
    },
    _store: store,
  };
}

function makeShip() {
  return createShip({ x: 300, y: 200, heading: 0 });
}

// --- reading the best score (validated) ---

await check("a missing, corrupt or out-of-range stored best falls back to 0", () => {
  assert(readBestScore(makeStorage({ [BEST_SCORE_KEY]: "42" })) === 42, "a valid stored value should be read");
  assert(readBestScore(makeStorage({})) === 0, "a missing value should fall back to 0");
  assert(readBestScore(makeStorage({ [BEST_SCORE_KEY]: "" })) === 0, "an empty value should fall back to 0");
  assert(readBestScore(makeStorage({ [BEST_SCORE_KEY]: "abc" })) === 0, "a non-numeric value should fall back to 0");
  assert(readBestScore(makeStorage({ [BEST_SCORE_KEY]: "NaN" })) === 0, "a NaN value should fall back to 0");
  assert(readBestScore(makeStorage({ [BEST_SCORE_KEY]: "Infinity" })) === 0, "an infinite value should fall back to 0");
  assert(readBestScore(makeStorage({ [BEST_SCORE_KEY]: "-5" })) === 0, "an out-of-range (negative) value should fall back to 0");
  assert(readBestScore(makeStorage({ [BEST_SCORE_KEY]: "0" })) === 0, "a zero stored value should be read as 0");
  assert(readBestScore(makeStorage({ [BEST_SCORE_KEY]: " 42.9 " })) === 42, "a fractional value should be floored to an integer");
  assert(readBestScore(null) === 0, "a missing storage must fall back to 0");
  assert(readBestScore({}) === 0, "a storage without getItem must fall back to 0");
  const throwing = { getItem() { throw new Error("unavailable"); } };
  assert(readBestScore(throwing) === 0, "a storage that throws must fall back to 0");
});

// --- writing the best score (only when exceeded) ---

await check("the stored best is updated only when the score exceeds the current best", () => {
  const storage = makeStorage({ [BEST_SCORE_KEY]: "42" });
  assert(writeBestScore(storage, 10) === 42, "a score that does not exceed the best leaves it alone");
  assert(storage.writes === 0, "nothing should be written");
  assert(writeBestScore(storage, 42) === 42, "an equal score leaves the best alone");
  assert(storage.writes === 0, "nothing should be written for an equal score");
  assert(writeBestScore(storage, 100) === 100, "a higher score should be recorded");
  assert(storage.writes === 1, "exactly one write for the exceeded best");
  assert(storage._store.get(BEST_SCORE_KEY) === "100", "the stored value should track the new best");
  assert(writeBestScore(storage, 99) === 100, "a lower score after a write leaves the best alone");
  assert(storage.writes === 1, "no extra write");
});

// A failing write (quota/blocked storage) must not roll the in-memory best
// back: storage is best-effort, so the improved best is still returned.
await check("a failing setItem still returns the improved best", () => {
  const storage = makeStorage({ [BEST_SCORE_KEY]: "42" });
  storage.setItem = () => { throw new Error("quota exceeded"); };
  assert(writeBestScore(storage, 100) === 100, "the improved best should be returned even when the write fails");
  assert(writeBestScore(storage, 10) === 42, "a non-improving score leaves the existing best alone even when the write fails");
});

// --- the contact flow ---

await check("a hazard contact costs exactly 1 HP and spawns a bounded particle burst", () => {
  const run = createRun({ storage: makeStorage({}), ship: makeShip() });
  const ship = run.ship;
  const before = run.hud.hull; // 3
  assert(before === MAX_HULL && before === START_HULL, "the run should start at the documented number of hull points");
  const result = contactShip(ship, run, { x: 300, y: 200 }, { rng: mulberry32(1) });
  assert(result, "a contact should return the burst result");
  assert(run.hud.hull === before - 1, `hull should drop by exactly 1 (before ${before}, got ${run.hud.hull})`);
  assert(result.hull === run.hud.hull, "the reported hull should match the run");
  assert(result.particles.length === PARTICLE_COUNT, `expected ${PARTICLE_COUNT} particles, got ${result.particles.length}`);
  for (const p of result.particles) {
    assert(p.life > PARTICLE_MIN_LIFE - 1e-9 && p.life <= PARTICLE_MAX_LIFE + 1e-9,
      `particle life ${p.life} outside the bounded range`);
  }
  assert(ship.blink === true, "the ship state should report the blink flag during the window");
});

await check("a contact during the invulnerability window cannot damage the ship", () => {
  const run = createRun({ storage: makeStorage({}), ship: makeShip() });
  const ship = run.ship;
  contactShip(ship, run, { x: 300, y: 200 }, { rng: mulberry32(2) });
  const hullAfterFirst = run.hud.hull;
  for (let i = 0; i < 5; i += 1) {
    const second = contactShip(ship, run, { x: 100, y: 100 }, { rng: mulberry32(3 + i) });
    assert(second === null, "a contact during the window should be refused");
  }
  assert(run.hud.hull === hullAfterFirst, "no HP should be lost during the window");
  assert(ship.blink === true, "the ship should still report the blink flag during the window");
});

await check("after the window the ship is vulnerable again", () => {
  const run = createRun({ storage: makeStorage({}), ship: makeShip() });
  const ship = run.ship;
  contactShip(ship, run, { x: 300, y: 200 }, { rng: mulberry32(4) });
  stepShipDamage(ship, INVULNERABILITY_SECONDS + 0.01); // past the window
  assert(ship.blink === false, "the blink flag should clear after the window");
  const hullAfterFirst = run.hud.hull;
  const second = contactShip(ship, run, { x: 100, y: 100 }, { rng: mulberry32(5) });
  assert(second, "the ship should be vulnerable after the window");
  assert(run.hud.hull === hullAfterFirst - 1, "the contact after the window should cost 1 HP");
  assert(ship.blink === true, "the window should re-arm the blink flag");
});

await check("the invulnerability window is bounded — blink clears at the window's end, not earlier", () => {
  const run = createRun({ storage: makeStorage({}), ship: makeShip() });
  const ship = run.ship;
  contactShip(ship, run, { x: 300, y: 200 }, { rng: mulberry32(6) });
  stepShipDamage(ship, INVULNERABILITY_SECONDS - 0.05); // just inside the window
  assert(ship.blink === true, "the blink flag should still be on inside the window");
  stepShipDamage(ship, 0.05);
  assert(ship.blink === false, "the blink flag should clear at the window's end");
});

// --- game over: 0 HP ---

await check("0 HP enters Game Over with the final score carried by the run", () => {
  const storage = makeStorage({});
  const run = createRun({ storage, ship: makeShip() });
  const ship = run.ship;
  addScore(run, 45);
  contactShip(ship, run, { x: 300, y: 200 }, { rng: mulberry32(11) }); // 3 -> 2
  stepShipDamage(ship, INVULNERABILITY_SECONDS + 0.01);
  contactShip(ship, run, { x: 100, y: 100 }, { rng: mulberry32(12) }); // 2 -> 1
  stepShipDamage(ship, INVULNERABILITY_SECONDS + 0.01);
  const final = contactShip(ship, run, { x: 50, y: 50 }, { rng: mulberry32(13) }); // 1 -> 0
  assert(final, "the final contact should return a result");
  assert(run.hud.hull === 0, `hull should reach zero, got ${run.hud.hull}`);
  assert(run.over === true, "the run should be over");
  assert(run.hud.score === 45, `the final score should be carried by the run, got ${run.hud.score}`);
  assert(final.over === true, "the contact should report the game over");
  assert(ship.blink === false, "the dead ship should not report the blink flag");
  assert(ship.invulnerable === 0, "the invulnerability window should clear on death");
  const afterDeath = contactShip(ship, run, { x: 400, y: 400 }, { rng: mulberry32(14) });
  assert(afterDeath === null, "contacts after game over should be refused");
  assert(run.hud.hull === 0, "the dead ship cannot lose more hull");
  // the stored best tracks the run's final score (updated once, when exceeded)
  assert(run.best === 45, `the best should track the final score, got ${run.best}`);
  assert(storage._store.get(BEST_SCORE_KEY) === "45", "the stored best should track the final score");
});

// --- restart: fresh run after game over ---

await check("a fresh run after Game Over starts at 3 HP, wave 1 and score 0", () => {
  const storage = makeStorage({ [BEST_SCORE_KEY]: "99" });
  const run = createRun({ storage, ship: makeShip() });
  const ship = run.ship;
  addScore(run, 42);
  contactShip(ship, run, { x: 300, y: 200 }, { rng: mulberry32(21) }); // 3 -> 2
  stepShipDamage(ship, INVULNERABILITY_SECONDS + 0.01);
  contactShip(ship, run, { x: 100, y: 100 }, { rng: mulberry32(22) }); // 2 -> 1
  stepShipDamage(ship, INVULNERABILITY_SECONDS + 0.01);
  contactShip(ship, run, { x: 50, y: 50 }, { rng: mulberry32(23) }); // 1 -> 0
  assert(run.over === true, "the run should be over before the restart");
  restartRun(run);
  assert(run.over === false, "the restarted run should not be over");
  assert(run.hud.hull === START_HULL, `the restarted run should start at ${START_HULL} HP, got ${run.hud.hull}`);
  assert(run.hud.wave === 1, `the restarted run should start at wave 1, got ${run.hud.wave}`);
  assert(run.hud.score === 0, `the restarted run should start at score 0, got ${run.hud.score}`);
  assert(ship.blink === false, "the restarted ship should not report the blink flag");
  assert(ship.invulnerable === 0, "the restarted ship should not be invulnerable");
  assert(run.best === 99, "the stored best should persist across the restart");
  assert(storage._store.get(BEST_SCORE_KEY) === "99", "the stored best must not be overwritten by the restart");
});

// A restart must not carry the dead run's momentum: the resumed run starts at
// a clean slate (no velocity, the default heading). The ship's position is
// left to the future loop — the shell owns world geometry, not the damage layer.
await check("a restart clears the ship's momentum and heading", () => {
  const storage = makeStorage({});
  const run = createRun({ storage, ship: makeShip() });
  const ship = run.ship;
  ship.vx = 250;
  ship.vy = -170;
  ship.heading = 1.25;
  ship.x = 111;
  ship.y = 222;
  restartRun(run);
  assert(ship.vx === 0 && ship.vy === 0,
    `the restarted ship should carry no momentum, got vx ${ship.vx}, vy ${ship.vy}`);
  assert(ship.heading === -Math.PI / 2,
    `the restarted ship should face the default heading, got ${ship.heading}`);
  assert(ship.x === 111 && ship.y === 222,
    "the restarted ship's position is the future loop's to re-decide (the shell owns world geometry)");
});

// --- best score is updated only when it exceeds the current best ---

await check("a score only updates the stored best when it exceeds it", () => {
  const storage = makeStorage({});
  const run = createRun({ storage, ship: makeShip() });
  addScore(run, 30);
  assert(run.best === 30, "the best should track the live score");
  assert(storage._store.get(BEST_SCORE_KEY) === "30", "the stored best should track the live score");
  assert(storage.writes === 1, "one write for the first record");
  addScore(run, 5); // 30 -> 35 — exceeds the stored best, so it writes
  assert(run.best === 35, "the best should track the new high score");
  assert(storage.writes === 2, "a new high score writes once");
  const before = storage.writes;
  addScore(run, 0); // no change
  assert(storage.writes === before, "a no-change score must not write the best");
  assert(run.best === 35, "the best should persist");
});

// --- renderer contract: the ship blinks while invulnerable ---

await check("the renderer draws the ship blinking while the physics state reports the flag", async () => {
  const { drawShip } = await import("../asteroids/render.js");
  const alphaLog = [];
  const ctx = {
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    fill() { alphaLog.push(ctx.globalAlpha); },
    fillStyle: "",
    globalAlpha: 1,
  };
  const ship = makeShip();
  armShip(ship);
  drawShip(ctx, ship, { time: 0 });
  assert(alphaLog[0] === 1, `an un-blinking ship should draw at full alpha, got ${alphaLog[0]}`);
  // a contact arms the flag — the renderer then blinks (dimmer at the blind point)
  const run = createRun({ storage: makeStorage({}), ship });
  contactShip(ship, run, { x: 300, y: 200 }, { rng: mulberry32(31) });
  assert(ship.blink === true, "the contact should arm the blink flag");
  alphaLog.length = 0;
  drawShip(ctx, ship, { time: 0 }); // sin(0) = 0 -> dimmed at the blind point
  assert(alphaLog[0] < 1, `the ship should blink dimmer at the blind point, got ${alphaLog[0]}`);
  alphaLog.length = 0;
  drawShip(ctx, ship, { time: 1 / (4 * BLINK_HZ) }); // sin(pi/2) = 1 -> lit
  assert(alphaLog[0] === 1, `the ship should be lit at the top of the blink, got ${alphaLog[0]}`);
});

// ---- DOM -------------------------------------------------------------------

function makeFakeCtx() {
  const ctx = { calls: [] };
  for (const name of [
    "fillRect", "strokeRect", "beginPath", "moveTo", "lineTo", "stroke",
    "arc", "fill", "closePath", "setTransform", "clearRect", "fillText",
    "save", "restore", "translate", "rotate",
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
  getContext() {
    if (!this._ctx) this._ctx = makeFakeCtx();
    return this._ctx;
  }
  focus() {}
}

let reloadCalls = 0;
let rafCalls = 0;
let timerCalls = 0;
let docHandlers = {};
let winHandlers = {};

function installGlobals(seed = {}) {
  reloadCalls = 0;
  rafCalls = 0;
  timerCalls = 0;
  docHandlers = {};
  winHandlers = {};
  const elements = {};
  const documentElement = {
    tagName: "html",
    style: {
      props: {},
      setProperty(k, v) { this.props[k] = String(v); },
    },
  };
  const document = {
    documentElement,
    createElement: (tag) => {
      const el = new FakeEl(tag, null);
      el.attachClassList?.();
      return el;
    },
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
  const storage = {
    _store: new Map(Object.entries(seed)),
    getItem(key) {
      return this._store.has(key) ? this._store.get(key) : null;
    },
    setItem(key, value) {
      this._store.set(key, String(value));
    },
  };
  globalThis.window = {
    innerWidth: 800,
    innerHeight: 600,
    addEventListener: (type, fn) => { (winHandlers[type] = winHandlers[type] || []).push(fn); },
    removeEventListener: () => {},
    location: {
      reload: () => { reloadCalls += 1; },
    },
  };
  globalThis.requestAnimationFrame = () => { rafCalls += 1; return 1; };
  globalThis.setTimeout = () => { timerCalls += 1; return 1; };
  globalThis.localStorage = storage;
  globalThis.document = document;
  return { elements, documentElement, storage };
}

function pressKey(key) {
  for (const fn of docHandlers.keydown || []) {
    fn({ key, preventDefault() {} });
  }
}

let importSeq = 0;
async function importMain() {
  return await import(`../asteroids/main.js?scenario=${++importSeq}`);
}

// The Game Over screen must render the run's final state; the game-over entry
// point is the shell's documented seam for the future loop.
async function showGameOver() {
  const module = await importMain();
  assert(typeof module.gameOver === "function", "main.js must export the game-over entry point");
  module.gameOver(); // boot-time run: score 0, best from storage
  return module;
}

// ---- scenarios ----

await check("the start screen and the Game Over screen display the stored best score", async () => {
  const env = installGlobals({ [BEST_SCORE_KEY]: "123" });
  await importMain();
  const startBest = env.elements["best-start"];
  const overBest = env.elements["over-best"];
  assert(startBest, "the start screen should carry a best-score line");
  assert(overBest, "the Game Over screen should carry a best-score line");
  assert(startBest.textContent === "BEST 123", `the start screen should display the stored best, got: "${startBest.textContent}"`);
  assert(overBest.textContent === "BEST 123", `the Game Over screen should display the stored best, got: "${overBest.textContent}"`);
});

await check("the Game Over screen renders the run's score and best and is visible", async () => {
  const env = installGlobals({ [BEST_SCORE_KEY]: "123" });
  await showGameOver();
  const gameOver = env.elements["game-over"];
  const overScore = env.elements["over-score"];
  const overBest = env.elements["over-best"];
  assert(!gameOver.classList.contains("hidden"), "the Game Over screen should be shown after game over");
  assert(gameOver.getAttribute("aria-hidden") === "false", "the Game Over screen should not be aria-hidden");
  assert(overScore.textContent === "SCORE 0", `the Game Over screen should show the final score, got: "${overScore.textContent}"`);
  assert(overBest.textContent === "BEST 123", `the Game Over screen should show the best score, got: "${overBest.textContent}"`);
});

await check("pressing Enter after Game Over restarts the run in-page — no reload", async () => {
  const env = installGlobals({ [BEST_SCORE_KEY]: "123" });
  await showGameOver();
  const gameOver = env.elements["game-over"];
  assert(!gameOver.classList.contains("hidden"), "the Game Over screen should be shown");
  pressKey("Enter");
  assert(gameOver.classList.contains("hidden"), "Enter should hide the Game Over screen");
  assert(gameOver.getAttribute("aria-hidden") === "true", "the Game Over screen should be aria-hidden after the restart");
  assert(reloadCalls === 0, "restart must not reload the page");
});

await check("pressing R after Game Over restarts the run in-page — no reload", async () => {
  const env = installGlobals({ [BEST_SCORE_KEY]: "123" });
  await showGameOver();
  const gameOver = env.elements["game-over"];
  pressKey("r");
  assert(gameOver.classList.contains("hidden"), "R should hide the Game Over screen");
  assert(reloadCalls === 0, "restart must not reload the page");
  pressKey("Enter"); // a second restart is a harmless no-op (screen already hidden)
  assert(gameOver.classList.contains("hidden"), "a second restart should be a harmless no-op");
});

await check("gameOver() records the run's score as the best through the same writeBestScore path", async () => {
  const env = installGlobals({ [BEST_SCORE_KEY]: "10" });
  const module = await importMain();
  assert(module.run, "main.js must export the shell's run so the seam can be driven");
  const run = module.run;
  // Simulate a game over reached outside contactShip (a later-path loop): the
  // score grew without the best being recorded live — the best is still stale.
  run.hud.score = 45;
  module.gameOver();
  assert(run.over === true, "gameOver() should mark the run over");
  assert(env.storage.getItem(BEST_SCORE_KEY) === "45",
    `the stored best should be recorded by gameOver(), got: "${env.storage.getItem(BEST_SCORE_KEY)}"`);
  assert(run.best === 45, `the run's best should track the recorded score, got ${run.best}`);
  assert(env.elements["over-best"].textContent === "BEST 45",
    `the Game Over screen should show the recorded best, got: "${env.elements["over-best"].textContent}"`);
});

await check("the Game Over screen renders a real nonzero final score", async () => {
  const env = installGlobals({ [BEST_SCORE_KEY]: "10" });
  const module = await importMain();
  assert(module.run, "main.js must export the shell's run so the seam can be driven");
  const run = module.run;
  addScore(run, 45); // live recording: best 10 -> 45
  module.gameOver();
  const gameOver = env.elements["game-over"];
  const overScore = env.elements["over-score"];
  const overBest = env.elements["over-best"];
  assert(!gameOver.classList.contains("hidden"), "the Game Over screen should be shown");
  assert(overScore.textContent === "SCORE 45",
    `the Game Over screen should show the real final score, got: "${overScore.textContent}"`);
  assert(overBest.textContent === "BEST 45",
    `the Game Over screen should show the recorded best, got: "${overBest.textContent}"`);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
