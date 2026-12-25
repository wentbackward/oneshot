// stillwater/src/shell.js — the product shell: start screen, pause menu,
// in-world hint, full screen and the audio port (ticket 286).
//
// Pure ES module: no three.js, no globals touched at import. The DOM
// surfaces arrive as arguments, so the tests drive the whole state machine
// with doubles (tests/shell.test.mjs), including the composite runs that
// wire the real controls.js on the same surfaces.
//
// The three phases:
//  "start"   — the start panel is up; the walk is gated (the frame loop
//              reads `phase` and steps the walker only while "walking");
//  "walking" — the panel is hidden; Esc, blur and pointer-lock loss arrive
//              from controls.js as the pause event and open the menu;
//  "paused"  — the menu is up over the dim layer; the walk is frozen and
//              audio is suspended.
//
// The pause-trigger scoping (the ticket's rule): the pause event, blur and
// pointer-lock loss act ONLY while the walk is active. On the start screen
// — and after Restart — the shell ignores them, so the menu never opens
// over the start panel and Resume never re-locks for a walk that never
// began. controls.js maps blur and lock-loss onto the same pause event, so
// one scoped listener covers all three triggers.
//
// Two ordering mechanisms keep one Esc press from toggling twice; both are
// pinned by the composite tests:
//  1. the resume transition lands WITH the closing press. closeMenu
//     dispatches stillwater:resume synchronously. The scene creates the
//     controls BEFORE the shell, so for one keydown the controls' pause
//     episode fires before the shell's own Escape handler runs — a resume
//     dispatched from the shell's handler cannot be re-armed by the
//     controls' key listener in the same press. (An earlier revision
//     deferred the dispatch to a zero-delay timer; a stalled frame could
//     then starve the timer and swallow the next press. The synchronous
//     form has no such window — see docs/DECISIONS.md.)
//  2. the press that OPENS the menu does not close it. openPause raises an
//     open-flag the Esc handler honours for the remainder of the current
//     event; the flag clears on a zero-delay timer, long before the next
//     press.
//
// The audio port (ticket 285, the sound ticket): every sound call routes
// through the injected port { resume, pause, status }. Walk, Resume and
// Esc-close resume it; opening the menu suspends it. The sound module's
// own visibilitychange handler resumes the context when the tab becomes
// visible; the guard below re-suspends it right after — in a microtask, so
// it lands after that resume — whenever the menu is open or the walk is
// inactive. Until the sound module lands, scene.js injects the silent port
// (createSilentAudio) and the debug hook's attachAudio seam swaps the real
// one in; see docs/DECISIONS.md.

import { PAUSE_EVENT, RESUME_EVENT } from "./controls.js";
import { tokens } from "./design/tokens.js";

// The port the shell ships with until the sound module attaches: no
// AudioContext exists, nothing plays, and every call is a safe no-op. The
// status "silent" is the sound ticket's own word for this state.
export function createSilentAudio() {
  return {
    resume() {},
    pause() {},
    status: () => "silent",
  };
}

const HINT_HOLD_MS = tokens.shell.hintHold * 1000;
const HINT_FADE_MS = tokens.durations.slow;

export function createShell(options) {
  const {
    document, window, canvas,
    startPanel, pausePanel, hint, pauseButton,
    walkButton, resumeButton, restartButton,
    slider = null, getTime = null,
    audio, onRestart,
    timers = globalThis,
  } = options;

  let phase = "start";
  // The open-flag of mechanism 2: set while the menu-opening runs, so the
  // same key press's Esc handler does not immediately close it again.
  let openedThisTurn = false;
  let hintHoldTimer = 0;
  let hintFadeTimer = 0;

  // --- the pointer lock: requested on Walk, Resume and Esc-close; a denial
  // is silent (the drag-look fallback and the canvas click remain, both
  // owned by controls.js).
  const requestLock = () => {
    try {
      const request = canvas.requestPointerLock();
      if (request && typeof request.catch === "function") request.catch(() => {});
    } catch {
      // The synchronous denial: the world stays usable without the lock.
    }
  };

  // The resume transition (mechanism 1): dispatched with the closing press
  // itself — see the header. No timer: a stalled frame cannot starve it and
  // swallow the next press.
  const closePauseEpisode = () => {
    window.dispatchEvent(new window.Event(RESUME_EVENT));
  };

  // --- the hint: whole for the token hold, faded over durations.slow, then
  // hidden. A re-Walk re-arms both timers from scratch.
  const disarmHint = () => {
    timers.clearTimeout(hintHoldTimer);
    timers.clearTimeout(hintFadeTimer);
    hint.classList.remove("fading");
    hint.hidden = true;
  };
  const armHint = () => {
    timers.clearTimeout(hintHoldTimer);
    timers.clearTimeout(hintFadeTimer);
    hint.classList.remove("fading");
    hint.hidden = false;
    hintHoldTimer = timers.setTimeout(() => {
      hint.classList.add("fading");
      hintFadeTimer = timers.setTimeout(() => { hint.hidden = true; }, HINT_FADE_MS);
    }, HINT_HOLD_MS);
  };

  // --- the phase transitions -------------------------------------------------
  const beginWalk = () => {
    if (phase !== "start") return;
    phase = "walking";
    startPanel.hidden = true;
    pausePanel.hidden = true;
    pauseButton.hidden = false;
    armHint();
    // Restart is neither Resume nor Esc-close: Walk always resumes, so a
    // second walk never leaves the context suspended.
    audio.resume();
    requestLock();
    // An Esc on the start screen opened a pause episode controls.js never
    // reported anywhere (the scoping rule dropped it); close it here so the
    // first Esc of the walk opens the menu. A click context: no key event
    // is in flight, so the transition needs no deferral.
    window.dispatchEvent(new window.Event(RESUME_EVENT));
  };

  const openPause = () => {
    if (phase !== "walking") return; // the scoping rule: walk-active only
    phase = "paused";
    pausePanel.hidden = false;
    pauseButton.hidden = true;
    // The menu owns the time slider while it is up: sync it to the engine's
    // target so the [/] keys of the walk and the slider never disagree.
    if (slider && getTime) slider.value = String(getTime());
    // The hint belongs to the walk; the menu replaces it.
    disarmHint();
    resumeButton.focus();
    audio.pause();
    // Mechanism 2: this press's Esc handler must not close what it opened.
    openedThisTurn = true;
    timers.setTimeout(() => { openedThisTurn = false; }, 0);
  };

  const closeMenu = () => {
    if (phase !== "paused") return;
    phase = "walking";
    pausePanel.hidden = true;
    pauseButton.hidden = false;
    audio.resume();
    // Resume and Esc-close both call canvas.requestPointerLock(); a refusal
    // leaves the canvas click and the drag-look fallback (controls.js).
    requestLock();
    closePauseEpisode();
  };

  const restart = () => {
    if (phase === "start") return;
    // The scene resets the walker to the boot pose and the time to the boot
    // default here, without a page reload (STANDARDS §4.1.2).
    onRestart();
    phase = "start";
    pausePanel.hidden = true;
    startPanel.hidden = false;
    pauseButton.hidden = true;
    disarmHint();
    // Audio: the port is not touched here — Restart calls neither resume
    // nor pause. But the episode-close event below is also the sound
    // ticket's resume seam (scene.js listens for it), so the bed audibly
    // resumes on the start screen after a restart. That composition is
    // pinned from both sides and recorded in docs/DECISIONS.md; the
    // volume binding (ticket 288) owns any future change to it.
    window.dispatchEvent(new window.Event(RESUME_EVENT));
    walkButton.focus();
  };

  // --- the controls ----------------------------------------------------------
  walkButton.addEventListener("click", beginWalk);
  resumeButton.addEventListener("click", closeMenu);
  restartButton.addEventListener("click", restart);
  // The touch-screen pause button (STANDARDS §4.1.2): visible only during
  // the walk, and only then does it act.
  pauseButton.addEventListener("click", () => {
    if (phase === "walking") openPause();
  });

  // The pause event: blur and pointer-lock loss arrive as this same event
  // (controls.js); the scoping rule lives in openPause.
  window.addEventListener(PAUSE_EVENT, () => {
    if (phase === "walking") openPause();
  });

  window.addEventListener("keydown", (event) => {
    if (event.code === "Escape") {
      // Mechanism 2: the press that opened the menu does not close it.
      if (openedThisTurn) return;
      if (phase === "paused") closeMenu();
      return;
    }
    // Full screen (STANDARDS §4.3): F toggles it; the browser chords that
    // belong to the OS or the browser (Ctrl/Cmd/Alt + F) pass through.
    if (event.code === "KeyF" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      toggleFullscreen();
    }
  });

  // The visibility guard: the sound ticket resumes the context on
  // visibilitychange-to-visible by itself. That resume must not restart
  // audio over the open menu — or on the start screen, where no walk runs.
  // The microtask lands after every synchronous listener of the event, so
  // the shell's suspend always follows the sound module's resume.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    queueMicrotask(() => {
      if (phase !== "walking") audio.pause();
    });
  });

  const toggleFullscreen = () => {
    try {
      const request = document.fullscreenElement
        ? document.exitFullscreen?.()
        : document.documentElement?.requestFullscreen?.();
      // A refusal (headless frames, missing activation) is silent: the
      // product works without full screen.
      if (request && typeof request.catch === "function") request.catch(() => {});
    } catch {
      // The synchronous refusal: nothing to undo.
    }
  };

  return {
    get phase() { return phase; },
    beginWalk,
    openPause,
    closeMenu,
    restart,
    toggleFullscreen,
  };
}