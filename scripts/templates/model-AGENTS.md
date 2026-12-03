# Sandbox: __NAME__ (`models/__SLUG__/`)

This folder is the sandbox of the model **__NAME__**. Everything this model
builds lives here. The root `AGENTS.md` explains the collection and the rules
for all sandboxes; this file holds the rules for this sandbox only.

## Layout

- `*.html` at the top of this folder are the products. Each one is a single,
  self-contained file. The root picker (`../../index.html`) lists every
  top-level `.html` here automatically, labelled by its `<title>`.
- `index.html` (optional) is this model's own hub. It must link each product
  by a bare relative href (`href="bricks.html"`) and link back to the picker
  with `href="../../index.html"`.
- `checks.json` is this sandbox's gate: `{"checks": [ "<shell command>", ... ]}`.
  Each command runs with this folder as the working directory. Add checks
  as you add capabilities.
- `tests/*.test.mjs` are the test suites (plain `node`, hermetic).
- `docs/DECISIONS.md` is this sandbox's decision log.
- Any build tooling (`package.json`, `src/`, `scripts/`, `assets/`) also
  lives here, never at the repo root.

## Rules

- Work only inside `models/__SLUG__/`. Do not read, copy or edit other
  `models/*/` folders: each model must solve the PRDs on its own.
- The PRDs (`../../*.PRD.md`) are read-only inputs.
- Each product: vanilla HTML5 + CSS + Canvas 2D + Web Audio. No CDNs, no
  network. A product may link only to `index.html` (its back link).
- Keep the 60 fps target: no allocation churn in hot paths.
