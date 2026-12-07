/**
 * Pure game-logic module — STUB.
 *
 * The real engine (grid, slide/merge, spawn, undo stack, win/game-over,
 * localStorage persistence) lands in a later ticket. Nothing in this module
 * may touch the DOM or browser globals: every future engine contract must be
 * headless-testable under stock node.
 *
 * Erasable-only TypeScript (no enums, namespaces or parameter properties):
 * the walk-and-import test imports this file under stock node without flags.
 */
export const ENGINE_STAGE = "stub";

