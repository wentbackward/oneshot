// Stillwater shell — the start screen, the pause menu, the Help and
// Settings dialogs, the world hint and the full-screen toggle.
//
// start() in assets/scene.js owns the scene and its loop; the shell
// owns the UI state. The page hands the built scene the resolved
// settings and the shell wires the start screen (Walk), the pause menu
// (Esc), the help and settings dialogs, the hint and the fullscreen
// toggle. Every control is a native element (button, range, checkbox,
// radio, anchor), so the whole shell works with the keyboard alone —
// Tab focuses, the arrow keys move the slider, Enter activates. The
// settings persist through assets/settings.js and are applied live.
//
// The shell exposes window.__stillwater with setTime(t), tick(dtMs),
// getAppliedPalette(), getPhases() and a live reducedMotion boolean —
// the motion hooks this ticket commits — reusing the shell's own
// committed setTime/menuOpen/time/photoMode/walkPaused/look/walker. The
// time-of-day lerp lives in assets/motion.js and the phases live in
// the grass and water modules; the shell only wires the exposure and
// keeps the reduced-motion value in force. The photo keys live here
// too: P toggles photo mode (every HUD element and control hidden,
// the canvas visible), C saves the current view as a PNG blob through
// a temporary link.

import { tokens } from "./tokens.js";
import { load, save } from "./settings.js";
import { createSound } from "./sound.js";
import { DEFAULT_TIME } from "./scene.js";
import { paletteForTime } from "./sky.js";
import * as motion from "./motion.js";
import { getSwayPhase } from "./grass.js";
import { getRipplePhase } from "./water.js";

const DUSK = tokens.palettes.find((p) => p.name === "dusk");
const ACCENT = DUSK.sun;

function fmtTime(t) {
  if (t < 1 / 6) return "dawn";
  if (t < 1 / 2) return "noon";
  if (t < 5 / 6) return "dusk";
  return "night";
}

function resolveEls(window) {
  const document = window.document;
  return {
    scrim: document.getElementById("scrim"),
    startScreen: document.getElementById("start-screen"),
    startPanel: document.getElementById("start-panel"),
    title: document.getElementById("title"),
    tagline: document.getElementById("tagline"),
    controls: document.getElementById("controls"),
    walk: document.getElementById("walk"),
    startExit: document.getElementById("start-exit"),
    hint: document.getElementById("hint"),
    hintText: document.getElementById("hint-text"),
    pauseMenu: document.getElementById("pause-menu"),
    menuTitle: document.getElementById("menu-title"),
    resume: document.getElementById("resume"),
    time: document.getElementById("time"),
    timeLabel: document.getElementById("time-label"),
    help: document.getElementById("help"),
    settings: document.getElementById("settings"),
    menuExit: document.getElementById("menu-exit"),
    helpDialog: document.getElementById("help-dialog"),
    helpTitle: document.getElementById("help-title"),
    helpList: document.getElementById("help-list"),
    helpClose: document.getElementById("help-close"),
    settingsDialog: document.getElementById("settings-dialog"),
    settingsTitle: document.getElementById("settings-title"),
    sensitivityLabel: document.getElementById("sensitivity-label"),
    invertLabel: document.getElementById("invert-label"),
    fovLabel: document.getElementById("fov-label"),
    volumeLabel: document.getElementById("volume-label"),
    reducedLabel: document.getElementById("reduced-label"),
    qualityLabel: document.getElementById("quality-label"),
    sensitivity: document.getElementById("mouse-sensitivity"),
    invertY: document.getElementById("invert-y"),
    fov: document.getElementById("field-of-view"),
    volume: document.getElementById("volume"),
    reducedMotion: document.getElementById("reduced-motion"),
    qualityLow: document.getElementById("quality-low"),
    qualityMedium: document.getElementById("quality-medium"),
    qualityHigh: document.getElementById("quality-high"),
    settingsClose: document.getElementById("settings-close"),
  };
}

function paintLink(link) {
  if (!link) return;
  link.style.fontFamily = tokens.fonts.body;
  link.style.fontSize = `${tokens.typeScale.small}px`;
  link.style.color = DUSK.light;
  link.style.textDecoration = "none";
  link.style.border = `${tokens.hairline}px solid ${DUSK.fog}`;
  link.style.borderRadius = `${tokens.cornerRadius}px`;
  link.style.padding = `${tokens.spacingScale[2]}px ${tokens.spacingScale[3]}px`;
  link.style.background = "transparent";
}

let els;                                   // set by mount; the start-screen painter needs only els

function paintScrim() {
  if (!els.scrim) return;
  const scrim = els.scrim;
  scrim.style.position = "fixed";
  scrim.style.inset = "0";
  scrim.style.zIndex = "25";
  scrim.style.background = tokens.scrim;
  scrim.style.display = "none";
  scrim.style.pointerEvents = "none";
}

function paintStartScreenPanel(els) {
  const panel = els.startScreen;
  if (!panel) return;
  panel.style.position = "fixed";
  panel.style.inset = "0";
  panel.style.zIndex = "10";
  panel.style.display = "flex";
  panel.style.alignItems = "center";
  panel.style.justifyContent = "center";
  panel.style.pointerEvents = "none";
  const inner = els.startPanel;
  if (inner) {
    inner.style.pointerEvents = "auto";
    inner.style.background = DUSK.terrain;
    inner.style.border = `${tokens.hairline}px solid ${DUSK.fog}`;
    inner.style.borderRadius = `${tokens.cornerRadius}px`;
    inner.style.padding = `${tokens.spacingScale[5]}px`;
    inner.style.display = "flex";
    inner.style.flexDirection = "column";
    inner.style.alignItems = "flex-start";
    inner.style.boxSizing = "border-box";
    inner.style.maxWidth = "min(calc(100vw - 2rem), 30rem)";
    inner.style.maxHeight = "calc(100vh - 2rem)";
    inner.style.overflowY = "auto";
    inner.style.boxShadow = tokens.shadow;
  }
  if (els.title) {
    els.title.style.fontFamily = tokens.fonts.display;
    els.title.style.fontSize = `${tokens.typeScale.title}px`;
    els.title.style.fontWeight = "400";
    els.title.style.color = DUSK.light;
    els.title.style.margin = "0";
    els.title.style.lineHeight = "1.15";
  }
  if (els.tagline) {
    els.tagline.style.fontFamily = tokens.fonts.body;
    els.tagline.style.fontSize = `${tokens.typeScale.body}px`;
    els.tagline.style.color = DUSK.fog;
    els.tagline.style.margin = `${tokens.spacingScale[3]}px 0 ${tokens.spacingScale[3]}px`;
  }
  if (els.controls) {
    els.controls.style.listStyle = "none";
    els.controls.style.padding = "0";
    els.controls.style.margin = "0";
    els.controls.style.display = "flex";
    els.controls.style.flexDirection = "column";
    els.controls.style.gap = `${tokens.spacingScale[1]}px`;
    for (const li of Array.from(els.controls.children ?? [])) {
      li.style.color = DUSK.light;
      li.style.fontSize = `${tokens.typeScale.body}px`;
      li.style.fontFamily = tokens.fonts.body;
    }
  }
  if (els.walk) {
    els.walk.style.marginTop = `${tokens.spacingScale[4]}px`;
    els.walk.style.padding = `${tokens.spacingScale[3]}px ${tokens.spacingScale[5]}px`;
    els.walk.style.fontFamily = tokens.fonts.display;
    els.walk.style.fontSize = `${tokens.typeScale.heading}px`;
    els.walk.style.fontWeight = "400";
    els.walk.style.color = DUSK.terrain;
    els.walk.style.background = ACCENT;
    els.walk.style.border = "none";
    els.walk.style.borderRadius = `${tokens.cornerRadius}px`;
    els.walk.style.cursor = "pointer";
  }
  if (els.startExit) {
    paintLink(els.startExit);
    els.startExit.style.marginTop = `${tokens.spacingScale[2]}px`;
    els.startExit.style.alignSelf = "flex-start";
  }
}

export function mount(window, options = {}) {
  // The app is usually handed to the shell already built — but the
  // page mounts the shell BEFORE the heavy scene import, so it hands
  // nothing up front and calls attachApp() once the scene exists.
  let app = options.app ?? null;
  const document = window.document;
  const storage = options.storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  const settings = options.settings ?? load(storage, false);

  els = resolveEls(window);

  // The sound graph is created lazily — only on the first user action.
  // The shell owns the wiring; the module owns the graph.
  const sound = createSound(window, { settings });

  let walking = false;
  let menuOpen = false;
  let dialog = null;                   // "help" | "settings" | null
  let time = DEFAULT_TIME;
  let hintTimer = null;

  // ---- painting helpers ────────────────────────────────────────────────

  function paintHint() {
    const hint = els.hint;
    if (!hint) return;
    hint.style.position = "fixed";
    hint.style.bottom = `${tokens.spacingScale[5]}px`;
    hint.style.left = "50%";
    hint.style.transform = "translateX(-50%)";
    hint.style.zIndex = "20";
    hint.style.background = DUSK.terrain;
    hint.style.border = `${tokens.hairline}px solid ${DUSK.fog}`;
    hint.style.borderRadius = `${tokens.cornerRadius}px`;
    hint.style.padding = `${tokens.spacingScale[2]}px ${tokens.spacingScale[4]}px`;
    hint.style.fontFamily = tokens.fonts.body;
    hint.style.fontSize = `${tokens.typeScale.small}px`;
    hint.style.color = DUSK.light;
    hint.style.display = "none";
    hint.style.opacity = "0";
    hint.style.pointerEvents = "none";
  }

  function paintMenu() {
    const menu = els.pauseMenu;
    if (!menu) return;
    menu.style.position = "fixed";
    menu.style.zIndex = "30";
    menu.style.top = "50%";
    menu.style.left = "50%";
    menu.style.transform = "translate(-50%, -50%)";
    menu.style.background = DUSK.terrain;
    menu.style.border = `${tokens.hairline}px solid ${DUSK.fog}`;
    menu.style.borderRadius = `${tokens.cornerRadius}px`;
    menu.style.padding = `${tokens.spacingScale[5]}px`;
    menu.style.display = "none";
    menu.style.flexDirection = "column";
    menu.style.gap = `${tokens.spacingScale[3]}px`;
    menu.style.boxSizing = "border-box";
    menu.style.width = "min(calc(100vw - 2rem), 26rem)";
    menu.style.color = DUSK.light;
    menu.style.fontFamily = tokens.fonts.body;
    menu.style.fontSize = `${tokens.typeScale.body}px`;
    menu.style.boxShadow = tokens.shadow;
    menu.style.maxHeight = "calc(100vh - 2rem)";
    menu.style.overflowY = "auto";

    if (els.menuTitle) {
      els.menuTitle.style.fontFamily = tokens.fonts.display;
      els.menuTitle.style.fontSize = `${tokens.typeScale.heading}px`;
      els.menuTitle.style.fontWeight = "400";
      els.menuTitle.style.color = DUSK.light;
      els.menuTitle.style.margin = "0";
    }

    const styleButton = (b) => {
      if (!b) return;
      b.style.fontFamily = tokens.fonts.body;
      b.style.fontSize = `${tokens.typeScale.body}px`;
      b.style.color = DUSK.light;
      b.style.background = "transparent";
      b.style.border = `${tokens.hairline}px solid ${DUSK.fog}`;
      b.style.borderRadius = `${tokens.cornerRadius}px`;
      b.style.padding = `${tokens.spacingScale[3]}px ${tokens.spacingScale[4]}px`;
      b.style.cursor = "pointer";
      b.style.textAlign = "left";
    };
    styleButton(els.resume);
    styleButton(els.help);
    styleButton(els.settings);
    if (els.resume) {
      els.resume.style.fontFamily = tokens.fonts.display;
      els.resume.style.background = ACCENT;
      els.resume.style.color = DUSK.terrain;
      els.resume.style.border = "none";
    }
    if (els.timeLabel) {
      els.timeLabel.style.color = DUSK.fog;
      els.timeLabel.style.fontSize = `${tokens.typeScale.small}px`;
      els.timeLabel.style.fontFamily = tokens.fonts.body;
      els.timeLabel.style.margin = "0";
    }
    if (els.time) {
      els.time.style.width = "100%";
      els.time.style.accentColor = ACCENT;
      els.time.style.cursor = "pointer";
    }

    if (els.menuExit) paintLink(els.menuExit);
  }

  function paintDialogPanel(panel) {
    if (!panel) return;
    panel.style.position = "fixed";
    panel.style.zIndex = "40";
    panel.style.top = "50%";
    panel.style.left = "50%";
    panel.style.transform = "translate(-50%, -50%)";
    panel.style.background = DUSK.terrain;
    panel.style.border = `${tokens.hairline}px solid ${DUSK.fog}`;
    panel.style.borderRadius = `${tokens.cornerRadius}px`;
    panel.style.padding = `${tokens.spacingScale[5]}px`;
    panel.style.display = "none";
    panel.style.flexDirection = "column";
    panel.style.gap = `${tokens.spacingScale[3]}px`;
    panel.style.boxSizing = "border-box";
    panel.style.width = "min(calc(100vw - 2rem), 30rem)";
    panel.style.color = DUSK.light;
    panel.style.fontFamily = tokens.fonts.body;
    panel.style.fontSize = `${tokens.typeScale.body}px`;
    panel.style.boxShadow = tokens.shadow;
    panel.style.maxHeight = "calc(100vh - 2rem)";
    panel.style.overflowY = "auto";
  }

  function styleDialogTitle(el) {
    if (!el) return;
    el.style.fontFamily = tokens.fonts.display;
    el.style.fontSize = `${tokens.typeScale.heading}px`;
    el.style.fontWeight = "400";
    el.style.color = DUSK.light;
    el.style.margin = "0";
  }

  function styleCloseButton(el) {
    if (!el) return;
    el.style.fontFamily = tokens.fonts.body;
    el.style.fontSize = `${tokens.typeScale.body}px`;
    el.style.color = DUSK.light;
    el.style.background = "transparent";
    el.style.border = `${tokens.hairline}px solid ${DUSK.fog}`;
    el.style.borderRadius = `${tokens.cornerRadius}px`;
    el.style.padding = `${tokens.spacingScale[2]}px ${tokens.spacingScale[4]}px`;
    el.style.cursor = "pointer";
    el.style.alignSelf = "flex-start";
  }

  function paintHelpDialog() {
    paintDialogPanel(els.helpDialog);
    if (els.helpTitle) {
      styleDialogTitle(els.helpTitle);
    }
    if (els.helpList) {
      els.helpList.style.listStyle = "none";
      els.helpList.style.padding = "0";
      els.helpList.style.margin = "0";
      els.helpList.style.display = "flex";
      els.helpList.style.flexDirection = "column";
      els.helpList.style.gap = `${tokens.spacingScale[1]}px`;
      for (const li of Array.from(els.helpList.children ?? [])) {
        li.style.color = DUSK.fog;
        li.style.fontSize = `${tokens.typeScale.body}px`;
        li.style.fontFamily = tokens.fonts.body;
      }
    }
    if (els.helpClose) {
      styleCloseButton(els.helpClose);
    }
  }

  function paintSettingsDialog() {
    paintDialogPanel(els.settingsDialog);
    if (els.settingsTitle) {
      styleDialogTitle(els.settingsTitle);
    }
    const styleLabel = (el) => {
      if (!el) return;
      el.style.color = DUSK.fog;
      el.style.fontSize = `${tokens.typeScale.small}px`;
      el.style.fontFamily = tokens.fonts.body;
    };
    for (const el of [els.sensitivityLabel, els.invertLabel, els.fovLabel, els.qualityLabel, els.volumeLabel, els.reducedLabel]) {
      styleLabel(el);
    }

    // The labelled rows are plain flex lines — the control is the flex
    // tail. The rows are ids on <div> wrappers in the markup.
    for (const rowId of ["sensitivity-row", "invert-row", "fov-row", "quality-row", "volume-row", "reduced-row"]) {
      const row = document.getElementById(rowId);
      if (!row) continue;
      row.style.display = "flex";
      row.style.alignItems = "center";
      row.style.gap = `${tokens.spacingScale[2]}px`;
      row.style.justifyContent = "space-between";
    }

    for (const el of [els.sensitivity, els.fov, els.volume]) {
      if (!el) continue;
      el.style.flex = "1";
      el.style.minWidth = "0";
      el.style.accentColor = ACCENT;
      el.style.cursor = "pointer";
    }
    for (const el of [els.invertY, els.reducedMotion, els.qualityLow, els.qualityMedium, els.qualityHigh]) {
      if (!el) continue;
      el.style.accentColor = ACCENT;
      el.style.cursor = "pointer";
    }
    if (els.settingsClose) {
      styleCloseButton(els.settingsClose);
    }
  }

  function wireFocus(el) {
    if (!el) return;
    el.addEventListener("focusin", () => {
      el.style.outline = `${tokens.focusRingWidth}px solid ${ACCENT}`;
      el.style.outlineOffset = `${tokens.focusRingOffset}px`;
    });
    el.addEventListener("focusout", () => {
      el.style.outline = "";
      el.style.outlineOffset = "";
    });
  }

  // ---- time of day ──────────────────────────────────────────────────────

  function setTime(t) {
    let v = Number(t);
    if (!Number.isFinite(v)) v = time;
    time = Math.min(Math.max(v, 0), 1);
    sound.setTime(time);
    const target = paletteForTime(time);
    if (settings.reducedMotion) {
      // Reduced motion: the target applies on the same frame — no
      // lerp step, no palette animation — and the scene re-renders
      // immediately (the loop is dead under reduced motion), so the
      // slider is not a no-op.
      motion.setCurrent(target);
      if (app) {
        app.applyPalette(target);
        app.update();
      }
    } else {
      // Motion on: the lerp starts from the palette in force — the
      // palette the scene was showing at the moment of the call — and
      // converges to the target over the token durations.slow window.
      motion.startLerp(target);
    }
    if (els.time) els.time.value = String(time);
    if (els.timeLabel) els.timeLabel.textContent = `Time of day — ${fmtTime(time)}`;
    return;
  }

  // ---- settings ────────────────────────────────────────────────────────

  function syncControls() {
    if (els.sensitivity) els.sensitivity.value = String(settings.mouseSensitivity);
    if (els.invertY) els.invertY.checked = settings.invertY === true;
    if (els.fov) els.fov.value = String(settings.fieldOfView);
    if (els.volume) els.volume.value = String(settings.volume);
    if (els.reducedMotion) els.reducedMotion.checked = settings.reducedMotion === true;
    if (els.qualityLow) els.qualityLow.checked = settings.renderQuality === "low";
    if (els.qualityMedium) els.qualityMedium.checked = settings.renderQuality === "medium";
    if (els.qualityHigh) els.qualityHigh.checked = settings.renderQuality === "high";
  }

  function applyLive() {
    if (!app) return;
    app.setFieldOfView(settings.fieldOfView);
    app.walker.setSensitivity(settings.mouseSensitivity);
    app.walker.setInvertY(settings.invertY);
    app.setReducedMotion(settings.reducedMotion);
  }

  function persistAndApply() {
    save(storage, settings);
    applyLive();
  }

  function wireSettingsControls() {
    if (els.sensitivity) els.sensitivity.addEventListener("change", () => {
      if (photoMode) return;  // the HUD is hidden — no control acts
      const v = parseFloat(els.sensitivity.value);
      if (!Number.isFinite(v)) return;
      settings.mouseSensitivity = v;
      persistAndApply();
    });
    if (els.invertY) els.invertY.addEventListener("change", () => {
      if (photoMode) return;
      settings.invertY = els.invertY.checked === true;
      persistAndApply();
    });
    if (els.fov) els.fov.addEventListener("change", () => {
      if (photoMode) return;
      const v = parseFloat(els.fov.value);
      if (!Number.isFinite(v)) return;
      settings.fieldOfView = v;
      persistAndApply();
    });
    if (els.volume) els.volume.addEventListener("change", () => {
      if (photoMode) return;
      const v = parseFloat(els.volume.value);
      if (!Number.isFinite(v)) return;
      settings.volume = v;
      save(storage, settings);
      sound.setVolume(v);
    });
    if (els.reducedMotion) els.reducedMotion.addEventListener("change", () => {
      if (photoMode) return;
      settings.reducedMotion = els.reducedMotion.checked === true;
      persistAndApply();
    });
    for (const [el, name] of [[els.qualityLow, "low"], [els.qualityMedium, "medium"], [els.qualityHigh, "high"]]) {
      if (!el) continue;
      el.addEventListener("change", () => {
        if (photoMode) return;
        if (!el.checked) return;
        settings.renderQuality = name;
        save(storage, settings);
        syncControls();
      });
    }
  }

  // ---- the walk / the menu / the dialogs ────────────────────────────────

  function showHint() {
    if (!els.hint) return;
    els.hint.style.display = "block";
    els.hint.style.opacity = "1";
    if (typeof window.setTimeout === "function") {
      if (hintTimer !== null) window.clearTimeout(hintTimer);
      hintTimer = window.setTimeout(() => {
        if (els.hint) els.hint.style.display = "none";
      }, tokens.hintMs);
    }
  }

  function hideHint() {
    if (!els.hint) return;
    els.hint.style.display = "none";
    if (hintTimer !== null && typeof window.clearTimeout === "function") window.clearTimeout(hintTimer);
    hintTimer = null;
  }

  function enterWalk() {
    if (walking) return;
    walking = true;
    sound.ensureStarted();
    if (els.startScreen) els.startScreen.style.display = "none";
    showHint();
  }

  function openMenu() {
    menuOpen = true;
    if (els.pauseMenu) els.pauseMenu.style.display = "flex";
    if (els.scrim) els.scrim.style.display = "block";
    hideHint();
    if (app) app.setPaused(true);
  }

  function closeMenu() {
    menuOpen = false;
    if (els.pauseMenu) els.pauseMenu.style.display = "none";
    if (els.scrim) els.scrim.style.display = "none";
    if (app) app.setPaused(false);
    closeDialog();
    showHint();
  }

  function openDialog(kind) {
    closeDialog();
    dialog = kind;
    // The menu is hidden behind the dialog — the dialog reads as a
    // clean overlay of the dimmed scene, not a stacked panel.
    if (els.pauseMenu) els.pauseMenu.style.display = "none";
    hideHint();
    if (kind === "help" && els.helpDialog) els.helpDialog.style.display = "flex";
    if (kind === "settings" && els.settingsDialog) {
      syncControls();
      els.settingsDialog.style.display = "flex";
    }
  }

  function closeDialog() {
    if (!dialog) return;
    if (els.helpDialog) els.helpDialog.style.display = "none";
    if (els.settingsDialog) els.settingsDialog.style.display = "none";
    dialog = null;
    // Returning from a dialog to the pause menu: the menu comes back
    // as long as the menu is still open — closing the menu itself hides
    // it outright.
    if (menuOpen && els.pauseMenu) els.pauseMenu.style.display = "flex";
  }

  function toggleFullscreen() {
    // The request/exit calls return a promise in real browsers — a
    // denied request must not surface as an unhandled rejection.
    if (document.fullscreenElement) {
      if (typeof document.exitFullscreen === "function") {
        void Promise.resolve(document.exitFullscreen()).catch(() => {});
      }
    } else if (document.documentElement && typeof document.documentElement.requestFullscreen === "function") {
      void Promise.resolve(document.documentElement.requestFullscreen()).catch(() => {});
    }
  }

  function onEscape() {
    if (dialog) {
      closeDialog();
      return;
    }
    if (menuOpen) {
      closeMenu();
      return;
    }
    if (walking) openMenu();
  }

  // ---- photo mode ────────────────────────────────────────────────────────

  // P hides every HUD element and control — the hint, the start screen,
  // the pause menu, the Help and Settings dialogs, the time slider, the
  // exit links and the scrim — and restores them exactly as they were
  // when P was pressed. The canvas is never hidden. The state is the
  // boolean photoMode; the snapshot is restored in order.
  let photoMode = false;
  const photoSnapshots = [];

  function photoTargets() {
    return [
      els.startScreen, els.scrim, els.hint, els.pauseMenu,
      els.helpDialog, els.settingsDialog, els.time,
      els.startExit, els.menuExit,
    ];
  }

  function setPhotoMode(on) {
    const next = on === true;
    if (next === photoMode) return photoMode;
    photoMode = next;
    if (photoMode) {
      // Clear any pending hint timer — the hint is hidden anyway, and a
      // stale timer must not fire mid-photo-mode. The restore re-arms
      // it if the hint is visible again.
      if (hintTimer !== null && typeof window.clearTimeout === "function") window.clearTimeout(hintTimer);
      hintTimer = null;
      photoSnapshots.length = 0;
      for (const el of photoTargets()) {
        if (!el || !el.style) continue;
        photoSnapshots.push([el, String(el.style.display ?? "")]);
        el.style.display = "none";
      }
    } else {
      for (const [el, prev] of photoSnapshots) {
        if (el && el.style) el.style.display = prev;
      }
      photoSnapshots.length = 0;
      // A blur or lock loss while photo mode was live paused the walk —
      // returning to the walk hands it back to its default state, unless
      // the menu is open (the menu's own pause owns the walk then).
      if (app) app.setPaused(menuOpen);
      // The hint may have been visible before P — re-arm its timer so
      // it fades back to exactly the state it had before the toggle.
      if (els.hint && els.hint.style.display === "block" && hintTimer === null) {
        showHint();
      }
    }
    return photoMode;
  }

  // A data URL (data:image/png;base64,…) becomes a Blob — the download
  // is a blob, never a page reload or a data-URL navigation.
  function dataUrlToBlob(dataUrl) {
    const m = /^data:(image\/png);base64,(.*)$/s.exec(dataUrl);
    if (!m) return null;
    const bytes = atob(m[2]);
    const arr = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i += 1) arr[i] = bytes.charCodeAt(i);
    return new Blob([arr], { type: "image/png" });
  }

  function logPhotoFailure(message) {
    if (typeof console !== "undefined" && typeof console.error === "function") {
      console.error(`stillwater: ${message}`);
    }
  }

  function savePhoto() {
    const canvas = app && app.renderer ? app.renderer.domElement : null;
    if (!canvas || typeof canvas.toDataURL !== "function") {
      logPhotoFailure("photo mode — no canvas to capture");
      return false;
    }
    // A fresh frame is best-effort — the capture must reflect the
    // current state of the scene (palette, camera, walker) at the
    // moment of the save, not the frame from the previous tick.
    try { if (app) app.render(); } catch { /* best-effort */ }
    let dataUrl = null;
    try { dataUrl = canvas.toDataURL("image/png"); } catch { dataUrl = null; }
    if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/png")) {
      logPhotoFailure("photo mode — the canvas could not be captured as a PNG");
      return false;
    }
    const blob = dataUrlToBlob(dataUrl);
    if (!blob) {
      logPhotoFailure("photo mode — the PNG could not be decoded from the canvas");
      return false;
    }
    // The download is a blob — without a blob URL there is no download,
    // and a data-URL href would not be a blob at all.
    if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
      logPhotoFailure("photo mode — the blob URL is unavailable");
      return false;
    }
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    if (!link) {
      logPhotoFailure("photo mode — the download link could not be created");
      return false;
    }
    link.href = blobUrl;
    link.download = "stillwater.png";
    const body = document.body;
    let appended = false;
    try {
      if (body && typeof body.appendChild === "function") {
        body.appendChild(link);
        appended = true;
      }
    } catch { appended = false; }
    try {
      link.click();
    } catch (err) {
      // A download that never starts never needs the URL revoked later —
      // revoke it now and say so, instead of swallowing the failure.
      logPhotoFailure("photo mode — the download could not be started");
      try { URL.revokeObjectURL(blobUrl); } catch { /* best-effort */ }
      return false;
    } finally {
      if (appended && typeof body.removeChild === "function") {
        try { body.removeChild(link); } catch { /* already removed */ }
      }
    }
    // Revoke the blob URL after the browser has had a chance to start
    // the download — revocation inside the same tick can cancel it.
    if (typeof window.setTimeout === "function") {
      window.setTimeout(() => {
        try { URL.revokeObjectURL(blobUrl); } catch { /* best-effort */ }
      }, tokens.durations.normal);
    }
    return true;
  }

  // ---- wiring ────────────────────────────────────────────────────────────

  // Enter (and Space) activate native buttons — the browser already
  // clicks a focused button on Enter, but the shell runs the action
  // itself (preventDefaulting the double-activation), which is also
  // what the stub tests drive.
  function wireActivation(el, action) {
    if (!el) return;
    el.addEventListener("keydown", (e) => {
      if (photoMode) return;   // the HUD is hidden — no control acts
      const key = String(e.key ?? "");
      if (key === "Enter" || key === " ") {
        if (typeof e.preventDefault === "function") e.preventDefault();
        action();
      }
    });
    el.addEventListener("click", () => { if (photoMode) return; action(); });
  }

  wireActivation(els.walk, enterWalk);
  wireActivation(els.resume, closeMenu);
  wireActivation(els.help, () => openDialog("help"));
  wireActivation(els.settings, () => openDialog("settings"));
  wireActivation(els.helpClose, closeDialog);
  wireActivation(els.settingsClose, closeDialog);

  for (const el of [els.walk, els.resume, els.help, els.settings, els.menuExit, els.startExit,
    els.helpClose, els.settingsClose, els.time, els.sensitivity, els.fov, els.volume,
    els.invertY, els.reducedMotion, els.qualityLow, els.qualityMedium, els.qualityHigh]) {
    wireFocus(el);
  }

  wireSettingsControls();

  if (els.time) {
    els.time.addEventListener("keydown", (e) => {
      if (photoMode) return;
      const key = String(e.key ?? "");
      let handled = false;
      if (key === "ArrowLeft" || key === "ArrowDown") { setTime(time - tokens.timeStep); handled = true; }
      else if (key === "ArrowRight" || key === "ArrowUp") { setTime(time + tokens.timeStep); handled = true; }
      else if (key === "Home") { setTime(0); handled = true; }
      else if (key === "End") { setTime(1); handled = true; }
      if (handled && typeof e.preventDefault === "function") e.preventDefault();
    });
    els.time.addEventListener("input", () => {
      if (photoMode) return;
      const v = parseFloat(els.time.value);
      if (Number.isFinite(v)) setTime(v);
    });
  }

  if (typeof window.addEventListener === "function") {
    window.addEventListener("keydown", (event) => {
      sound.ensureStarted();
      const key = String(event.key ?? "").toLowerCase();
      // Photo mode is a shutter — only the two photo keys act while it is
      // on, so a state-mutating key can never re-show a HUD element
      // mid-capture.
      if (photoMode) {
        if (key === "p") { setPhotoMode(false); return; }
        if (key === "c") { savePhoto(); return; }
        return;
      }
      if (key === "escape") {
        if (typeof event.preventDefault === "function") event.preventDefault();
        releasePointerLock();
        onEscape();
        return;
      }
      if (key === "f" && walking && !dialog) {
        if (typeof event.preventDefault === "function") event.preventDefault();
        toggleFullscreen();
        return;
      }
      if (key === "p") {
        setPhotoMode(true);
        return;
      }
      if (key === "c") {
        savePhoto();
      }
    });
  }

  // ---- pointer lock and focus ────────────────────────────────────────────
  //
  // The canvas click captures the mouse (the Pointer Lock API — §4.3):
  // only while the walk is live and no menu or dialog is up over the HUD.
  // Esc releases the lock (the browser does this for free when the lock
  // is held; the shell calls exitPointerLock() so the release is ours),
  // and the pause menu opens. The pointerlockchange and blur handlers
  // cover the browser-initiated releases: a lock lost or a focus lost
  // mid-walk pauses the walk and opens the menu. Ordinary photo-mode
  // entry leaves the walk running (the scene's own WASD listener keeps
  // firing) — only a lock loss or blur while photo mode is live pauses
  // the walk, and the HUD never pops into the frame.

  function pointerLockActive() {
    return !!document.pointerLockElement;
  }

  function releasePointerLock() {
    if (!pointerLockActive()) return;
    if (typeof document.exitPointerLock === "function") {
      // The Pointer Lock API's promise-returning form — a denied release
      // must not surface as an unhandled rejection.
      void Promise.resolve(document.exitPointerLock()).catch(() => {});
    }
  }

  const canvas = document.getElementById("scene");
  if (canvas && typeof canvas.addEventListener === "function") {
    canvas.addEventListener("click", () => {
      if (!walking || menuOpen || dialog || photoMode) return;
      if (pointerLockActive()) return;
      if (typeof canvas.requestPointerLock === "function") {
        // The Pointer Lock API's promise-returning form — a denied request
        // must not surface as an unhandled rejection.
        void Promise.resolve(canvas.requestPointerLock()).catch(() => {});
      }
    });
  }

  if (typeof window.addEventListener === "function") {
    window.addEventListener("pointerlockchange", () => {
      if (pointerLockActive()) return;   // the lock was granted — leave the chrome alone
      if (!walking) return;
      if (photoMode) { if (app) app.setPaused(true); return; }
      if (!menuOpen) openMenu();
    });
    window.addEventListener("blur", () => {
      if (!walking) return;
      if (photoMode) { if (app) app.setPaused(true); return; }
      if (!menuOpen) openMenu();
    });
  }

  // ---- the shell's contract ──────────────────────────────────────────────

  // The five motion hooks on the shell's committed exposure. tick(dtMs)
  // drives the lerp, the sway and the ripple — the modules consume the
  // reduced-motion flag from the caller (this tick), never a live read.
  function tick(dtMs) {
    const reducedMotion = settings.reducedMotion === true;
    if (app) app.advanceMotion(dtMs, reducedMotion);
    return;
  }

  function getAppliedPalette() {
    const palette = motion.getCurrent();
    if (!palette) return null;
    return {
      sky: palette.sky,
      fog: palette.fog,
      water: palette.water,
      terrain: palette.terrain,
      grass: palette.grass,
      sun: palette.sun,
      light: palette.light,
    };
  }

  function getPhases() {
    return { sway: getSwayPhase(), ripple: getRipplePhase() };
  }

  const stillwater = { setTime, tick, getAppliedPalette, getPhases };
  Object.defineProperty(stillwater, "menuOpen", { enumerable: true, get: () => menuOpen });
  Object.defineProperty(stillwater, "time", { enumerable: true, get: () => time });
  Object.defineProperty(stillwater, "reducedMotion", { enumerable: true, get: () => settings.reducedMotion === true });
  Object.defineProperty(stillwater, "photoMode", { enumerable: true, get: () => photoMode });
  Object.defineProperty(stillwater, "walkPaused", { enumerable: true, get: () => (app ? app.walkPaused : menuOpen) });
  stillwater.look = () => {
    if (!app || !app.camera) return { yaw: 0, pitch: 0 };
    return { yaw: app.camera.rotation.y, pitch: app.camera.rotation.x };
  };
  // The walker's world position — { x, z } in world metres — the seam
  // the end-to-end playable test reads the walk through.
  stillwater.walker = () => {
    if (!app || !app.walker) return { x: 0, z: 0 };
    return { x: app.walker.x, z: app.walker.z };
  };
  window.__stillwater = stillwater;

  // ---- paint and sync ─────────────────────────────────────────────────────

  paintScrim();
  paintStartScreenPanel(els);
  paintHint();
  paintMenu();
  paintHelpDialog();
  paintSettingsDialog();
  syncControls();
  // Initialize the palette in force to the boot palette — the scene
  // applies it too — then set the time of day (which starts the lerp
  // from the palette in force).
  motion.setCurrent(paletteForTime(time));
  setTime(DEFAULT_TIME);

  // Attach the scene once the heavy import resolves — the shell only
  // needs the scene for the walk, the time slider and the live
  // settings. Attach immediately if the caller already handed us the
  // app.
  function attachApp(ref) {
    app = ref ?? null;
    if (app) {
      app.applyPalette(motion.getCurrent());
      applyLive();
      app.setPaused(menuOpen);
    }
    return app;
  }
  if (app) attachApp(app);

  return { attachApp, app: () => app, stillwater: window.__stillwater };
}

export default mount;
