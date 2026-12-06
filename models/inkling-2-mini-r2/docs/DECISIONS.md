# Decision log — Inkling 2 mini

## 2026-12-06 — Look: flat-coloured voxel palette (no asset-forge, no HITL stage)
- Decision: flat-coloured voxel blocks, drawn in code and Three.js — grass `#4f9d43`, dirt `#9a6238`, stone `#707070` — under one directional sun plus a hemisphere light, with a light sky and fog. One concept line: a calm, open toy-world of hilly grass plateaus dropping to dirt and stone.
- Reason: the PRD explicitly allows flat-coloured blocks (no textures required). There is no image to stage or present, so the HITL stage (STANDARDS §3) is skipped for this look; the decision is recorded here instead of ART-DIRECTION.md. A textured upgrade is a new ticket.
- Alternatives: asset-forge-generated pixel textures (rejected for #187); photorealistic assets (rejected — clashes with the voxel look).

## 2026-12-06 — Three.js: pinned 0.160.0 UMD build + SRI
- Decision: `three@0.160.0` from jsdelivr (`build/three.min.js`), loaded with `integrity="sha384-..."` and `crossorigin="anonymous"`.
- Reason: exact-version pin + SRI on remote scripts, per root AGENTS.md. 0.160.0 is the newest release whose UMD bundle still exists (0.161.0+ removed `build/three.min.js`; verified 0.160.0 -> 200, 0.161.0 -> 404).
- Licence: three.js is MIT-licensed (recorded alongside the library per root AGENTS.md).
- Note: the pinned UMD build prints a third-party console deprecation warning (r150+) — this is not a product error.
- Alternatives: ES-module build + import map (rejected — no SRI path for module imports); unpinned/bare-major CDN (forbidden); vendoring the file (allowed but unnecessary for an allowed CDN and heavier in the repo).

## 2026-12-06 — Exit link: `../../../index.html` (folder-based product)
- Decision: the start screen's exit link points at the site picker (`index.html` at the repo root) with `href="../../../index.html"`.
- Reason: the product is a multi-file app in its own shipped folder (`mineworld/`, listed under `"ship"` in `model.json`), because only top-level `*.html` and shipped-folder contents deploy; a top-level page would ship without its `worldgen.js`/`main.js`. The literal `../../index.html` in the ticket is the relative path a *top-level* product uses — from a shipped folder the third `..` is required. `scripts/check-back-links.mjs` (the repo gate) requires the link to resolve to the picker, and it does.
- Alternatives: top-level `mineworld.html` with an inlined/shipped-but-unlisted generator (rejected — cannot satisfy the node-test-imports-a-module criterion and breaks shipping); a sandbox hub (rejected — not requested; no hub exists yet).

## 2026-12-06 — Boot failure fallback: keep the start screen visible
- Decision: if `init()` throws (e.g. WebGL unavailable), the Play handler shows a short "3D world unavailable" message on the start screen and leaves the start screen visible (Play stays retryable, the exit link still works); the world never appears.
- Reason: the first version hid the start screen before `init()`, so a failed boot left a silent blank page with no way back. Keeping the start screen visible solves both (no silent blank page, a way back) with one extra state per boot, no new screen.
- Alternatives: message on the world div plus a back link (rejected — adds a screen/state; showing the message on the start screen is simpler); an in-page error boundary (rejected — not applicable to this plain module).

## 2026-12-06 — Default world: fixed seed, world centred on the origin
- Decision: the default world is seeded with `DEFAULT_SEED = 1234` (identical every boot) and the grid is centred on the world origin for the camera.
- Reason: deterministic first paint for a fresh stranger; the world-gen contract (same seed -> identical world) is what the tests lock.
- Alternatives: a random seed per boot (rejected — first-boot consistency, and later tickets can add "New world" on top).

## 2026-12-06 — Init-failure disposal: release the partially-created renderer
- Decision: when init() throws after the WebGL renderer was created (e.g. buildWorld() fails on geometry/material creation), the catch path disposes the partial renderer (renderer.dispose() + forceContextLoss()) before the failure message is shown, so a retry starts from a clean state. Disposal is best-effort (a try/catch inside) so a failing dispose never masks the original boot error.
- Reason: a partially-created renderer that is not disposed leaks its WebGL context into the next attempt (browsers cap live contexts), turning a transient failure into a persistent one.
- Alternatives: disposal in the Play handler (rejected — disposal belongs with the renderer's lifetime; one init() try/catch covers every failure point after creation); leaking the renderer (rejected — leaks a context per retry).
