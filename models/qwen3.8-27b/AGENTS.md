# Sandbox: Qwen3.8 27B (`models/qwen3.8-27b/`)

This folder is the sandbox of the model **Qwen3.8 27B**. Everything this
model built lives here. The root `AGENTS.md` explains the collection and the
rules for all sandboxes; this file holds the rules for this sandbox only.
All paths below are relative to this folder.

## Products

Each product is a standalone single file (vanilla HTML5 + CSS + Canvas 2D +
Web Audio, no external assets or libraries):

- Campaign 1: the asteroid shooter in `asteroids.html` (see `../../ASTEROIDS.PRD.md`)
- Campaign 2: the brick-breaker in `bricks.html` (see `../../BRICKBREAKER.PRD.md`)
- Campaign 3: the fish-tank aquarium in `fishtank.html` (see `../../FISHTANK.PRD.md`) —
  its committed `.html` is generated from `src/` TypeScript by
  `scripts/build-fishtank.mjs` (needs `npm ci` in this folder); the gate
  proves the committed file is fresh via `node scripts/build-fishtank.mjs --check`
  and `npm run typecheck`
- `index.html` is this model's hub (pure CSS, no JS) linking its products and
  back to the picker (`../../index.html`); each product carries an inert back
  link to `index.html`.

## Gate

`checks.json` is this sandbox's gate. `scripts/check-models.sh` (repo root)
runs each command with this folder as the working directory. If you add
capabilities the team relies on, extend it.

## Engineering rules

- Work only inside `models/qwen3.8-27b/`. Do not read, copy or edit other
  `models/*/` folders.
- These three games are self-contained by this sandbox's own past
  decisions (the root rule now allows CDNs, within limits; keep these
  games as they are): all CSS stays in `<style>` and all JS in
  `<script>` inside its own `.html` file, with no network use. Image assets: bricks and fishtank use in-repo assets
  (`assets/<game>/`) embedded at build time as base64 and decoded to
  cached ImageBitmaps before the first frame — the asset contract in
  `docs/DECISIONS.md` (ticket #137) keeps the shipped file a single
  self-contained artifact (no `<img>`/`<audio>`/`<link>` tags, no
  `src=`/`href=` except the hub back link). Asteroids remains fully
  procedural. Audio remains synthesized Web Audio in every game.
- The file must remain a valid, self-contained, playable game when opened
  directly in a browser.
- Keep the code readable and structured (clear section markers, named
  constants for tuning values, no dead code).
- Keep the game loop at a smooth 60 fps target: avoid allocation churn in
  hot paths, pool or reuse particles where practical.
- Image assets go through human review first: see `HITL/README.md` and
  `docs/ASSET-SOURCING.md`.
