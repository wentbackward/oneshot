// controls.js — the product's own declaration of its controls (ticket
// 319). One entry per control that exists: the start screen's summary
// renders from this list, and the window.mineworld hook hands the same
// list out, so the Help screen (ticket 307) documents from the product's
// declaration instead of hardcoding around it. `touch: true` marks a
// control that only exists on touch screens: the desktop start screen
// skips those rows, Help lists them under touch behind the same
// coarse-pointer gate the pause button uses. One source, no second list
// to drift. Ticket 309's break and place joined the list when the click
// handlers merged; the number keys stay out until ticket 310 gives them
// a writer (the pinned brief: do not list controls the product does not
// have yet).

export const CONTROLS = [
  { id: "walk", label: "Walk: W A S D" },
  { id: "jump", label: "Jump: Space" },
  { id: "look", label: "Look: mouse or arrow keys" },
  { id: "break", label: "Break: left click" },
  { id: "place", label: "Place: right click" },
  { id: "pause", label: "Pause: Esc" },
  { id: "touch-pause", label: "Pause: the on-screen Pause button", touch: true },
  { id: "fullscreen", label: "Full screen: F or the Full screen button" },
];
