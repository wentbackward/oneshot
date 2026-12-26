#!/usr/bin/env node
// ================================================================
// Tests — the walk session (ticket #284, fix round): pointer-lock
// denials, pause episodes and held keys.
//
// The session module (stillwater/src/controls.js) is pure: no three.js,
// no globals. createWalkControls binds the DOM surfaces handed to it, so
// this suite drives the whole state machine with doubles — a canvas that
// denies the lock, a document without pointer lock, a window that
// records events. Hermetic: no network, no browser.
//
// Pins (fix round MF1, MF2, SF1 and the drag-hijack nit):
//  1. a denied lock request does not latch the fallback: the next click
//     retries it (MF1);
//  2. a rejected promise and its pointerlockerror event count as ONE
//     denial per request (MF1);
//  3. repeated denials past the counted bound latch drag-look, and the
//     clicks stop asking (MF1);
//  4. a granted lock resets the denial count (MF1);
//  5. a synchronously throwing lock call counts as a denial, not a crash (MF1);
//  6. a canvas without the lock API boots in drag-look and never asks (MF1);
//  7. a plain click asks for the lock, but a click that ends a dragged look
//     does not hijack into it (fix-round nit);
//  8. a lock-less session pauses once per episode, and the shell's resume
//     seam reopens the cycle (MF2);
//  9. a movement key and a canvas mousedown also close the pause episode (MF2);
// 10. within one locked episode the Esc keydown, the lock release and the
//     blur collapse into a single pause event; re-capture pauses again (MF2);
// 11. blur releases every held key: the walker cannot self-walk on return (SF1);
// 12. hiding the tab releases the held keys, and keys register again after (SF1);
// 13. an internal resume transition emits the resume seam once per episode;
//     a closed episode emits nothing (review #285 MF1).
// 14. (banked #284 on #286, fixed under #287) the stale drag dies with the
//     gesture: a blur, a pointerleave off the canvas or a hidden tab ends a
//     drag whose mouseup was lost, and the next move without a button held
//     no longer turns the look.
//
// Run: node tests/controls.test.mjs
// ================================================================
import {
  createWalkControls, LOCK_DENIAL_LATCH_AT, RESUME_EVENT, PAUSE_EVENT,
} from "../stillwater/src/controls.js";

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

// --- the doubles --------------------------------------------------------------
const makeBus = () => {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of listeners.get(event.type) ?? []) fn(event);
      return true;
    },
  };
};

class FakeEvent {
  constructor(type) { this.type = type; }
}

// lockMode selects what the canvas's requestPointerLock does:
//  'grant'       the lock lands (pointerlockchange fires);
//  'deny-event'  the classic denial: the pointerlockerror event only;
//  'reject-event' a rejected promise AND the error event (both signals);
//  'reject-only' a rejected promise, no event;
//  'throw'       the call throws synchronously;
//  'absent'      the canvas has no requestPointerLock at all.
const makeEnv = (lockMode = "grant") => {
  const win = makeBus();
  const seen = [];
  const window = {
    addEventListener: win.addEventListener,
    Event: FakeEvent,
    dispatchEvent: (event) => { seen.push(event); return win.dispatchEvent(event); },
  };
  const docBus = makeBus();
  const document = {
    addEventListener: docBus.addEventListener,
    dispatchEvent: docBus.dispatchEvent,
    pointerLockElement: null,
    visibilityState: "visible",
  };
  const canvasBus = makeBus();
  const canvas = {
    addEventListener: canvasBus.addEventListener,
    dispatchEvent: canvasBus.dispatchEvent,
  };
  const env = {
    window, document, canvas, seen, lockMode,
    lockRequests: 0,
    releaseLock() {
      document.pointerLockElement = null;
      document.dispatchEvent({ type: "pointerlockchange" });
    },
  };
  if (lockMode !== "absent") {
    canvas.requestPointerLock = () => {
      env.lockRequests += 1;
      switch (env.lockMode) {
        case "grant":
          document.pointerLockElement = canvas;
          document.dispatchEvent({ type: "pointerlockchange" });
          return Promise.resolve();
        case "deny-event":
          document.dispatchEvent({ type: "pointerlockerror" });
          return undefined;
        case "reject-event":
          document.dispatchEvent({ type: "pointerlockerror" });
          return Promise.reject(new Error("denied"));
        case "reject-only":
          return Promise.reject(new Error("denied"));
        case "throw":
          throw new Error("denied");
        default:
          throw new Error(`unknown lockMode ${env.lockMode}`);
      }
    };
  }
  return env;
};

const key = (env, type, code) => env.window.dispatchEvent({ type, code });
const esc = (env) => key(env, "keydown", "Escape");
const mouseDown = (env, x = 10, y = 10) =>
  env.canvas.dispatchEvent({ type: "mousedown", button: 0, clientX: x, clientY: y });
const mouseUp = (env) => env.window.dispatchEvent({ type: "mouseup" });
const click = (env) => env.canvas.dispatchEvent({ type: "click" });
const pauseCountOf = (env) => env.seen.filter((e) => e.type === PAUSE_EVENT).length;
// Let pending promise rejections settle before asserting on the count.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// --- 1-6. MF1: denials retry; only persistent denial or a missing API latches --
{
  const env = makeEnv("deny-event");
  const controls = createWalkControls(env);
  click(env);
  check("a denied lock leaves the fallback unlatched",
    !controls.dragLook && !controls.locked,
    `dragLook=${controls.dragLook}`);
  click(env);
  check("the next click retries the lock after a transient denial",
    env.lockRequests === 2 && !controls.dragLook,
    `requests=${env.lockRequests} dragLook=${controls.dragLook}`);
}
{
  const env = makeEnv("reject-event");
  const controls = createWalkControls(env);
  click(env);
  click(env);
  await settle();
  check("a rejected promise and its error event count as one denial per request",
    !controls.dragLook && env.lockRequests === 2,
    `dragLook=${controls.dragLook} requests=${env.lockRequests}`);
  click(env);
  await settle();
  check("denials past the counted bound latch drag-look and the clicks stop asking",
    controls.dragLook && env.lockRequests === LOCK_DENIAL_LATCH_AT,
    `dragLook=${controls.dragLook} requests=${env.lockRequests}`);
  click(env);
  check("a latched session never asks again",
    env.lockRequests === LOCK_DENIAL_LATCH_AT,
    `requests=${env.lockRequests}`);
}
{
  const env = makeEnv("deny-event");
  const controls = createWalkControls(env);
  click(env);
  click(env); // two denials, below the bound
  env.lockMode = "grant";
  click(env); // the lock lands
  check("the granted lock reports locked", controls.locked, "");
  env.releaseLock();
  check("the lock release opens a pause episode",
    controls.pauseEvents === 1 && !controls.locked,
    `pauseEvents=${controls.pauseEvents}`);
  env.lockMode = "deny-event";
  click(env); // a fresh denial after the reset
  check("a granted lock reset the denial count: one fresh denial does not latch",
    !controls.dragLook && env.lockRequests === 4,
    `dragLook=${controls.dragLook} requests=${env.lockRequests}`);
}
{
  const env = makeEnv("throw");
  const controls = createWalkControls(env);
  let crashed = false;
  try {
    click(env);
    click(env);
    click(env);
  } catch (err) {
    crashed = true;
  }
  check("a synchronously throwing lock call counts as a denial, not a crash",
    !crashed && controls.dragLook && env.lockRequests === LOCK_DENIAL_LATCH_AT,
    `crashed=${crashed} dragLook=${controls.dragLook}`);
}
{
  const env = makeEnv("absent");
  const controls = createWalkControls(env);
  check("a canvas without the lock API boots in drag-look",
    controls.dragLook === true, `dragLook=${controls.dragLook}`);
  click(env);
  check("the drag-look session never asks for the lock",
    env.lockRequests === 0, `requests=${env.lockRequests}`);
}

// --- 7. the hijack nit: a drag-ending click does not capture the mouse ---------
{
  const env = makeEnv("grant");
  const controls = createWalkControls(env);
  mouseDown(env);
  mouseUp(env);
  click(env);
  check("a plain click asks for pointer lock",
    controls.locked && env.lockRequests === 1,
    `locked=${controls.locked} requests=${env.lockRequests}`);
  env.releaseLock();
  mouseDown(env, 10, 10);
  env.window.dispatchEvent({ type: "mousemove", clientX: 130, clientY: 10, movementX: 0, movementY: 0 });
  mouseUp(env);
  click(env);
  check("a click that ends a dragged look does not hijack into pointer lock",
    !controls.locked && env.lockRequests === 1,
    `locked=${controls.locked} requests=${env.lockRequests}`);
  check("the drag itself turned the look",
    controls.input.lookX === 120 && !controls.dragging,
    `lookX=${controls.input.lookX} dragging=${controls.dragging}`);
}

// --- 8-9. MF2: pause episodes repeat across a lock-less session ----------------
{
  const env = makeEnv("absent");
  const controls = createWalkControls(env);
  esc(env);
  esc(env);
  check("a lock-less session fires one pause per episode, not per session",
    pauseCountOf(env) === 1 && controls.pauseEvents === 1,
    `seen=${pauseCountOf(env)} counter=${controls.pauseEvents}`);
  env.window.dispatchEvent(new FakeEvent(RESUME_EVENT));
  esc(env);
  check("the shell's resume seam closes the episode: the next Esc pauses again",
    pauseCountOf(env) === 2 && controls.pauseEvents === 2,
    `seen=${pauseCountOf(env)} counter=${controls.pauseEvents}`);
}
{
  const env = makeEnv("absent");
  const controls = createWalkControls(env);
  esc(env);
  key(env, "keydown", "KeyW");
  check("a movement key registers as walking and closes the episode",
    controls.input.forward === true, `forward=${controls.input.forward}`);
  key(env, "keyup", "KeyW");
  esc(env);
  check("after a walk resume the next Esc pauses again",
    pauseCountOf(env) === 2, `seen=${pauseCountOf(env)}`);
  mouseDown(env);
  esc(env);
  check("after a canvas resume the next Esc pauses again",
    pauseCountOf(env) === 3, `seen=${pauseCountOf(env)}`);
}

// --- 10. MF2: one locked episode collapses Esc, unlock and blur ---------------
{
  const env = makeEnv("grant");
  const controls = createWalkControls(env);
  mouseDown(env);
  mouseUp(env);
  click(env);
  check("the click captured the mouse", controls.locked, `locked=${controls.locked}`);
  esc(env);
  check("Esc under lock opens the pause episode",
    pauseCountOf(env) === 1 && controls.pauseEvents === 1,
    `seen=${pauseCountOf(env)}`);
  env.releaseLock();
  env.window.dispatchEvent({ type: "blur" });
  check("the lock release and the blur collapse into the same pause event",
    pauseCountOf(env) === 1 && !controls.locked,
    `seen=${pauseCountOf(env)} locked=${controls.locked}`);
  mouseDown(env);
  mouseUp(env);
  click(env);
  check("the resume click re-captured the mouse", controls.locked, `locked=${controls.locked}`);
  env.window.dispatchEvent({ type: "mousemove", clientX: 5, clientY: 5, movementX: 40, movementY: -10 });
  check("locked look rides the raw movement deltas",
    controls.input.lookX === 40 && controls.input.lookY === -10,
    `lookX=${controls.input.lookX} lookY=${controls.input.lookY}`);
  esc(env);
  check("Esc after re-capture pauses again",
    pauseCountOf(env) === 2 && controls.pauseEvents === 2,
    `seen=${pauseCountOf(env)}`);
}

// --- 11-12. SF1: blur and tab-hide release held keys --------------------------
{
  const env = makeEnv("absent");
  const controls = createWalkControls(env);
  key(env, "keydown", "KeyW");
  key(env, "keydown", "KeyD");
  check("held keys register before the blur",
    controls.input.forward === true && controls.input.right === true,
    `forward=${controls.input.forward} right=${controls.input.right}`);
  env.window.dispatchEvent({ type: "blur" });
  check("blur releases every held key: the walker cannot self-walk on return",
    !controls.input.forward && !controls.input.back
    && !controls.input.left && !controls.input.right,
    JSON.stringify({ ...controls.input, lookX: undefined, lookY: undefined }));
}
{
  const env = makeEnv("absent");
  const controls = createWalkControls(env);
  key(env, "keydown", "KeyW");
  env.document.visibilityState = "hidden";
  env.document.dispatchEvent({ type: "visibilitychange" });
  check("hiding the tab releases the held keys",
    controls.input.forward === false, `forward=${controls.input.forward}`);
  env.document.visibilityState = "visible";
  env.document.dispatchEvent({ type: "visibilitychange" });
  key(env, "keydown", "KeyW");
  check("keys still register after the tab returns",
    controls.input.forward === true, `forward=${controls.input.forward}`);
}

// --- 13. the resume seam: one emit per episode close (review #285 MF1) -------------
{
  const env = makeEnv("absent");
  createWalkControls(env);
  let resumeSeen = 0;
  env.window.addEventListener(RESUME_EVENT, () => { resumeSeen += 1; });
  key(env, "keydown", "KeyW");
  check("a resume transition with no open episode emits no resume event",
    resumeSeen === 0, `seen=${resumeSeen}`);
  esc(env);
  key(env, "keydown", "KeyW");
  key(env, "keydown", "KeyS");
  check("closing an open episode emits exactly one resume, however many gestures follow",
    resumeSeen === 1, `seen=${resumeSeen}`);
}

// --- 14. the stale drag: blur, pointerleave and a hidden tab end it ------------
{
  // A lost mouseup: the pointer was released outside the window, so no
  // mouseup ever reaches the page. The blur is the signal that ends it.
  const env = makeEnv("absent");
  const controls = createWalkControls(env);
  mouseDown(env);
  env.window.dispatchEvent({ type: "mousemove", clientX: 40, clientY: 10, movementX: 0, movementY: 0 });
  env.window.dispatchEvent({ type: "blur" });
  const dragEnded = !controls.dragging;
  env.window.dispatchEvent({ type: "mousemove", clientX: 90, clientY: 10, movementX: 0, movementY: 0 });
  check("a blur ends a drag whose mouseup was lost, and the next move does not turn the look",
    dragEnded && controls.input.lookX === 30,
    `dragging=${controls.dragging} lookX=${controls.input.lookX}`);
}
{
  const env = makeEnv("absent");
  const controls = createWalkControls(env);
  mouseDown(env);
  env.window.dispatchEvent({ type: "mousemove", clientX: 40, clientY: 10, movementX: 0, movementY: 0 });
  env.canvas.dispatchEvent({ type: "pointerleave" });
  const dragEnded = !controls.dragging;
  env.window.dispatchEvent({ type: "mousemove", clientX: 90, clientY: 10, movementX: 0, movementY: 0 });
  check("leaving the canvas ends the drag: the next move does not turn the look",
    dragEnded && controls.input.lookX === 30,
    `dragging=${controls.dragging} lookX=${controls.input.lookX}`);
}
{
  const env = makeEnv("absent");
  const controls = createWalkControls(env);
  mouseDown(env);
  env.window.dispatchEvent({ type: "mousemove", clientX: 40, clientY: 10, movementX: 0, movementY: 0 });
  env.document.visibilityState = "hidden";
  env.document.dispatchEvent({ type: "visibilitychange" });
  const dragEnded = !controls.dragging;
  env.document.visibilityState = "visible";
  env.document.dispatchEvent({ type: "visibilitychange" });
  env.window.dispatchEvent({ type: "mousemove", clientX: 90, clientY: 10, movementX: 0, movementY: 0 });
  check("hiding the tab ends the drag: the next move does not turn the look",
    dragEnded && controls.input.lookX === 30,
    `dragging=${controls.dragging} lookX=${controls.input.lookX}`);
}
{
  // The healthy path stands: a drag with its mouseup still turns the look
  // until the button releases.
  const env = makeEnv("absent");
  const controls = createWalkControls(env);
  mouseDown(env);
  env.window.dispatchEvent({ type: "mousemove", clientX: 40, clientY: 10, movementX: 0, movementY: 0 });
  const turning = controls.dragging && controls.input.lookX === 30;
  mouseUp(env);
  env.window.dispatchEvent({ type: "mousemove", clientX: 90, clientY: 10, movementX: 0, movementY: 0 });
  check("a drag with its mouseup turns the look until the button releases",
    turning && !controls.dragging && controls.input.lookX === 30,
    `turning=${turning} lookX=${controls.input.lookX}`);
}

if (failed) console.error(`${failed} check(s) failed`);
else console.log("controls.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;
