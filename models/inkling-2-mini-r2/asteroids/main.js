// main.js — boots Asteroid Horizon into the geometric start screen.
//
// The game loop (waves, ships, lasers, particles, sound) belongs to later tickets.
// This module owns the shell: it applies the palette to the page, shows the
// geometric start screen with its best score, and — on Start (click or Enter) —
// hides the start screen and shows the canvas world shell. When the loop's contact
// flow ends the run, it shows the Game Over screen (the exported gameOver() is the
// shell's game-over entry point); Enter or R on the Game Over screen restarts the
// run in-page. Nothing moves before Start and nothing animates after it yet:
// there is no animation loop, no timer and no physics in this module.
// Start moves focus into the world so focus never drops silently to BODY; the
// document keydown handler deliberately leaves Enter on the exit link alone so
// the link still navigates to the picker.
import { PALETTE } from "./palette.js";
import { createShip, DEFAULT_HEADING } from "./ship.js";
import { createRun, restartRun, writeBestScore } from "./damage.js";
import { loadSettings, saveSettings } from "./settings.js";
import { renderHelp } from "./help.js";

// Named hex block -> page custom property. The start screen and the canvas shell
// both read these vars, so the palette stays the single source of truth.
const CSS_VARS = {
  BACKGROUND: "--bg",
  STAR: "--star",
  HORIZON: "--horizon",
  INK: "--ink",
  DIM: "--dim",
  ACCENT: "--accent",
  SHIP: "--ship",
  LASER: "--laser",
  ASTEROID: "--asteroid",
  DRONE: "--drone",
  ALERT: "--alert",
  DANGER: "--danger",
};

function applyPalette() {
  const root = document.documentElement;
  if (!root || !root.style || typeof root.style.setProperty !== "function") return;
  for (const [name, varName] of Object.entries(CSS_VARS)) {
    const value = PALETTE[name];
    if (value) root.style.setProperty(varName, value);
  }
}

applyPalette();

// The run is the damage/game-over/best-score layer (asteroids/damage.js);
// the shell renders its state on the screens and restarts it in-page. The ship
// is carried by the run and is armed at boot — the loop will drive it later.
function storage() {
  try {
    if (typeof localStorage !== "undefined" && localStorage && typeof localStorage.getItem === "function") {
      return localStorage;
    }
  } catch {
    // fall through — storageless visitors still play (best is just not kept)
  }
  return null;
}

const startScreen = document.getElementById("start");
const world = document.getElementById("world");
const canvas = document.getElementById("scene");
const startButton = document.getElementById("start-btn");
const exitLink = document.getElementById("exit-link");
const gameOverScreen = document.getElementById("game-over");
const overScore = document.getElementById("over-score");
const overBest = document.getElementById("over-best");
const bestStart = document.getElementById("best-start");

// ---- Help / Settings dialogs (issue #204) ─────────────────────────────────
// Two full-screen aria-modal dialogs opened from the start screen and from the
// pause menu (the pause menu wires the same seam — openScreen/closeScreen). The
// underlying screen is inert while a dialog is open; one document-level capture
// listener owns the keyboard while a dialog is open (Escape closes it and returns
// focus to the opener; Tab/Shift+Tab step through the dialog's controls, wrapping
// at the boundaries, and pull focus back to the first control when focus escapes
// the dialog). Settings persist in localStorage and apply live (in-memory settings
// + readout + storage, synchronously).
const helpEl = document.getElementById("help");
const helpBody = document.getElementById("help-body");
const helpDoneBtn = document.getElementById("help-done-btn");
const settingsEl = document.getElementById("settings");
const soundInput = document.getElementById("sound-input");
const volumeInput = document.getElementById("volume-input");
const volumeValue = document.getElementById("volume-value");
const settingsDoneBtn = document.getElementById("settings-done-btn");
const helpBtn = document.getElementById("help-btn");
const settingsBtn = document.getElementById("settings-btn");

let settings = loadSettings(storage());

let activeScreen = null;        // "help" | "settings" | null
let screenReturnEl = null;      // the button that opened the screen
let screenUnderlying = null;    // the screen that sits underneath the dialog
let screenUnderlyingAria = null; // its aria-hidden value before the dialog opened (null when absent)

function dialogFocusables(el) {
  return Array.from(el.querySelectorAll("a, button, input"));
}

function syncSettingsUI() {
  if (soundInput) soundInput.checked = settings.sound;
  if (volumeInput) volumeInput.value = String(Math.round(settings.volume * 100));
  updateSettingsReadouts();
}

function updateSettingsReadouts() {
  if (volumeValue) volumeValue.textContent = `${Math.round(settings.volume * 100)}%`;
}

// One place where the UI becomes the live settings: read the inputs, sanitize +
// persist, and refresh the readouts. Applied on every input, before the dialog
// closes — a sound-on/off toggle or a volume drag takes effect immediately.
function applySettingsFromUI() {
  if (!soundInput || !volumeInput) return;
  settings = saveSettings(storage(), {
    sound: soundInput.checked === true,
    volume: Number(volumeInput.value) / 100,
  });
  updateSettingsReadouts();
}

// The seam the pause menu (#205) wires its Help/Settings buttons to: open a
// dialog over an opener, inert the underlying screen, focus the dialog's first
// control. Keyboard-complete and inert-aware; called by tests as the contract.
export function openScreen(name, opener, underlying) {
  if (activeScreen) return;
  const el = name === "help" ? helpEl : settingsEl;
  if (!el) return;
  activeScreen = name;
  screenReturnEl = opener ?? null;
  screenUnderlying = underlying ?? null;
  screenUnderlyingAria = screenUnderlying ? (screenUnderlying.getAttribute("aria-hidden") ?? null) : null;
  if (screenUnderlying) {
    screenUnderlying.inert = true;
    screenUnderlying.setAttribute("aria-hidden", "true");
  }
  if (name === "settings") syncSettingsUI();
  el.classList.add("active");
  el.setAttribute("aria-hidden", "false");
  // Focus the first focusable control — Back for Help, the sound toggle for
  // Settings — so the keyboard user never has to hunt for it.
  const focusTarget = dialogFocusables(el)[0];
  if (focusTarget && typeof focusTarget.focus === "function") focusTarget.focus();
}

export function closeScreen() {
  if (!activeScreen) return;
  const el = activeScreen === "help" ? helpEl : settingsEl;
  if (el) {
    el.classList.remove("active");
    el.setAttribute("aria-hidden", "true");
  }
  if (screenUnderlying) {
    screenUnderlying.inert = false;
    // Restore the underlying screen to its original markup — if it was opened
    // with no aria-hidden attribute (the start screen), remove the one the
    // open set rather than leaving a cosmetic aria-hidden behind.
    if (screenUnderlyingAria == null) {
      if (typeof screenUnderlying.removeAttribute === "function") screenUnderlying.removeAttribute("aria-hidden");
    } else {
      screenUnderlying.setAttribute("aria-hidden", screenUnderlyingAria);
    }
  }
  const returnEl = screenReturnEl;
  activeScreen = null;
  screenReturnEl = null;
  screenUnderlying = null;
  screenUnderlyingAria = null;
  if (returnEl && typeof returnEl.focus === "function") returnEl.focus();
}

if (helpBtn) helpBtn.addEventListener("click", () => openScreen("help", helpBtn, startScreen));
if (settingsBtn) settingsBtn.addEventListener("click", () => openScreen("settings", settingsBtn, startScreen));
if (helpDoneBtn) helpDoneBtn.addEventListener("click", closeScreen);
if (settingsDoneBtn) settingsDoneBtn.addEventListener("click", closeScreen);
for (const el of [soundInput, volumeInput].filter(Boolean)) {
  el.addEventListener("input", applySettingsFromUI);
}

// Render the Help content once at boot — the dialog always reflects the locked
// content contract, never stale markup.
if (helpBody) renderHelp(helpBody);

// Exported as the shell's run seam: the loop (and the tests) drive a live
// score/over state through it; the game-over seam below records the best.
export const run = createRun({ storage: storage(), ship: createShip({ x: 400, y: 300, heading: DEFAULT_HEADING }) });

const renderBestLines = () => {
  const text = `BEST ${run.best}`;
  if (bestStart) bestStart.textContent = text;
  if (overBest) overBest.textContent = text;
};
renderBestLines();

// Deterministic static stars in the shell — [x fraction, y fraction, radius].
const SHELL_STARS = [
  [0.12, 0.18, 2.0], [0.30, 0.08, 1.4], [0.52, 0.24, 2.4],
  [0.70, 0.12, 1.6], [0.86, 0.28, 2.2], [0.42, 0.40, 1.3],
  [0.10, 0.40, 1.5], [0.80, 0.05, 1.2],
];

// Paint the canvas world shell once — a static frame, not an animation loop.
function paintShell() {
  if (!canvas || typeof canvas.getContext !== "function") return;
  const w = canvas.clientWidth || 800;
  const h = canvas.clientHeight || 600;
  // A redundant resize (same size) must not reallocate the backing store.
  if (canvas.width === w && canvas.height === h) return;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = PALETTE.BACKGROUND;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = PALETTE.STAR;
  for (const [fx, fy, r] of SHELL_STARS) {
    ctx.beginPath();
    ctx.arc(fx * w, fy * h, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = PALETTE.HORIZON;
  ctx.lineWidth = 2;
  const horizonY = h * 0.7;
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  ctx.lineTo(w, horizonY);
  ctx.stroke();
}

function startGame() {
  if (!startScreen || !world) return;
  if (!startScreen.classList.contains("hidden")) {
    startScreen.classList.add("hidden");
    startScreen.setAttribute("aria-hidden", "true");
  }
  if (!world.classList.contains("active")) {
    world.classList.add("active");
    world.setAttribute("aria-hidden", "false");
    paintShell();
  }
  // The start screen and its button are display:none now — move focus into the
  // world so it never drops silently to BODY.
  if (typeof world.focus === "function") world.focus();
}

if (startButton) startButton.addEventListener("click", startGame);

// Keep the static shell following the window: a resize repaints the static frame
// at the new size. Nothing moves, nothing loops, nothing schedules on resize.
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("resize", () => {
    if (world && world.classList.contains("active")) paintShell();
  });
}

function showGameOverScreen() {
  if (!gameOverScreen) return;
  if (overScore) overScore.textContent = `SCORE ${run.hud.score}`;
  if (overBest) overBest.textContent = `BEST ${run.best}`;
  gameOverScreen.classList.remove("hidden");
  gameOverScreen.setAttribute("aria-hidden", "false");
}

function hideGameOverScreen() {
  if (!gameOverScreen) return;
  gameOverScreen.classList.add("hidden");
  gameOverScreen.setAttribute("aria-hidden", "true");
}

function restartGame() {
  restartRun(run);
  renderBestLines();
  hideGameOverScreen();
}

// ---- Pause menu (issue #205) ----------------------------------------------
// The pause menu is the product's "stop": Esc or P (and window blur — focus
// loss) freezes the game and opens the menu. The shell stays static (no game
// loop): "frozen" means no game key works while the menu is open — Enter/R
// cannot start or restart — the painted scene stays visible behind the overlay
// and nothing repaints. Resume closes the menu and focuses the world; Restart
// resets the run in-page (the same restart seam as the Game Over screen) and
// closes the menu; Help and Settings open the shared dialogs over the menu and
// close back to it; Exit is a static link to the site picker. F toggles
// fullscreen from anywhere and never disturbs the menu.
const pauseEl = document.getElementById("pause");
const pauseBtn = document.getElementById("pause-btn");
const resumeBtn = document.getElementById("resume-btn");
const restartBtn = document.getElementById("restart-btn");
const pauseHelpBtn = document.getElementById("pause-help-btn");
const pauseSettingsBtn = document.getElementById("pause-settings-btn");

let paused = false;   // the pause menu is open — the game is frozen

// Exported as the shell's pause seam, the same way `run` is the game's seam.
export function isPaused() {
  return paused;
}

// The menu only opens while the game is live: the world is active and the run
// is not over. Before Start, after Game Over, or while no game area exists,
// the causes above are no-ops (the menu must never re-show the start screen).
function isGameLive() {
  return !!(world && world.classList.contains("active") && !run.over);
}

function pauseFocusables() {
  if (!pauseEl || typeof pauseEl.querySelectorAll !== "function") return [];
  return Array.from(pauseEl.querySelectorAll(".menu-btn"));
}

function openPauseMenu() {
  if (paused || !isGameLive() || !pauseEl) return;
  paused = true;
  pauseEl.classList.add("active");
  pauseEl.setAttribute("aria-hidden", "false");
  // The menu claims aria-modal="true": the underlying world must not be
  // reachable behind it. Inert keeps the painted scene visible (aria-hidden
  // stays "false"); inert only removes it from the tab order.
  if (world) world.inert = true;
  // Focus the first control, so the keyboard user never hunts for it — the Exit
  // link is last in the order, not the first.
  const focusTarget = resumeBtn ?? pauseFocusables()[0];
  if (focusTarget && typeof focusTarget.focus === "function") focusTarget.focus();
}

function closePauseMenu() {
  if (!paused || !pauseEl) return;
  paused = false;
  pauseEl.classList.remove("active");
  pauseEl.setAttribute("aria-hidden", "true");
  if (world) world.inert = false;
  // Focus returns to the world so the game keeps its focused shell after the menu.
  if (world && typeof world.focus === "function") world.focus();
}

// F toggles fullscreen from anywhere (start screen, world, pause menu, dialog).
// It never disturbs the pause menu or any dialog.
function toggleFullscreen() {
  const doc = document;
  if (!doc || !doc.documentElement) return;
  try {
    if (doc.fullscreenElement) {
      const r = doc.exitFullscreen?.();
      if (r && typeof r.catch === "function") r.catch(() => {});
    } else {
      const r = doc.documentElement.requestFullscreen?.();
      if (r && typeof r.catch === "function") r.catch(() => {});
    }
  } catch { /* fullscreen unavailable — the game still runs */ }
}

// The same three causes funnel into openPauseMenu: Esc/P (when the shell is live),
// the browser losing focus (window blur), and the HUD pause button on coarse
// pointers. Resume closes and resumes; Restart resets in-page and closes;
// Help and Settings open the shared dialogs over the menu (and close back to it).
if (pauseBtn) pauseBtn.addEventListener("click", () => openPauseMenu());
if (resumeBtn) resumeBtn.addEventListener("click", () => closePauseMenu());
if (restartBtn) restartBtn.addEventListener("click", () => {
  restartGame();   // reset the run in-page — no reload, no storage rewrite
  closePauseMenu();
});
if (pauseHelpBtn) pauseHelpBtn.addEventListener("click", () => openScreen("help", pauseHelpBtn, pauseEl));
if (pauseSettingsBtn) pauseSettingsBtn.addEventListener("click", () => openScreen("settings", pauseSettingsBtn, pauseEl));

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("blur", () => {
    if (isGameLive()) openPauseMenu();
  });
}

// One capture-phase document listener owns the keyboard, in priority order:
// F toggles fullscreen from anywhere (the menu never moves); a dialog open takes
// over (Escape closes it, Tab/Shift+Tab traps focus inside it — stepping,
// wrapping, pulling escaped focus back to the first control); a pause menu open
// takes over (Esc/P toggles it closed, Tab/Shift+Tab traps focus inside it —
// stepping, wrapping, pulling escaped focus back to the first control — and
// everything else is ignored so the game cannot advance); then the Game Over
// restart, the start-screen Enter and the remaining keys, handled below.
document.addEventListener("keydown", (event) => {
  // Held keys auto-repeat: a repeat event must never toggle anything — the user
  // still holds the key, so the menu must not close (or fullscreen/dialog)
  // under their hand.
  if (event.repeat) return;
  // F toggles fullscreen from anywhere — the world, the start screen, the pause
  // menu or any dialog — and never disturbs the menu.
  if (event.key === "F" || event.code === "KeyF") {
    toggleFullscreen();
    return;
  }
  if (activeScreen) {
    if (event.key === "Escape" || event.code === "Escape") {
      closeScreen();
      return;
    }
    const isTab = event.key === "Tab" || event.code === "Tab";
    if (!isTab) return;
    const el = activeScreen === "help" ? helpEl : settingsEl;
    if (!el) return;
    const focusables = dialogFocusables(el);
    if (focusables.length === 0) return;
    const current = document.activeElement;
    const idx = focusables.indexOf(current);
    event.preventDefault();
    if (idx === -1) {
      // Focus escaped the dialog — pull it back to the first control.
      focusables[0].focus();
      return;
    }
    if (event.shiftKey) {
      focusables[idx === 0 ? focusables.length - 1 : idx - 1].focus();
    } else {
      focusables[idx === focusables.length - 1 ? 0 : idx + 1].focus();
    }
    return;
  }
  if (paused) {
    // The pause menu owns the keyboard: Esc/P toggle it closed; everything else
    // — Enter, R, letters — is ignored so the game cannot advance behind the menu.
    if (event.key === "Escape" || event.code === "Escape"
        || event.key === "p" || event.key === "P" || event.code === "KeyP") {
      closePauseMenu();
      return;
    }
    // Tab/Shift+Tab stay inside the menu: step through the menu's items, wrap at
    // the boundaries, and pull focus back to the first item when it escaped
    // (a click lands outside the overlay — focus rests on the body or the world).
    const isTab = event.key === "Tab" || event.code === "Tab";
    if (!isTab) return;
    const focusables = pauseFocusables();
    if (focusables.length === 0) return;
    const current = document.activeElement;
    const idx = focusables.indexOf(current);
    event.preventDefault();
    if (idx === -1) {
      focusables[0].focus();
      return;
    }
    if (event.shiftKey) {
      focusables[idx === 0 ? focusables.length - 1 : idx - 1].focus();
    } else {
      focusables[idx === focusables.length - 1 ? 0 : idx + 1].focus();
    }
    return;
  }
  if (event.key === "Escape" || event.code === "Escape"
      || event.key === "p" || event.key === "P" || event.code === "KeyP") {
    openPauseMenu();   // no-op when the game is not live (before Start / after Game Over)
    return;
  }
  if (run.over && (event.key === "Enter" || event.key === "r" || event.key === "R")) {
    restartGame();
    return;
  }
  if (event.key !== "Enter") return;
  if (!startScreen || startScreen.classList.contains("hidden")) return;
  // Enter on the exit link must not start the game: the link navigates to the picker.
  if (event.target === exitLink) return;
  startGame();
}, true);

// The shell's Game Over entry point — the loop calls this when the ship is
// destroyed. It marks the run over, records the best through the same
// idempotent writeBestScore path (so any caller of the seam — not only the
// contactShip flow — records the best, even one that never went live), and
// shows the Game Over screen with the run's final score and the best score.
// Kept explicit so the screens render the run's state, never stale markup.
export function gameOver() {
  closePauseMenu();   // the menu must never sit over the end state — hand the screen back
  run.over = true;
  run.best = writeBestScore(run.storage, run.hud.score);
  showGameOverScreen();
}
