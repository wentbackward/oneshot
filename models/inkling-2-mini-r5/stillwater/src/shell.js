// stillwater/src/shell.js — the product shell: start screen, pause menu,
// in-world hint, full screen, photo mode, the Help and Settings sub-panels
// and the audio port (tickets 286, 287, 288).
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
//
// Photo mode and the save (ticket 287): P hides every [data-chrome] element
// — the walk's own chrome: the in-world hint and the HUD pause button (the
// time slider lives in the pause menu, not in a walk HUD piece). The canvas
// and the world are untouched. Entering photographs each element's hidden
// flag; leaving restores it exactly, so a hint that already faded stays
// hidden. The pause EVENT ends photo mode however the pause arrived (Esc,
// lock loss, blur): the browser can consume Esc to release the pointer lock
// and the page may then get no keydown at all, so the event is the trigger.
// C saves the current view as a PNG, inside and outside photo mode: the
// frame renders in the keydown's own task through the renderFrame port (the
// scene injects composer.render), canvas.toBlob captures it, a temporary
// download anchor clicks the object URL, and the revoke waits 1000 ms so the
// click is handled first. The save number advances in the success branch:
// a failed capture consumes no number (the banked 287 review finding). The
// last blob is retained for the debug seams
// only; the PRD stores nothing but settings, and no file goes anywhere else.
//
// The sub-panels (ticket 288): Help and Settings open from the pause menu or
// the start screen (all four entries wired here). The phase is untouched —
// start stays start, paused stays paused — so the walk stays frozen and the
// audio stays suspended while one is up. The underlying panel hides behind
// the sub-panel and is restored on close; Esc closes the sub-panel FIRST
// (the menu below it survives the press); the close button and Esc refocus
// the entry that opened the panel. One sub-panel at a time.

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
// The save's revoke delay (ticket 287's pin): the object URL lives one
// second past the click, so the download is never cancelled by an early
// revoke.
const PHOTO_REVOKE_MS = 1000;

export function createShell(options) {
  const {
    document, window, canvas,
    startPanel, pausePanel, hint, pauseButton,
    walkButton, resumeButton, restartButton,
    helpPanel = null, settingsPanel = null,
    helpEntry = null, settingsEntry = null,
    helpStartEntry = null, settingsStartEntry = null,
    helpClose = null, settingsClose = null,
    slider = null, getTime = null,
    audio, onRestart,
    renderFrame = null, urls = globalThis.URL,
    timers = globalThis,
  } = options;

  let phase = "start";
  // The open-flag of mechanism 2: set while the menu-opening runs, so the
  // same key press's Esc handler does not immediately close it again.
  let openedThisTurn = false;
  let hintHoldTimer = 0;
  let hintFadeTimer = 0;
  // Photo mode (ticket 287): the flag, the hidden-state snapshot of the
  // [data-chrome] elements taken on entry, the save counter and the last
  // photo's metadata and retained blob.
  let photoMode = false;
  let photoChrome = null;
  let photoCount = 0;
  let lastPhotoInfo = null;
  let lastPhotoData = null;
  // The sub-panel state (ticket 288): the open panel's name, the panel it
  // hides behind and the entry to refocus on close.
  let subPanel = null;
  let subUnder = null;
  let subOpener = null;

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

  // --- photo mode and the save (ticket 287) ----------------------------------
  // P hides every [data-chrome] node — the walk's own chrome. Entering
  // photographs each element's hidden flag; leaving restores it exactly, so
  // a hint that already faded stays hidden. The mode ends with the pause
  // event (openPause calls exitPhotoMode), never while a menu is open.
  // C renders through the renderFrame port in the keydown's own task, then
  // captures with canvas.toBlob, clicks a temporary download anchor and
  // revokes the object URL after PHOTO_REVOKE_MS — see the header.
  const enterPhotoMode = () => {
    if (photoMode || phase !== "walking") return; // never inside a menu
    photoMode = true;
    photoChrome = Array.from(document.querySelectorAll("[data-chrome]"))
      .map((el) => ({ el, hidden: el.hidden }));
    for (const node of photoChrome) node.el.hidden = true;
  };

  const exitPhotoMode = () => {
    if (!photoMode) return;
    photoMode = false;
    for (const node of photoChrome) node.el.hidden = node.hidden;
    photoChrome = null;
  };

  const savePhoto = () => {
    if (renderFrame) renderFrame(); // the same task as the keydown
    canvas.toBlob((blob) => {
      if (!blob) return; // a failed capture records nothing and clicks nothing
      // The save number advances with the SAVE itself, in the success branch:
      // a failed capture consumes no number, so a toBlob failure under memory
      // pressure never shifts the next filename (banked 287 review finding).
      photoCount += 1;
      const name = `stillwater-${photoCount}.png`;
      lastPhotoInfo = { type: blob.type, size: blob.size, name };
      lastPhotoData = blob;
      const url = urls.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // The revoke waits until after the click is handled.
      timers.setTimeout(() => urls.revokeObjectURL(url), PHOTO_REVOKE_MS);
    }, "image/png");
  };

  // --- the sub-panels (ticket 288) ---------------------------------------------
  // Help and Settings: the phase gate is the walk-active rule's mirror — a
  // sub-panel opens only from the start screen or the pause menu, never
  // during the walk. The underlying panel hides behind the sub-panel (the
  // dim layer stays a single one) and is restored on close; the phase is
  // untouched, so the frame loop and the audio keep their pause behaviour.
  const subPanelSpecs = [
    { name: "help", panel: helpPanel, close: helpClose, entries: [helpEntry, helpStartEntry] },
    { name: "settings", panel: settingsPanel, close: settingsClose, entries: [settingsEntry, settingsStartEntry] },
  ];
  const specFor = (entry) => subPanelSpecs.find((spec) => spec.entries.includes(entry));

  const openSubPanel = (entry) => {
    if (subPanel || phase === "walking") return; // one at a time; never in the walk
    const spec = specFor(entry);
    if (!spec || !spec.panel) return;
    subPanel = spec.name;
    subUnder = phase === "start" ? startPanel : pausePanel;
    subOpener = entry;
    subUnder.hidden = true;
    spec.panel.hidden = false;
    spec.close?.focus();
  };

  const closeSubPanel = () => {
    if (!subPanel) return;
    const spec = subPanelSpecs.find((s) => s.name === subPanel);
    if (spec?.panel) spec.panel.hidden = true;
    if (subUnder) subUnder.hidden = false;
    subOpener?.focus();
    subPanel = null;
    subUnder = null;
    subOpener = null;
  };

  for (const spec of subPanelSpecs) {
    for (const entry of spec.entries) {
      if (entry) entry.addEventListener("click", () => openSubPanel(entry));
    }
    if (spec.close) spec.close.addEventListener("click", closeSubPanel);
  }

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
    // Photo mode ends with the menu, however the pause arrived: the event
    // is the trigger, not the Esc key (the browser can consume Esc to
    // release the pointer lock). The chrome snapshot restores here, before
    // the assignments below take precedence.
    exitPhotoMode();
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
    // nor pause. The episode-close event below is the sound ticket's
    // resume seam, but scene.js lifts the bed only while the phase is
    // walking (ticket 288), so after a restart the bed stays down until
    // the walker starts again; the event still closes the pause episode.
    // Both halves are pinned and recorded in docs/DECISIONS.md.
    window.dispatchEvent(new window.Event(RESUME_EVENT));
    walkButton.focus();
  };

  // The capture seam (ticket 290): the phase machine without arming. The
  // capture plan's pause screen needs the paused phase over the frozen
  // boot pose; the Walk click would arm pointer-lock, the hint timers,
  // the AudioContext and the walker (measured ~90 s across the six
  // screens on 2026-12-25 — docs/DECISIONS.md). This seam moves the
  // phase and the panel flags the way the transition would, with none of
  // those side effects: no lock request, no hint timer, no audio call,
  // no event, no focus move. The product flow never calls it; the debug
  // hook exposes it for the capture plan and the proofs.
  const setPhase = (next) => {
    if (next !== "start" && next !== "walking" && next !== "paused") return false;
    if (next === phase) return true;
    phase = next;
    startPanel.hidden = next !== "start";
    pausePanel.hidden = next !== "paused";
    pauseButton.hidden = next !== "walking";
    disarmHint();
    // The menu owns the time slider while it is up (openPause's rule):
    // sync it so a captured pause menu never disagrees with the engine.
    if (next === "paused" && slider && getTime) slider.value = String(getTime());
    return true;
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
      // A held key auto-repeats: one press, one toggle — the banked 286
      // fix. Mechanism 2: the press that opened the menu does not close it.
      if (event.repeat || openedThisTurn) return;
      // The sub-panel eats the press first (ticket 288): Esc inside Help or
      // Settings closes the panel and leaves the menu (or the start screen)
      // below it untouched.
      if (subPanel) {
        closeSubPanel();
        return;
      }
      if (phase === "paused") closeMenu();
      return;
    }
    // The same hold guard for the shell's action keys: F, P and C act once
    // per press, never per auto-repeat. The chords that belong to the OS or
    // the browser (Ctrl/Cmd/Alt — print, copy, …) pass through.
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === "KeyF") {
      toggleFullscreen();
    } else if (event.code === "KeyP") {
      if (photoMode) exitPhotoMode();
      else enterPhotoMode();
    } else if (event.code === "KeyC") {
      savePhoto();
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
    // The photo-mode surface (ticket 287): the flag the debug hook reports,
    // and the last photo's metadata and retained blob.
    get photoMode() { return photoMode; },
    // The sub-panel surface (ticket 288): "help", "settings" or null.
    get subPanel() { return subPanel; },
    lastPhoto: () => lastPhotoInfo,
    lastPhotoBlob: () => lastPhotoData,
    beginWalk,
    openPause,
    closeMenu,
    restart,
    setPhase,
    toggleFullscreen,
  };
}