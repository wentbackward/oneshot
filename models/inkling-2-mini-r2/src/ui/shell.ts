/**
 * Playable shell for the 2048 product — start screen, animated board,
 * keyboard and swipe, score/best header, win/game-over overlays, pause menu,
 * and the persistence wiring for the current game.
 *
 * No DOM is touched at import time: `startShell` takes the injectable document,
 * window, storage and PRNG (falling back to the browser globals). Erasable
 * TypeScript only — the walk-and-import test imports every src/**\/*.ts file
 * under stock node without flags.
 *
 * Contract (tested in tests/2048-shell.test.mjs):
 *  - `startShell({ document?, window?, storage?, prng?, onAutoPlayToggle? })`
 *    boots the shell, returns `{ game, start }`. `game` is the live engine
 *    instance (a read-only handle — the shell owns it), `start()` hides the
 *    start screen, shows the board and renders it. A missing window skips the
 *    window-driven listeners (keyboard, blur, resize) but still boots.
 *  - The game survives a reload: boot loads the per-grid-size record through
 *    the #220 persistence module and resumes it (start screen still first).
 *    Every state change re-saves the record (board, score, undo stack, best).
 *  - Start screen: title, one-line description, Start action, controls summary
 *    and a static exit link; nothing renders before Start (no motion).
 *  - Board: responsive (CSS custom properties + aspect-ratio), swipes (≥ 24 px)
 *    and arrows/WASD move, Z undoes, R restarts (no reload), Esc opens the pause
 *    menu, F toggles fullscreen, Space calls the AI Auto-Play seam (the AI ticket
 *    wires it — the shell registers it, it is a no-op today).
 *  - Score and per-grid-size best are on the header; the first reach of a 2048
 *    tile opens the win overlay (Keep going / New game); a dead board opens the
 *    game-over overlay (final and best score, New game). New game/Restart reset
 *    the game without a reload and keep the recorded best.
 *  - Pause menu: Esc or window blur opens it (visible focus, Tab-trapped), with
 *    Resume / Restart / Exit. Resume and Restart both re-enter play; Restart
 *    resets the game (same action as R) and keeps the recorded best.
 *  - Animation speed: the shell's `--anim-speed` CSS variable (default 1) is
 *    applied to the board; all tile transitions/keyframes divide by it.
 */
import { createGame, slideAndMerge, DEFAULT_GRID_SIZE } from "../engine/index.ts";
import type { Direction, Game } from "../engine/index.ts";
import { loadPersistedState, savePersistedState } from "../engine/persistence.ts";

/** The default animation speed multiplier (the settings ticket wires a slider). */
export const ANIMATION_SPEED = 1;
/** Minimum dominant-axis swipe distance (CSS px) that moves the board. */
export const SWIPE_THRESHOLD_PX = 24;
/** The default grid size — the settings ticket will make this selectable. */
export const GRID_SIZE = DEFAULT_GRID_SIZE;
/** Board padding and cell spacing (px) — the CSS custom properties own it. */
export const GAP_PX = 8;

/** Movement keys: arrows and WASD move the board. */
const MOVE_KEYS: Record<string, Direction> = {
  ArrowUp: "up",
  KeyW: "up",
  ArrowLeft: "left",
  KeyA: "left",
  ArrowDown: "down",
  KeyS: "down",
  ArrowRight: "right",
  KeyD: "right",
};

interface TileNode {
  id: number;
  r: number;
  c: number;
  value: number;
  node: HTMLElement | null;
}

function cellKey(r: number, c: number): string {
  return `${r}:${c}`;
}

function tierClass(value: number): string {
  if (value >= 4096) return "tile-4096";
  if (value >= 2048) return "tile-2048";
  for (const v of [1024, 512, 256, 128, 64, 32, 16, 8, 4, 2]) {
    if (value === v) return `tile-${v}`;
  }
  return "tile-2"; // unreachable from the engine — values are powers of two
}

/** Extract the k-th line (in slide order, index 0 = the slide edge). */
function extractLine(board: number[][], line: number, dir: Direction): number[] {
  const size = board.length;
  const out = new Array<number>(size).fill(0);
  for (let k = 0; k < size; k += 1) {
    if (dir === "left") out[k] = board[line][k];
    else if (dir === "right") out[k] = board[line][size - 1 - k];
    else if (dir === "up") out[k] = board[k][line];
    else out[k] = board[size - 1 - k][line]; // down
  }
  return out;
}

function lineToCell(dir: Direction, line: number, idx: number, size: number): { r: number; c: number } {
  if (dir === "left") return { r: line, c: idx };
  if (dir === "right") return { r: line, c: size - 1 - idx };
  if (dir === "up") return { r: idx, c: line };
  return { r: size - 1 - idx, c: line }; // down
}

/**
 * Walk the old line and the merged line in slide order, returning per new tile
 * the old cell(s) it came from. A merged pair is consumed at most once per
 * move — exactly like the engine. Returns null if the invariant does not hold
 * (the caller falls back to a full render).
 */
function lineSources(oldLine: number[], newLine: number[]):
  | { newIdx: number; merged: boolean; sources: { idx: number; value: number }[] }[]
  | null {
  const oldTiles: { idx: number; value: number }[] = [];
  for (let i = 0; i < oldLine.length; i += 1) if (oldLine[i] !== 0) oldTiles.push({ idx: i, value: oldLine[i] });
  const newTiles: { idx: number; value: number }[] = [];
  for (let j = 0; j < newLine.length; j += 1) if (newLine[j] !== 0) newTiles.push({ idx: j, value: newLine[j] });
  const out: { newIdx: number; merged: boolean; sources: { idx: number; value: number }[] }[] = [];
  let i = 0;
  for (const nt of newTiles) {
    if (i + 1 < oldTiles.length && oldTiles[i].value === oldTiles[i + 1].value && oldTiles[i].value * 2 === nt.value) {
      out.push({ newIdx: nt.idx, merged: true, sources: [oldTiles[i], oldTiles[i + 1]] });
      i += 2;
    } else {
      if (i >= oldTiles.length) return null;
      if (oldTiles[i].value !== nt.value) return null;
      out.push({ newIdx: nt.idx, merged: false, sources: [oldTiles[i]] });
      i += 1;
    }
  }
  if (i !== oldTiles.length) return null;
  return out;
}

interface Diff {
  fallback: boolean;
  slides: { oldR: number; oldC: number; newR: number; newC: number; value: number }[];
  merges: { newR: number; newC: number; value: number; sources: { r: number; c: number }[] }[];
  spawns: { r: number; c: number; value: number }[];
}

/** Reconstruct which tiles slid/merged/spawned from the pre-move board. */
function buildDiff(oldBoard: number[][], mergedBoard: number[][], newBoard: number[][], dir: Direction): Diff {
  const size = oldBoard.length;
  const diff: Diff = { fallback: false, slides: [], merges: [], spawns: [] };
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (newBoard[r][c] !== 0 && mergedBoard[r][c] === 0) diff.spawns.push({ r, c, value: newBoard[r][c] });
    }
  }
  for (let line = 0; line < size; line += 1) {
    const oldLine = extractLine(oldBoard, line, dir);
    const newLine = extractLine(mergedBoard, line, dir);
    const sources = lineSources(oldLine, newLine);
    if (!sources) {
      diff.fallback = true;
      return diff;
    }
    for (const s of sources) {
      const newCell = lineToCell(dir, line, s.newIdx, size);
      if (s.merged) {
        const srcCells = s.sources.map((src) => lineToCell(dir, line, src.idx, size));
        diff.merges.push({ newR: newCell.r, newC: newCell.c, value: newLine[s.newIdx], sources: srcCells });
      } else {
        const oldCell = lineToCell(dir, line, s.sources[0].idx, size);
        diff.slides.push({ oldR: oldCell.r, oldC: oldCell.c, newR: newCell.r, newC: newCell.c, value: newLine[s.newIdx] });
      }
    }
  }
  return diff;
}

/**
 * Boot the playable shell. No DOM work happens until this is called — the
 * caller (the bundle) wires it once the page is ready.
 */
export function startShell(opts: {
  document?: any;
  window?: any;
  storage?: any;
  prng?: () => number;
  onAutoPlayToggle?: () => void;
} = {}) {
  const doc = opts.document ?? (typeof document !== "undefined" ? document : null);
  const win = opts.window ?? (typeof window !== "undefined" ? window : null);
  // Storage blocked (throws on access — blocked third-party storage, sandboxed
  // iframes, privacy modes) must not take down the whole product: fall back to
  // a fresh game with no persistence, exactly as a null storage does.
  let storage = opts.storage;
  if (storage === undefined) {
    try {
      storage = typeof localStorage !== "undefined" ? localStorage : null;
    } catch {
      storage = null;
    }
  }
  const prng = opts.prng ?? Math.random;
  const onAutoPlayToggle = opts.onAutoPlayToggle ?? (() => {});
  const size = GRID_SIZE;

  if (!doc) return { game: null, start() {} };

  const els = {
    startScreen: doc.getElementById("start-screen"),
    startBtn: doc.getElementById("start-btn"),
    boardScreen: doc.getElementById("board-screen"),
    board: doc.getElementById("board"),
    cells: doc.getElementById("cells"),
    tiles: doc.getElementById("tiles"),
    scoreValue: doc.getElementById("score-value"),
    bestValue: doc.getElementById("best-value"),
    winOverlay: doc.getElementById("win-overlay"),
    keepGoingBtn: doc.getElementById("keep-going-btn"),
    winNewGameBtn: doc.getElementById("win-new-game-btn"),
    gameOverOverlay: doc.getElementById("game-over-overlay"),
    goScore: doc.getElementById("go-score"),
    goBest: doc.getElementById("go-best"),
    goNewGameBtn: doc.getElementById("go-new-game-btn"),
    pauseMenu: doc.getElementById("pause-menu"),
    resumeBtn: doc.getElementById("resume-btn"),
    pauseRestartBtn: doc.getElementById("pause-restart-btn"),
  };

  // ---- boot: load the saved record and create the live game ----------------
  const loaded = storage ? loadPersistedState(storage, size) : null;
  let game: Game;
  let shellBest = 0;
  if (loaded && loaded.found) {
    game = createGame({
      initialBoard: loaded.state.board,
      initialScore: loaded.state.score,
      initialUndoStack: loaded.state.undoStack,
      prng,
    });
    shellBest = loaded.state.best;
  } else {
    game = createGame({ gridSize: size, prng });
    shellBest = 0;
  }

  // Apply the animation speed to the board once it exists — the CSS transitions
  // divide their durations by it (the settings ticket wires the slider).
  if (els.board) {
    els.board.style.setProperty("--anim-speed", String(ANIMATION_SPEED));
  }

  let started = false;
  let paused = false;
  let tileSeq = 0;
  const tiles = new Map<number, TileNode>();
  let lastWin = false;
  let lastOver = false;
  let touchStart: { x: number; y: number } | null = null;

  function nextTileId(): number {
    tileSeq += 1;
    return tileSeq;
  }

  function tileSpec(): { cell: number; gap: number } | null {
    if (!els.tiles) return null;
    const w = els.tiles.clientWidth || 0;
    if (!w) return null; // the board is hidden (display: none) — lay out at Start
    const gap = GAP_PX;
    const cell = Math.floor((w - (size - 1) * gap) / size);
    if (cell <= 0) return null;
    return { cell, gap };
  }

  function positionTile(tile: TileNode): void {
    const spec = tileSpec();
    if (!spec || !tile.node) return;
    const { cell, gap } = spec;
    tile.node.style.left = `${tile.c * (cell + gap)}px`;
    tile.node.style.top = `${tile.r * (cell + gap)}px`;
    tile.node.style.width = `${cell}px`;
    tile.node.style.height = `${cell}px`;
    tile.node.style.fontSize = `${Math.max(12, Math.floor(cell * 0.45))}px`;
  }

  function layoutTiles(): void {
    for (const tile of tiles.values()) positionTile(tile);
  }

  function createTileNode(value: number): HTMLElement {
    const node = doc.createElement("div") as HTMLElement;
    node.className = `tile ${tierClass(value)}`;
    node.textContent = String(value);
    return node;
  }

  function clearTileNodes(): void {
    if (!els.tiles) return;
    for (const child of [...els.tiles.children]) child.remove();
    tiles.clear();
  }

  function renderCells(): void {
    if (!els.cells) return;
    if (els.cells.children.length === size * size) return;
    while (els.cells.children.length) els.cells.children[0].remove();
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        const cell = doc.createElement("div");
        cell.className = "cell";
        els.cells.appendChild(cell);
      }
    }
  }

  function renderFull(): void {
    if (!els.tiles) return;
    clearTileNodes();
    const board = game.grid;
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        const value = board[r][c];
        if (value === 0) continue;
        const tile: TileNode = { id: nextTileId(), r, c, value, node: createTileNode(value) };
        tiles.set(tile.id, tile);
        els.tiles.appendChild(tile.node as any);
        positionTile(tile);
      }
    }
  }

  function renderIncremental(diff: Diff): void {
    if (diff.fallback) {
      renderFull();
      return;
    }
    const byCell = new Map<string, TileNode>();
    for (const tile of tiles.values()) byCell.set(cellKey(tile.r, tile.c), tile);
    // slides — keep the node, move it (CSS transition animates)
    for (const s of diff.slides) {
      const tile = byCell.get(cellKey(s.oldR, s.oldC));
      if (!tile) {
        renderFull();
        return;
      }
      tile.r = s.newR;
      tile.c = s.newC;
      tile.value = s.value;
      tile.node!.textContent = String(s.value);
      positionTile(tile);
    }
    if (!els.tiles) {
      renderFull();
      return;
    }
    // merges — the two source nodes leave the board; the merged tile pops in
    for (const m of diff.merges) {
      const sources = m.sources.map((s) => byCell.get(cellKey(s.r, s.c)));
      if (sources.some((t) => !t)) {
        renderFull();
        return;
      }
      for (const src of sources) {
        if (!src) continue;
        tiles.delete(src.id);
        src.node?.remove();
      }
      // The pop fires synchronously on the merged tile's enter rather than once
      // the slide lands, and slides move via left/top rather than transform:
      // translate — both deliberate tradeoffs of the timer-free render path
      // (DECISIONS.md); the settings ticket owns --anim-speed and may revisit.
      const tile: TileNode = { id: nextTileId(), r: m.newR, c: m.newC, value: m.value, node: createTileNode(m.value) };
      tiles.set(tile.id, tile);
      els.tiles.appendChild(tile.node as any);
      tile.node!.classList.add("tile-merge");
      positionTile(tile);
    }
    // spawns — a fresh tile scales in
    for (const sp of diff.spawns) {
      const tile: TileNode = { id: nextTileId(), r: sp.r, c: sp.c, value: sp.value, node: createTileNode(sp.value) };
      tiles.set(tile.id, tile);
      els.tiles.appendChild(tile.node as any);
      tile.node!.classList.add("tile-spawn");
      positionTile(tile);
    }
  }

  function overlayOpen(): string | null {
    if (game.won && !game.winDismissed) return "win";
    if (game.over) return "over";
    return null;
  }

  function updateOverlays(): void {
    if (!started) return;
    const showWin = game.won && !game.winDismissed;
    const showOver = game.over;
    if (els.winOverlay) {
      els.winOverlay.classList.toggle("hidden", !showWin);
      els.winOverlay.setAttribute("aria-hidden", showWin ? "false" : "true");
    }
    if (els.gameOverOverlay) {
      els.gameOverOverlay.classList.toggle("hidden", !showOver);
      els.gameOverOverlay.setAttribute("aria-hidden", showOver ? "false" : "true");
      if (showOver && els.goScore && els.goBest) {
        els.goScore.textContent = String(game.score);
        els.goBest.textContent = String(shellBest);
      }
    }
    if (showWin !== lastWin) {
      if (showWin && els.keepGoingBtn) els.keepGoingBtn.focus();
      lastWin = showWin;
    }
    if (showOver !== lastOver) {
      if (showOver && els.goNewGameBtn) els.goNewGameBtn.focus();
      lastOver = showOver;
    }
    // The board (and everything behind the dialog) stays inert while an end-state
    // overlay is open — Tab must not reach the board behind the modal dialog.
    if (els.boardScreen) els.boardScreen.inert = showWin || showOver || paused;
  }

  function refreshHeader(): void {
    if (game.score > shellBest) shellBest = game.score;
    if (els.scoreValue) els.scoreValue.textContent = String(game.score);
    if (els.bestValue) els.bestValue.textContent = String(shellBest);
    updateOverlays();
  }

  function persist(): void {
    if (!storage) return;
    savePersistedState(storage, size, {
      gridSize: size,
      board: game.grid,
      score: game.score,
      undoStack: game.undoStack,
      best: shellBest,
    });
  }

  function syncAfterStateChange(): void {
    refreshHeader();
    persist();
  }

  function applyMove(dir: Direction): void {
    if (!started || paused || overlayOpen()) return;
    const oldBoard = game.grid; // the engine's deep copy — the real pre-move board
    const r = game.move(dir);
    if (!r.changed) return;
    const newBoard = game.grid;
    const merged = slideAndMerge(oldBoard, dir).grid;
    const diff = buildDiff(oldBoard, merged, newBoard, dir);
    renderIncremental(diff);
    syncAfterStateChange();
  }

  function applyUndo(): void {
    if (!started || paused || overlayOpen()) return;
    if (!game.undo()) return;
    renderFull();
    syncAfterStateChange();
  }

  function restart(): void {
    closePauseMenu(false);
    game = createGame({ gridSize: size, prng });
    clearTileNodes();
    renderCells();
    renderFull();
    refreshHeader();
    persist();
    if (els.board) els.board.focus();
  }

  function keepPlaying(): void {
    game.keepPlaying();
    if (els.board) els.board.focus();
    updateOverlays();
  }

  function openPauseMenu(): void {
    if (paused || !started || overlayOpen()) return;
    paused = true;
    if (els.pauseMenu) {
      els.pauseMenu.classList.remove("hidden");
      els.pauseMenu.setAttribute("aria-hidden", "false");
    }
    if (els.boardScreen) els.boardScreen.inert = true;
    if (els.resumeBtn) els.resumeBtn.focus();
  }

  function closePauseMenu(focusBoard: boolean = true): void {
    if (!paused) return;
    paused = false;
    if (els.pauseMenu) {
      els.pauseMenu.classList.add("hidden");
      els.pauseMenu.setAttribute("aria-hidden", "true");
    }
    if (els.boardScreen) els.boardScreen.inert = false;
    if (focusBoard && els.board) els.board.focus();
  }

  function toggleFullscreen(): void {
    try {
      if (doc.fullscreenElement) {
        const r = doc.exitFullscreen?.();
        if (r && typeof r.catch === "function") r.catch(() => {});
      } else {
        const r = doc.documentElement?.requestFullscreen?.();
        if (r && typeof r.catch === "function") r.catch(() => {});
      }
    } catch {
      // fullscreen unavailable — the game still runs
    }
  }

  function trapMenuKey(event: any): void {
    if (event.key !== "Tab" && event.code !== "Tab") return;
    if (!els.pauseMenu) return;
    const focusables = Array.from(els.pauseMenu.querySelectorAll(".menu-btn") as HTMLElement[]);
    if (focusables.length === 0) return;
    event.preventDefault();
    const current = doc.activeElement;
    const idx = focusables.indexOf(current as any);
    if (idx === -1) {
      focusables[0].focus();
      return;
    }
    if (event.shiftKey) {
      focusables[idx === 0 ? focusables.length - 1 : idx - 1].focus();
    } else {
      focusables[idx === focusables.length - 1 ? 0 : idx + 1].focus();
    }
  }

  function onKeyDown(event: any): void {
    if (event.repeat) return;
    if (event.code === "KeyF") {
      toggleFullscreen();
      return;
    }
    if (event.code === "Escape") {
      if (overlayOpen()) return; // the end state owns the keyboard
      if (paused) closePauseMenu();
      else if (started) openPauseMenu();
      return;
    }
    if (paused) {
      trapMenuKey(event);
      return;
    }
    if (!started) {
      if (event.code === "Enter") {
        event.preventDefault();
        start();
      }
      return;
    }
    if (overlayOpen()) {
      // the end state owns the keyboard: R restarts the game from the end screen
      if (event.code === "KeyR") {
        event.preventDefault();
        restart();
      }
      return;
    }
    const dir = MOVE_KEYS[event.code];
    if (dir) {
      event.preventDefault();
      applyMove(dir);
      return;
    }
    if (event.code === "KeyZ") {
      event.preventDefault();
      applyUndo();
      return;
    }
    if (event.code === "KeyR") {
      event.preventDefault();
      restart();
      return;
    }
    if (event.code === "Space") {
      event.preventDefault();
      onAutoPlayToggle();
      return;
    }
  }

  function onWindowBlur(): void {
    if (started && !paused && !overlayOpen()) openPauseMenu();
  }

  function onResize(): void {
    layoutTiles();
  }

  function onTouchStart(event: any): void {
    const t = event.changedTouches?.[0] ?? event.touches?.[0];
    if (!t) return;
    touchStart = { x: t.clientX, y: t.clientY };
  }

  function onTouchEnd(event: any): void {
    if (!touchStart) return;
    const t = event.changedTouches?.[0] ?? event.touches?.[0];
    if (!t) {
      touchStart = null;
      return;
    }
    const dx = t.clientX - touchStart.x;
    const dy = t.clientY - touchStart.y;
    touchStart = null;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    if (absX < SWIPE_THRESHOLD_PX && absY < SWIPE_THRESHOLD_PX) return;
    const dir: Direction = absX >= absY ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up");
    applyMove(dir);
  }

  function start(): void {
    if (started) return;
    started = true;
    if (els.startScreen) {
      els.startScreen.classList.add("hidden");
      els.startScreen.setAttribute("aria-hidden", "true");
    }
    if (els.boardScreen) {
      els.boardScreen.classList.remove("hidden");
      els.boardScreen.setAttribute("aria-hidden", "false");
    }
    renderCells();
    renderFull();
    if (els.board) els.board.focus();
    refreshHeader(); // the resumed game's score/best, and the dead-game overlay
  }

  // ---- wire up ------------------------------------------------------------
  refreshHeader();

  // A caller may pass a document but no window (a node harness with a fake
  // document only): the shell still boots — the start button, the board and
  // the overlays wire up — just the window-driven listeners are skipped.
  if (win) {
    win.addEventListener("keydown", onKeyDown, true);
    win.addEventListener("blur", onWindowBlur);
    win.addEventListener("resize", onResize);
  }
  els.startBtn?.addEventListener("click", start);
  els.keepGoingBtn?.addEventListener("click", keepPlaying);
  els.winNewGameBtn?.addEventListener("click", restart);
  els.goNewGameBtn?.addEventListener("click", restart);
  els.resumeBtn?.addEventListener("click", () => closePauseMenu());
  els.pauseRestartBtn?.addEventListener("click", restart);
  els.board?.addEventListener("touchstart", onTouchStart);
  els.board?.addEventListener("touchend", onTouchEnd);

  // `game` is a live getter: restart() replaces the engine instance, and the
  // handle returned to the caller must see the fresh one, never a stale copy.
  return {
    get game(): Game | null {
      return game;
    },
    start,
  };
}
