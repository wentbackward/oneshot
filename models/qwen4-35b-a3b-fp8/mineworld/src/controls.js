// controls.js — the product's own declaration of its controls (ticket
// 319). One entry per control that exists: the start screen's summary
// renders from this list, and the window.mineworld hook hands the same
// list out, so the Help screen (ticket 307) documents from the product's
// declaration instead of hardcoding around it. `touch: true` marks a
// control that only exists on touch screens: the desktop start screen
// skips those rows, Help lists them under touch. One source, no second
// list to drift.

export const CONTROLS = [
  { id: "walk", label: "Walk: W A S D" },
  { id: "jump", label: "Jump: Space" },
  { id: "look", label: "Look: mouse or arrow keys" },
  { id: "pause", label: "Pause: Esc" },
  { id: "touch-pause", label: "Pause: the on-screen Pause button", touch: true },
  { id: "fullscreen", label: "Full screen: F or the Full screen button" },
];
