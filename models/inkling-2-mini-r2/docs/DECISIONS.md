# Decision log — Inkling 2 mini

## 2026-12-06 — Look: flat-coloured voxel palette (no asset-forge, no HITL stage)
- Decision: flat-coloured voxel blocks, drawn in code and Three.js — grass `#4f9d43`, dirt `#9a6238`, stone `#707070` — under one directional sun plus a hemisphere light, with a light sky and fog. One concept line: a calm, open toy-world of hilly grass plateaus dropping to dirt and stone.
- Reason: the PRD explicitly allows flat-coloured blocks (no textures required). There is no image to stage or present, so the HITL stage (STANDARDS §3) is skipped for this look; the decision is recorded here instead of ART-DIRECTION.md. A textured upgrade is a new ticket.
- Alternatives: asset-forge-generated pixel textures (rejected for #187); photorealistic assets (rejected — clashes with the voxel look).

## 2026-12-06 — Three.js: pinned 0.160.0 UMD build + SRI
- Decision: `three@0.160.0` from jsdelivr (`build/three.min.js`), loaded with `integrity="sha384-..."` and `crossorigin="anonymous"`.
- Reason: exact-version pin + SRI on remote scripts, per root AGENTS.md. 0.160.0 is the newest release whose UMD bundle still exists (0.161.0+ removed `build/three.min.js`; verified 0.160.0 -> 200, 0.161.0 -> 404).
- Alternatives: ES-module build + import map (rejected — no SRI path for module imports); unpinned/bare-major CDN (forbidden); vendoring the file (allowed but unnecessary for an allowed CDN and heavier in the repo).

## 2026-12-06 — Exit link: `../../../index.html` (folder-based product)
- Decision: the start screen's exit link points at the site picker (`index.html` at the repo root) with `href="../../../index.html"`.
- Reason: the product is a multi-file app in its own shipped folder (`mineworld/`, listed under `"ship"` in `model.json`), because only top-level `*.html` and shipped-folder contents deploy; a top-level page would ship without its `worldgen.js`/`main.js`. The literal `../../index.html` in the ticket is the relative path a *top-level* product uses — from a shipped folder the third `..` is required. `scripts/check-back-links.mjs` (the repo gate) requires the link to resolve to the picker, and it does.
- Alternatives: top-level `mineworld.html` with an inlined/shipped-but-unlisted generator (rejected — cannot satisfy the node-test-imports-a-module criterion and breaks shipping); a sandbox hub (rejected — not requested; no hub exists yet).

## 2026-12-06 — Default world: fixed seed, world centred on the origin
- Decision: the default world is seeded with `DEFAULT_SEED = 1234` (identical every boot) and the grid is centred on the world origin for the camera.
- Reason: deterministic first paint for a fresh stranger; the world-gen contract (same seed -> identical world) is what the tests lock.
- Alternatives: a random seed per boot (rejected — first-boot consistency, and later tickets can add "New world" on top).
