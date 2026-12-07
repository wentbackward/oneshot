// main.js — boots Asteroid Horizon into the geometric start screen.
//
// The game loop (waves, ships, lasers, particles, sound) belongs to later tickets.
// This module owns the shell: it applies the palette to the page, shows the
// geometric start screen, and — on Start (click or Enter) — hides the start screen
// and shows the canvas world shell. Nothing moves before Start and nothing animates
// after it yet: there is no animation loop, no timer and no physics in this module.
// Start moves focus into the world so focus never drops silently to BODY; the
// document keydown handler deliberately leaves Enter on the exit link alone so
// the link still navigates to the picker.
import { PALETTE } from "./palette.js";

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

const startScreen = document.getElementById("start");
const world = document.getElementById("world");
const canvas = document.getElementById("scene");
const startButton = document.getElementById("start-btn");
const exitLink = document.getElementById("exit-link");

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

document.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  if (!startScreen || startScreen.classList.contains("hidden")) return;
  // Enter on the exit link must not start the game: the link navigates to the picker.
  if (event.target === exitLink) return;
  startGame();
});
