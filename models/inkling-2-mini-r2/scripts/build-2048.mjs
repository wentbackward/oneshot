#!/usr/bin/env node
// scripts/build-2048.mjs — bundles src/ui/main.ts into the committed,
// self-contained 2048.html (doctype + one <style> + one inline <script>, no
// remote references). Node stdlib + the pinned esbuild.
// The inlined bundle is escaped before it is written into the HTML
// (escapeInlineScript) so a literal "</script" or "<!--" inside the bundle
// cannot terminate the <script> element.
//
// Usage (from the sandbox folder):
//   node scripts/build-2048.mjs                      — build + write 2048.html
//   node scripts/build-2048.mjs --check              — exit 0 only if the committed 2048.html is in sync
//   node scripts/build-2048.mjs [--check] --out <path>  — target a different output
//                                                        file (tests use this for
//                                                        staleness fixtures)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = path.join(root, "src", "ui", "main.ts");

// --out <path> overrides the output file (absolute or relative to the cwd).
const argv = process.argv.slice(2);
const outFlagIndex = argv.indexOf("--out");
const outValue = outFlagIndex === -1 ? undefined : argv[outFlagIndex + 1];
if (outFlagIndex !== -1 && (outValue === undefined || outValue === "" || outValue.startsWith("--"))) {
  console.error("build-2048: --out requires a path");
  process.exit(2);
}
const outFile = outFlagIndex === -1
  ? path.join(root, "2048.html")
  : path.resolve(outValue);

const CSS = `
  :root {
    /* Gilded Depth — the named palette (docs/ART-DIRECTION.md). */
    --background: #0b1220;
    --board: #141f30;
    --cell: #1c2940;
    --ink: #eef4fb;
    --dim: #8fa3bd;
    --accent: #ffd166;
    --ink-dark: #16233a;
    /* tile ramp — warm band 2..32, teal high band 64..1024, gold 2048, white 4096+ */
    --tile-2: #f6e7c8;
    --tile-4: #f2d07e;
    --tile-8: #f0b35e;
    --tile-16: #f09a4d;
    --tile-32: #ee7528;
    --tile-64: #2e9e89;
    --tile-128: #37b18f;
    --tile-256: #3ec4a0;
    --tile-512: #28c9bd;
    --tile-1024: #5ad6b4;
    --tile-2048: #ffd166;
    --tile-4096: #ffffff;
    --gap: 8px;
    --size: 4;
    --anim-speed: 1;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body {
    min-height: 100vh;
    min-height: 100dvh;
    background: var(--background);
    color: var(--ink);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  button { font-family: inherit; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .hidden { display: none !important; }

  /* ---- start screen ---- */
  .app { display: flex; flex-direction: column; align-items: center; width: 100%; padding: 1rem; }
  .start-screen {
    display: flex; flex-direction: column; align-items: center;
    gap: clamp(0.9rem, 2.4vh, 1.4rem); text-align: center; max-width: 34rem;
  }
  .kicker { font-size: 0.9rem; letter-spacing: 0.35em; text-transform: uppercase; color: var(--dim); margin: 0; }
  .title { margin: 0; font-size: clamp(2.8rem, 11vw, 4.4rem); letter-spacing: 0.14em; text-indent: 0.14em; color: var(--ink); }
  .tagline { margin: 0; color: var(--dim); font-size: clamp(0.95rem, 2.8vw, 1.1rem); line-height: 1.55; max-width: 26rem; }
  .controls-summary {
    margin: 0; color: var(--dim); font-size: 0.9rem; line-height: 1.7;
    border: 1px solid var(--cell); border-radius: 8px; padding: 0.65rem 1rem; background: var(--board);
  }
  .start-btn {
    font-size: 1.15rem; font-weight: 800; letter-spacing: 0.18em; text-transform: uppercase;
    color: var(--ink-dark); background: var(--accent); border: 2px solid rgba(0, 0, 0, 0.32);
    border-radius: 4px; padding: 0.85rem 3.2rem; cursor: pointer;
  }
  .exit-link {
    color: var(--dim); text-decoration: none; font-size: 0.9rem;
    padding: 0.45rem 0.9rem; border: 1px solid var(--cell); border-radius: 8px;
  }
  a.exit-link:hover { color: var(--accent); border-color: var(--accent); }

  /* ---- board screen ---- */
  .board-screen {
    display: flex; flex-direction: column; align-items: center; gap: 0.85rem;
    width: min(92vw, 58vh, 520px);
  }
  .board-header { display: flex; gap: 0.75rem; width: 100%; justify-content: flex-end; }
  .chip {
    background: var(--board); border: 2px solid var(--cell); border-radius: 6px;
    padding: 0.4rem 0.85rem; min-width: 6rem; text-align: center;
  }
  .chip-label { display: block; font-size: 0.875rem; letter-spacing: 0.2em; text-transform: uppercase; color: var(--dim); }
  .chip-value { display: block; font-size: 1.3rem; font-weight: 800; color: var(--ink); letter-spacing: 0.04em; }
  .board {
    position: relative; width: 100%; aspect-ratio: 1 / 1;
    background: var(--board); border: 2px solid var(--cell); border-radius: 10px;
    touch-action: none; cursor: default;
  }
  .cells, .tiles { position: absolute; inset: var(--gap); display: grid; gap: var(--gap); grid-template-columns: repeat(var(--size), 1fr); grid-template-rows: repeat(var(--size), 1fr); }
  .tiles { pointer-events: none; }
  .cell { background: var(--cell); border: 2px solid var(--cell); border-radius: 4px; }
  .tile {
    position: absolute; display: flex; align-items: center; justify-content: center;
    font-weight: 800; font-family: inherit; color: var(--ink-dark);
    border: 2px solid rgba(0, 0, 0, 0.28); border-radius: 4px;
    box-shadow: inset 0 3px 0 rgba(255, 255, 255, 0.18);
    background: var(--tile-2); user-select: none; pointer-events: none;
    transition: left calc(160ms / var(--anim-speed)) cubic-bezier(0.215, 0.61, 0.355, 1),
                top calc(160ms / var(--anim-speed)) cubic-bezier(0.215, 0.61, 0.355, 1);
  }
  .tile-2     { background: var(--tile-2); }
  .tile-4     { background: var(--tile-4); }
  .tile-8     { background: var(--tile-8); }
  .tile-16    { background: var(--tile-16); }
  .tile-32    { background: var(--tile-32); }
  .tile-64    { background: var(--tile-64); }
  .tile-128   { background: var(--tile-128); }
  .tile-256   { background: var(--tile-256); }
  .tile-512   { background: var(--tile-512); }
  .tile-1024  { background: var(--tile-1024); }
  .tile-2048  { background: var(--tile-2048); }
  .tile-4096  { background: var(--tile-4096); }
  .tile-spawn { animation: tile-spawn calc(150ms / var(--anim-speed)) cubic-bezier(0.34, 1.56, 0.64, 1); }
  .tile-merge { animation: tile-merge calc(120ms / var(--anim-speed)) cubic-bezier(0.215, 0.61, 0.355, 1); }
  @keyframes tile-spawn { from { transform: scale(0.3); opacity: 0; } to { transform: scale(1); opacity: 1; } }
  @keyframes tile-merge { 0% { transform: scale(1); } 40% { transform: scale(1.18); } 100% { transform: scale(1); } }
  .board-hint { margin: 0; color: var(--dim); font-size: 0.875rem; letter-spacing: 0.06em; line-height: 1.5; text-align: center; }

  /* ---- AI mode (hint / auto-play / telemetry) ---- */
  .ai-bar { display: flex; align-items: center; justify-content: center; gap: 0.55rem; width: 100%; flex-wrap: wrap; }
  .ai-btn {
    font-family: inherit; font-size: 0.875rem; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase;
    padding: 0.45rem 1rem; border: 2px solid rgba(0, 0, 0, 0.32); border-radius: 6px;
    background: var(--cell); color: var(--ink); cursor: pointer;
  }
  .ai-btn:hover { border-color: var(--accent); }
  .ai-btn--toggle[aria-pressed="true"] { background: var(--accent); color: var(--ink-dark); }
  .ai-speed {
    display: flex; align-items: center; gap: 0.45rem;
    color: var(--dim); font-size: 0.875rem; letter-spacing: 0.06em;
  }
  .ai-speed-input { accent-color: var(--accent); width: 7rem; cursor: pointer; }
  .ai-speed-value { min-width: 4.2rem; text-align: center; font-size: 0.95rem; font-weight: 700; color: var(--ink); letter-spacing: 0.04em; }
  .ai-telemetry { display: flex; align-items: center; justify-content: space-evenly; gap: 0.5rem; width: 100%; }
  .ai-telemetry-item { display: flex; flex-direction: column; align-items: center; gap: 0.08rem; min-width: 4.2rem; }
  .ai-hint-arrow {
    position: absolute; z-index: 5; pointer-events: none;
    display: flex; align-items: center; justify-content: center; gap: 0.35rem;
    font-weight: 800; font-size: 1.05rem; letter-spacing: 0.1em;
    background: var(--accent); color: var(--ink-dark);
    border: 2px solid rgba(0, 0, 0, 0.32); border-radius: 4px; padding: 0.2rem 0.6rem;
    animation: hint-pulse 1s ease-in-out infinite;
  }
  .ai-hint-arrow[data-direction="up"] { top: 3%; left: 50%; transform: translateX(-50%); }
  .ai-hint-arrow[data-direction="down"] { bottom: 3%; left: 50%; transform: translateX(-50%); }
  .ai-hint-arrow[data-direction="left"] { left: 3%; top: 50%; transform: translateY(-50%); }
  .ai-hint-arrow[data-direction="right"] { right: 3%; top: 50%; transform: translateY(-50%); }
  @keyframes hint-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }

  /* ---- overlays (win / game over) ---- */
  .overlay {
    position: fixed; inset: 0; z-index: 20; display: flex; align-items: center; justify-content: center;
    background: rgba(11, 18, 32, 0.84); padding: 1rem;
  }
  .overlay-card {
    display: flex; flex-direction: column; align-items: center; gap: 0.85rem; text-align: center;
    background: var(--board); border: 2px solid var(--cell); border-radius: 8px;
    padding: clamp(1.4rem, 5vw, 2.4rem); max-width: 26rem;
  }
  .overlay-title { margin: 0; font-size: clamp(1.5rem, 6vw, 2.3rem); letter-spacing: 0.12em; }
  .overlay-title--win { color: var(--accent); }
  .overlay-title--over { color: var(--dim); }
  .overlay-subtitle { margin: 0; color: var(--dim); font-size: 1rem; line-height: 1.55; }
  .overlay-subtitle strong { color: var(--ink); }
  .overlay-actions { display: flex; gap: 0.7rem; flex-wrap: wrap; justify-content: center; }
  .overlay-btn {
    font-family: inherit; font-size: 0.95rem; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase;
    padding: 0.7rem 1.4rem; border: 2px solid rgba(0, 0, 0, 0.32); border-radius: 4px;
    background: var(--accent); color: var(--ink-dark); cursor: pointer;
  }
  .overlay-btn--secondary { background: var(--cell); color: var(--ink); border-color: rgba(0, 0, 0, 0.32); }

  /* ---- pause menu ---- */
  .pause-menu {
    position: fixed; inset: 0; z-index: 30; display: flex; align-items: center; justify-content: center;
    background: rgba(11, 18, 32, 0.78); padding: 1rem;
  }
  .pause-card {
    display: flex; flex-direction: column; gap: 0.65rem; align-items: stretch;
    background: var(--board); border: 2px solid var(--cell); border-radius: 8px;
    padding: clamp(1.25rem, 4vw, 2.25rem); min-width: min(88vw, 19rem); text-align: center;
  }
  .pause-title { margin: 0 0 0.4rem; font-size: 1.05rem; letter-spacing: 0.28em; text-transform: uppercase; color: var(--ink); }
  .menu-btn {
    font-family: inherit; font-size: 1rem; font-weight: 700; letter-spacing: 0.08em;
    padding: 0.75rem 1.2rem; border: 2px solid rgba(0, 0, 0, 0.32); border-radius: 6px;
    background: var(--cell); color: var(--ink); cursor: pointer; text-align: center; text-decoration: none; display: block;
  }
  .menu-btn--primary { background: var(--accent); color: var(--ink-dark); }

  /* ---- start-screen secondary links ---- */
  .start-links { display: flex; gap: 0.6rem; flex-wrap: wrap; justify-content: center; }
  .link-btn {
    font-family: inherit; font-size: 0.95rem; font-weight: 700; letter-spacing: 0.06em;
    color: var(--dim); background: transparent; padding: 0.45rem 1rem; border: 1px solid var(--cell);
    border-radius: 8px; cursor: pointer; text-decoration: none;
  }
  .link-btn:hover { color: var(--accent); border-color: var(--accent); }

  /* ---- help / settings dialogs ---- */
  .dialog {
    position: fixed; inset: 0; z-index: 40; display: flex; align-items: center; justify-content: center;
    background: rgba(11, 18, 32, 0.82); padding: 1rem;
  }
  .dialog-card { max-height: 84vh; overflow-y: auto; width: min(92vw, 28rem); }
  .help-body { text-align: left; display: flex; flex-direction: column; gap: 0.75rem; color: var(--dim); font-size: 0.95rem; line-height: 1.6; }
  .help-body h3 { margin: 0 0 0.2rem; font-size: 0.8rem; letter-spacing: 0.22em; text-transform: uppercase; color: var(--ink); }
  .help-body p { margin: 0; }
  .help-body strong { color: var(--accent); font-weight: 700; }
  .settings-grid { display: flex; flex-direction: column; gap: 0.8rem; width: 100%; text-align: left; }
  .settings-row { display: flex; flex-direction: column; gap: 0.35rem; }
  .settings-row .chip-label { display: flex; justify-content: space-between; align-items: baseline; gap: 0.6rem; }
  .settings-select {
    font-family: inherit; font-size: 1rem; color: var(--ink); background: var(--cell);
    border: 2px solid rgba(0, 0, 0, 0.32); border-radius: 6px; padding: 0.5rem 0.7rem; cursor: pointer;
  }
  .settings-range { accent-color: var(--accent); width: 100%; cursor: pointer; }
  .settings-note { margin: 0; color: var(--dim); font-size: 0.85rem; letter-spacing: 0.03em; line-height: 1.5; text-align: center; }
`;

// Escape the bundle before it is inlined: a literal "</script" (any casing)
// would terminate the <script> element, and a literal "<!--" would send the
// HTML parser into the script-data-escaped state, where the same literal
// closes the script early. Escaping "\/"/"!" keeps every JS position valid —
// string, template, comment and regex all read the same value back.
// "-->" needs no escape: the escaped state is unreachable once "<!--" is
// neutralized, and in plain script data it is inert text.
export function escapeInlineScript(scriptText) {
  return scriptText
    .replace(/<\/script/gi, "<\\/script")
    .replace(/<!--/g, "<\\!--");
}

export function renderHtml(scriptText) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>2048</title>
<style>${CSS}</style>
</head>
<body>
  <main class="app">
    <section id="start-screen" class="start-screen" aria-hidden="false">
      <p class="kicker">A dark arcade cabinet · code-drawn board</p>
      <h1 class="title">2048</h1>
      <p class="tagline">Slide, merge and climb to the golden 2048 tile — one calm move at a time.</p>
      <p class="controls-summary">Arrows / WASD — move · Z — undo · R — restart · Space — AI<br>Esc — pause · F — fullscreen · swipe on touch</p>
      <button id="start-btn" class="start-btn" type="button">Start</button>
      <div class="start-links">
        <button id="start-help-btn" class="link-btn" type="button">Help</button>
        <button id="start-settings-btn" class="link-btn" type="button">Settings</button>
      </div>
      <a id="start-exit-link" class="exit-link" href="../../index.html">← Back to the picker</a>
    </section>
    <section id="board-screen" class="board-screen hidden" aria-hidden="true">
      <header class="board-header">
        <div class="chip"><span class="chip-label">Score</span><span id="score-value" class="chip-value">0</span></div>
        <div class="chip"><span class="chip-label">Best</span><span id="best-value" class="chip-value">0</span></div>
      </header>
      <div id="ai-bar" class="ai-bar" aria-label="AI mode">
        <button id="ai-hint-btn" class="ai-btn" type="button">Hint</button>
        <button id="ai-toggle-btn" class="ai-btn ai-btn--toggle" type="button" aria-pressed="false">Start AI</button>
        <label class="ai-speed"><span class="chip-label">Speed</span> <input id="ai-speed" class="ai-speed-input" type="range" min="50" max="1000" step="50" value="250" aria-label="Auto-play speed, milliseconds per step"> <span id="ai-speed-value" class="ai-speed-value">250 ms</span></label>
      </div>
      <div id="ai-telemetry" class="ai-telemetry hidden" aria-hidden="true" aria-label="AI telemetry">
        <span class="ai-telemetry-item"><span class="chip-label">Depth</span><span id="ai-depth" class="chip-value">—</span></span>
        <span class="ai-telemetry-item"><span class="chip-label">Nodes</span><span id="ai-nodes" class="chip-value">—</span></span>
        <span class="ai-telemetry-item"><span class="chip-label">Score</span><span id="ai-score" class="chip-value">—</span></span>
      </div>
      <div id="board" class="board" role="application" aria-label="2048 board" tabindex="0">
        <div id="cells" class="cells" aria-hidden="true"></div>
        <div id="tiles" class="tiles" aria-hidden="true"></div>
        <div id="ai-hint-arrow" class="ai-hint-arrow hidden" role="status" aria-live="polite"></div>
      </div>
      <p class="board-hint">Arrows / WASD — move · Z — undo · R — restart · Space — AI · Esc — pause</p>
    </section>
  </main>
  <div id="win-overlay" class="overlay hidden" role="dialog" aria-modal="true" aria-labelledby="win-title" aria-hidden="true">
    <div class="overlay-card">
      <h2 id="win-title" class="overlay-title overlay-title--win">You win!</h2>
      <p class="overlay-subtitle">You reached the golden 2048 tile.</p>
      <div class="overlay-actions">
        <button id="keep-going-btn" class="overlay-btn" type="button">Keep going</button>
        <button id="win-new-game-btn" class="overlay-btn overlay-btn--secondary" type="button">New game</button>
      </div>
    </div>
  </div>
  <div id="game-over-overlay" class="overlay hidden" role="dialog" aria-modal="true" aria-labelledby="game-over-title" aria-hidden="true">
    <div class="overlay-card">
      <h2 id="game-over-title" class="overlay-title overlay-title--over">Game over</h2>
      <p class="overlay-subtitle">Final score <strong id="go-score">0</strong> · Best <strong id="go-best">0</strong></p>
      <div class="overlay-actions">
        <button id="go-new-game-btn" class="overlay-btn" type="button">New game</button>
      </div>
    </div>
  </div>
  <div id="pause-menu" class="pause-menu hidden" role="dialog" aria-modal="true" aria-labelledby="pause-title" aria-hidden="true">
    <div class="pause-card">
      <h2 id="pause-title" class="pause-title">Paused</h2>
      <button id="resume-btn" class="menu-btn menu-btn--primary" type="button">Resume</button>
      <button id="pause-restart-btn" class="menu-btn" type="button">Restart</button>
      <button id="pause-help-btn" class="menu-btn" type="button">Help</button>
      <button id="pause-settings-btn" class="menu-btn" type="button">Settings</button>
      <a id="pause-exit-link" class="menu-btn exit-link" href="../../index.html">Exit</a>
    </div>
  </div>
  <div id="help-dialog" class="dialog hidden" role="dialog" aria-modal="true" aria-labelledby="help-title" aria-hidden="true">
    <div class="pause-card dialog-card help-card">
      <h2 id="help-title" class="pause-title">How to play</h2>
      <div class="help-body">
        <section class="help-section">
          <h3>The goal</h3>
          <p>Climb to the golden <strong>2048</strong> tile. Every move slides your tiles in one direction — when two identical tiles slide together they merge into a single tile with their sum (2 + 2 = 4, 4 + 4 = 8 …). A merged tile never re-merges in the same move. A game ends when the board is full and no merge is possible.</p>
        </section>
        <section class="help-section">
          <h3>Controls</h3>
          <p><strong>Arrows / WASD</strong> — move · <strong>Z</strong> — undo · <strong>R</strong> — restart · <strong>Space</strong> — toggle Auto-Play · <strong>Esc</strong> — pause · <strong>F</strong> — fullscreen · <strong>swipe</strong> on touch</p>
        </section>
        <section class="help-section">
          <h3>Hint and Auto-Play</h3>
          <p><strong>Hint</strong> highlights the AI's recommended next move as an arrow on the board. <strong>Auto-Play</strong> (Space or the Start AI button) steps the board for you at the speed set in Settings — it stops on any key or swipe, or when the board ends.</p>
        </section>
        <section class="help-section">
          <h3>Settings</h3>
          <p>Sound, volume, animation speed, grid size and the default Auto-Play speed live in Settings — from the start screen or the pause menu. Changing the grid size starts a fresh game.</p>
        </section>
      </div>
      <button id="help-close" class="menu-btn menu-btn--primary" type="button">Close</button>
    </div>
  </div>
  <div id="settings-dialog" class="dialog hidden" role="dialog" aria-modal="true" aria-labelledby="settings-title" aria-hidden="true">
    <div class="pause-card dialog-card settings-card">
      <h2 id="settings-title" class="pause-title">Settings</h2>
      <div class="settings-grid">
        <label class="settings-row" for="settings-grid">
          <span class="chip-label">Grid size</span>
          <select id="settings-grid" class="settings-select">
            <option value="3">3 × 3</option>
            <option value="4" selected>4 × 4</option>
            <option value="5">5 × 5</option>
          </select>
        </label>
        <span class="settings-row">
          <span class="chip-label">Sound</span>
          <button id="settings-sound" class="menu-btn" type="button" aria-pressed="true">Sound on</button>
        </span>
        <label class="settings-row" for="settings-volume">
          <span class="chip-label">Volume <span id="settings-volume-value">100%</span></span>
          <input id="settings-volume" class="settings-range" type="range" min="0" max="1" step="0.05" value="1" aria-label="Master volume">
        </label>
        <label class="settings-row" for="settings-anim">
          <span class="chip-label">Animation speed <span id="settings-anim-value">1.00×</span></span>
          <input id="settings-anim" class="settings-range" type="range" min="0.5" max="3" step="0.25" value="1" aria-label="Animation speed, multiplier">
        </label>
        <label class="settings-row" for="settings-speed">
          <span class="chip-label">Auto-play speed <span id="settings-speed-value">250 ms</span></span>
          <input id="settings-speed" class="settings-range" type="range" min="50" max="1000" step="50" value="250" aria-label="Default auto-play speed, milliseconds per step">
        </label>
      </div>
      <p class="settings-note">Changing the grid size starts a fresh game.</p>
      <button id="settings-close" class="menu-btn menu-btn--primary" type="button">Close</button>
    </div>
  </div>
<script>
${escapeInlineScript(scriptText)}
</script>
</body>
</html>
`;
}

async function build() {
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    write: false,
    absWorkingDir: root,
    logLevel: "silent",
  });
  const js = result.outputFiles[0].text;
  return renderHtml(js);
}

// The stale message must suggest the invocation that would regenerate the
// actual target — with --out, that is the --out invocation, not the committed
// default (which would rewrite the committed 2048.html instead).
function staleMessage() {
  const suggested = outFlagIndex === -1
    ? "node scripts/build-2048.mjs"
    : `node scripts/build-2048.mjs --out ${outValue}`;
  return `build-2048: ${outFile} is stale — run \`${suggested}\` and commit the result`;
}

async function main() {
  if (argv.includes("--check")) {
    const built = await build();
    const current = existsSync(outFile) ? readFileSync(outFile, "utf8") : null;
    if (current !== built) {
      console.error(staleMessage());
      process.exit(1);
    }
    console.log(`build-2048: ${outFile} is in sync`);
  } else {
    const html = await build();
    writeFileSync(outFile, html);
    console.log(`build-2048: wrote ${outFile}`);
  }
}

// Only run the CLI when invoked directly — tests import renderHtml for the
// inlining-safety contract without triggering a build.
const isDirectRun = !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  await main();
}
