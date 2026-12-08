/**
 * Pure 2048 engine — headless.
 *
 * No DOM, no timers, no network, no browser globals: the walk-and-import
 * scaffold test imports this module under stock node without flags.
 * Erasable-only TypeScript: no enums, namespaces, or parameter properties.
 *
 * Contract (documented in docs/DECISIONS.md):
 *  - `createGame({ gridSize, prng, initialBoard, initialScore, initialUndoStack })`
 *    — `gridSize` defaults to
 *    4 (3, 4 and 5 are honoured; anything else throws). `prng` defaults to
 *    Math.random; tests inject a seeded PRNG (e.g. mulberry32). `initialBoard`
 *    is an optional fully-crafted starting board: when given, no 2-tile
 *    initial spawn happens and the board defines the size (an explicit
 *    `gridSize` must match it). The 2-tile initial spawn otherwise happens
 *    at init for the default path — two tiles, cell first (draw 1), value
 *    second (draw 2: < 0.9 → 2, else 4), each drawn from `prng`.
 *    `initialScore` (a finite >= 0 number) and `initialUndoStack` (the
 *    pre-move {board, score} entries, max 10, oldest first, each entry
 *    validated against the size) are the resume seam the persistence
 *    ticket drives: they restore a saved run exactly (the board already
 *    seen, the score accumulated and the undo history). Both require
 *    `initialBoard` — without it the spawn would produce a half-restored/
 *    half-fresh run — and both are validated and throw on anything else,
 *    exactly like `initialBoard`.
 *  - `move(direction)`: slide+merge along the direction (each row/column
 *    independently; an identical adjacent pair is consumed at most once per
 *    move; no tile produced by the move re-merges in that same move). A move
 *    that changes the board pushes the pre-move {board, score} onto the
 *    undo stack (max 10 entries — an 11th push drops the oldest), applies
 *    the merge, spawns exactly one tile (90% 2 / 10% 4) on a random empty
 *    cell, re-derives the win state (2048 appeared → the run is won, sticky)
 *    and the game-over state. A no-op move leaves the board, the score and
 *    the undo stack untouched and spawns nothing.
 *  - `won`: sticky — once any cell contains 2048 the run stays won (even
 *    through undo). `winDismissed` is false until `keepPlaying()` is called;
 *    the run continues and keeps scoring.
 *  - `over`: the board is full AND no orthogonal merge exists in any row or
 *    column AND the run is not won (a full board that is already won is not
 *    game-over). Re-derived on every board change (move and undo).
 *  - `undo()`: pops the stack and restores the exact pre-move {board, score}
 *    pair; a no-op on an empty stack. `game.grid` always returns a fresh
 *    deep copy, so callers can never mutate engine state.
 *  - `slideAndMerge(grid, direction)` is the same pure slide primitive the
 *    game uses, exported so crafted rows/columns are directly testable.
 */

export type Direction = "up" | "down" | "left" | "right";

/**
 * One undo entry: the pre-move {board, score} the move consumed.
 * Boards are always deep copies — no caller can mutate engine state.
 */
export interface UndoEntry {
  board: number[][];
  score: number;
}

export const MIN_GRID_SIZE = 3;
export const MAX_GRID_SIZE = 5;
export const DEFAULT_GRID_SIZE = 4;
export const WIN_TILE = 2048;
export const UNDO_LIMIT = 10;
export const INITIAL_TILE_COUNT = 2;
export const SPAWN_TWO_PROBABILITY = 0.9;

export interface GameOptions {
  gridSize?: number;
  prng?: () => number;
  initialBoard?: number[][];
  initialScore?: number;
  initialUndoStack?: UndoEntry[];
}

export interface MoveResult {
  changed: boolean;
}

export interface Game {
  readonly size: number;
  readonly grid: number[][];
  readonly score: number;
  readonly won: boolean;
  readonly over: boolean;
  readonly winDismissed: boolean;
  readonly undoDepth: number;
  readonly undoStack: UndoEntry[];
  move: (direction: Direction) => MoveResult;
  undo: () => boolean;
  keepPlaying: () => void;
}

/**
 * mulberry32 — the seeded PRNG tests inject into the engine. Deterministic
 * given the seed: identical draws across runs. (Standard public-domain
 * generator; seeded by the caller — the engine does not own the seed.)
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Slide-and-merge a single line, tiles pushed towards index 0. Returns the
 * merged row (padded to the input length with zeros) and the points gained
 * (the sum of the merged tile values). Each identical adjacent pair is
 * consumed at most once per move; a merged tile never re-merges in the same
 * move.
 */
export function slideLine(line: number[]): { row: number[]; gained: number } {
  const tiles = line.filter((value) => value !== 0);
  const row: number[] = [];
  let gained = 0;
  let i = 0;
  while (i < tiles.length) {
    if (i + 1 < tiles.length && tiles[i] === tiles[i + 1]) {
      row.push(tiles[i] * 2);
      gained += tiles[i] * 2;
      i += 2;
    } else {
      row.push(tiles[i]);
      i += 1;
    }
  }
  while (row.length < line.length) row.push(0);
  return { row, gained };
}

/**
 * Slide-and-merge every row (left/right) or column (up/down) of the board,
 * independently. Returns the new board, the points gained, and whether the
 * board changed.
 */
export function slideAndMerge(grid: number[][], direction: Direction): { grid: number[][]; gained: number; changed: boolean } {
  const size = grid.length;
  const next = grid.map((row) => row.slice());
  let gained = 0;
  for (let i = 0; i < size; i += 1) {
    // Pull the i-th line in slide order: index 0 is the cell tiles slide towards.
    const line: number[] = [];
    for (let k = 0; k < size; k += 1) {
      if (direction === "left") line.push(grid[i][k]);
      else if (direction === "right") line.push(grid[i][size - 1 - k]);
      else if (direction === "up") line.push(grid[k][i]);
      else line.push(grid[size - 1 - k][i]); // down: index 0 = bottom cell
    }
    const { row, gained: g } = slideLine(line);
    gained += g;
    for (let k = 0; k < size; k += 1) {
      if (direction === "left") next[i][k] = row[k];
      else if (direction === "right") next[i][size - 1 - k] = row[k];
      else if (direction === "up") next[k][i] = row[k];
      else next[size - 1 - k][i] = row[k]; // down
    }
  }
  let changed = false;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (grid[r][c] !== next[r][c]) changed = true;
    }
  }
  return { grid: next, gained, changed };
}

function isFull(grid: number[][]): boolean {
  for (const row of grid) for (const v of row) if (v === 0) return false;
  return true;
}

function hasOrthogonalMerge(grid: number[][]): boolean {
  const size = grid.length;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const v = grid[r][c];
      if (v === 0) continue;
      if (c + 1 < size && grid[r][c + 1] === v) return true;
      if (r + 1 < size && grid[r + 1][c] === v) return true;
    }
  }
  return false;
}

function boardHasWinTile(grid: number[][]): boolean {
  for (const row of grid) for (const v of row) if (v === WIN_TILE) return true;
  return false;
}

function emptyCells(grid: number[][]): [number, number][] {
  const cells: [number, number][] = [];
  for (let r = 0; r < grid.length; r += 1) {
    for (let c = 0; c < grid[r].length; c += 1) {
      if (grid[r][c] === 0) cells.push([r, c]);
    }
  }
  return cells;
}

function cloneGrid(grid: number[][]): number[][] {
  return grid.map((row) => row.slice());
}

function validateBoard(board: number[][], size: number, source: string): void {
  if (!Array.isArray(board) || board.length !== size) {
    throw new Error(`createGame: ${source} must be an array of ${size} rows, got ${Array.isArray(board) ? board.length : typeof board}`);
  }
  for (const row of board) {
    if (!Array.isArray(row) || row.length !== size) {
      throw new Error(`createGame: every ${source} row must have length ${size}, got ${Array.isArray(row) ? row.length : typeof row}`);
    }
    for (const v of row) {
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
        throw new Error(`createGame: ${source} cells must be finite numbers >= 0, got ${v}`);
      }
    }
  }
}

/**
 * Validate a resume seam undo-stack argument: must be an array of at most
 * UNDO_LIMIT entries, each an object with a fully-shaped board (size x size,
 * finite numbers >= 0) and a finite score >= 0. Throws with the source named.
 */
function validateUndoStack(stack: UndoEntry[], size: number, source: string): void {
  if (!Array.isArray(stack)) {
    throw new Error(`createGame: ${source} must be an array of ${size}x${size}-board entries, got ${typeof stack}`);
  }
  if (stack.length > UNDO_LIMIT) {
    throw new Error(`createGame: ${source} must hold at most ${UNDO_LIMIT} entries, got ${stack.length}`);
  }
  for (let i = 0; i < stack.length; i += 1) {
    const entry = stack[i];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`createGame: ${source} entry ${i} must be an object, got ${typeof entry}`);
    }
    if (!Array.isArray(entry.board) || entry.board.length !== size) {
      throw new Error(`createGame: ${source} entry ${i} board must be an array of ${size} rows, got ${Array.isArray(entry.board) ? entry.board.length : typeof entry.board}`);
    }
    for (let r = 0; r < size; r += 1) {
      const row = entry.board[r];
      if (!Array.isArray(row) || row.length !== size) {
        throw new Error(`createGame: ${source} entry ${i} row ${r} must have length ${size}, got ${Array.isArray(row) ? row.length : typeof row}`);
      }
      for (const v of row) {
        if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
          throw new Error(`createGame: ${source} entry ${i} cells must be finite numbers >= 0, got ${v}`);
        }
      }
    }
    if (typeof entry.score !== "number" || !Number.isFinite(entry.score) || entry.score < 0) {
      throw new Error(`createGame: ${source} entry ${i} score must be a finite number >= 0, got ${entry.score}`);
    }
  }
}

/**
 * Create a game.
 *
 * - `gridSize` (default 4): the 3x3/4x4/5x5 modes. Throws on anything else.
 * - `prng` (default Math.random): the seeded PRNG the caller injects for
 *   deterministic init and spawns.
 * - `initialBoard` (optional): a fully-crafted starting board. When given,
 *   it defines the size (and must match an explicit `gridSize`); no 2-tile
 *   initial spawn happens. Cells must be finite numbers >= 0.
 * - `initialScore` (optional): the score accumulated so far (finite >= 0).
 *   Defaults to 0. Requires `initialBoard` — the resume seam restores the
 *   board already seen (a fresh 2-tile spawn on an empty board would be a
 *   half-restored run) — and together with `initialUndoStack` restores a
 *   saved run exactly. Throws on anything else.
 * - `initialUndoStack` (optional): the pre-move {board, score} entries,
 *   oldest first, at most UNDO_LIMIT entries; each board must be fully
 *   shaped (size x size, finite numbers >= 0) and each score finite >= 0.
 *   Also requires `initialBoard` (same reason). Undo entries hold the
 *   pre-move {board, score} before the move is applied.
 *
 * Undo entries hold the pre-move {board, score} before the move is applied.
 */
export function createGame(options: GameOptions = {}): Game {
  const initialBoard = options.initialBoard;
  const size = initialBoard ? initialBoard.length : options.gridSize ?? DEFAULT_GRID_SIZE;
  if (!Number.isInteger(size) || size < MIN_GRID_SIZE || size > MAX_GRID_SIZE) {
    throw new Error(`createGame: gridSize must be an integer in [${MIN_GRID_SIZE}, ${MAX_GRID_SIZE}], got ${initialBoard ? initialBoard.length : options.gridSize}`);
  }
  if (initialBoard && options.gridSize !== undefined && options.gridSize !== size) {
    throw new Error(`createGame: gridSize ${options.gridSize} does not match initialBoard (${size}x${size})`);
  }
  if (initialBoard) validateBoard(initialBoard, size, "initialBoard");
  const initialScore = options.initialScore;
  const initialUndoStack = options.initialUndoStack;
  // The resume seam restores a saved run exactly — the board that was saved,
  // the score accumulated and the undo history. Given without the board, the
  // engine would spawn 2 fresh tiles on an empty board and produce a
  // half-restored/half-fresh run, so both options require initialBoard.
  if ((initialScore !== undefined || initialUndoStack !== undefined) && !initialBoard) {
    throw new Error("createGame: initialScore/initialUndoStack require initialBoard — the resume seam restores the board already seen; without it a saved run would be half-restored (score and stack over a freshly spawned board)");
  }
  if (initialScore !== undefined && (typeof initialScore !== "number" || !Number.isFinite(initialScore) || initialScore < 0)) {
    throw new Error(`createGame: initialScore must be a finite number >= 0, got ${initialScore}`);
  }
  if (initialUndoStack !== undefined) validateUndoStack(initialUndoStack, size, "initialUndoStack");

  const prng = options.prng ?? Math.random;

  function buildInitialGrid(): number[][] {
    const grid: number[][] = [];
    for (let r = 0; r < size; r += 1) grid.push(new Array(size).fill(0));
    return grid;
  }

  function placeTile(grid: number[][]): void {
    const cells = emptyCells(grid);
    if (cells.length === 0) return; // a changed move always leaves at least one empty cell
    const [r, c] = cells[Math.floor(prng() * cells.length)];
    grid[r][c] = prng() < SPAWN_TWO_PROBABILITY ? 2 : 4;
  }

  let grid: number[][] = initialBoard ? cloneGrid(initialBoard) : buildInitialGrid();
  if (!initialBoard) {
    for (let tile = 0; tile < INITIAL_TILE_COUNT; tile += 1) placeTile(grid);
  }

  let score = initialScore ?? 0;
  // `won` is sticky (a reached 2048 never un-wins); it is also derived from the
  // board at init, so a crafted/resumed board holding 2048 starts the run won.
  // A won run that has since been undone — the board no longer holds a 2048 —
  // resumes won: false (the sticky flag is not persisted; see DECISIONS.md).
  let won = boardHasWinTile(grid);
  let winDismissed = false;
  let over = isFull(grid) && !hasOrthogonalMerge(grid) && !won;
  const undoStack: { board: number[][]; score: number }[] = initialUndoStack
    ? initialUndoStack.map((entry) => ({ board: cloneGrid(entry.board), score: entry.score }))
    : [];

  function recomputeOver(): void {
    over = isFull(grid) && !hasOrthogonalMerge(grid) && !won;
  }

  const game: Game = {
    get size() {
      return size;
    },
    get grid() {
      return cloneGrid(grid);
    },
    get score() {
      return score;
    },
    get won() {
      return won;
    },
    get over() {
      return over;
    },
    get winDismissed() {
      return winDismissed;
    },
    get undoDepth() {
      return undoStack.length;
    },
    get undoStack() {
      return undoStack.map((entry) => ({ board: cloneGrid(entry.board), score: entry.score }));
    },
    move(direction: Direction): MoveResult {
      const { grid: merged, gained, changed } = slideAndMerge(grid, direction);
      if (!changed) return { changed: false };
      // The undo entry is the pre-move state — pushed before any of it changes.
      undoStack.push({ board: cloneGrid(grid), score });
      if (undoStack.length > UNDO_LIMIT) undoStack.shift(); // 11th push drops the oldest
      grid = merged;
      score += gained;
      placeTile(grid);
      if (!won && boardHasWinTile(grid)) {
        won = true;
        winDismissed = false;
      }
      recomputeOver();
      return { changed: true };
    },
    undo(): boolean {
      const entry = undoStack.pop();
      if (!entry) return false;
      grid = cloneGrid(entry.board);
      score = entry.score;
      recomputeOver();
      return true;
    },
    keepPlaying(): void {
      winDismissed = true;
    },
  };
  return game;
}
