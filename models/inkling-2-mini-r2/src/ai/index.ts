/**
 * Expectimax auto-solver — the AI half of the 2048 product (issue #221).
 *
 * Headless: no DOM, no timers, no network, no globals. Depth, the board and
 * the search budget are injected by the caller; the engine's pure primitives
 * (slideAndMerge, the spawn constants) are reused so the solver scores boards
 * exactly the way the engine plays them. Erasable-only TypeScript (no enums,
 * namespaces or parameter properties).
 *
 * Contract:
 *  - `chooseMove(board, depth, options?)` — depth Fast=2 / Balanced=4 / Deep=6
 *    (any positive integer is honoured; the node cap bounds the work).
 *    Returns `{ move, nodes, value, boardScore }`:
 *      - `move` — a direction ("up" | "down" | "left" | "right") that is legal
 *        on the board (it changes the board), or `null` on a terminal board
 *        (no direction changes it). A terminal board never fabricates a
 *        direction.
 *      - `nodes` — the actual number of board evaluations performed during the
 *        search, finite and positive on a non-terminal board (0 on a terminal
 *        one). Capped at `options.maxNodes` (default `DEFAULT_MAX_NODES`): a
 *        fresh board's full depth-6 tree is astronomical, so the search is
 *        budget-limited and the best move among the subtrees that were
 *        evaluated is returned. The cap is honest, not a silent drop — the
 *        reported node count shows exactly how far the search ran.
 *      - `value` — the expectimax value assigned to the chosen move (points
 *        gained + the spawn-expectation of the weighted heuristic at the
 *        leaves below it), finite and positive on a non-terminal board.
 *      - `boardScore` — the weighted heuristic score of the input board
 *        passed to `chooseMove` (the "heuristic board score" the PRD asks for
 *        in live telemetry). Finite and positive on a non-terminal board.
 *  - The weighted heuristic (`heuristicScore`) is the leaf evaluator:
 *    `empty * emptyCellCount + monotonicity * monotonicityScore
 *    + smoothness * smoothnessScore + anchor * cornerAnchorScore`
 *    with the weights exported as `HEURISTIC_WEIGHTS`. Every component is
 *    exported separately so the terms can be inspected directly.
 *    - empty: each empty cell is room to merge — counts cells.
 *    - monotonicity: the best over the four corners of the number of
 *      adjacent row/column relations correctly ordered towards that corner
 *      (max in [0, 2 * size * (size - 1)]). Empty cells participate (0).
 *    - smoothness: the sum over orthogonal adjacent pairs of tiles
 *      (skipped when either cell is empty) of `1 / (1 + |log2 a - log2 b|)` —
 *      higher = less magnitude jump between neighbours.
 *    - anchor: `1 + log2(highest)` when the highest tile sits in any corner,
 *      else 0 — a bigger tile anchored at a corner scores higher.
 *  - Search (textbook expectimax): at each level, the value of the board is
 *    the max over legal moves of (points gained + the spawn expectation over
 *    the merged board), where the spawn expectation sums over all empty cells
 *    and both spawn outcomes (a 2 with p = 0.9, else a 4, uniform over cells —
 *    the engine's own `SPAWN_TWO_PROBABILITY`). A depth-0 node is the weighted
 *    heuristic of the board. Depth is therefore the number of moves evaluated
 *    ahead, and a budget-exhausted frame returns the heuristic of its board —
 *    the honest leaf fallback.
 */

import { slideAndMerge, SPAWN_TWO_PROBABILITY, MIN_GRID_SIZE, MAX_GRID_SIZE } from "../engine/index.ts";
import type { Direction } from "../engine/index.ts";

export const AI_STAGE = "expectimax";

/** The three search depths — exported so tests and callers never re-declare them. */
export const DEPTHS = { fast: 2, balanced: 4, deep: 6 } as const;

/**
 * The default node cap (nodes evaluated per call). A full depth-6 tree on a
 * fresh board is astronomical; the cap keeps the search bounded and fast while
 * `nodes` honestly reports what was actually evaluated. Arbitrary but
 * deliberate — see DECISIONS.md.
 */
export const DEFAULT_MAX_NODES = 300_000;

/** Weighted-heuristic weights — the product's named terms, exported. */
export const HEURISTIC_WEIGHTS = {
  empty: 1,
  monotonicity: 0.75,
  smoothness: 0.5,
  anchor: 2,
} as const;

export interface ChooseMoveOptions {
  /** Node cap for the search (default `DEFAULT_MAX_NODES`). */
  maxNodes?: number;
}

export interface ChooseMoveResult {
  /** The recommended direction, or `null` on a terminal board. */
  move: Direction | null;
  /** Board evaluations performed (bounded by `options.maxNodes`). */
  nodes: number;
  /** Expectimax value assigned to the chosen move (finite, positive). */
  value: number;
  /** The weighted heuristic score of the input board — the telemetry board score (finite, positive). */
  boardScore: number;
}

const DIRECTIONS: readonly Direction[] = ["up", "down", "left", "right"];

function validateBoard(board: number[][]): number {
  if (!Array.isArray(board) || board.length < MIN_GRID_SIZE || board.length > MAX_GRID_SIZE) {
    throw new Error(`chooseMove: board must be a ${MIN_GRID_SIZE}x${MIN_GRID_SIZE}..${MAX_GRID_SIZE}x${MAX_GRID_SIZE} grid, got ${Array.isArray(board) ? board.length : typeof board} rows`);
  }
  const size = board.length;
  for (const row of board) {
    if (!Array.isArray(row) || row.length !== size) {
      throw new Error(`chooseMove: every row must be an array of length ${size}`);
    }
    for (const value of row) {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        throw new Error(`chooseMove: cells must be finite numbers >= 0, got ${value}`);
      }
    }
  }
  return size;
}

/** The four corners, as [rowDir, colDir] pairs: +1 = the corner is on the
 *  high-index side of that axis, -1 = the low-index side. */
const CORNERS: readonly [number, number][] = [
  [-1, -1], // top-left
  [-1, 1],  // top-right
  [1, -1],  // bottom-left
  [1, 1],   // bottom-right
];

/** Number of empty cells — the heuristic's room-to-merge term. */
export function emptyCellCount(grid: number[][]): number {
  let count = 0;
  for (const row of grid) for (const value of row) if (value === 0) count += 1;
  return count;
}

/**
 * Monotonicity: the best over the four corners of the number of adjacent
 * relations (rows and columns) correctly ordered towards that corner.
 * "Correctly ordered towards corner c" means the relation is non-increasing
 * away from the corner (tiles decrease as they get further from the corner) —
 * an anchored board climbs up towards the corner. Range [0, 2 * size * (size - 1)].
 */
export function monotonicityScore(grid: number[][]): number {
  const size = grid.length;
  let best = 0;
  for (const [rowDir, colDir] of CORNERS) {
    let score = 0;
    for (const row of grid) {
      for (let j = 0; j < size - 1; j += 1) {
        const a = row[j];
        const b = row[j + 1];
        // With the corner on the left, a (nearer the corner) must be >= b;
        // with the corner on the right, b must be >= a. Mirror for rows.
        const correctlyOrdered = colDir === -1 ? a >= b : b >= a;
        if (correctlyOrdered) score += 1;
      }
    }
    for (let c = 0; c < size; c += 1) {
      for (let r = 0; r < size - 1; r += 1) {
        const a = grid[r][c];
        const b = grid[r + 1][c];
        const correctlyOrdered = rowDir === -1 ? a >= b : b >= a;
        if (correctlyOrdered) score += 1;
      }
    }
    if (score > best) best = score;
  }
  return best;
}

/**
 * Smoothness: the sum over orthogonal adjacent pairs of tiles (pairs touching
 * an empty cell are skipped — the empty-count term already owns the hole)
 * of `1 / (1 + |log2 a - log2 b|)`. Higher = less magnitude jump between
 * neighbours. Range [0, 2 * size * (size - 1)].
 */
export function smoothnessScore(grid: number[][]): number {
  const size = grid.length;
  let score = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const a = grid[r][c];
      const b = grid[r][c + 1];
      if (a === 0 || b === 0) continue;
      score += 1 / (1 + Math.abs(Math.log2(a) - Math.log2(b)));
    }
  }
  for (let c = 0; c < size; c += 1) {
    for (let r = 0; r < size - 1; r += 1) {
      const a = grid[r][c];
      const b = grid[r + 1][c];
      if (a === 0 || b === 0) continue;
      score += 1 / (1 + Math.abs(Math.log2(a) - Math.log2(b)));
    }
  }
  return score;
}

/**
 * Corner anchoring: `1 + log2(highest)` when the highest tile sits in any of
 * the four corners, else 0. Bigger tiles at a corner score higher.
 */
export function cornerAnchorScore(grid: number[][]): number {
  const size = grid.length;
  let highest = 0;
  for (const row of grid) for (const value of row) if (value > highest) highest = value;
  if (highest === 0) return 0;
  const cornerCells: readonly [number, number][] = [
    [0, 0],
    [0, size - 1],
    [size - 1, 0],
    [size - 1, size - 1],
  ];
  let inCorner = false;
  for (const [r, c] of cornerCells) {
    if (grid[r][c] === highest) inCorner = true;
  }
  return inCorner ? 1 + Math.log2(highest) : 0;
}

/** The weighted heuristic — the leaf evaluator of the search. */
export function heuristicScore(grid: number[][]): number {
  return (
    HEURISTIC_WEIGHTS.empty * emptyCellCount(grid) +
    HEURISTIC_WEIGHTS.monotonicity * monotonicityScore(grid) +
    HEURISTIC_WEIGHTS.smoothness * smoothnessScore(grid) +
    HEURISTIC_WEIGHTS.anchor * cornerAnchorScore(grid)
  );
}

/** The 4 directions that change the board — the legal moves. */
function legalDirections(grid: number[][]): Direction[] {
  const legal: Direction[] = [];
  for (const dir of DIRECTIONS) {
    if (slideAndMerge(grid, dir).changed) legal.push(dir);
  }
  return legal;
}

function cloneGrid(grid: number[][]): number[][] {
  return grid.map((row) => row.slice());
}

function emptyCellPositions(grid: number[][]): [number, number][] {
  const cells: [number, number][] = [];
  for (let r = 0; r < grid.length; r += 1) {
    for (let c = 0; c < grid[r].length; c += 1) {
      if (grid[r][c] === 0) cells.push([r, c]);
    }
  }
  return cells;
}

/**
 * The expected value of one move over its merged board: the merge points
 * gained plus the spawn expectation over every empty cell and both spawn
 * outcomes (a 2 with p = 0.9, else a 4 — the engine's own distribution).
 * `depth` is the remaining lookahead below the move. The recursive frames
 * count into `state.nodes`; a frame over budget returns its heuristic (see
 * `search`) so this never blocks on the budget itself.
 */
function expectOverSpawn(merged: number[][], gained: number, depth: number, state: { nodes: number }, maxNodes: number): number {
  const empty = emptyCellPositions(merged);
  const count = empty.length;
  let expected = 0;
  for (const [r, c] of empty) {
    for (const [tile, p] of [[2, SPAWN_TWO_PROBABILITY], [4, 1 - SPAWN_TWO_PROBABILITY]] as const) {
      const spawned = cloneGrid(merged);
      spawned[r][c] = tile;
      expected += (p / count) * search(spawned, depth, state, maxNodes);
    }
  }
  return expected + gained;
}

/**
 * Recursive expectimax evaluation. `state.nodes` counts every node visited
 * (the root is counted by the caller). A budget-exhausted frame returns the
 * weighted heuristic of its board — the same leaf fallback as depth 0.
 */
function search(grid: number[][], depth: number, state: { nodes: number }, maxNodes: number): number {
  if (state.nodes >= maxNodes) return heuristicScore(grid);
  state.nodes += 1;
  if (depth === 0) return heuristicScore(grid);
  const legal = legalDirections(grid);
  if (legal.length === 0) return heuristicScore(grid);
  let best = -Infinity;
  for (const dir of legal) {
    const { grid: merged, gained } = slideAndMerge(grid, dir);
    const expected = expectOverSpawn(merged, gained, depth - 1, state, maxNodes);
    if (expected > best) best = expected;
    if (state.nodes >= maxNodes) break;
  }
  return best === -Infinity ? heuristicScore(grid) : best;
}

/**
 * Pick the recommended direction for the board.
 *
 * Legal by construction — every move in the returned direction set changes the
 * board — and honest by construction — a terminal board returns `move: null`
 * instead of inventing a direction. See the module doc comment for the full
 * contract.
 */
export function chooseMove(board: number[][], depth: number, options: ChooseMoveOptions = {}): ChooseMoveResult {
  validateBoard(board);
  if (!Number.isInteger(depth) || depth < 1) {
    throw new Error(`chooseMove: depth must be a positive integer (1 is the minimum lookahead), got ${depth}`);
  }
  const maxNodes = options.maxNodes ?? DEFAULT_MAX_NODES;
  if (typeof maxNodes !== "number" || !Number.isFinite(maxNodes) || maxNodes < 1) {
    throw new Error(`chooseMove: maxNodes must be a finite number >= 1, got ${maxNodes}`);
  }
  const legal = legalDirections(board);
  if (legal.length === 0) {
    return { move: null, nodes: 0, value: 0, boardScore: heuristicScore(board) };
  }
  const state = { nodes: 1 }; // the root board is evaluated once
  let best = -Infinity;
  let bestMove: Direction | null = null;
  for (const dir of legal) {
    const { grid: merged, gained } = slideAndMerge(board, dir);
    const expected = expectOverSpawn(merged, gained, depth - 1, state, maxNodes);
    if (expected > best) {
      best = expected;
      bestMove = dir;
    }
    if (state.nodes >= maxNodes) break;
  }
  return { move: bestMove, nodes: state.nodes, value: best, boardScore: heuristicScore(board) };
}
