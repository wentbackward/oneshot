/**
 * Playable shell for the 2048 product — start screen, animated board,
 * keyboard and swipe, score/best header, win/game-over overlays, pause menu,
 * and the persistence wiring for the current game.
 *
 * No DOM is touched at import time: `startShell` takes the injectable document,
 * window, storage, PRNG and clock (falling back to the browser globals). Erasable
 * TypeScript only — the walk-and-import test imports every src/**\/*.ts file
 * under stock node without flags.
 *
 * Contract (tested in tests/2048-shell.test.mjs + tests/2048-ai-mode.test.mjs + tests/2048-help-settings-sound.test.mjs):
 *  - `startShell({ document?, window?, storage?, prng?, onAutoPlayToggle?, clock?, aiDepth?, aiSpeed?, sound? })`
 *    boots the shell, returns `{ game, start, toggleAutoPlay }`. `game` is the live
 *    engine instance (a read-only handle — the shell owns it), `start()` hides the
 *    start screen, shows the board and renders it, `toggleAutoPlay()` is the AI
 *    toggle the Space seam routes to. A missing window skips the window-driven
 *    listeners (keyboard, blur, resize) but still boots. The `sound` seam (a
 *    SoundHandle, default the lazy procedural handle) carries the game loop's
 *    sound events; `aiSpeed` stays an explicit caller override — the settings
 *    store owns the default.
 *  - Settings (#224): the durable product settings live in the settings store
 *    (`src/settings.ts`, key `2048.settings`) — grid size (3/4/5, default 4),
 *    sound on/off (default on), master volume (0–1, default 1), animation speed
 *    (0.5–3 step 0.25, default 1) and the default Auto-Play speed (50–1000 ms,
 *    default 250). Boot loads the
 *    record, applies it to the board (`--size`, `--anim-speed`), the HUD
 *    slider and the sound master switch, and the per-grid-size game record
 *    resumes at the saved grid size. Every setter sanitizes and persists.
 *  - The game survives a reload: boot loads the per-grid-size record through
 *    the #220 persistence module and resumes it (start screen still first).
 *    Every state change re-saves the record (board, score, undo stack, best).
 *  - Start screen: title, one-line description, controls summary, Start, Help
 *    and Settings links, and a static exit link; nothing renders before Start
 *    (no motion). The start screen and the pause menu both carry Help and
 *    Settings, plus the exit link.
 *  - Board: responsive (CSS custom properties + aspect-ratio), swipes (≥ 24 px)
 *    and arrows/WASD move, Z undoes, R restarts (no reload), Esc opens the pause
 *    menu, F toggles fullscreen, Space calls the AI Auto-Play seam (the AI ticket
 *    wires it — the shell registers it, it is a no-op today).
 *  - AI mode (#223): the Hint button shows the solver's recommended direction as
 *    an arrow on the board (it clears when the move lands); the Auto-Play button
 *    and Space toggle an auto-play driver that steps the board every configured
 *    interval (50–1000 ms, adjustable in the HUD, default 250 ms) and pauses
 *    cleanly on win, game-over, any manual input (key or swipe) and the pause
 *    menu — the user re-toggles afterwards. Depth is the search depth the
 *    solver is configured with (default Balanced = 4); the telemetry area shows
 *    the current depth, nodes evaluated per move and the heuristic board score
 *    while AI mode is active and hides when it is off. Every value shown is
 *    finite and positive.
 *  - Score and per-grid-size best are on the header; the first reach of a 2048
 *    tile opens the win overlay (Keep going / New game); a dead board opens the
 *    game-over overlay (final and best score, New game). New game/Restart reset
 *    the game without a reload and keep the recorded best.
 *  - Pause menu: Esc or window blur opens it (visible focus, Tab-trapped), with
 *    Resume / Restart / Help / Settings / Exit. Resume and Restart both re-enter
 *    play; Restart resets the game (same action as R) and keeps the recorded best.
 *    Blur is ignored while a Help/Settings dialog is open.
 *  - Help/Settings dialogs (#224): reachable from the start screen and the pause
 *    menu; reachable before the game is started. One open at a time, Tab-trapped,
 *    visible focus, Esc/Close returns focus to the opener (the start-screen or
 *    pause-menu button). The underlay stays visible but inert. The settings panel
 *    edits the saved defaults: grid size (a change starts a fresh game, the
 *    documented behaviour — the other sizes' records stay untouched), sound on/off
 *    (the master switch over the procedural handle — never a render path),
 *    animation speed and the default Auto-Play speed (the HUD slider edits the
 *    same value). Every control is keyboard-native.
 *  - Sound (#224): procedural Web Audio blips through the `sound` seam — merge
 *    (a merge lands), spawn (a pure slide), undo (a successful undo), win and
 *    game-over (the end-state overlays). The win/game-over overlay replaces the
 *    merge blip. Sound failures are swallowed inside the handle — no exception
 *    ever reaches the game loop. No audio files anywhere in the product.
 *  - Animation speed: the board's `--anim-speed` CSS variable is the saved
 *    animation speed (default 1); all tile transitions/keyframes divide by it.
 */
import { createGame, slideAndMerge } from "../engine/index.ts";
import type { Direction, Game } from "../engine/index.ts";
import { loadPersistedState, savePersistedState } from "../engine/persistence.ts";
import { chooseMove, DEPTHS } from "../ai/index.ts";
import {
  loadSettings,
  saveSettings,
  sanitizeGridSize,
  sanitizeVolume,
  sanitizeAnimationSpeed,
  sanitizeAutoPlaySpeed,
} from "../settings.ts";
import type { Settings } from "../settings.ts";
import { createSound } from "./sound.ts";
import type { SoundHandle } from "./sound.ts";

/** The first-run auto-play step interval (ms) — the settings store owns the saved value. */
/** The default search depth — Balanced (`DEPTHS.balanced`); the settings ticket owns deeper control. */
const DEFAULT_AI_DEPTH = DEPTHS.balanced;
/** Minimum dominant-axis swipe distance (CSS px) that moves the board. */
const SWIPE_THRESHOLD_PX = 24;
/** Board padding and cell spacing (px) — the CSS custom properties own it. */
const GAP_PX = 8;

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
export interface AiClock {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
}

/** The handle the caller wires into — the live game, the Start action and the AI toggle. */
export interface ShellHandle {
  game: Game | null;
  start: () => void;
  toggleAutoPlay: () => void;
}

function defaultClock(): AiClock {
  return {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id as any),
  };
}

export function startShell(opts: {
  document?: any;
  window?: any;
  storage?: any;
  prng?: () => number;
  onAutoPlayToggle?: () => void;
  clock?: AiClock;
  aiDepth?: number;
  aiSpeed?: number;
  sound?: SoundHandle;
} = {}): ShellHandle {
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
  const clock = opts.clock ?? defaultClock();
  // The product settings are the durable source of truth for grid size,
  // sound, animation speed and the default Auto-Play speed; the explicit
  // `aiSpeed` seam (a test/advanced caller) wins when passed. The explicit
  // `sound` seam carries the handle the tests record; the default is the
  // lazy procedural handle.
  const settings: Settings = loadSettings(storage);
  const sound: SoundHandle = opts.sound ?? createSound({ enabled: settings.sound, volume: settings.volume });
  sound.setEnabled(settings.sound);
  sound.setVolume(settings.volume);
  // The depth is clamped once, at the seam — the rest of the shell
  // reads it as a constant, never re-validates.
  const aiDepth = Number.isInteger(opts.aiDepth) && (opts.aiDepth as number) >= 1 ? (opts.aiDepth as number) : DEFAULT_AI_DEPTH;
  let aiSpeed = opts.aiSpeed !== undefined ? sanitizeAutoPlaySpeed(opts.aiSpeed) : settings.autoPlaySpeed;
  let size = settings.gridSize;

  if (!doc) return { game: null, start() {}, toggleAutoPlay() {} };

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
    aiHintBtn: doc.getElementById("ai-hint-btn"),
    aiToggleBtn: doc.getElementById("ai-toggle-btn"),
    aiSpeed: doc.getElementById("ai-speed"),
    aiSpeedValue: doc.getElementById("ai-speed-value"),
    aiTelemetry: doc.getElementById("ai-telemetry"),
    aiDepth: doc.getElementById("ai-depth"),
    aiNodes: doc.getElementById("ai-nodes"),
    aiScore: doc.getElementById("ai-score"),
    aiHintArrow: doc.getElementById("ai-hint-arrow"),
    // Help and Settings dialogs + the start-screen/pause-menu links that open them
    helpDialog: doc.getElementById("help-dialog"),
    helpClose: doc.getElementById("help-close"),
    settingsDialog: doc.getElementById("settings-dialog"),
    settingsGrid: doc.getElementById("settings-grid"),
    settingsSound: doc.getElementById("settings-sound"),
    settingsAnim: doc.getElementById("settings-anim"),
    settingsAnimValue: doc.getElementById("settings-anim-value"),
    settingsSpeed: doc.getElementById("settings-speed"),
    settingsSpeedValue: doc.getElementById("settings-speed-value"),
    settingsVolume: doc.getElementById("settings-volume"),
    settingsVolumeValue: doc.getElementById("settings-volume-value"),
    settingsClose: doc.getElementById("settings-close"),
    startHelpBtn: doc.getElementById("start-help-btn"),
    startSettingsBtn: doc.getElementById("start-settings-btn"),
    pauseHelpBtn: doc.getElementById("pause-help-btn"),
    pauseSettingsBtn: doc.getElementById("pause-settings-btn"),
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

  // Apply the saved animation speed and grid size to the board once it exists —
  // the CSS transitions divide their durations by the speed; the inline
  // --size var drives the grid template (the :root default carries the same).
  if (els.board) {
    els.board.style.setProperty("--anim-speed", String(settings.animationSpeed));
    els.board.style.setProperty("--size", String(size));
  }

  let started = false;
  let paused = false;
  let tileSeq = 0;
  const tiles = new Map<number, TileNode>();
  let lastWin = false;
  let lastOver = false;
  let touchStart: { x: number; y: number } | null = null;

  // ---- AI mode: hint / auto-play / telemetry --------------------------------
  // The board steps on a timer the caller can drive hermetically through the
  // injected clock; the highlight and the telemetry are DOM state owned by the
  // shell. Nothing here touches the engine except `chooseMove` (the solver's
  // own recommendation) and `applyMove` (the same path a user move takes).
  let autoPlay = false;
  let autoPlayTimer: unknown = null;
  let lastTelemetry: { depth: number; nodes: number; boardScore: number } | null = null;

  function cancelAutoPlayTimer(): void {
    if (autoPlayTimer === null) return;
    try { clock.clearTimeout(autoPlayTimer); } catch { /* a stale handle is harmless */ }
    autoPlayTimer = null;
  }

  function syncAiToggleButton(): void {
    if (!els.aiToggleBtn) return;
    els.aiToggleBtn.setAttribute("aria-pressed", autoPlay ? "true" : "false");
    els.aiToggleBtn.textContent = autoPlay ? "Pause AI" : "Start AI";
  }

  function syncAiTelemetry(): void {
    if (!els.aiTelemetry) return;
    const show = autoPlay && lastTelemetry !== null;
    els.aiTelemetry.classList.toggle("hidden", !show);
    els.aiTelemetry.setAttribute("aria-hidden", show ? "false" : "true");
    if (show && lastTelemetry) {
      if (els.aiDepth) els.aiDepth.textContent = String(lastTelemetry.depth);
      if (els.aiNodes) els.aiNodes.textContent = String(Math.round(lastTelemetry.nodes));
      if (els.aiScore) els.aiScore.textContent = String(Math.round(lastTelemetry.boardScore));
    }
  }

  function syncAiSpeed(): void {
    if (els.aiSpeed) els.aiSpeed.value = String(aiSpeed);
    if (els.aiSpeedValue) els.aiSpeedValue.textContent = `${aiSpeed} ms`;
  }

  function showHintHighlight(dir: Direction): void {
    if (!els.aiHintArrow) return;
    const glyph = dir === "up" ? "↑" : dir === "down" ? "↓" : dir === "left" ? "←" : "→";
    els.aiHintArrow.setAttribute("data-direction", dir);
    els.aiHintArrow.classList.remove("hidden");
    els.aiHintArrow.setAttribute("aria-hidden", "false");
    els.aiHintArrow.textContent = `${glyph} ${dir}`;
  }

  function hideHintHighlight(): void {
    if (!els.aiHintArrow) return;
    els.aiHintArrow.classList.add("hidden");
    els.aiHintArrow.setAttribute("aria-hidden", "true");
    els.aiHintArrow.textContent = "";
  }

  function hint(): void {
    if (!started || paused || overlayOpen()) return;
    const result = chooseMove(game.grid, aiDepth);
    if (result.move === null) { hideHintHighlight(); return; }
    showHintHighlight(result.move);
  }

  function scheduleAutoPlayTick(): void {
    cancelAutoPlayTimer();
    if (!autoPlay) return;
    if (!started || paused || overlayOpen()) { disableAutoPlay(); return; }
    autoPlayTimer = clock.setTimeout(onAutoPlayTick, aiSpeed);
  }

  function onAutoPlayTick(): void {
    if (!autoPlay) return;
    if (!started || paused || overlayOpen()) { disableAutoPlay(); return; }
    const result = chooseMove(game.grid, aiDepth);
    if (result.move === null) { disableAutoPlay(); return; }
    lastTelemetry = { depth: aiDepth, nodes: result.nodes, boardScore: result.boardScore };
    syncAiTelemetry();
    applyMove(result.move);
    if (overlayOpen()) { disableAutoPlay(); return; } // the overlay takes over
    scheduleAutoPlayTick();
  }

  function enableAutoPlay(): void {
    if (autoPlay) return;
    if (!started || paused || overlayOpen()) return;
    const result = chooseMove(game.grid, aiDepth);
    if (result.move === null) return; // a terminal board has no move to give the AI
    autoPlay = true;
    lastTelemetry = { depth: aiDepth, nodes: result.nodes, boardScore: result.boardScore };
    syncAiToggleButton();
    syncAiTelemetry();
    scheduleAutoPlayTick();
  }

  function disableAutoPlay(): void {
    if (!autoPlay) return;
    autoPlay = false;
    cancelAutoPlayTimer();
    syncAiToggleButton();
    syncAiTelemetry();
  }

  function toggleAutoPlay(): void {
    if (autoPlay) disableAutoPlay(); else enableAutoPlay();
  }

  function onAutoPlaySpeedInput(): void {
    setAutoPlaySpeed(Number(els.aiSpeed?.value));
  }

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
    if (!started || paused || overlayOpen() || dialog) return;
    const oldBoard = game.grid; // the engine's deep copy — the real pre-move board
    const r = game.move(dir);
    if (!r.changed) return;
    const newBoard = game.grid;
    const slide = slideAndMerge(oldBoard, dir);
    const diff = buildDiff(oldBoard, slide.grid, newBoard, dir);
    renderIncremental(diff);
    syncAfterStateChange();
    hideHintHighlight(); // the move lands — the hint is stale
    // Game-loop sounds — the win/game-over overlay replaces the merge blip;
    // a pure slide (no merge) is the spawn blip.
    const overlay = overlayOpen();
    if (overlay === "win") sound.play("win");
    else if (overlay === "over") sound.play("over");
    else if (slide.gained > 0) sound.play("merge");
    else sound.play("spawn");
  }

  function applyUndo(): void {
    if (!started || paused || overlayOpen() || dialog) return;
    if (!game.undo()) return;
    sound.play("undo");
    renderFull();
    syncAfterStateChange();
    hideHintHighlight(); // the board changed — the hint is stale
  }

  function newGame(): void {
    disableAutoPlay(); // a fresh run owns the AI state
    hideHintHighlight();
    game = createGame({ gridSize: size, prng });
    clearTileNodes();
    renderCells();
    renderFull();
    refreshHeader();
    persist();
  }

  function restart(): void {
    closePauseMenu(false);
    newGame();
    if (els.board) els.board.focus();
  }

  function keepPlaying(): void {
    game.keepPlaying();
    if (els.board) els.board.focus();
    updateOverlays();
  }

  // ---- settings: the durable product settings (grid size, sound, animation
  // speed, default Auto-Play speed) ─────────────────────────────────────────
  // The settings record is the single source of truth for the four values;
  // every setter sanitizes through the settings module, persists and re-applies
  // to the board/HUD. Sound is an event stream, never a render path.
  const FOCUSABLE_TAGS = new Set(["button", "select", "input", "textarea", "a"]);

  function collectFocusables(root: any): any[] {
    const out: any[] = [];
    const walk = (el: any) => {
      for (const child of el.children ?? []) {
        const tag = String(child?.tagName ?? "").toLowerCase();
        if (FOCUSABLE_TAGS.has(tag)) out.push(child);
        walk(child);
      }
    };
    walk(root);
    return out;
  }

  function persistSettings(): void {
    saveSettings(storage, settings);
  }

  function setAnimationSpeed(raw: unknown): void {
    const next = sanitizeAnimationSpeed(raw);
    if (next === settings.animationSpeed) return;
    settings.animationSpeed = next;
    persistSettings();
    if (els.board) els.board.style.setProperty("--anim-speed", String(next));
    syncSettingsPanel();
  }

  function setVolume(raw: unknown): void {
    const next = sanitizeVolume(raw);
    if (next === settings.volume) return;
    settings.volume = next;
    sound.setVolume(next);
    persistSettings();
    syncSettingsPanel();
  }

  function setAutoPlaySpeed(raw: unknown): void {
    const next = sanitizeAutoPlaySpeed(raw);
    if (next === settings.autoPlaySpeed) return;
    settings.autoPlaySpeed = next;
    aiSpeed = next;
    persistSettings();
    syncAiSpeed();
    if (autoPlay) scheduleAutoPlayTick(); // re-arm the driver at the new interval
    syncSettingsPanel();
  }

  function setSoundEnabled(on: unknown): void {
    const next = Boolean(on);
    if (next === settings.sound) return;
    settings.sound = next;
    sound.setEnabled(next);
    persistSettings();
    syncSettingsPanel();
    if (next) sound.play("spawn"); // a confirmation blip — every action answers
  }

  // Grid size: the documented behaviour is a fresh game — the current run is
  // discarded, the board/cells re-render at the new size and the fresh record
  // is written at the new key. The other grid sizes' records stay untouched,
  // so switching back resumes them. A fresh run owns a fresh best.
  function setGridSize(raw: unknown): void {
    const next = sanitizeGridSize(raw);
    if (next === size) return;
    size = next;
    settings.gridSize = next;
    shellBest = 0;
    persistSettings();
    if (els.board) els.board.style.setProperty("--size", String(size));
    newGame();
    syncSettingsPanel();
  }

  function syncSettingsPanel(): void {
    if (els.settingsGrid) els.settingsGrid.value = String(size);
    if (els.settingsSound) {
      const on = settings.sound;
      els.settingsSound.setAttribute("aria-pressed", on ? "true" : "false");
      els.settingsSound.textContent = on ? "Sound on" : "Sound off";
    }
    if (els.settingsAnim) els.settingsAnim.value = String(settings.animationSpeed);
    if (els.settingsAnimValue) els.settingsAnimValue.textContent = `${settings.animationSpeed.toFixed(2)}×`;
    if (els.settingsSpeed) els.settingsSpeed.value = String(settings.autoPlaySpeed);
    if (els.settingsSpeedValue) els.settingsSpeedValue.textContent = `${settings.autoPlaySpeed} ms`;
    if (els.settingsVolume) els.settingsVolume.value = String(settings.volume);
    if (els.settingsVolumeValue) els.settingsVolumeValue.textContent = `${Math.round(settings.volume * 100)}%`;
  }

  // ---- Help / Settings dialogs ─────────────────────────────────────────────
  // Reachable from the start screen and the pause menu (the two §4.1 surfaces).
  // One dialog at a time; the dialog traps Tab and Esc/Close returns focus to
  // the opener. The start screen and the pause menu stay visible underneath but
  // inert; the board stays inert while the pause menu is open.
  let dialog: "help" | "settings" | null = null;
  let dialogOpener: any = null;

  function dialogEl(): any {
    return dialog === "help" ? els.helpDialog : dialog === "settings" ? els.settingsDialog : null;
  }

  function inertUnderlay(on: boolean = true): void {
    if (els.startScreen) els.startScreen.inert = on;
    if (els.pauseMenu) els.pauseMenu.inert = on && paused;
  }

  function openHelp(opener: any): void {
    if (dialog) return;
    dialog = "help";
    dialogOpener = opener ?? null;
    if (els.helpDialog) {
      els.helpDialog.classList.remove("hidden");
      els.helpDialog.setAttribute("aria-hidden", "false");
    }
    inertUnderlay(true);
    const first = collectFocusables(els.helpDialog)[0];
    if (first) first.focus();
  }

  function openSettings(opener: any): void {
    if (dialog) return;
    dialog = "settings";
    dialogOpener = opener ?? null;
    syncSettingsPanel();
    if (els.settingsDialog) {
      els.settingsDialog.classList.remove("hidden");
      els.settingsDialog.setAttribute("aria-hidden", "false");
    }
    inertUnderlay(true);
    const first = collectFocusables(els.settingsDialog)[0];
    if (first) first.focus();
  }

  function closeDialog(): void {
    if (!dialog) return;
    const opener = dialogOpener;
    const el = dialogEl();
    if (el) {
      el.classList.add("hidden");
      el.setAttribute("aria-hidden", "true");
    }
    dialog = null;
    dialogOpener = null;
    inertUnderlay(false);
    if (opener && typeof opener.focus === "function") opener.focus();
  }

  function trapDialogKey(event: any): void {
    if (event.key !== "Tab" && event.code !== "Tab") return;
    const el = dialogEl();
    if (!el) return;
    const focusables = collectFocusables(el);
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

  function openPauseMenu(): void {
    if (paused || !started || overlayOpen()) return;
    disableAutoPlay(); // the pause menu stops AI auto-play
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
    // Manual user input pauses AI auto-play — every key except Space (the
    // toggle), which the seam owns. The key is then handled exactly as before.
    if (event.code !== "Space") disableAutoPlay();
    // While a Help/Settings dialog is open it owns the keyboard: Escape closes
    // it (focus returns to the opener), Tab cycles only inside it, every other
    // key is swallowed — nothing behind the dialog advances.
    if (dialog) {
      if (event.code === "Escape") {
        event.preventDefault();
        closeDialog();
        return;
      }
      trapDialogKey(event);
      return;
    }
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
    if (started && !paused && !overlayOpen() && !dialog) openPauseMenu();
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
    disableAutoPlay(); // a swipe is manual user input — pause AI auto-play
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
  syncAiSpeed();
  syncAiToggleButton();
  refreshHeader();
  // The saved settings are applied at boot (the board's --anim-speed/--size,
  // the HUD slider and the disabled-sound flag) and re-applied on every change.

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
  els.aiHintBtn?.addEventListener("click", hint);
  els.aiToggleBtn?.addEventListener("click", toggleAutoPlay);
  els.aiSpeed?.addEventListener("input", onAutoPlaySpeedInput);
  // Help / Settings — the start screen and the pause menu each open the two
  // dialogs; the dialogs close via Esc/Close and hand focus back to the opener.
  els.startHelpBtn?.addEventListener("click", () => openHelp(els.startHelpBtn));
  els.pauseHelpBtn?.addEventListener("click", () => openHelp(els.pauseHelpBtn));
  els.startSettingsBtn?.addEventListener("click", () => openSettings(els.startSettingsBtn));
  els.pauseSettingsBtn?.addEventListener("click", () => openSettings(els.pauseSettingsBtn));
  els.helpClose?.addEventListener("click", () => closeDialog());
  els.settingsClose?.addEventListener("click", () => closeDialog());
  els.settingsGrid?.addEventListener("change", () => setGridSize(Number(els.settingsGrid?.value)));
  els.settingsAnim?.addEventListener("input", () => setAnimationSpeed(Number(els.settingsAnim?.value)));
  els.settingsSpeed?.addEventListener("input", () => setAutoPlaySpeed(Number(els.settingsSpeed?.value)));
  els.settingsSound?.addEventListener("click", () => setSoundEnabled(!settings.sound));
  els.settingsVolume?.addEventListener("input", () => setVolume(Number(els.settingsVolume?.value)));

  // `game` is a live getter: restart() replaces the engine instance, and the
  // handle returned to the caller must see the fresh one, never a stale copy.
  return {
    get game(): Game | null {
      return game;
    },
    start,
    // The AI toggle the Space seam (onAutoPlayToggle) is wired to — the
    // documented entry for the AI ticket. Exposed so the caller can wire the
    // seam to exactly the toggle the button calls.
    toggleAutoPlay,
  };
}
