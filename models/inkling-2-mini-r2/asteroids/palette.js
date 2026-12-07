// palette.js — the Asteroid Horizon geometric palette (PRD §Visual direction).
//
// A named-hex constant block: the single source of truth for the look. The canvas
// shell is painted from these values and the page's CSS custom properties are set
// from the same block (see main.js), so the start screen and the world shell can
// never drift apart. The contrast plan is recorded in docs/DECISIONS.md.
//
// PRD §1: fully geometric — no image assets, no fonts, no external art.
export const PALETTE = Object.freeze({
  // Calm, dark background everything pops against.
  BACKGROUND: "#0a0e1a",
  // Dim backdrop details: stars and the static horizon line on the canvas shell.
  STAR: "#d8e2ee",
  HORIZON: "#2a3650",
  // Ink and dim text on the dark background.
  INK: "#e3ecf4",
  DIM: "#8195a8",
  // The game's focal colours, all lighter than their neighbours on the background.
  ACCENT: "#45f3e8",
  SHIP: "#45f3e8",
  LASER: "#ffe066",
  ASTEROID: "#e2a04d",
  DRONE: "#ff5e7a",
  ALERT: "#ffc857",
  DANGER: "#ff5e7a",
});

