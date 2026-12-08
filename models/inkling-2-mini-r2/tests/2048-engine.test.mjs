#!/usr/bin/env node
// tests/2048-engine.test.mjs — core 2048 engine contract (issue #219).
//
// Behavioural checks, from the user's side, of src/engine/index.ts:
//   - grid sizes 3x3/4x4/5x5 honoured (board dimensions, 2 initial tiles,
//     spawn inside the board), default 4x4, invalid sizes throw;
//   - seeded init is byte-identical across runs; a different seed differs;
//     same seed + same moves gives identical boards (spawns identical);
//   - slide mechanics per direction on crafted rows/columns: [2,2,2,2] →
//     [4,4,0,0]; [4,2,2,0] → [4,4,0,0]; [4,4,4,4] → [8,8,0,0]; each identical
//     adjacent pair is consumed at most once and no tile produced by a move
//     re-merges in that move ([2,2,4,4] → [4,8,0,0]);
//   - a state-changing move spawns exactly one 2/4 on an empty cell (the 90/10
//     threshold pinned at 0.9); a no-op move leaves board, score and undo
//     stack untouched and spawns nothing;
//   - undo restores the pre-move {board, score} exactly and pops the stack;
//     the stack caps at 10 entries (an 11th push drops the oldest); undo on
//     an empty stack is a no-op;
//   - win: a 2048 appearing in the first or last cell sets the run won (the
//     exact move); Keep Playing dismisses the overlay and the run continues;
//     a full board that is already won is not game-over;
//   - game-over: reached only when the board is full AND no orthogonal merge
//     exists in any row/column — pinned at the exact move; a full board with
//     a merge is not game-over; undo after game-over restores a playable
//     board.
//
// Hermetic: no network, no timers, no DOM. Everything is driven through the
// public engine API (createGame / slideAndMerge).

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const sandbox = path.resolve(here, "..");
const engine = await import(pathToFileURL(path.join(sandbox, "src", "engine", "index.ts")).href);
const { createGame, slideAndMerge, mulberry32 } = engine;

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
function grid(rows) {
  return rows.map((r) => r.slice());
}
function boardWithRow(topRow, size = 4) {
  const rows = [topRow.slice()];
  for (let i = 1; i < size; i += 1) rows.push(new Array(size).fill(0));
  return grid(rows);
}

// ---- grid sizes / initial tiles ----------------------------------------------
await check("grid sizes 3x3/4x4/5x5 are honoured (board dimensions, 2 initial tiles, all cells in bounds)", () => {
  for (const size of [3, 4, 5]) {
    const game = createGame({ gridSize: size, prng: mulberry32(7) });
    assert(game.size === size, `size reported ${game.size} for grid ${size}`);
    const g = game.grid;
    assert(g.length === size, `expected ${size} rows, got ${g.length}`);
    for (const r of g) assert(r.length === size, `row length ${r.length} for grid ${size}`);
    const tiles = g.flat().filter((v) => v !== 0);
    assert(tiles.length === 2, `expected exactly 2 initial tiles, got ${tiles.length} (${tiles.join(",")})`);
    assert(tiles.every((v) => v === 2 || v === 4), `initial tiles must be 2 or 4, got ${tiles.join(",")}`);
    assert(g.flat().every((v) => v === 0 || v === 2 || v === 4), "unexpected cell value in initial board");
  }
});

await check("grid size defaults to 4x4 and is validated (2, 6, 0, non-integer throw)", () => {
  const game = createGame({ prng: mulberry32(1) });
  assert(game.size === 4, `default grid size reported ${game.size}, expected 4`);
  assert(game.grid.length === 4 && game.grid.every((r) => r.length === 4), "default grid is not 4x4");
  for (const bad of [2, 6, 0, 3.5, -1]) {
    let threw = false;
    try { createGame({ gridSize: bad, prng: mulberry32(1) }); } catch { threw = true; }
    assert(threw, `gridSize ${bad} should throw`);
  }
});

// ---- seeded determinism ------------------------------------------------------
await check("seeded init is byte-identical across runs", () => {
  const a = createGame({ gridSize: 4, prng: mulberry32(42) });
  const b = createGame({ gridSize: 4, prng: mulberry32(42) });
  eq(a.grid, b.grid, "same seed must give an identical board init");
  assert(a.score === b.score && a.won === b.won && a.over === b.over, "same seed must give identical state");
});

await check("a different seed gives a different board", () => {
  const a = createGame({ gridSize: 4, prng: mulberry32(42) });
  const b = createGame({ gridSize: 4, prng: mulberry32(43) });
  assert(JSON.stringify(a.grid) !== JSON.stringify(b.grid), "different seeds must give different boards");
});

await check("the same seed + the same moves gives identical boards (spawns identical across runs)", () => {
  const a = createGame({ gridSize: 4, prng: mulberry32(123) });
  const b = createGame({ gridSize: 4, prng: mulberry32(123) });
  for (const dir of ["left", "down", "right", "up", "left", "down"]) {
    a.move(dir);
    b.move(dir);
    eq(a.grid, b.grid, `board after move ${dir}`);
    assert(a.score === b.score, `score after move ${dir}`);
    assert(a.won === b.won && a.over === b.over, `over/won after move ${dir}`);
  }
});

// ---- slide mechanics (per direction, crafted rows/columns) --------------------
await check("sliding left: [2,2,2,2] → [4,4,0,0] (no tile re-merges in the same move)", () => {
  const g = slideAndMerge(boardWithRow([2, 2, 2, 2]), "left");
  assert(g.changed, "the move must change the board");
  eq(g.grid[0], [4, 4, 0, 0], "row 0 after left slide");
  assert(g.gained === 8, `gained should be 8 (two 4s), got ${g.gained}`);
});

await check("sliding left: [4,2,2,0] → [4,4,0,0]", () => {
  const g = slideAndMerge(boardWithRow([4, 2, 2, 0]), "left");
  eq(g.grid[0], [4, 4, 0, 0], "row 0 after left slide");
});

await check("sliding left: [4,4,4,4] → [8,8,0,0] (each pair merged at most once)", () => {
  const g = slideAndMerge(boardWithRow([4, 4, 4, 4]), "left");
  eq(g.grid[0], [8, 8, 0, 0], "row 0 after left slide");
});

await check("sliding left: [2,2,4,4] → [4,8,0,0] (a merged tile does not re-merge)", () => {
  const g = slideAndMerge(boardWithRow([2, 2, 4, 4]), "left");
  eq(g.grid[0], [4, 8, 0, 0], "row 0 after left slide");
});

await check("sliding left: a crafted row inside a full grid does not leak into other rows", () => {
  const full = grid([
    [2, 2, 2, 2],
    [4, 8, 16, 32],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const g = slideAndMerge(full, "left");
  eq(g.grid[0], [4, 4, 0, 0], "row 0 merged");
  eq(g.grid[1], [4, 8, 16, 32], "row 1 unchanged (already against the edge)");
});

await check("sliding right: the same rows mirror the left fixtures", () => {
  for (const [from, to] of [
    [[2, 2, 2, 2], [0, 0, 4, 4]],
    [[4, 2, 2, 0], [0, 0, 4, 4]],
    [[4, 4, 4, 4], [0, 0, 8, 8]],
    [[2, 2, 4, 4], [0, 0, 4, 8]],
  ]) {
    const g = slideAndMerge(boardWithRow(from), "right");
    eq(g.grid[0], to, `row 0 after right slide of [${from.join(",")}]`);
  }
});

await check("sliding up/down: crafted columns mirror the left fixtures", () => {
  const up = slideAndMerge(grid([
    [2, 0, 0, 0],
    [2, 0, 0, 0],
    [2, 0, 0, 0],
    [2, 0, 0, 0],
  ]), "up");
  eq(up.grid.map((r) => r[0]), [4, 4, 0, 0], "column 0 after up slide of [2,2,2,2]");
  const down = slideAndMerge(grid([
    [2, 0, 0, 0],
    [2, 0, 0, 0],
    [2, 0, 0, 0],
    [2, 0, 0, 0],
  ]), "down");
  eq(down.grid.map((r) => r[0]), [0, 0, 4, 4], "column 0 after down slide of [2,2,2,2]");
  const upShort = slideAndMerge(grid([
    [4, 0, 0, 0],
    [2, 0, 0, 0],
    [2, 0, 0, 0],
    [0, 0, 0, 0],
  ]), "up");
  eq(upShort.grid.map((r) => r[0]), [4, 4, 0, 0], "column 0 after up slide of [4,2,2,0]");
  const downShort = slideAndMerge(grid([
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [2, 0, 0, 0],
    [2, 0, 0, 0],
  ]), "down");
  eq(downShort.grid.map((r) => r[0]), [0, 0, 0, 4], "column 0 after down slide of [0,0,2,2]");
  const upChain = slideAndMerge(grid([
    [2, 0, 0, 0],
    [2, 0, 0, 0],
    [4, 0, 0, 0],
    [4, 0, 0, 0],
  ]), "up");
  eq(upChain.grid.map((r) => r[0]), [4, 8, 0, 0], "column 0 after up slide of [2,2,4,4]");
});

// ---- spawn rule ---------------------------------------------------------------
await check("a no-op move leaves board, score and the undo stack untouched and spawns nothing", () => {
  // Full checkerboard (no orthogonal merges anywhere) — every direction is a no-op.
  // The board is full and merge-free, so the run is over; the pin is that
  // every no-op move leaves the whole state byte-identical.
  const checkerboard = grid([
    [2, 4, 2, 4],
    [4, 2, 4, 2],
    [2, 4, 2, 4],
    [4, 2, 4, 2],
  ]);
  const game = createGame({ gridSize: 4, prng: mulberry32(9), initialBoard: checkerboard });
  assert(game.over, "a full, merge-free board must be over");
  const before = game.grid;
  const beforeWon = game.won;
  const beforeOver = game.over;
  const beforeDismissed = game.winDismissed;
  for (const dir of ["left", "right", "up", "down"]) {
    const r = game.move(dir);
    assert(!r.changed, `move ${dir} must be a no-op`);
    eq(game.grid, before, `board after no-op move ${dir}`);
    assert(game.score === 0, `score after no-op move ${dir}`);
    assert(game.undoDepth === 0, `undo stack after no-op move ${dir}`);
    assert(game.won === beforeWon && game.over === beforeOver && game.winDismissed === beforeDismissed,
      `win/over/dismissed unchanged after no-op move ${dir}`);
  }
});

await check("a mid-game no-op move (empty cell present) leaves state unchanged", () => {
  // Tiles already against the left/top edge with no merges: left/right/up are no-ops.
  const game = createGame({
    gridSize: 4,
    prng: mulberry32(9),
    initialBoard: grid([
      [2, 4, 8, 16],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ]),
  });
  const before = game.grid;
  assert(!game.over, "an empty board must not be over");
  for (const dir of ["left", "right", "up"]) {
    const r = game.move(dir);
    assert(!r.changed, `move ${dir} must be a no-op`);
    eq(game.grid, before, `board after no-op move ${dir}`);
    assert(game.undoDepth === 0, `undo stack after no-op move ${dir}`);
    assert(!game.over && !game.won, `win/over after no-op move ${dir}`);
  }
});

await check("a state-changing move spawns exactly one tile on an empty cell (seeded threshold)", () => {
  const fixture = grid([
    [0, 2, 2, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const game = createGame({ gridSize: 4, prng: () => 0.0, initialBoard: fixture });
  const r = game.move("left");
  assert(r.changed, "move must change the board");
  // [0,2,2,0] → [4,0,0,0]; the first empty cell (row 0 col 1) is spawned with 2.
  eq(game.grid[0], [4, 2, 0, 0], "row 0 after the move (merge + one spawned 2)");
  assert(game.score === 4, `score should be 4, got ${game.score}`);
  assert(game.undoDepth === 1, `undo stack should hold one pre-move entry, got ${game.undoDepth}`);
});

await check("the 90/10 spawn threshold is pinned at 0.9 (0.89 → 2, 0.9 → 4)", () => {
  // One empty cell per side after the slide → the spawn target is unambiguous.
  const fixture = () => grid([
    [0, 2, 2, 4],
    [2, 4, 2, 4],
    [4, 2, 4, 2],
    [2, 4, 2, 4],
  ]);
  const g2 = createGame({ gridSize: 4, prng: () => 0.89, initialBoard: fixture() });
  const r2 = g2.move("left");
  assert(r2.changed, "move must change the board");
  // [0,2,2,4] → tiles [2,2,4] → merge → [4,4] → [4,4,0,0]. Empty cells: col 2, col 3
  // of row 0 → cell index floor(0.89 * 2) = 1 → row 0 col 3.
  eq(g2.grid[0], [4, 4, 0, 2], "0.89 spawn should be 2");
  const g4 = createGame({ gridSize: 4, prng: () => 0.9, initialBoard: fixture() });
  const r4 = g4.move("left");
  assert(r4.changed, "move must change the board");
  eq(g4.grid[0], [4, 4, 0, 4], "0.9 spawn should be 4");
});

await check("after a state-changing move the board keeps its dimensions and valid power-of-two cells", () => {
  const game = createGame({ gridSize: 3, prng: mulberry32(5) });
  for (let i = 0; i < 40; i += 1) {
    const { changed } = game.move(i % 2 === 0 ? "left" : "down");
    if (!changed) continue;
    const g = game.grid;
    assert(g.length === 3 && g.every((r) => r.length === 3), "board dimensions changed");
    for (const v of g.flat()) {
      assert(v === 0 || (Number.isInteger(v) && v >= 2 && Math.log2(v) % 1 === 0), `invalid cell value ${v}`);
    }
  }
});

// ---- undo ---------------------------------------------------------------------
await check("undo restores the pre-move {board, score} exactly and pops the stack", () => {
  const fixture = grid([
    [0, 2, 2, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const game = createGame({ gridSize: 4, prng: mulberry32(3), initialBoard: fixture });
  const beforeGrid = game.grid;
  assert(game.undoDepth === 0, "no entries before any move");
  const r = game.move("left");
  assert(r.changed, "move must change the board");
  assert(game.undoDepth === 1, `expected 1 undo entry, got ${game.undoDepth}`);
  assert(game.score === 4, `score should be 4, got ${game.score}`);
  assert(game.undo() === true, "undo should succeed");
  eq(game.grid, beforeGrid, "board after undo");
  assert(game.score === 0, "score after undo");
  assert(game.undoDepth === 0, "stack should be empty after undo");
  assert(game.undo() === false, "undo on an empty stack must be a no-op");
});

await check("an 11th push drops the oldest entry (stack caps at 10) — exact restore order", () => {
  const game = createGame({ gridSize: 5, prng: mulberry32(2024) });
  const dirs = ["left", "down", "right", "up"];
  const pushes = [];
  for (let i = 0; i < 200 && pushes.length < 11; i += 1) {
    const beforeBoard = game.grid;
    const beforeScore = game.score;
    const { changed } = game.move(dirs[i % 4]);
    if (changed) pushes.push({ board: beforeBoard, score: beforeScore });
  }
  assert(pushes.length >= 11, `expected at least 11 state-changing moves, got ${pushes.length}`);
  assert(game.undoDepth === 10, `stack should cap at 10, got ${game.undoDepth}`);
  for (let i = 0; i < 10; i += 1) {
    const expected = pushes[pushes.length - 1 - i];
    assert(game.undo() === true, `undo #${i + 1} should succeed`);
    eq(game.grid, expected.board, `board after undo #${i + 1}`);
    assert(game.score === expected.score, `score after undo #${i + 1}`);
  }
  assert(game.undoDepth === 0, "stack should be empty after 10 undos");
  assert(game.undo() === false, "undo on the empty stack must be a no-op");
});

// ---- win ----------------------------------------------------------------------
await check("a 2048 appearing in the first cell sets the run won (the exact move)", () => {
  const game = createGame({ gridSize: 4, prng: mulberry32(11), initialBoard: boardWithRow([1024, 1024, 0, 0]) });
  assert(!game.won && !game.over, "game starts unwon and not over");
  const r = game.move("left");
  assert(r.changed, "the winning move must change the board");
  assert(game.won, "the run must be won immediately");
  assert(!game.winDismissed, "the overlay must be visible (winDismissed false)");
  assert(game.grid[0][0] === 2048, `2048 should appear in the first cell, got row0=${game.grid[0].join(",")}`);
  assert(!game.over, "a board containing 2048 must not be game-over");
});

await check("a 2048 appearing in the last cell sets the run won (the exact move)", () => {
  const game = createGame({ gridSize: 4, prng: mulberry32(12), initialBoard: boardWithRow([0, 0, 1024, 1024]) });
  assert(!game.won, "game starts unwon");
  const r = game.move("right");
  assert(r.changed, "the winning move must change the board");
  assert(game.won, "the run must be won immediately");
  assert(game.grid[0][3] === 2048, `2048 should appear in the last cell, got row0=${game.grid[0].join(",")}`);
  assert(!game.over, "a board containing 2048 must not be game-over");
});

await check("keepPlaying dismisses the overlay and the run continues — further moves/merges still score", () => {
  const game = createGame({
    gridSize: 4,
    prng: mulberry32(13),
    initialBoard: grid([
      [1024, 1024, 0, 0],
      [0, 0, 2, 0],
      [0, 0, 2, 0],
      [0, 0, 0, 0],
    ]),
  });
  game.move("left");
  assert(game.won, "the run must be won after the first move");
  assert(!game.winDismissed, "the overlay must be visible");
  const scoreAtWin = game.score;
  assert(scoreAtWin === 2048, `score at win should be 2048, got ${scoreAtWin}`);
  game.keepPlaying();
  assert(game.winDismissed, "keepPlaying must dismiss the overlay");
  assert(game.won, "the run must stay won after keepPlaying");
  const r2 = game.move("down");
  assert(r2.changed, "the run must still accept further moves");
  assert(game.score > scoreAtWin, `further moves must still score (2048 → ${game.score})`);
  assert(game.won, "the run must stay won after further moves");
});

// ---- game over ----------------------------------------------------------------
await check("game-over is reached only when the board is full AND no orthogonal merge exists (the exact move)", () => {
  // One empty cell at the edge, no orthogonal merge anywhere.
  const game = createGame({
    gridSize: 4,
    prng: mulberry32(21),
    initialBoard: grid([
      [0, 8, 16, 8],
      [16, 2, 4, 16],
      [8, 16, 2, 8],
      [16, 4, 8, 2],
    ]),
  });
  assert(!game.won && !game.over, "a near-full board must not be over");
  const r = game.move("left");
  assert(r.changed, "the move must change the board");
  assert(game.over, "the run must be over once the last empty cell is filled");
  assert(game.score === 0, `score should be 0 (the move merged nothing), got ${game.score}`);
  assert(game.undoDepth === 1, "one undo entry for the state-changing move");
  const after = game.grid;
  assert(after.every((row2) => row2.every((v) => v !== 0)), "board must be full");
  for (let i = 0; i < 4; i += 1) {
    for (let j = 0; j < 4; j += 1) {
      if (j + 1 < 4) assert(after[i][j + 1] !== after[i][j], `row ${i} col ${j},${j + 1} must not merge`);
      if (i + 1 < 4) assert(after[i + 1][j] !== after[i][j], `col ${j} row ${i},${i + 1} must not merge`);
    }
  }
  assert(!game.won, "a fresh game without 2048 must not be won");
});

await check("undo after game-over restores a playable board (over is re-derived)", () => {
  const game = createGame({
    gridSize: 4,
    prng: mulberry32(21),
    initialBoard: grid([
      [0, 8, 16, 8],
      [16, 2, 4, 16],
      [8, 16, 2, 8],
      [16, 4, 8, 2],
    ]),
  });
  game.move("left");
  assert(game.over, "the run must be over before undo");
  assert(game.undo() === true, "undo must succeed");
  assert(!game.over, "undoing the fill must clear the game-over state");
  assert(game.grid[0][0] === 0, "the empty cell must be restored");
  const r = game.move("left");
  assert(r.changed, "the restored board must be playable again");
});

await check("a full board that is already won is not game-over", () => {
  const game = createGame({
    gridSize: 4,
    prng: mulberry32(22),
    initialBoard: grid([
      [2048, 2, 4, 8],
      [4, 8, 2, 4],
      [2, 4, 8, 2],
      [8, 2, 4, 8],
    ]),
  });
  assert(game.won, "the run must be won (the board already contains 2048)");
  assert(!game.over, "a won full board must not be game-over");
  const before = game.grid;
  const r = game.move("left");
  assert(!r.changed, "a full, merge-free, already-won board has no valid moves");
  eq(game.grid, before, "board unchanged");
});

await check("a full board with an orthogonal merge is not game-over", () => {
  const game = createGame({
    gridSize: 4,
    prng: mulberry32(23),
    initialBoard: grid([
      [2, 2, 4, 8],
      [4, 8, 2, 4],
      [2, 4, 8, 2],
      [8, 2, 4, 8],
    ]),
  });
  assert(!game.over, "a full board with a merge must not be game-over");
  assert(!game.won, "a fresh game without 2048 must not be won");
  const r = game.move("left");
  assert(r.changed, "the left slide must merge the [2,2] pair");
  assert(game.score === 4, `score should be 4 after the merge, got ${game.score}`);
});

// ---- resume seam (persistence, issue #220) ------------------------------------

await check("createGame resumes a saved board, score and undo stack (the persistence seam)", () => {
  const game = createGame({ gridSize: 4, prng: mulberry32(42) });
  game.move("left");
  game.move("down");
  game.move("left");
  const savedBoard = game.grid;
  const savedScore = game.score;
  const savedStack = game.undoStack.map((e) => ({ board: e.board.map((r) => r.slice()), score: e.score }));
  assert(savedStack.length >= 1, "sanity: the fixture must have moved");
  const resumed = createGame({ initialBoard: savedBoard, initialScore: savedScore, initialUndoStack: savedStack });
  eq(resumed.grid, savedBoard, "the resumed board must match");
  assert(resumed.score === savedScore, `the resumed score must be ${savedScore}, got ${resumed.score}`);
  assert(resumed.undoDepth === savedStack.length, `the resumed stack must hold ${savedStack.length} entries, got ${resumed.undoDepth}`);
  const lastEntry = savedStack[savedStack.length - 1];
  assert(resumed.undo() === true, "undo must restore the pre-move state");
  eq(resumed.grid, lastEntry.board, "the board after undo must restore the last pre-move entry");
  assert(resumed.score === lastEntry.score, `the score after undo must restore ${lastEntry.score}`);
});

await check("a resumed board holding 2048 starts the run won (derived from the board)", () => {
  const board = grid([
    [2048, 2, 4, 8],
    [4, 8, 2, 4],
    [2, 4, 8, 2],
    [8, 2, 4, 8],
  ]);
  const resumed = createGame({ initialBoard: board, initialScore: 10, initialUndoStack: [] });
  assert(resumed.won, "a board holding 2048 must start the run won");
  assert(!resumed.over, "a won full board must not be game-over");
});

await check("an invalid initialScore throws (negative, non-finite, wrong type)", () => {
  for (const bad of [-1, NaN, Infinity, "10"]) {
    let threw = false;
    try {
      createGame({ initialBoard: grid([[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]), initialScore: bad });
    } catch { threw = true; }
    assert(threw, `initialScore ${String(bad)} must throw`);
  }
});

await check("an invalid initialUndoStack throws (non-array, bad entry shape, over the cap)", () => {
  const board = grid([[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
  const cases = [
    ["non-array", "no"],
    ["entry with no board", [{ score: 0 }]],
    ["entry with wrong-size board", [{ board: grid([[0, 0, 0], [0, 0, 0], [0, 0, 0]]), score: 0 }]],
    ["entry with negative score", [{ board: board, score: -1 }]],
    ["over the cap", Array.from({ length: 11 }, () => ({ board: board, score: 0 }))],
  ];
  for (const [why, bad] of cases) {
    let threw = false;
    try {
      createGame({ initialBoard: board, initialUndoStack: bad });
    } catch { threw = true; }
    assert(threw, `initialUndoStack (${why}) must throw`);
  }
});

await check("initialScore/initialUndoStack without initialBoard throw — the resume seam needs the board", () => {
  // The seam restores the board already seen; without the board it would spawn
  // 2 fresh tiles on an empty board — a half-restored/half-fresh run.
  let threwScore = false;
  try { createGame({ initialScore: 10 }); } catch { threwScore = true; }
  assert(threwScore, "initialScore without initialBoard must throw");
  let threwStack = false;
  try { createGame({ initialUndoStack: [] }); } catch { threwStack = true; }
  assert(threwStack, "initialUndoStack without initialBoard must throw");
  let threwBoth = false;
  try { createGame({ initialScore: 10, initialUndoStack: [] }); } catch { threwBoth = true; }
  assert(threwBoth, "initialScore + initialUndoStack without initialBoard must throw");
});

await check("the resume seam still restores a crafted board with a valid score and stack", () => {
  // Companion to the throwing contract: the valid path is unaffected.
  const board = grid([[2, 4, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
  const stack = [{ board: grid([[2, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]), score: 0 }];
  const resumed = createGame({ initialBoard: board, initialScore: 20, initialUndoStack: stack });
  eq(resumed.grid, board, "the resumed board must match the saved one");
  assert(resumed.score === 20, `the resumed score must be 20, got ${resumed.score}`);
  assert(resumed.undoDepth === 1, `the resumed stack must hold 1 entry, got ${resumed.undoDepth}`);
});

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
