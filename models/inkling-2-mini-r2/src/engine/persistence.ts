/**
 * Persistence seam for the 2048 engine — pure, headless.
 *
 * No DOM, no timers, no network, no browser globals: the walk-and-import
 * scaffold test imports this module under stock node without flags.
 * Erasable-only TypeScript: no enums, namespaces, or parameter properties.
 *
 * Contract (documented in docs/DECISIONS.md):
 *  - one record per grid size, stored at `2048.state.<gridSize>` as JSON:
 *    `{ gridSize, board, score, undoStack, best }` — gridSize is always
 *    3, 4 or 5 and always matches the requested grid size; board is the
 *    gridSize x gridSize board; score is finite >= 0; undoStack is the
 *    pre-move {board, score} entries (oldest first, at most UNDO_LIMIT);
 *    best is the per-grid-size best score (finite >= 0).
 *  - `loadPersistedState(storage, gridSize)` reads the record back and
 *    validates it: a missing, corrupt, wrong-shaped or unreadable record
 *    loads to the documented defaults (empty board, zero score, empty
 *    undo stack, best 0) and never throws — `found` is false and the
 *    caller decides whether to resume (found) or start fresh (not found).
 *    An invalid gridSize argument is rejected up front (same as the engine).
 *  - `savePersistedState(storage, gridSize, state)` writes the record.
 *    The stored best is only ever replaced by a higher one
 *    (max of the stored best and the given best), so a stale lower best
 *    never downgrades the stored record. Storage errors are swallowed —
 *    save never throws. If the record cannot be read (unavailable
 *    storage), save skips the write entirely rather than blindly
 *    overwriting a record it cannot read — the returned state is the
 *    state it was given. Garbage input never clobbers a stored record:
 *    save leaves storage untouched and returns the (best-effort stored)
 *    state.
 *  - `recordBestScore(storage, gridSize, score)` records a finite integer
 *    score > 0 as the per-grid-size best when it exceeds the stored best —
 *    the stored value is never lowered or rewritten with an equal one, so
 *    the best is monotonically non-decreasing and survives a reload. Any
 *    other input (non-number, non-integer, non-finite, non-positive) is
 *    garbage and is rejected: the stored best is returned and nothing is
 *    written. It only updates an existing, valid record (a game record is
 *    written by savePersistedState); on virgin storage a valid score is
 *    returned as the computed best without manufacturing a record with an
 *    empty board. Never throws.
 */

import { MIN_GRID_SIZE, MAX_GRID_SIZE, UNDO_LIMIT } from "./index.ts";
import type { UndoEntry } from "./index.ts";

/** One persisted record for a grid size — the unit save/load round-trips. */
export interface PersistedGameState {
  gridSize: number;
  board: number[][];
  score: number;
  undoStack: UndoEntry[];
  best: number;
}

export interface LoadedPersistedState {
  /** true when a valid record was found; false → the defaults are returned. */
  found: boolean;
  state: PersistedGameState;
}

/**
 * Storage-like — the browser's localStorage is one implementation of this.
 * Only getItem/setItem are required; the persistence layer never touches
 * storage beyond them.
 */
export interface StorageLike {
  getItem(key: string): string | null | undefined;
  setItem(key: string, value: string): void;
}

export const STATE_KEY_PREFIX = "2048.state.";

/** The storage key for one grid size. Throws on an invalid grid size. */
export function stateKey(gridSize: number): string {
  assertGridSize(gridSize);
  return `${STATE_KEY_PREFIX}${gridSize}`;
}

/** The documented first-game default: empty board, zero score, empty undo stack, best 0. */
export function createDefaultState(gridSize: number): PersistedGameState {
  assertGridSize(gridSize);
  const board: number[][] = [];
  for (let r = 0; r < gridSize; r += 1) board.push(new Array(gridSize).fill(0));
  return { gridSize, board, score: 0, undoStack: [], best: 0 };
}

function assertGridSize(gridSize: number): void {
  if (typeof gridSize !== "number" || !Number.isInteger(gridSize) || gridSize < MIN_GRID_SIZE || gridSize > MAX_GRID_SIZE) {
    throw new Error(`persistence: gridSize must be an integer in [${MIN_GRID_SIZE}, ${MAX_GRID_SIZE}], got ${gridSize}`);
  }
}

function isValidGrid(board: unknown, size: number): boolean {
  if (!Array.isArray(board) || board.length !== size) return false;
  for (const row of board) {
    if (!Array.isArray(row) || row.length !== size) return false;
    for (const v of row) {
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return false;
    }
  }
  return true;
}

/** Shape validation for a payload/state: gridSize match, board, score, best, undo stack. */
function isValidState(value: unknown, gridSize: number): value is PersistedGameState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (v.gridSize !== gridSize) return false;
  if (!isValidGrid(v.board, gridSize)) return false;
  if (typeof v.score !== "number" || !Number.isFinite(v.score) || v.score < 0) return false;
  if (typeof v.best !== "number" || !Number.isFinite(v.best) || v.best < 0) return false;
  if (!Array.isArray(v.undoStack) || v.undoStack.length > UNDO_LIMIT) return false;
  for (const entry of v.undoStack) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
    const e = entry as Record<string, unknown>;
    if (!isValidGrid(e.board, gridSize)) return false;
    if (typeof e.score !== "number" || !Number.isFinite(e.score) || e.score < 0) return false;
  }
  return true;
}

type ReadResult =
  | { status: "ok"; record: PersistedGameState }
  | { status: "missing" | "invalid" | "unavailable" };

/**
 * Read and validate the raw record. Missing/invalid/unavailable storage all
 * degrade to a status — never to an exception. "unavailable" means storage
 * threw, so the caller must not trust the absence of a record.
 */
function readStateRecord(storage: StorageLike | null | undefined, gridSize: number): ReadResult {
  if (!storage || typeof storage.getItem !== "function") return { status: "unavailable" };
  let raw: unknown;
  try {
    raw = storage.getItem(stateKey(gridSize));
  } catch {
    return { status: "unavailable" };
  }
  if (raw === null || raw === undefined) return { status: "missing" };
  const text = String(raw).trim();
  if (!text) return { status: "missing" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { status: "invalid" };
  }
  if (!isValidState(parsed, gridSize)) return { status: "invalid" };
  return { status: "ok", record: parsed };
}

/** Load the record for the grid size. Found → the record; otherwise → the defaults. */
export function loadPersistedState(storage: StorageLike | null | undefined, gridSize: number): LoadedPersistedState {
  assertGridSize(gridSize);
  const read = readStateRecord(storage, gridSize);
  if (read.status === "ok") return { found: true, state: read.record };
  return { found: false, state: createDefaultState(gridSize) };
}

/**
 * Write the record. The stored best is only ever replaced by a higher one
 * (the max of the stored best and the given best), so a stale lower best
 * never downgrades the stored record. Storage errors are swallowed.
 * Returns the state actually written — the input on unreadable storage (the
 * write is skipped), the best-effort stored record on garbage input —
 * never throws.
 */
export function savePersistedState(storage: StorageLike | null | undefined, gridSize: number, state: PersistedGameState): PersistedGameState {
  assertGridSize(gridSize);
  if (!isValidState(state, gridSize)) {
    // Garbage must never clobber a stored record: leave storage untouched.
    const read = readStateRecord(storage, gridSize);
    return read.status === "ok" ? read.record : createDefaultState(gridSize);
  }
  const read = readStateRecord(storage, gridSize);
  if (read.status === "unavailable") {
    // The best is unknown — overwriting the record would risk a higher
    // stored best, so the write is skipped.
    return state;
  }
  const storedBest = read.status === "ok" ? read.record.best : 0;
  const record: PersistedGameState = {
    gridSize,
    board: state.board.map((row) => row.slice()),
    score: state.score,
    undoStack: state.undoStack.map((entry) => ({ board: entry.board.map((row) => row.slice()), score: entry.score })),
    best: Math.max(storedBest, state.best),
  };
  if (storage && typeof storage.setItem === "function") {
    try {
      storage.setItem(stateKey(gridSize), JSON.stringify(record));
    } catch {
      // Storage unavailable (e.g. quota or blocked) — swallow; the record is returned optimistically.
    }
  }
  return record;
}

/**
 * Record a finite integer score > 0 as the per-grid-size best when it
 * exceeds the stored best. Any other input (non-number, non-integer,
 * non-finite, non-positive) is garbage: the stored best is returned and
 * nothing is written — never a silent floor or string coercion. A stored
 * value is only ever replaced by a higher one — never lowered, and an
 * equal score triggers no write. Returns the effective best: the input
 * score when it wins on virgin storage (nothing to attach it to — no record
 * is created), otherwise the stored or grown best. Only updates an existing,
 * valid record (a game record is written by savePersistedState). Never
 * throws.
 */
export function recordBestScore(storage: StorageLike | null | undefined, gridSize: number, score: number): number {
  assertGridSize(gridSize);
  const read = readStateRecord(storage, gridSize);
  const storedBest = read.status === "ok" ? read.record.best : 0;
  // A score is a finite integer > 0; anything else is garbage, never a
  // request to floor-coerce or coerce a string.
  const n = typeof score === "number" ? score : NaN;
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) return storedBest;
  if (n <= storedBest) return storedBest;
  if (read.status !== "ok") return n; // virgin/unavailable storage — nothing to attach the best to
  const record: PersistedGameState = {
    gridSize,
    board: read.record.board,
    score: read.record.score,
    undoStack: read.record.undoStack,
    best: n,
  };
  if (storage && typeof storage.setItem === "function") {
    try {
      storage.setItem(stateKey(gridSize), JSON.stringify(record));
    } catch {
      // Storage unavailable — swallow; the best is returned optimistically.
    }
  }
  return n;
}
