// stillwater/src/controls.js — the walk session: keys, pointer lock and
// pause episodes (ticket 284, fix round).
//
// Pure ES module: no three.js, no globals touched at import. The DOM
// surfaces the session binds to arrive as arguments, so tests drive the
// whole state machine with doubles (tests/controls.test.mjs): a canvas
// that denies the lock, a document without pointer lock, a window that
// records events.
//
// The fix round moved three behaviours here out of scene.js:
//  MF1 — a pointer-lock denial no longer latches the drag fallback for
//    the session. Denials are counted; the next click retries the lock;
//    only a missing API or LOCK_DENIAL_LATCH_AT consecutive denials latch
//    drag-look, and a granted lock resets the count. One denial counts
//    per request even when the promise rejection and the pointerlockerror
//    event both report it.
//  MF2 — the pause guard ends with the episode, not with the lock. One
//    stillwater:pause per episode; the episode closes on a resume
//    transition — a re-lock is not enough on its own, so a movement
//    keydown, a canvas mousedown or the shell's stillwater:resume (the
//    ticket 286 menu's Resume button) all close it. Closing an open
//    episode emits stillwater:resume once (review ticket 285 MF1), so the
//    sound bed lifts with the episode; ticket 286's Resume button rides the
//    same event. A lock-less session pauses on every Esc across a resume,
//    as STANDARDS §4.3 requires.
//  SF1 — blur and tab-hide release the held keys, so the walker never
//    self-walks when the window returns.
// Ticket 287 (banked 284 SHOULD): a stale drag dies with the gesture —
//    blur, a pointerleave off the canvas and a hidden tab all end a drag
//    whose mouseup was lost, so the next move without a button held never
//    turns the look.
// Plus the fix-round nit: a click that ends a dragged look which moved
// further than DRAG_LOCK_TOLERANCE_PX does not hijack into pointer lock.

export const MOVE_KEYS = Object.freeze({
  KeyW: "forward", KeyS: "back", KeyA: "left", KeyD: "right",
});
export const PAUSE_EVENT = "stillwater:pause";
// The shell's resume seam (ticket 286): closing the pause menu resumes play.
export const RESUME_EVENT = "stillwater:resume";
// A drag that moved further than this is a look gesture, not a click: the
// click that ends it must not capture the mouse (fix-round nit).
export const DRAG_LOCK_TOLERANCE_PX = 6;
// Consecutive lock denials that count as "the lock is unavailable here":
// below this bound the next click retries the request (fix round MF1).
export const LOCK_DENIAL_LATCH_AT = 3;

export function createWalkControls({ canvas, document, window }) {
  // One mutable input bag the frame loop drains: no allocation per frame.
  // The look deltas accumulate between frames (mousemove fires per event);
  // the walk step consumes them and the loop zeroes them after.
  const input = {
    forward: false, back: false, left: false, right: false, lookX: 0, lookY: 0,
  };

  let pointerLocked = false;
  let dragging = false;
  let lastClientX = 0;
  let lastClientY = 0;
  let dragMovedPx = 0;

  // MF1: the lock request, its denial counting and the drag fallback. The
  // fallback (STANDARDS §4.3: the product works without pointer lock) is
  // what drag-look always was — holding the left button and moving rotates
  // the look with the normal cursor — and it runs through the independent
  // mousedown path, so a denied request costs nothing.
  const lockApiPresent = typeof canvas.requestPointerLock === "function";
  let dragLookAvailable = !lockApiPresent;
  let lockDenials = 0;
  let denialPending = false;

  // MF2: one pause event per episode; the episode closes on a resume
  // transition (movement key, canvas mousedown, shell resume).
  let pauseEpisodeOpen = false;
  let pauseCount = 0;

  const firePause = () => {
    if (pauseEpisodeOpen) return;
    pauseEpisodeOpen = true;
    pauseCount += 1;
    window.dispatchEvent(new window.Event(PAUSE_EVENT));
  };
  const closePauseEpisode = () => {
    if (!pauseEpisodeOpen) return;
    pauseEpisodeOpen = false;
    // The resume seam (review ticket 285 MF1): closing an open episode is
    // the product's own resume transition, announced once. Idempotent — a
    // closed episode emits nothing — and ticket 286's Resume button rides the
    // same event.
    window.dispatchEvent(new window.Event(RESUME_EVENT));
  };

  // One denial per request: the promise rejection and the pointerlockerror
  // event can both report the same failure; the first reporter counts.
  const noteLockDenial = () => {
    if (!denialPending) return;
    denialPending = false;
    lockDenials += 1;
    if (lockDenials >= LOCK_DENIAL_LATCH_AT) dragLookAvailable = true;
  };

  canvas.addEventListener("click", () => {
    if (pointerLocked || dragLookAvailable) return;
    // The click that ends a dragged look is not a capture gesture.
    if (dragMovedPx > DRAG_LOCK_TOLERANCE_PX) return;
    denialPending = true;
    let request;
    try {
      request = canvas.requestPointerLock();
    } catch (err) {
      noteLockDenial();
      return;
    }
    if (request && typeof request.catch === "function") request.catch(noteLockDenial);
  });

  document.addEventListener("pointerlockchange", () => {
    pointerLocked = document.pointerLockElement === canvas;
    if (pointerLocked) {
      // A landed lock clears the denial record: the lock works here.
      lockDenials = 0;
      denialPending = false;
    } else {
      firePause();
    }
  });
  document.addEventListener("pointerlockerror", noteLockDenial);

  // SF1: held keys die with the window focus — alt-tabbing away with W
  // held must not leave the walker walking on return.
  const releaseKeys = () => {
    input.forward = false;
    input.back = false;
    input.left = false;
    input.right = false;
  };

  // The stale drag (banked 284, fixed under 287): a mouseup lost outside
  // the window leaves the drag latched until the next pointer event, and the
  // walker keeps looking on a move with no button held. Blur, a pointerleave
  // off the canvas and a hidden tab end the drag alongside releaseKeys.
  const clearDrag = () => {
    dragging = false;
    dragMovedPx = 0;
  };

  window.addEventListener("keydown", (event) => {
    const slot = MOVE_KEYS[event.code];
    if (slot) {
      input[slot] = true;
      // Walking is a resume gesture: it closes an open pause episode.
      closePauseEpisode();
    }
    // Esc pauses (STANDARDS §4.1.2). Under pointer lock the browser also
    // releases the lock and pointerlockchange fires; the episode guard
    // keeps one event per episode. Without a lock this is the only pause
    // path.
    if (event.code === "Escape") firePause();
  });
  window.addEventListener("keyup", (event) => {
    const slot = MOVE_KEYS[event.code];
    if (slot) input[slot] = false;
  });
  window.addEventListener("blur", () => {
    releaseKeys();
    clearDrag();
    firePause();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      releaseKeys();
      clearDrag();
    }
  });
  // Leaving the canvas ends a drag even when no focus is lost: the pointer
  // is gone, and a look still turning on the next move would be stale.
  canvas.addEventListener("pointerleave", clearDrag);
  window.addEventListener(RESUME_EVENT, closePauseEpisode);

  canvas.addEventListener("mousedown", (event) => {
    // Engaging the world closes an open pause episode.
    closePauseEpisode();
    if (event.button !== 0 || pointerLocked) return;
    dragging = true;
    dragMovedPx = 0;
    lastClientX = event.clientX;
    lastClientY = event.clientY;
  });
  // The dragMovedPx record outlives the mouseup on purpose: the click that
  // follows reads it (the hijack nit above). The lost-gesture paths use
  // clearDrag instead.
  window.addEventListener("mouseup", () => { dragging = false; });
  window.addEventListener("mousemove", (event) => {
    if (pointerLocked) {
      // Locked look rides the raw movement deltas: unclamped, so looking
      // never stops at the screen edge.
      input.lookX += event.movementX;
      input.lookY += event.movementY;
    } else if (dragging) {
      const dx = event.clientX - lastClientX;
      const dy = event.clientY - lastClientY;
      input.lookX += dx;
      input.lookY += dy;
      dragMovedPx += Math.abs(dx) + Math.abs(dy);
      lastClientX = event.clientX;
      lastClientY = event.clientY;
    }
  });

  return {
    input,
    get locked() { return pointerLocked; },
    get dragLook() { return dragLookAvailable; },
    get dragging() { return dragging; },
    get pauseEvents() { return pauseCount; },
  };
}