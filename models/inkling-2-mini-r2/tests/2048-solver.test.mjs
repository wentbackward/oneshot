#!/usr/bin/env node
// tests/2048-solver.test.mjs — the Expectimax solver contract (issue #221).
//
// Behavioural checks, from the user's side, of src/ai/index.ts:
//   - `chooseMove(board, depth)` returns a legal direction on every seeded
//     4x4 fixture and on near-complete boards (which include the
//     one-legal-direction fixture and its exact direction); on a terminal board
//     it reports "no move" (null) and never fabricates a direction;
//   - the Fast=2/Balanced=4/Deep=6 depths are honoured: each returns a legal
//     move, and on a fixed fixture node counts grow fast < balanced < deep
//     and stay finite and positive;
//   - the weighted heuristic is exported and used: empty-cell count,
//     monotonicity, smoothness and corner-anchoring of the highest tile — a
//     corner-anchored highest tile outranks the same board with the tile
//     elsewhere; a sparser, monotonic board outranks a noisy full one;
//   - telemetry per move: nodes evaluated, the expectimax value of the
//     chosen move (`value`) and the weighted heuristic board score of the
//     input board (`boardScore` — the "heuristic board score" the PRD asks
//     for) are returned (finite, positive), with no DOM at import or call
//     time.
//   - the size contract's upper bound (5x5) and the depth floor (depth 1),
//     and that the input board is never mutated by the call;
//
// Hermetic: no network, no timers, no DOM. Everything is driven through the
// public src/ai/ API and the engine's pure primitives.

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const sandbox = path.resolve(here, "..");
const engine = await import(pathToFileURL(path.join(sandbox, "src", "engine", "index.ts")).href);
const ai = await import(pathToFileURL(path.join(sandbox, "src", "ai", "index.ts")).href);

const { createGame, slideAndMerge, mulberry32 } = engine;
const {
  chooseMove,
  DEPTHS,
  HEURISTIC_WEIGHTS,
  heuristicScore,
  emptyCellCount,
  monotonicityScore,
  smoothnessScore,
  cornerAnchorScore,
} = ai;

let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok   - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
function eq(a, b, what) {
  const sa = JSON.stringify(a);
  const sb = JSON.stringify(b);
  assert(sa === sb, `${what}: expected ${sb}, got ${sa}`);
}
function emptyScore(grid) {
  return emptyCellCount(grid);
}

// A seeded board: two initial tiles from the engine's own seeded board.
function seededBoard(seed, size = 4) {
  const game = createGame({ gridSize: size, prng: mulberry32(seed) });
  return game.grid;
}

function legalDirections(board) {
  return ["up", "down", "left", "right"].filter((d) => slideAndMerge(board, d).changed);
}

// ---- fixture preconditions (asserted, so a wrong fixture fails loudly) ----
function assertBoardShape(board, size) {
  assert(Array.isArray(board) && board.length === size, `board must have ${size} rows`);
  for (const row of board) {
    assert(Array.isArray(row) && row.length === size, `every row must have length ${size}`);
    for (const v of row) assert(typeof v === "number" && Number.isFinite(v) && v >= 0, `cell must be finite >= 0, got ${v}`);
  }
}

// A terminal board: full, merge-free everywhere — no direction changes it.
const TERMINAL_BOARD = [
  [16, 32, 64, 128],
  [8, 16, 32, 64],
  [4, 8, 16, 32],
  [2, 4, 8, 16],
];

// A board with exactly one legal direction (pinned by the precondition below).
const ONE_LEGAL_BOARD = [
  [2, 0, 0, 0],
  [16, 0, 0, 0],
  [8, 0, 0, 0],
  [16, 0, 0, 0],
];

// A fixed, deterministic fixture for the depth-ordering check — full, with a
// single mergeable pair, so the search stays under the node budget at any depth.
const DEPTH_FIXTURE = [
  [2, 2, 4, 8],
  [8, 16, 32, 64],
  [16, 32, 64, 128],
  [32, 64, 128, 256],
];

// A near-complete board (one empty cell) — the shape the ticket motivates.
const NEAR_COMPLETE_BOARD = [
  [2, 4, 8, 16],
  [4, 8, 16, 32],
  [8, 16, 32, 64],
  [16, 32, 128, 0],
];

// Weighted heuristic dominance fixtures — the same multiset of tiles,
// differing in exactly two cells (the corner cell 32<->4 at (0,0) and the
// interior cell 4<->32 at (2,1)), so the anchor component is the intended
// lever: the corner-anchored highest tile vs the same board with it elsewhere.
const ANCHORED_BOARD = [
  [32, 2, 16, 8],
  [4, 16, 2, 8],
  [8, 4, 16, 2],
  [2, 8, 4, 16],
];
const UNANCHORED_BOARD = [
  [4, 2, 16, 8],
  [4, 16, 2, 8],
  [8, 32, 16, 2],
  [2, 8, 4, 16],
];
// A sparser, monotonic board vs a noisy, full board.
const SPARSE_MONOTONE_BOARD = [
  [16, 8, 4, 2],
  [8, 4, 2, 0],
  [4, 2, 0, 0],
  [2, 0, 0, 0],
];
const NOISY_FULL_BOARD = [
  [32, 2, 16, 8],
  [4, 64, 2, 16],
  [8, 32, 4, 128],
  [2, 16, 64, 32],
];

// ---- 1. the solver returns a legal direction on every seeded fixture harness --
await check("seeded 4x4 fixtures: chooseMove returns a legal direction at Fast/Balanced/Deep depths", () => {
  for (const seed of [11, 12, 13, 14, 15, 16]) {
    const board = seededBoard(seed);
    assertBoardShape(board, 4);
    for (const [name, depth] of [["fast", DEPTHS.fast], ["balanced", DEPTHS.balanced], ["deep", DEPTHS.deep]]) {
      const r = chooseMove(board, depth);
      assert(r.move !== null && r.move !== "no move", `seed ${seed} (${name}): expected a direction, got ${r.move}`);
      assert(["up", "down", "left", "right"].includes(r.move), `seed ${seed} (${name}): not a direction: ${r.move}`);
      const { changed } = slideAndMerge(board, r.move);
      assert(changed, `seed ${seed} (${name}): the move '${r.move}' is not legal on the board`);
      assert(Number.isFinite(r.nodes) && r.nodes > 0, `seed ${seed} (${name}): nodes must be finite and positive, got ${r.nodes}`);
      assert(Number.isFinite(r.boardScore) && r.boardScore > 0, `seed ${seed} (${name}): boardScore must be finite and positive, got ${r.boardScore}`);
      assert(Number.isFinite(r.value) && r.value > 0, `seed ${seed} (${name}): value must be finite and positive, got ${r.value}`);
    }
  }
});

await check("near-complete board: every depth returns a legal direction and finite, positive telemetry", () => {
  assertBoardShape(NEAR_COMPLETE_BOARD, 4);
  assert(legalDirections(NEAR_COMPLETE_BOARD).length > 0, "the fixture must not be terminal");
  for (const depth of [DEPTHS.fast, DEPTHS.balanced, DEPTHS.deep]) {
    const r = chooseMove(NEAR_COMPLETE_BOARD, depth);
    assert(r.move !== null && slideAndMerge(NEAR_COMPLETE_BOARD, r.move).changed,
      `depth ${depth}: expected a legal move, got ${r.move}`);
    assert(Number.isFinite(r.nodes) && r.nodes > 0, `depth ${depth}: nodes must be finite and positive, got ${r.nodes}`);
    assert(Number.isFinite(r.boardScore) && r.boardScore > 0, `depth ${depth}: boardScore must be finite and positive, got ${r.boardScore}`);
    assert(Number.isFinite(r.value) && r.value > 0, `depth ${depth}: value must be finite and positive, got ${r.value}`);
  }
});

// ---- 2. depths honoured + node counts grow on a fixed fixture ----------------
await check("depth Fast=2/Balanced=4/Deep=6 are honoured and node counts grow on a fixed fixture", () => {
  assertBoardShape(DEPTH_FIXTURE, 4);
  assert(legalDirections(DEPTH_FIXTURE).length > 0, "the depth fixture must not be terminal");
  const nodes = {};
  for (const [name, depth] of [["fast", DEPTHS.fast], ["balanced", DEPTHS.balanced], ["deep", DEPTHS.deep]]) {
    const r = chooseMove(DEPTH_FIXTURE, depth);
    assert(r.move !== null && slideAndMerge(DEPTH_FIXTURE, r.move).changed,
      `depth ${name}: expected a legal move, got ${r.move}`);
    assert(Number.isFinite(r.nodes) && r.nodes > 0, `depth ${name}: nodes must be finite and positive, got ${r.nodes}`);
    assert(Number.isFinite(r.boardScore) && r.boardScore > 0, `depth ${name}: boardScore must be finite and positive, got ${r.boardScore}`);
    assert(Number.isFinite(r.value) && r.value > 0, `depth ${name}: value must be finite and positive, got ${r.value}`);
    nodes[name] = r.nodes;
  }
  assert(nodes.fast < nodes.balanced, `fast (${nodes.fast}) must be < balanced (${nodes.balanced})`);
  assert(nodes.balanced < nodes.deep, `balanced (${nodes.balanced}) must be < deep (${nodes.deep})`);
  assert(DEPTHS.fast === 2 && DEPTHS.balanced === 4 && DEPTHS.deep === 6, "the depths must be exactly Fast=2, Balanced=4, Deep=6");
});

// ---- 3b. non-4x4 board: the size-generic path ───────────────────────────────
await check("3x3: chooseMove returns a legal direction with telemetry on a non-4x4 board", () => {
  const board = seededBoard(23, 3);
  assertBoardShape(board, 3);
  assert(legalDirections(board).length > 0, "the 3x3 fixture must not be terminal");
  for (const depth of [DEPTHS.fast, DEPTHS.balanced, DEPTHS.deep]) {
    const r = chooseMove(board, depth);
    assert(r.move !== null && slideAndMerge(board, r.move).changed,
      `depth ${depth}: expected a legal move, got ${r.move}`);
    assert(Number.isFinite(r.nodes) && r.nodes > 0, `depth ${depth}: nodes must be finite and positive, got ${r.nodes}`);
    assert(Number.isFinite(r.boardScore) && r.boardScore > 0, `depth ${depth}: boardScore must be finite and positive, got ${r.boardScore}`);
    assert(r.boardScore === heuristicScore(board), `depth ${depth}: boardScore must equal the weighted heuristic of the input board`);
  }
});

// ---- 3c. 5x5 board: the upper bound of the size contract ───────────────────
await check("5x5: chooseMove returns a legal direction with telemetry on the upper bound of the size contract", () => {
  const board = seededBoard(27, 5);
  assertBoardShape(board, 5);
  assert(legalDirections(board).length > 0, "the 5x5 fixture must not be terminal");
  for (const depth of [DEPTHS.fast, DEPTHS.balanced, DEPTHS.deep]) {
    const r = chooseMove(board, depth);
    assert(r.move !== null && slideAndMerge(board, r.move).changed,
      `depth ${depth}: expected a legal move, got ${r.move}`);
    assert(Number.isFinite(r.nodes) && r.nodes > 0, `depth ${depth}: nodes must be finite and positive, got ${r.nodes}`);
    assert(Number.isFinite(r.boardScore) && r.boardScore > 0, `depth ${depth}: boardScore must be finite and positive, got ${r.boardScore}`);
    assert(r.boardScore === heuristicScore(board), `depth ${depth}: boardScore must equal the weighted heuristic of the input board`);
  }
});

// ---- 3. terminal board -------------------------------------------------------
await check("terminal board: no move reported, never fabricates a direction", () => {
  assertBoardShape(TERMINAL_BOARD, 4);
  assert(legalDirections(TERMINAL_BOARD).length === 0, "the terminal fixture must be terminal (precondition)");
  for (const depth of [DEPTHS.fast, DEPTHS.balanced, DEPTHS.deep]) {
    const r = chooseMove(TERMINAL_BOARD, depth);
    assert(r.move === null, `depth ${depth}: expected no move on a terminal board, got ${r.move}`);
    assert(!["up", "down", "left", "right"].includes(r.move), "the solver must never fabricate a direction on a terminal board");
    assert(Number.isFinite(r.nodes) && r.nodes >= 0, `depth ${depth}: nodes must be finite, got ${r.nodes}`);
  }
});

// ---- 4. one-legal-direction fixture -----------------------------------------
await check("one-legal-direction fixture: the solver picks that direction, not the wrong ones", () => {
  assertBoardShape(ONE_LEGAL_BOARD, 4);
  const legal = legalDirections(ONE_LEGAL_BOARD);
  assert(legal.length === 1, `fixture must have exactly one legal direction, got ${legal.join(",")}`);
  const [expected] = legal;
  for (const depth of [DEPTHS.fast, DEPTHS.balanced, DEPTHS.deep]) {
    const r = chooseMove(ONE_LEGAL_BOARD, depth);
    assert(r.move === expected, `depth ${depth}: expected '${expected}', got ${r.move}`);
  }
});

// ---- 5. weighted heuristic components, exported and used ---------------------
await check("the weighted heuristic is exported and decomposes into empty/monotonicity/smoothness/anchor terms", () => {
  assert(typeof heuristicScore === "function", "heuristicScore must be exported");
  assert(typeof emptyCellCount === "function", "emptyCellCount must be exported");
  assert(typeof monotonicityScore === "function", "monotonicityScore must be exported");
  assert(typeof smoothnessScore === "function", "smoothnessScore must be exported");
  assert(typeof cornerAnchorScore === "function", "cornerAnchorScore must be exported");
  assert(typeof HEURISTIC_WEIGHTS === "object" && HEURISTIC_WEIGHTS !== null, "HEURISTIC_WEIGHTS must be exported");
  for (const key of ["empty", "monotonicity", "smoothness", "anchor"]) {
    assert(typeof HEURISTIC_WEIGHTS[key] === "number" && HEURISTIC_WEIGHTS[key] > 0, `weight '${key}' must be a positive number`);
  }
  const total = heuristicScore(ANCHORED_BOARD);
  const parts =
    HEURISTIC_WEIGHTS.empty * emptyScore(ANCHORED_BOARD) +
    HEURISTIC_WEIGHTS.monotonicity * monotonicityScore(ANCHORED_BOARD) +
    HEURISTIC_WEIGHTS.smoothness * smoothnessScore(ANCHORED_BOARD) +
    HEURISTIC_WEIGHTS.anchor * cornerAnchorScore(ANCHORED_BOARD);
  assert(Math.abs(total - parts) < 1e-9, `heuristicScore must be the weighted sum of its parts (${total} vs ${parts})`);
});

// ---- 6. corner-anchoring dominance -------------------------------------------
await check("a corner-anchored highest tile outranks the same board with the tile elsewhere", () => {
  assertBoardShape(ANCHORED_BOARD, 4);
  assertBoardShape(UNANCHORED_BOARD, 4);
  // Same multiset — the only difference is the highest tile's position.
  assert(emptyCellCount(ANCHORED_BOARD) === emptyCellCount(UNANCHORED_BOARD), "the boards must have the same empty-cell count");
  const multisetOf = (board) => JSON.stringify(board.flat().sort((a, b) => a - b));
  assert(multisetOf(ANCHORED_BOARD) === multisetOf(UNANCHORED_BOARD),
    "the boards must hold the same multiset of tiles");
  const differing = [];
  for (let r = 0; r < 4; r += 1) for (let c = 0; c < 4; c += 1) {
    if (ANCHORED_BOARD[r][c] !== UNANCHORED_BOARD[r][c]) differing.push([r, c]);
  }
  assert(differing.length === 2, `the boards must differ in exactly two cells (the corner and the interior cell), got ${JSON.stringify(differing)}`);
  assert(cornerAnchorScore(ANCHORED_BOARD) === 1 + Math.log2(32), "the corner-anchored board must score its anchor term");
  assert(cornerAnchorScore(UNANCHORED_BOARD) === 0, "the unanchored board must score zero on the anchor term");
  // The anchor term is what makes the anchored board win: with it removed,
  // the anchored board must NOT win on the non-anchor terms.
  const anchorContribution = HEURISTIC_WEIGHTS.anchor * (cornerAnchorScore(ANCHORED_BOARD) - cornerAnchorScore(UNANCHORED_BOARD));
  assert(anchorContribution > 0, "the anchor term must contribute to the gap");
  const nonAnchorOf = (board) => heuristicScore(board) - HEURISTIC_WEIGHTS.anchor * cornerAnchorScore(board);
  assert(nonAnchorOf(ANCHORED_BOARD) < nonAnchorOf(UNANCHORED_BOARD),
    `without the anchor term the anchored board must NOT win (${nonAnchorOf(ANCHORED_BOARD)} vs ${nonAnchorOf(UNANCHORED_BOARD)})`);
  assert(heuristicScore(ANCHORED_BOARD) > heuristicScore(UNANCHORED_BOARD),
    `corner-anchored board must outrank the unanchored one (${heuristicScore(ANCHORED_BOARD)} vs ${heuristicScore(UNANCHORED_BOARD)})`);
});

// ---- 7. sparser, monotonic board beats a noisy full one ----------------------
await check("a sparser, monotonic board outranks a noisy full one", () => {
  assertBoardShape(SPARSE_MONOTONE_BOARD, 4);
  assertBoardShape(NOISY_FULL_BOARD, 4);
  assert(emptyCellCount(SPARSE_MONOTONE_BOARD) > 0, "the sparse board must have empty cells");
  assert(emptyCellCount(NOISY_FULL_BOARD) === 0, "the noisy board must be full");
  assert(emptyCellCount(SPARSE_MONOTONE_BOARD) > emptyCellCount(NOISY_FULL_BOARD), "sparse must have more empty cells");
  assert(monotonicityScore(SPARSE_MONOTONE_BOARD) >= monotonicityScore(NOISY_FULL_BOARD),
    `monotonicity must not decrease: ${monotonicityScore(SPARSE_MONOTONE_BOARD)} vs ${monotonicityScore(NOISY_FULL_BOARD)}`);
  assert(heuristicScore(SPARSE_MONOTONE_BOARD) > heuristicScore(NOISY_FULL_BOARD),
    `sparse board must outrank the noisy full one (${heuristicScore(SPARSE_MONOTONE_BOARD)} vs ${heuristicScore(NOISY_FULL_BOARD)})`);
});

// ---- 7b. the node budget is honoured ─────────────────────────────────────────
await check("a node budget bounds the search: nodes never exceed the cap and the move stays legal", () => {
  const board = seededBoard(31);
  assertBoardShape(board, 4);
  for (const maxNodes of [50, 1000]) {
    const r = chooseMove(board, DEPTHS.deep, { maxNodes });
    assert(r.nodes <= maxNodes, `nodes must not exceed the cap (${r.nodes} > ${maxNodes})`);
    assert(r.nodes > 0, "nodes must be positive");
    assert(r.move !== null && slideAndMerge(board, r.move).changed,
      `budgeted deep search must still return a legal move, got ${r.move}`);
  }
});

await check("depth must be a positive integer (zero and non-integers throw)", () => {
  const board = seededBoard(33);
  for (const bad of [0, -1, 2.5, Number.NaN]) {
    let threw = false;
    try { chooseMove(board, bad); } catch { threw = true; }
    assert(threw, `depth ${bad} should throw`);
  }
});

// ---- 7c. the depth floor: depth 1 is the documented minimum ────────────────
await check("depth 1 (the documented minimum): a legal move with finite telemetry", () => {
  const board = seededBoard(37);
  assertBoardShape(board, 4);
  assert(legalDirections(board).length > 0, "the fixture must not be terminal");
  const r = chooseMove(board, 1);
  assert(r.move !== null && slideAndMerge(board, r.move).changed,
    `depth 1: expected a legal move, got ${r.move}`);
  assert(Number.isFinite(r.nodes) && r.nodes > 0, `depth 1: nodes must be finite and positive, got ${r.nodes}`);
  assert(Number.isFinite(r.value) && r.value > 0, `depth 1: value must be finite and positive, got ${r.value}`);
  assert(Number.isFinite(r.boardScore) && r.boardScore > 0, `depth 1: boardScore must be finite and positive, got ${r.boardScore}`);
  assert(r.boardScore === heuristicScore(board), "depth 1: boardScore must equal the weighted heuristic of the input board");
});

// ---- 8. telemetry shape ------------------------------------------------------
await check("telemetry: nodes, the expectimax value and the board score are returned, finite and positive", () => {
  const board = seededBoard(21);
  assertBoardShape(board, 4);
  const r = chooseMove(board, DEPTHS.balanced);
  assert(r !== null && typeof r === "object", "the result must be an object");
  assert(r.move !== null, "a seeded non-terminal board must produce a move");
  assert(["up", "down", "left", "right"].includes(r.move), `the move must be a direction, got ${r.move}`);
  assert(Number.isFinite(r.nodes) && r.nodes > 0, `nodes must be finite and positive, got ${r.nodes}`);
  assert(Number.isFinite(r.value) && r.value > 0, `value must be finite and positive, got ${r.value}`);
  assert(Number.isFinite(r.boardScore) && r.boardScore > 0, `boardScore must be finite and positive, got ${r.boardScore}`);
  assert(r.boardScore === heuristicScore(board),
    `boardScore must equal the weighted heuristic of the input board (${r.boardScore} vs ${heuristicScore(board)})`);
  assert(slideAndMerge(board, r.move).changed, "the telemetry move must be legal");
});


// ---- 8b. the input board must never be mutated ───────────────────────────────
await check("chooseMove never mutates the input board", () => {
  const board = seededBoard(39);
  assertBoardShape(board, 4);
  const snapshot = JSON.parse(JSON.stringify(board));
  const r = chooseMove(board, DEPTHS.balanced);
  assert(r.move !== null, "the fixture must produce a move");
  assert(JSON.stringify(board) === JSON.stringify(snapshot),
    `chooseMove mutated the input board: ${JSON.stringify(board)} !== ${JSON.stringify(snapshot)}`);
});

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
