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
// Two full-screen aria-modal dialogs opened from the start screen (the pause menu
// wires the same seam — openScreen/closeScreen — in the pause-menu ticket). The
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

// The seam the pause menu (#205) will wire its Help/Settings buttons to: open a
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

// One capture-phase document listener owns the keyboard. While a dialog is open
// it takes over: Escape closes the dialog (never starts or restarts the run),
// Tab/Shift+Tab traps focus inside it — stepping through the dialog's focusable
// controls, wrapping at the boundaries, and pulling focus back to the first
// control when focus escaped the dialog (a click landed outside it). When no
// dialog is open the keyboard is left to the start screen / Game Over / the exit
// link (handled below), exactly as before the dialogs existed.
document.addEventListener("keydown", (event) => {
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
  run.over = true;
  run.best = writeBestScore(run.storage, run.hud.score);
  showGameOverScreen();
}
