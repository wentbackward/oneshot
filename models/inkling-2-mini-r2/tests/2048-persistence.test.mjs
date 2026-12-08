#!/usr/bin/env node
// tests/2048-persistence.test.mjs — persist current game, undo stack and
// per-grid-size Best Score (issue #220).
//
// Behavioural checks, from the user's side, of src/engine/persistence.ts
// (and the engine resume seam it drives):
//   - round trip: save → load restores board, score, undo stack and best
//     score exactly, per grid size (3x3/4x4/5x5 never share); a load after a
//     simulated reload reconstructs the same state without throwing;
//   - graceful fallback: missing/corrupt JSON, wrong-shaped payload (missing
//     keys, wrong types, wrong-size board, bad undo entry, over-cap stack)
//     and throwing storage (get/set) each load to documented defaults
//     (empty board, zero score, empty undo stack, best 0) and never raise
//     an exception;
//   - best score: per grid size, monotonically non-decreasing (a stored value
//     is only ever replaced by a higher one) and survives a reload;
//   - the first-game default: empty board, zero score, empty undo stack.
//
// Hermetic: no network, no timers, no DOM. The storage is an in-memory fake
// localStorage-shaped object (getItem/setItem).

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const sandbox = path.resolve(here, "..");
const engine = await import(pathToFileURL(path.join(sandbox, "src", "engine", "index.ts")).href);
const persistence = await import(pathToFileURL(path.join(sandbox, "src", "engine", "persistence.ts")).href);
const { createGame, mulberry32 } = engine;
const { stateKey, createDefaultState, loadPersistedState, savePersistedState, recordBestScore } = persistence;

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

function zeroBoard(size) {
  const board = [];
  for (let r = 0; r < size; r += 1) board.push(new Array(size).fill(0));
  return board;
}

// A deterministic fixture with a guaranteed state-changing move: a [2,2] pair
// sliding left, then a second move. The left merge must land score 4.
function playedGame(gridSize, seed = 11) {
  const board = zeroBoard(gridSize);
  board[0][0] = 2;
  board[0][1] = 2;
  const game = createGame({ initialBoard: board, prng: mulberry32(seed) });
  const r = game.move("left");
  assert(r.changed, "sanity: the left merge must change the board");
  game.move("down");
  return game;
}

function stateFromGame(game, best = game.score) {
  return {
    gridSize: game.size,
    board: game.grid,
    score: game.score,
    undoStack: game.undoStack.map((e) => ({ board: e.board.map((row) => row.slice()), score: e.score })),
    best,
  };
}

function makeStorage(initial) {
  const map = new Map(Object.entries(initial ?? {}));
  return {
    _map: map,
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

const GRID_SIZES = [3, 4, 5];

// ---- first-game default ------------------------------------------------------
await check("a first game with nothing stored loads to the documented defaults (empty board, zero score, empty undo stack)", () => {
  for (const gridSize of GRID_SIZES) {
    const { found, state } = loadPersistedState(makeStorage(), gridSize);
    assert(found === false, `size ${gridSize}: virgin storage must report found=false`);
    assert(state.gridSize === gridSize, `size ${gridSize}: gridSize must echo the request`);
    eq(state.board, zeroBoard(gridSize), `size ${gridSize}: the board must be empty`);
    assert(state.score === 0, "the score must be zero");
    eq(state.undoStack, [], "the undo stack must be empty");
    assert(state.best === 0, "the best must be zero");
  }
});

// ---- round trip --------------------------------------------------------------
for (const gridSize of GRID_SIZES) {
  await check(`a saved game reloads exactly (${gridSize}x${gridSize}) — board, score, undo stack and best`, () => {
    const storage = makeStorage();
    const game = playedGame(gridSize, 11);
    const state = stateFromGame(game, game.score);
    const written = savePersistedState(storage, gridSize, state);
    eq(written, state, "save must write the state it was given (fresh storage)");
    const { found, state: loaded } = loadPersistedState(storage, gridSize);
    assert(found === true, "the record must be found after the save");
    eq(loaded, written, "the loaded state must equal the saved state");
  });
}

await check("a load after a simulated reload reconstructs the same state without throwing (resume through the engine)", () => {
  for (const gridSize of GRID_SIZES) {
    const storage = makeStorage();
    const game = playedGame(gridSize, 11);
    const state = stateFromGame(game, game.score);
    savePersistedState(storage, gridSize, state);
    // Simulate the reload: the record is read fresh and the game is rebuilt
    // from nothing but the stored bytes (no shared in-memory game state).
    const { found, state: loaded } = loadPersistedState(storage, gridSize);
    assert(found === true, `size ${gridSize}: the reload must find the record`);
    const resumed = createGame({
      initialBoard: loaded.board,
      initialScore: loaded.score,
      initialUndoStack: loaded.undoStack,
    });
    eq(resumed.grid, loaded.board, `size ${gridSize}: the resumed board must match`);
    assert(resumed.score === loaded.score, `size ${gridSize}: the resumed score must match`);
    assert(resumed.undoDepth === loaded.undoStack.length, `size ${gridSize}: the resumed undo stack must match`);
    const lastEntry = loaded.undoStack[loaded.undoStack.length - 1];
    assert(lastEntry, `size ${gridSize}: the fixture must have recorded moves`);
    assert(resumed.undo() === true, `size ${gridSize}: undo must restore the pre-move state`);
    eq(resumed.grid, lastEntry.board, `size ${gridSize}: the board after undo must restore the last pre-move entry`);
    assert(resumed.score === lastEntry.score, `size ${gridSize}: the score after undo must restore the last pre-move entry`);
  }
});

// ---- corrupt JSON -------------------------------------------------------------
await check("corrupt JSON in storage loads to the defaults and never throws", () => {
  const storage = makeStorage();
  storage.setItem(stateKey(4), "not json {{{");
  const { found, state } = loadPersistedState(storage, 4);
  assert(found === false, "a corrupt record must not be reported as found");
  eq(state.board, zeroBoard(4), "the board must be empty");
  assert(state.score === 0 && state.best === 0 && state.undoStack.length === 0, "everything must be the default");
});

// ---- wrong shape --------------------------------------------------------------
const wrongShapeCases = [
  ["missing keys", { board: zeroBoard(4) }],
  ["gridSize mismatch", { gridSize: 3, board: zeroBoard(3), score: 0, undoStack: [], best: 0 }],
  ["gridSize wrong type", { gridSize: "4", board: zeroBoard(4), score: 0, undoStack: [], best: 0 }],
  ["board wrong size", { gridSize: 4, board: zeroBoard(3), score: 0, undoStack: [], best: 0 }],
  ["board cells not numbers", { gridSize: 4, board: [...zeroBoard(4).slice(0, 3), ["x", 0, 0, 0]], score: 0, undoStack: [], best: 0 }],
  ["score as a string", { gridSize: 4, board: zeroBoard(4), score: "12", undoStack: [], best: 0 }],
  ["score negative", { gridSize: 4, board: zeroBoard(4), score: -1, undoStack: [], best: 0 }],
  ["best as a string", { gridSize: 4, board: zeroBoard(4), score: 0, undoStack: [], best: "10" }],
  ["best negative", { gridSize: 4, board: zeroBoard(4), score: 0, undoStack: [], best: -5 }],
  ["undoStack not an array", { gridSize: 4, board: zeroBoard(4), score: 0, undoStack: "x", best: 0 }],
  ["undoStack entry not an object", { gridSize: 4, board: zeroBoard(4), score: 0, undoStack: ["x"], best: 0 }],
  ["undoStack entry with wrong-size board", { gridSize: 4, board: zeroBoard(4), score: 0, undoStack: [{ board: zeroBoard(3), score: 0 }], best: 0 }],
  ["undoStack entry with bad score", { gridSize: 4, board: zeroBoard(4), score: 0, undoStack: [{ board: zeroBoard(4), score: -5 }], best: 0 }],
  ["undoStack over the cap", { gridSize: 4, board: zeroBoard(4), score: 0, undoStack: Array.from({ length: 11 }, () => ({ board: zeroBoard(4), score: 0 })), best: 0 }],
];

for (const [why, payload] of wrongShapeCases) {
  await check(`a wrong-shaped payload (${why}) loads to the defaults and never throws`, () => {
    const storage = makeStorage();
    storage.setItem(stateKey(4), JSON.stringify(payload));
    const { found, state } = loadPersistedState(storage, 4);
    assert(found === false, "a wrong-shaped record must not be reported as found");
    eq(state.board, zeroBoard(4), "the board must be empty");
    assert(state.score === 0 && state.best === 0 && state.undoStack.length === 0, "everything must be the default");
  });
}

// ---- throwing storage ---------------------------------------------------------
await check("throwing storage: a load falls back to the defaults and never throws", () => {
  const storage = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
  };
  const { found, state } = loadPersistedState(storage, 4);
  assert(found === false, "unavailable storage must report found=false");
  eq(state.board, zeroBoard(4), "the board must be empty");
  assert(state.score === 0 && state.best === 0 && state.undoStack.length === 0, "everything must be the default");
});

await check("throwing storage: a save never throws and never clobbers the stored record", () => {
  const storage = makeStorage();
  const goodState = stateFromGame(playedGame(4, 44), 200);
  savePersistedState(storage, 4, goodState);
  const before = storage.getItem(stateKey(4));
  assert(before !== null, "sanity: the good record must be stored");
  const throwingGet = {
    getItem() { throw new Error("blocked"); },
    // deliberately succeeds, so a write WOULD happen if save did not bail out
    setItem(k, v) { storage.setItem(k, v); },
  };
  const game = playedGame(4, 44);
  const returned = savePersistedState(throwingGet, 4, stateFromGame(game, 50));
  assert(returned.best === 50, "save must return the state it was given, optimistically");
  eq(storage.getItem(stateKey(4)), before, "the stored record must be untouched — a blind write could drop a higher best");
});

await check("throwing storage: a save swallows a failing setItem and returns the written state", () => {
  const storage = {
    getItem() { return null; },
    setItem() { throw new Error("blocked"); },
  };
  const game = playedGame(4, 45);
  const state = stateFromGame(game, 100);
  const returned = savePersistedState(storage, 4, state);
  assert(returned.best === 100 && returned.score === state.score, "save must return the state it was given");
  const best = recordBestScore(storage, 4, 120);
  assert(best === 120, "recordBestScore must return the computed best when storage is blocked");
});

// ---- per-grid isolation -------------------------------------------------------
await check("state and best never share across grid sizes", () => {
  const storage = makeStorage();
  const states = {
    3: stateFromGame(playedGame(3, 33), 30),
    4: stateFromGame(playedGame(4, 34), 100),
    5: stateFromGame(playedGame(5, 35), 500),
  };
  for (const gridSize of GRID_SIZES) savePersistedState(storage, gridSize, states[gridSize]);
  for (const gridSize of GRID_SIZES) {
    const { found, state } = loadPersistedState(storage, gridSize);
    assert(found === true, `size ${gridSize}: the record must be found`);
    eq(state, states[gridSize], `size ${gridSize}: the loaded state must equal the saved one`);
  }
  const l3 = loadPersistedState(storage, 3).state;
  const l4 = loadPersistedState(storage, 4).state;
  const l5 = loadPersistedState(storage, 5).state;
  assert(l3.board.length === 3 && l4.board.length === 4 && l5.board.length === 5, "boards must stay per grid size");
  assert(JSON.stringify(l3.board) !== JSON.stringify(l4.board), "the 3x3 and 4x4 boards must be distinct records");
  assert(l3.best === 30 && l4.best === 100 && l5.best === 500, "best scores must stay per grid size");
});

// ---- monotone best ------------------------------------------------------------
await check("best score is monotonically non-decreasing and survives a reload", () => {
  const storage = makeStorage();
  const game = playedGame(4, 41);
  const state = stateFromGame(game, 100);
  savePersistedState(storage, 4, state);
  // a stale lower best must not downgrade the stored one
  savePersistedState(storage, 4, stateFromGame(game, 40));
  assert(loadPersistedState(storage, 4).state.best === 100, "a lower stored best must not downgrade");
  // the recorder only grows
  assert(recordBestScore(storage, 4, 60) === 100, "a lower score must not move the best");
  assert(loadPersistedState(storage, 4).state.best === 100, "the stored best must be intact after a non-improving record");
  assert(recordBestScore(storage, 4, 150) === 150, "a higher score must record");
  assert(recordBestScore(storage, 4, 150) === 150, "re-recording the same best must be idempotent");
  const { found, state: loaded } = loadPersistedState(storage, 4);
  assert(found === true, "the record must be found on the reload");
  assert(loaded.best === 150, "the grown best must survive a reload");
  eq(loaded.board, state.board, "the board must be untouched by the best-score recording");
  eq(loaded.undoStack, state.undoStack, "the undo stack must be untouched by the best-score recording");
  assert(loaded.score === state.score, "the score must be untouched by the best-score recording");
  // other grid sizes never hear about it
  assert(loadPersistedState(storage, 5).state.best === 0, "the best of one grid size must not leak into another");
});

await check("recordBestScore on virgin storage returns the computed best without manufacturing a game record", () => {
  const storage = makeStorage();
  assert(recordBestScore(storage, 4, 120) === 120, "the computed best must be returned");
  const { found, state } = loadPersistedState(storage, 4);
  assert(found === false && state.best === 0 && state.undoStack.length === 0, "no game record must be created from nothing");
});

// ---- garbage input ------------------------------------------------------------
await check("a garbage state never clobbers a stored record (save leaves storage untouched)", () => {
  const storage = makeStorage();
  const game = playedGame(4, 46);
  savePersistedState(storage, 4, stateFromGame(game, 200));
  const before = storage.getItem(stateKey(4));
  savePersistedState(storage, 4, { gridSize: 4, board: [["bad"]], score: -1, undoStack: [], best: -1 });
  eq(storage.getItem(stateKey(4)), before, "the stored record must be untouched");
});

// ---- argument contract --------------------------------------------------------
await check("an invalid gridSize is rejected up front by every entry point", () => {
  const storage = makeStorage();
  let threwLoad = false;
  let threwSave = false;
  let threwRecord = false;
  try { loadPersistedState(storage, 7); } catch { threwLoad = true; }
  try { savePersistedState(storage, 7, createDefaultState(4)); } catch { threwSave = true; }
  try { recordBestScore(storage, 7, 10); } catch { threwRecord = true; }
  assert(threwLoad && threwSave && threwRecord, "invalid gridSize must be rejected by all three entry points");
});

await check("recordBestScore rejects garbage scores (fractional, numeric-string, non-finite, non-positive) and writes nothing", () => {
  // A score is a finite integer > 0; anything else is garbage, never a
  // request to floor-coerce. The stored record must be left untouched.
  const storage = makeStorage();
  const game = playedGame(4, 52);
  savePersistedState(storage, 4, stateFromGame(game, 100));
  const before = storage.getItem(stateKey(4));
  assert(before !== null, "sanity: the record must be stored");
  for (const bad of [150.7, "150", "150.7", NaN, Infinity, -5, 0]) {
    assert(recordBestScore(storage, 4, bad) === 100, `garbage score ${String(bad)} must not move the stored best`);
  }
  eq(storage.getItem(stateKey(4)), before, "a garbage score must never write the record");
  // virgin storage: a garbage score computes no best and writes nothing either
  const virgin = makeStorage();
  assert(recordBestScore(virgin, 4, 150.7) === 0, "a garbage score on virgin storage must compute no best");
  assert(virgin.getItem(stateKey(4)) === null, "a garbage score on virgin storage must not create a record");
});

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
