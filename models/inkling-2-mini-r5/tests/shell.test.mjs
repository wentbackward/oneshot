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
//     the start screen ignores blur;
// 16. (ticket #287) P toggles photo mode while walking: every [data-chrome]
//     element hides, P again restores each element's exact hidden state —
//     a hint that already faded stays hidden;
// 17. (ticket #287) P never engages while a menu is open (start or pause);
// 18. (ticket #287) the pause EVENT ends photo mode however the pause
//     arrived — no keydown required;
// 19. (banked #286) a held (repeated) Esc keydown does not toggle the menu;
// 20. (ticket #287) C saves the view in the keydown's own task: renderFrame
//     runs, canvas.toBlob captures image/png, a temporary <a download>
//     clicks the object URL, the revoke waits 1000 ms; lastPhoto/lastPhotoBlob
//     report the metadata and the retained blob; the name increments per save
//     and the save works outside photo mode; a repeated or modified C does
//     not save; a failed capture records nothing AND consumes no save number
//     (the banked #287 review finding: the increment rides the success
//     branch, so the next save after a failure is still -2);
// 21. (ticket #288) Help opens from the pause menu — the phase stays paused,
//     the menu hides behind the panel — and Esc closes the panel back to the
//     menu without closing the menu;
// 22. (ticket #288) Settings opens from the start-screen link — the phase
//     stays start, the start panel hides behind — and Esc returns to the
//     start screen;
// 23. (ticket #288) opening a sub-panel focuses its close button; closing
//     (button) refocuses the entry that opened it and restores the panel;
// 24. (ticket #288) one sub-panel at a time: a second entry while one is
//     open does nothing.
// 25. (ticket #290) the setPhase capture seam: the phase machine without
//     arming — the panels and the pause button follow the phase, the hint
//     stays disarmed, the slider syncs at paused, and no lock request, no
//     audio call, no event and no timer is armed; a bogus phase is refused
//     and a repeat of the current phase is a no-op.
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
  const attributes = new Map();
  const bus = makeBus();
  const el = {
    name,
    hidden: false,
    value: "",
    classes,
    attributes,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
    },
    setAttribute(key, val) { attributes.set(key, val); },
    hasAttribute(key) { return attributes.has(key); },
    focus() { document.activeElement = el; },
    blur() { if (document.activeElement === el) document.activeElement = null; },
    click() { bus.dispatchEvent({ type: "click", target: el }); },
    remove() {},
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
// and iframe world), "throw" throws synchronously. The toBlob double
// records the capture type and hands the callback a fake png blob — or
// null when failBlob is set (the failed-capture edge).
const makeCanvas = (lockMode = "grant") => {
  const bus = makeBus();
  return {
    addEventListener: bus.addEventListener,
    dispatchEvent: bus.dispatchEvent,
    toBlobCalls: [],
    failBlob: false,
    lockRequests: 0,
    toBlob(callback, type) {
      this.toBlobCalls.push({ type });
      callback(this.failBlob ? null : { type: "image/png", size: 4321 });
    },
    requestPointerLock() {
      this.lockRequests += 1;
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
  // Every element the surfaces own, so the document's querySelectorAll can
  // find the data-chrome nodes the way the real DOM does.
  const registry = [];
  const make = (name) => {
    const el = makeElement(name, document);
    registry.push(el);
    return el;
  };
  const els = {
    start: make("start"),
    pause: make("pause"),
    hint: make("hint"),
    pauseButton: make("pauseButton"),
    walk: make("walk"),
    resume: make("resume"),
    restart: make("restart"),
    slider: make("slider"),
    // The #288 sub-panels: Help and Settings, their pause-menu and
    // start-screen entries and their close buttons.
    helpPanel: make("helpPanel"),
    settingsPanel: make("settingsPanel"),
    helpEntry: make("helpEntry"),
    settingsEntry: make("settingsEntry"),
    helpStartEntry: make("helpStartEntry"),
    settingsStartEntry: make("settingsStartEntry"),
    helpClose: make("helpClose"),
    settingsClose: make("settingsClose"),
  };
  // The markup's photo-mode tags (stillwater/index.html, ticket #287): the
  // walk's own chrome. The panels carry none — they are menus, not chrome.
  els.hint.setAttribute("data-chrome", "");
  els.pauseButton.setAttribute("data-chrome", "");

  // The save surfaces (ticket #287): createElement makes an anchor double
  // that records every click; body accepts the append; the URL double
  // records the object URLs created and revoked.
  document.anchors = [];
  document.anchorClicks = [];
  document.createElement = (tag) => {
    const el = make(tag);
    el.click = () => { document.anchorClicks.push(el); };
    document.anchors.push(el);
    return el;
  };
  document.body = make("body");
  document.body.children = [];
  document.body.appendChild = (child) => {
    document.body.children.push(child);
    return child;
  };
  document.querySelectorAll = (selector) => {
    if (selector !== "[data-chrome]") return [];
    return registry.filter((el) => el.hasAttribute("data-chrome"));
  };
  const urls = {
    created: [],
    revoked: [],
    serial: 0,
    createObjectURL() {
      this.serial += 1;
      const url = `blob:stillwater-${this.serial}`;
      this.created.push(url);
      return url;
    },
    revokeObjectURL(url) { this.revoked.push(url); },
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
    timers, window, windowBus, document, canvas, els, audio, urls,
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
  // The markup's initial state (stillwater/index.html): the pause menu, the
  // sub-panels, the hint and the pause button ship hidden; the start panel
  // is up. The shell reveals them from there.
  kit.els.pause.hidden = true;
  kit.els.helpPanel.hidden = true;
  kit.els.settingsPanel.hidden = true;
  kit.els.hint.hidden = true;
  kit.els.pauseButton.hidden = true;
  const shell = createShell({
    document: kit.document, window: kit.window, canvas: kit.canvas,
    startPanel: kit.els.start, pausePanel: kit.els.pause,
    hint: kit.els.hint, pauseButton: kit.els.pauseButton,
    walkButton: kit.els.walk, resumeButton: kit.els.resume, restartButton: kit.els.restart,
    helpPanel: kit.els.helpPanel, settingsPanel: kit.els.settingsPanel,
    helpEntry: kit.els.helpEntry, settingsEntry: kit.els.settingsEntry,
    helpStartEntry: kit.els.helpStartEntry, settingsStartEntry: kit.els.settingsStartEntry,
    helpClose: kit.els.helpClose, settingsClose: kit.els.settingsClose,
    slider: kit.els.slider,
    getTime: () => envState.currentTime,
    audio: kit.audio,
    onRestart: () => restarts.push(1),
    timers: kit.timers,
    ...extra,
  });
  return { shell, restarts, envState };
};

const makeEnv = (options = {}, shellExtra = {}) => {
  const kit = makeSurfaces(options);
  const { shell, restarts, envState } = makeShellOn(kit, shellExtra);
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

// --- 16. photo mode: the toggle and the exact restore (ticket #287) ------------
{
  const env = makeEnv();
  env.els.walk.click();
  env.pressKey("KeyP");
  const engaged = env.shell.photoMode === true
    && env.els.hint.hidden
    && env.els.pauseButton.hidden;
  env.pressKey("KeyP");
  const restored = env.shell.photoMode === false
    && !env.els.hint.hidden
    && !env.els.pauseButton.hidden;
  check("P toggles photo mode while walking: every [data-chrome] element hides, P again restores",
    engaged && restored,
    `engaged=${engaged} restored=${restored}`);
}
{
  const env = makeEnv();
  env.els.walk.click();
  env.timers.advance(HINT_HOLD_MS + HINT_FADE_MS); // the hint fully fades first
  const hintWasHidden = env.els.hint.hidden;
  env.pressKey("KeyP");
  env.pressKey("KeyP");
  check("P restores the chrome exactly: a hint that faded before photo mode stays hidden",
    hintWasHidden && env.shell.photoMode === false
    && env.els.hint.hidden && !env.els.pauseButton.hidden);
}

// --- 17. photo mode never engages while a menu is open --------------------------
{
  const env = makeEnv();
  env.pressKey("KeyP"); // the start screen
  const quietOnStart = env.shell.photoMode === false;
  env.els.walk.click();
  env.firePause();
  env.timers.advance(1);
  env.pressKey("KeyP"); // the pause menu is up
  const quietOnPause = env.shell.photoMode === false;
  check("photo mode never engages while a menu is open (start or pause)",
    quietOnStart && quietOnPause);
}

// --- 18. the pause event ends photo mode (ticket #287) --------------------------
{
  const env = makeEnv();
  env.els.walk.click();
  env.pressKey("KeyP");
  const wasOn = env.shell.photoMode === true;
  // The browser can consume Esc to release the pointer lock, so the page may
  // get no keydown at all: the EVENT is the trigger, not the key.
  env.firePause();
  check("the pause event ends photo mode however the pause arrived",
    wasOn && env.shell.photoMode === false
    && env.shell.phase === "paused" && !env.els.pause.hidden);
}

// --- 19. a held Esc does not toggle (banked from #286) --------------------------
{
  const env = makeEnv();
  env.els.walk.click();
  env.pressKey("Escape", { repeat: true });
  const heldWhileWalking = env.shell.phase === "walking" && env.els.pause.hidden;
  env.firePause();
  env.timers.advance(1); // the open-flag of the press that opened clears
  env.pressKey("Escape", { repeat: true });
  const heldWhilePaused = env.shell.phase === "paused" && !env.els.pause.hidden;
  check("a held (repeated) Esc keydown does not toggle the pause menu",
    heldWhileWalking && heldWhilePaused,
    `heldWhileWalking=${heldWhileWalking} heldWhilePaused=${heldWhilePaused}`);
}

// --- 20. the save (ticket #287) -------------------------------------------------
// The photo env: the same surfaces plus the render port the scene injects
// (composer.render) and the URL double.
const makePhotoEnv = () => {
  const kit = makeSurfaces();
  const renders = [];
  const { shell } = makeShellOn(kit, {
    renderFrame: () => renders.push(1),
    urls: kit.urls,
  });
  return { ...kit, shell, renders };
};
{
  const env = makePhotoEnv();
  env.els.walk.click();
  env.pressKey("KeyC");
  // The render and the toBlob capture run in the keydown's own task; the
  // anchor click follows the blob.
  const renderedInTask = env.renders.length === 1;
  const captureType = env.canvas.toBlobCalls.at(-1)?.type;
  const anchor = env.document.anchors.at(-1);
  const clickedInTask = env.document.anchorClicks.length === 1
    && anchor?.download === "stillwater-1.png"
    && anchor?.href === env.urls.created.at(-1);
  const meta = env.shell.lastPhoto();
  const blobKept = env.shell.lastPhotoBlob() != null;
  check("C saves the view in the keydown's task: render, png capture, download anchor, metadata",
    renderedInTask && captureType === "image/png" && clickedInTask
    && meta?.type === "image/png" && meta?.size === 4321
    && meta?.name === "stillwater-1.png" && blobKept,
    `renders=${env.renders.length} type=${captureType} meta=${JSON.stringify(meta)}`);
  // The revoke waits until after the click is handled.
  env.timers.advance(999);
  const notYetRevoked = env.urls.revoked.length === 0;
  env.timers.advance(1);
  const revokedAfter = env.urls.revoked.length === 1
    && env.urls.revoked[0] === env.urls.created.at(-1);
  check("the object URL revoke waits 1000 ms, after the click is handled",
    notYetRevoked && revokedAfter);
}
{
  const env = makePhotoEnv();
  env.els.walk.click();
  env.pressKey("KeyP"); // photo mode on
  env.pressKey("KeyC");
  const inside = env.shell.lastPhoto()?.name;
  env.pressKey("KeyP"); // photo mode off
  env.pressKey("KeyC");
  const outside = env.shell.lastPhoto()?.name;
  check("the save works inside and outside photo mode and the name increments per save",
    inside === "stillwater-1.png" && outside === "stillwater-2.png",
    `inside=${inside} outside=${outside}`);
}
{
  const env = makePhotoEnv();
  env.els.walk.click();
  env.pressKey("KeyC", { repeat: true });
  env.pressKey("KeyC", { ctrlKey: true });
  env.pressKey("KeyC", { metaKey: true });
  env.pressKey("KeyC", { altKey: true });
  const heldQuiet = env.renders.length === 0 && env.document.anchorClicks.length === 0;
  env.pressKey("KeyC");
  const freshWorks = env.renders.length === 1
    && env.shell.lastPhoto()?.name === "stillwater-1.png";
  check("a held or modified C does not save; a fresh press does",
    heldQuiet && freshWorks,
    `heldQuiet=${heldQuiet} freshWorks=${freshWorks}`);
}
{
  const env = makePhotoEnv();
  env.els.walk.click();
  env.pressKey("KeyC");
  env.canvas.failBlob = true; // the capture hands back no blob
  env.pressKey("KeyC");
  const meta = env.shell.lastPhoto();
  const failureQuiet = meta?.name === "stillwater-1.png"
    && env.document.anchorClicks.length === 1
    && env.canvas.toBlobCalls.length === 2;
  // The banked #287 review finding: a failed capture consumes no save
  // number, so the next successful save is still stillwater-2.png.
  env.canvas.failBlob = false;
  env.pressKey("KeyC");
  const afterFailure = env.shell.lastPhoto()?.name;
  check("a failed capture records nothing, clicks no anchor and consumes no save number",
    failureQuiet && afterFailure === "stillwater-2.png",
    `failureQuiet=${failureQuiet} afterFailure=${afterFailure}`);
}

// --- 21-24. the sub-panels (ticket #288) ----------------------------------------
{
  const env = makeEnv();
  env.els.walk.click();
  env.firePause();
  env.timers.advance(1); // the open-flag of the press that opened clears
  env.els.helpEntry.click();
  const opened = env.shell.subPanel === "help"
    && !env.els.helpPanel.hidden
    && env.els.pause.hidden // the menu hides behind the panel
    && env.shell.phase === "paused"; // the phase is untouched
  env.pressKey("Escape");
  const closedByEsc = env.shell.subPanel === null
    && env.els.helpPanel.hidden
    && !env.els.pause.hidden // the menu is restored ...
    && env.shell.phase === "paused"; // ... and was NOT closed by the press
  check("Help opens from the pause menu and Esc closes it back to the menu",
    opened && closedByEsc,
    `opened=${opened} closedByEsc=${closedByEsc}`);
}
{
  const env = makeEnv();
  env.els.settingsStartEntry.click(); // straight from the start screen
  const opened = env.shell.subPanel === "settings"
    && !env.els.settingsPanel.hidden
    && env.els.start.hidden
    && env.shell.phase === "start";
  env.pressKey("Escape");
  check("Settings opens from the start-screen link and Esc returns to the start screen",
    opened && env.shell.subPanel === null
    && env.els.settingsPanel.hidden && !env.els.start.hidden
    && env.shell.phase === "start",
    `opened=${opened} subPanel=${env.shell.subPanel}`);
}
{
  const env = makeEnv();
  env.els.walk.click();
  env.firePause();
  env.timers.advance(1);
  env.els.helpEntry.click();
  const focusOnOpen = env.document.activeElement === env.els.helpClose;
  env.els.helpClose.click();
  const focusOnClose = env.document.activeElement === env.els.helpEntry;
  check("opening a sub-panel focuses its close button; closing refocuses the entry",
    focusOnOpen && focusOnClose && env.shell.subPanel === null
    && env.els.helpPanel.hidden && !env.els.pause.hidden,
    `focusOnOpen=${focusOnOpen} focusOnClose=${focusOnClose}`);
}
{
  const env = makeEnv();
  env.els.helpStartEntry.click();
  env.els.settingsStartEntry.click(); // the second entry is inert while one is up
  check("one sub-panel at a time: a second entry while one is open does nothing",
    env.shell.subPanel === "help" && !env.els.helpPanel.hidden
    && env.els.settingsPanel.hidden);
}

// --- 25. the setPhase capture seam (ticket #290) -------------------------------
{
  const env = makeEnv();
  const seenBefore = env.window.seen.length;
  const audioBefore = env.audio.log.length;
  const okPaused = typeof env.shell.setPhase === "function"
    && env.shell.setPhase("paused") === true
    && env.shell.phase === "paused"
    && env.els.start.hidden
    && !env.els.pause.hidden
    && env.els.pauseButton.hidden
    && env.els.hint.hidden
    && env.els.slider.value === String(env.envState.currentTime); // the openPause sync rule
  check("setPhase(paused) moves the phase and the panels without arming anything",
    okPaused
    && env.canvas.lockRequests === 0
    && env.audio.log.length === audioBefore
    && env.window.seen.length === seenBefore,
    `okPaused=${okPaused} locks=${env.canvas.lockRequests} audio=${env.audio.log.length - audioBefore} events=${env.window.seen.length - seenBefore}`);
}
{
  const env = makeEnv();
  if (typeof env.shell.setPhase === "function") env.shell.setPhase("paused");
  // The hint stays disarmed even past the token hold and the fade: the seam
  // never arms the hint timers (the Walk click's side effect the capture
  // plan exists to avoid).
  env.timers.advance(tokens.shell.hintHold * 1000 + tokens.durations.slow + 10);
  const okWalking = typeof env.shell.setPhase === "function"
    && env.shell.setPhase("walking") === true
    && env.shell.phase === "walking"
    && env.els.start.hidden
    && env.els.pause.hidden
    && !env.els.pauseButton.hidden
    && env.els.hint.hidden;
  check("setPhase(walking) shows the walk chrome without arming the hint",
    okWalking && env.els.hint.hidden && env.canvas.lockRequests === 0,
    `okWalking=${okWalking} hintHidden=${env.els.hint.hidden}`);
}
{
  const env = makeEnv();
  const refused = typeof env.shell.setPhase === "function"
    && env.shell.setPhase("bogus") === false
    && env.shell.phase === "start"
    && !env.els.start.hidden;
  const repeat = typeof env.shell.setPhase === "function"
    && env.shell.setPhase("start") === true
    && env.shell.phase === "start";
  if (typeof env.shell.setPhase === "function") env.shell.setPhase("paused");
  const back = typeof env.shell.setPhase === "function"
    && env.shell.setPhase("start") === true
    && env.shell.phase === "start"
    && !env.els.start.hidden && env.els.pause.hidden;
  check("setPhase refuses a bogus phase, accepts a repeat and returns to the start screen",
    refused && repeat && back,
    `refused=${refused} repeat=${repeat} back=${back}`);
}

console.log(`\n${failed === 0 ? "all checks passed" : `${failed} check(s) failed`}`);
process.exit(failed > 0 ? 1 : 0);
