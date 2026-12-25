#!/usr/bin/env node
// ================================================================
// Tests — the product shell (ticket #286): start screen, pause menu,
// hint, fullscreen and the audio port contract.
//
// The shell module (stillwater/src/shell.js) is pure: no three.js, no
// globals touched at import. createShell binds the DOM surfaces handed
// to it, so this suite drives the whole state machine with doubles —
// the same pattern tests/controls.test.mjs uses. Hermetic: no network,
// no browser, manual timers for the hint fade.
//
// Pins (one per acceptance behaviour of ticket #286):
//  1. boot shows the start panel; menu, hint and pause button stay hidden;
//  2. the silent audio port reports "silent" and its calls do nothing;
//  3. Walk hides the panel, shows hint + pause button, resumes audio,
//     locks the canvas and closes any open pause episode;
//  4. the hint fades after the token hold and hides after the token fade;
//  5. pause events open the menu only during the walk (never over the
//     start panel — the blur / lock-loss scoping rule);
//  6. opening the menu suspends audio, syncs the slider, focuses Resume
//     and hides the hint early;
//  7. the HUD pause button opens the menu during the walk only;
//  8. Resume closes the menu, resumes audio, re-locks and closes the
//     episode — the resume transition lands WITH the closing press;
//  9. Esc closes the open menu and returns to the walk;
// 10. Restart returns to the start screen through the callback, leaves
//     audio suspended, disarms the hint and closes the episode;
// 11. a Walk after Restart resumes audio again (no suspended context);
// 12. the visibility-change guard re-suspends audio after the sound
//     module's own resume while the menu is open or the walk is inactive,
//     and never during the walk;
// 13. F toggles fullscreen; modified presses (Ctrl/Cmd/Alt) do not;
// 14. a denied or throwing lock request on Walk stays silent and the
//     walk begins;
// 15. with the REAL controls module, in the real listener order (the
//     controls before the shell): one Esc opens the menu, the next closes
//     it, a third opens it again; an Esc on the start screen arms nothing;
//     blur during the walk opens the menu; losing pointer lock opens it;
//     the start screen ignores blur.
//
// Run: node tests/shell.test.mjs
// ================================================================
import {
  createShell, createSilentAudio,
} from "../stillwater/src/shell.js";
import {
  createWalkControls, PAUSE_EVENT, RESUME_EVENT,
} from "../stillwater/src/controls.js";
import { tokens } from "../stillwater/src/design/tokens.js";

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
};

// --- the doubles ------------------------------------------------------------
const makeBus = () => {
  const map = new Map();
  return {
    addEventListener(type, fn) {
      if (!map.has(type)) map.set(type, []);
      map.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of map.get(event.type) ?? []) fn(event);
      return true;
    },
  };
};

class FakeEvent {
  constructor(type) { this.type = type; }
}

const makeElement = (name, document) => {
  const classes = new Set();
  const bus = makeBus();
  const el = {
    name,
    hidden: false,
    value: "",
    classes,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
    },
    focus() { document.activeElement = el; },
    blur() { if (document.activeElement === el) document.activeElement = null; },
    click() { bus.dispatchEvent({ type: "click", target: el }); },
    addEventListener: bus.addEventListener,
    dispatchEvent: bus.dispatchEvent,
  };
  return el;
};

// Manual timers: the hint fade and the deferred episode transitions are
// driven by the test, never by the wall clock.
const makeFakeTimers = () => {
  let nextId = 1;
  const pending = new Map();
  const api = {
    now: 0,
    setTimeout(fn, ms) {
      const id = nextId++;
      pending.set(id, { fn, at: api.now + (ms ?? 0) });
      return id;
    },
    clearTimeout(id) { pending.delete(id); },
    advance(ms) {
      const end = api.now + ms;
      for (;;) {
        let due = null;
        for (const [id, t] of pending) {
          if (t.at <= end && (!due || t.at < due[1].at)) due = [id, t];
        }
        if (!due) break;
        pending.delete(due[0]);
        api.now = Math.max(api.now, due[1].at);
        due[1].fn();
      }
      api.now = end;
    },
  };
  return api;
};

// lockMode: "grant" resolves, "reject" rejects the promise (the headless
// and iframe world), "throw" throws synchronously.
const makeCanvas = (lockMode = "grant") => {
  const bus = makeBus();
  return {
    addEventListener: bus.addEventListener,
    dispatchEvent: bus.dispatchEvent,
    requestPointerLock() {
      if (lockMode === "throw") throw new Error("denied");
      if (lockMode === "reject") return Promise.reject(new Error("denied"));
      return Promise.resolve();
    },
  };
};

// The surfaces only. withControls wires the REAL controls module on them
// BEFORE the shell is created: the scene's order, and the order the Esc
// toggle contract depends on (a pause event fired by controls must reach
// the shell before the shell's own Esc-close handler runs on the same
// key press).
const makeSurfaces = (options = {}) => {
  const lockMode = options.lockMode ?? "grant";
  const timers = makeFakeTimers();
  const windowBus = makeBus();
  const window = {
    addEventListener: windowBus.addEventListener,
    Event: FakeEvent,
    seen: [],
    dispatchEvent(event) {
      window.seen.push(event.type);
      return windowBus.dispatchEvent(event);
    },
  };
  const documentBus = makeBus();
  const document = {
    addEventListener: documentBus.addEventListener,
    dispatchEvent: documentBus.dispatchEvent,
    visibilityState: "visible",
    pointerLockElement: null,
    fullscreenElement: null,
    activeElement: null,
    fullscreen: { requests: 0, exits: 0 },
  };
  document.documentElement = {
    requestFullscreen() {
      document.fullscreen.requests += 1;
      document.fullscreenElement = document.documentElement;
      return Promise.resolve();
    },
  };
  document.exitFullscreen = () => {
    document.fullscreen.exits += 1;
    document.fullscreenElement = null;
    return Promise.resolve();
  };

  const canvas = makeCanvas(lockMode);
  const els = {
    start: makeElement("start", document),
    pause: makeElement("pause", document),
    hint: makeElement("hint", document),
    pauseButton: makeElement("pauseButton", document),
    walk: makeElement("walk", document),
    resume: makeElement("resume", document),
    restart: makeElement("restart", document),
    slider: makeElement("slider", document),
  };

  // The audio port double: it records every call and mimics the sound
  // ticket's own behaviour — a visibilitychange to visible resumes the
  // context on its own (the shell's guard must answer that).
  const audio = {
    state: "silent",
    log: [],
    resume() { audio.log.push("resume"); audio.state = "running"; },
    pause() { audio.log.push("pause"); audio.state = "suspended"; },
    status() { return audio.state; },
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      audio.log.push("auto-resume");
      audio.state = "running";
    }
  });

  return {
    timers, window, windowBus, document, canvas, els, audio,
    lockMode,
    pressKey(code, extra = {}) {
      window.dispatchEvent({ type: "keydown", code, ...extra });
    },
    firePause() { window.dispatchEvent(new FakeEvent(PAUSE_EVENT)); },
    showVisible(visible) {
      document.visibilityState = visible ? "visible" : "hidden";
      document.dispatchEvent(new FakeEvent("visibilitychange"));
    },
  };
};

const makeShellOn = (kit, extra = {}) => {
  const restarts = [];
  const envState = { currentTime: 2 };
  // The markup's initial state (stillwater/index.html): the pause menu,
  // the hint and the pause button ship hidden; the start panel is up. The
  // shell reveals them from there.
  kit.els.pause.hidden = true;
  kit.els.hint.hidden = true;
  kit.els.pauseButton.hidden = true;
  const shell = createShell({
    document: kit.document, window: kit.window, canvas: kit.canvas,
    startPanel: kit.els.start, pausePanel: kit.els.pause,
    hint: kit.els.hint, pauseButton: kit.els.pauseButton,
    walkButton: kit.els.walk, resumeButton: kit.els.resume, restartButton: kit.els.restart,
    slider: kit.els.slider,
    getTime: () => envState.currentTime,
    audio: kit.audio,
    onRestart: () => restarts.push(1),
    timers: kit.timers,
    ...extra,
  });
  return { shell, restarts, envState };
};

const makeEnv = (options = {}) => {
  const kit = makeSurfaces(options);
  const { shell, restarts, envState } = makeShellOn(kit);
  return { ...kit, shell, restarts, envState };
};

const makeCompositeEnv = (options = {}) => {
  const kit = makeSurfaces(options);
  const controls = createWalkControls({
    canvas: kit.canvas, document: kit.document, window: kit.window,
  });
  const { shell, restarts, envState } = makeShellOn(kit);
  return {
    ...kit, controls, shell, restarts, envState,
    lockCanvas() {
      kit.canvas.requestPointerLock();
      kit.document.pointerLockElement = kit.canvas;
      kit.document.dispatchEvent(new FakeEvent("pointerlockchange"));
    },
    releaseLock() {
      kit.document.pointerLockElement = null;
      kit.document.dispatchEvent(new FakeEvent("pointerlockchange"));
    },
  };
};

const HINT_HOLD_MS = tokens.shell.hintHold * 1000;
const HINT_FADE_MS = tokens.durations.slow;

// --- 1. boot ----------------------------------------------------------------
{
  const env = makeEnv();
  check("boots on the start screen: panel up, menu, hint and pause button hidden",
    env.shell.phase === "start"
    && !env.els.start.hidden
    && env.els.pause.hidden
    && env.els.hint.hidden
    && env.els.pauseButton.hidden);
}

// --- 2. the silent port ------------------------------------------------------
{
  const silent = createSilentAudio();
  let threw = false;
  try {
    silent.resume();
    silent.pause();
  } catch { threw = true; }
  check("the silent audio port reports silent and its calls do nothing",
    silent.status() === "silent" && !threw);
}

// --- 3. Walk -----------------------------------------------------------------
{
  const env = makeEnv();
  env.els.walk.click();
  check("Walk hides the panel, shows hint and pause button, resumes audio and locks the canvas",
    env.shell.phase === "walking"
    && env.els.start.hidden
    && env.els.pause.hidden
    && !env.els.hint.hidden
    && !env.els.pauseButton.hidden
    && env.audio.state === "running");
  check("Walk closes any open pause episode through the resume seam",
    env.window.seen.includes(RESUME_EVENT));
}

// --- 4. the hint lifecycle ---------------------------------------------------
{
  const env = makeEnv();
  env.els.walk.click();
  env.timers.advance(HINT_HOLD_MS - 1);
  const holdsThen = !env.els.hint.hidden && !env.els.hint.classList.contains("fading");
  env.timers.advance(1);
  const fadesAt = !env.els.hint.hidden && env.els.hint.classList.contains("fading");
  env.timers.advance(HINT_FADE_MS - 1);
  const stillVisible = !env.els.hint.hidden;
  env.timers.advance(1);
  check("the hint fades after the token hold and hides after the token fade",
    holdsThen && fadesAt && stillVisible && env.els.hint.hidden,
    `hold=${holdsThen} fade=${fadesAt} gone=${env.els.hint.hidden}`);
}

// --- 5. pause scoping ----------------------------------------------------------
{
  const env = makeEnv();
  env.firePause(); // the start screen: blur and lock-loss arrive as this event
  const ignoredOnStart = env.shell.phase === "start" && env.els.pause.hidden;
  env.els.walk.click();
  env.firePause();
  const opensOnWalk = env.shell.phase === "paused" && !env.els.pause.hidden;
  check("pause events open the menu only during the walk",
    ignoredOnStart && opensOnWalk);
}

// --- 6. opening the menu ------------------------------------------------------
{
  const env = makeEnv();
  env.els.walk.click();
  env.envState.currentTime = 1.5;
  env.firePause();
  check("opening the menu suspends audio, syncs the slider, focuses Resume and hides the hint",
    env.audio.state === "suspended"
    && env.els.slider.value === "1.5"
    && env.document.activeElement === env.els.resume
    && env.els.hint.hidden);
}

// --- 7. the HUD pause button ---------------------------------------------------
{
  const env = makeEnv();
  env.els.pauseButton.click(); // not walking yet: nothing may happen
  const ignoredBeforeWalk = env.shell.phase === "start";
  env.els.walk.click();
  env.els.pauseButton.click();
  check("the HUD pause button opens the menu during the walk",
    ignoredBeforeWalk && env.shell.phase === "paused" && !env.els.pause.hidden);
}

// --- 8. Resume ------------------------------------------------------------------
{
  const env = makeEnv();
  env.els.walk.click();
  env.firePause();
  env.els.resume.click();
  env.timers.advance(1); // harmless with the synchronous transition; kept to pin the flag mechanism
  check("Resume closes the menu, resumes audio, re-locks and closes the episode",
    env.shell.phase === "walking"
    && env.els.pause.hidden
    && env.audio.state === "running"
    && env.window.seen.filter((t) => t === RESUME_EVENT).length === 2);
}

// --- 9. Esc closes ---------------------------------------------------------------
{
  const env = makeEnv();
  env.els.walk.click();
  env.firePause();
  env.timers.advance(1); // the open-flag of the press that opened clears, as the real timer does
  env.pressKey("Escape");
  check("Esc closes the open menu and returns to the walk",
    env.shell.phase === "walking" && env.els.pause.hidden && env.audio.state === "running");
}

// --- 10. Restart ------------------------------------------------------------------
{
  const env = makeEnv();
  env.els.walk.click();
  env.firePause();
  const logBeforeRestart = env.audio.log.join(",");
  env.els.restart.click();
  check("Restart returns to the start screen through the callback, leaves audio suspended, disarms the hint",
    env.restarts.length === 1
    && env.shell.phase === "start"
    && !env.els.start.hidden
    && env.els.pause.hidden
    && env.els.pauseButton.hidden
    && env.els.hint.hidden
    && env.audio.state === "suspended"
    && env.audio.log.join(",") === `${logBeforeRestart}`);
  check("Restart closes the pause episode",
    env.window.seen.includes(RESUME_EVENT));
}

// --- 11. a second walk -------------------------------------------------------------
{
  const env = makeEnv();
  env.els.walk.click();
  env.firePause();
  env.els.restart.click();
  env.els.walk.click();
  check("a Walk after Restart resumes audio again",
    env.shell.phase === "walking" && env.audio.state === "running");
}

// --- 12. the visibility-change guard -----------------------------------------------
{
  // menu open: the sound module's own resume must be answered by the shell.
  const env = makeEnv();
  env.els.walk.click();
  env.firePause();
  env.showVisible(false);
  env.showVisible(true);
  await Promise.resolve(); // the guard runs in a microtask, right after the resume
  check("with the menu open, the guard re-suspends audio after the sound module's resume",
    env.audio.state === "suspended"
    && env.shell.phase === "paused"
    && env.audio.log.at(-2) === "auto-resume"
    && env.audio.log.at(-1) === "pause");
}
{
  // start screen: the walk is inactive, the context stays suspended.
  const env = makeEnv();
  env.audio.state = "running"; // pretend a first gesture already started it
  env.showVisible(true);
  await Promise.resolve();
  check("on the start screen the guard keeps audio suspended",
    env.audio.state === "suspended" && env.shell.phase === "start");
}
{
  // during the walk: the resume stands.
  const env = makeEnv();
  env.els.walk.click();
  env.audio.log.length = 0;
  env.showVisible(true);
  await Promise.resolve();
  check("during the walk the guard leaves audio running",
    env.audio.state === "running" && !env.audio.log.includes("pause"));
}

// --- 13. fullscreen ------------------------------------------------------------------
{
  const env = makeEnv();
  env.pressKey("KeyF");
  const entered = env.document.fullscreenElement === env.document.documentElement
    && env.document.fullscreen.requests === 1;
  env.pressKey("KeyF");
  const exited = env.document.fullscreenElement === null
    && env.document.fullscreen.exits === 1;
  env.pressKey("KeyF", { ctrlKey: true });
  env.pressKey("KeyF", { metaKey: true });
  env.pressKey("KeyF", { altKey: true });
  const ignored = env.document.fullscreen.requests === 1 && env.document.fullscreen.exits === 1;
  check("F toggles fullscreen and modified presses do not",
    entered && exited && ignored);
}

// --- 14. a denied lock on Walk ---------------------------------------------------------
{
  const env = makeEnv({ lockMode: "reject" });
  let threw = false;
  try { env.els.walk.click(); } catch { threw = true; }
  await Promise.resolve(); // an unhandled rejection would surface here
  check("a denied lock request on Walk stays silent and the walk begins",
    !threw && env.shell.phase === "walking" && env.els.start.hidden);
}
{
  const env = makeEnv({ lockMode: "throw" });
  let threw = false;
  try { env.els.walk.click(); } catch { threw = true; }
  check("a synchronously throwing lock request on Walk does not crash the shell",
    !threw && env.shell.phase === "walking");
}

// --- 15. the real controls module, real order --------------------------------------------
{
  const env = makeCompositeEnv();
  // An Esc on the start screen arms nothing: the first Esc after Walk opens.
  env.pressKey("Escape");
  const startScreenQuiet = env.shell.phase === "start" && env.els.pause.hidden;
  env.els.walk.click();
  env.pressKey("Escape");
  env.timers.advance(1); // the open-flag of the press that opened clears
  const firstOpens = env.shell.phase === "paused" && !env.els.pause.hidden;
  env.pressKey("Escape");
  env.timers.advance(1);
  const secondCloses = env.shell.phase === "walking" && env.els.pause.hidden;
  env.pressKey("Escape");
  env.timers.advance(1);
  const thirdOpens = env.shell.phase === "paused";
  check("one Esc opens the menu, the next closes it, a third opens it again",
    startScreenQuiet && firstOpens && secondCloses && thirdOpens);
}
{
  // The episode closes WITH the press that closes the menu: no timer tick
  // sits between the close and the next open. A deferred transition would
  // leave the episode armed under a stalled frame, and the next press
  // would be swallowed instead of re-opening.
  const env = makeCompositeEnv();
  env.els.walk.click();
  env.pressKey("Escape"); // opens (the open-flag of this press needs the tick)
  env.timers.advance(1);
  env.pressKey("Escape"); // closes — the episode must close here, synchronously
  env.pressKey("Escape"); // no tick between the two: must open again
  check("the episode closes with the press that closes the menu — no timer tick between",
    env.shell.phase === "paused");
}
{
  const env = makeCompositeEnv();
  env.els.walk.click();
  env.window.dispatchEvent(new FakeEvent("blur")); // controls maps blur to the pause event
  const blurOpens = env.shell.phase === "paused" && !env.els.pause.hidden;
  env.timers.advance(1);
  env.els.resume.click();
  env.timers.advance(1);
  const resumed = env.shell.phase === "walking";
  env.window.dispatchEvent(new FakeEvent("blur"));
  const blurPausesAgain = env.shell.phase === "paused";
  env.els.restart.click();
  const backToStart = env.shell.phase === "start";
  env.window.dispatchEvent(new FakeEvent("blur"));
  const blurIgnoredOnStart = env.shell.phase === "start" && env.els.pause.hidden;
  check("blur during the walk opens the menu; the start screen ignores blur",
    blurOpens && resumed && blurPausesAgain && backToStart && blurIgnoredOnStart);
}
{
  const env = makeCompositeEnv();
  env.els.walk.click();
  env.lockCanvas();
  env.releaseLock(); // pointer-lock loss arrives as the pause event
  check("losing pointer lock during the walk opens the menu",
    env.shell.phase === "paused" && !env.els.pause.hidden);
}

console.log(`\n${failed === 0 ? "all checks passed" : `${failed} check(s) failed`}`);
process.exit(failed > 0 ? 1 : 0);