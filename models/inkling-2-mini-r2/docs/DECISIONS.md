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

## 2026-12-06 — First-person physics: one module, 1.0-block step tolerance, world edges are a void
- Decision: the physics (gravity, grounded landing exactly on the column top, yaw-heading WASD, wall collision, Space jump) lives in `mineworld/physics.js` as a pure ESM module — no browser APIs, shared by the renderer (main.js) and the tests. A player can walk up a step of at most 1.0 block (`STEP_TOLERANCE = 1.0`); anything higher blocks the way and the player must jump. Steps and faces are 1x1x1 blocks; the player is a footprint of half-extent 0.25. Outside the grid there is no ground (the world edges are a void) — the player falls, no fall damage or respawn yet.
- Reason: the acceptance criteria require the landing/push-against-wall/heading behaviour to be testable in node and to agree with the world the renderer draws; a single shared module keeps that contract exact. A 1.0-block step keeps the hilly world walkable (adjacent columns often differ by 1) while a 2-or-more-block face still stops the player cold — the exact behaviour the acceptance tests lock. The world is a finite grid, so "void edge" is the simplest honest behavior for staying at the rim (a fall-into-void guard is a later-ticket concern).
- Alternatives: a 0-block step tolerance (rejected — the player could not walk up a single 1-block ledge, so most of the hilly world would be unwalkable); a step rise lerp (rejected — the landing contract requires the player to rest exactly on the surface, and snapping is simpler and has no visible jitter); clamping world edges with invisible walls (rejected — invents a contract the spec doesn't ask for); a 3D capsule (rejected — overkill for flat-topped columns with a 1-block cell size).

## 2026-12-06 — First-person wiring (browser): pointer lock on world click, Esc releases, no pause menu yet
- Decision: clicking anywhere on the world captures the pointer lock (Pointer Lock API on the canvas); `mousemove` deltas rotate yaw/pitch (clamped to ±75°); WASD/Space map to the physics input; the camera sits at `player.y + 1.6` with `rotation.order = "YXZ"` so the camera and the physics heading share one yaw. Keys are tracked via `window` keydown/keyup with a blur safety clear. No pause menu/reset-on-lock-loss is wired in this ticket — it belongs to the shell/pause work that stacks later.
- Reason: the ticket asks for walk/look/jump only; the pause menu and its focus-safe behavior are the shell ticket. Keeping the wiring minimal also keeps the browser smoke honest (no hidden state).
- Alternatives: `requestPointerLock` on the whole document (rejected — ends up hiding the cursor over the start screen); a game-input abstraction class (rejected — unnecessary ceremony for five booleans); a debug state handle on `window` (rejected — the shipped product carries no test seams; the physics is unit-tested in node and the smoke is verified through the rendered scene).

## 2026-12-06 — Physics resolution order: horizontal first, against the pre-move feet
- Decision: in `step()`, horizontal motion is resolved BEFORE gravity, using the pre-move (standing) feet and the airborne state; a grounded ledge at most STEP_TOLERANCE above the feet is walked up, airborne ANY column whose top is above the feet blocks the way (never un-blocked just because the jump apex passed the tolerance margin). Gravity then applies, then the ground clamp.
- Reason: resolving gravity first dipped the feet below the standing surface, so the 1-block ledge read as blocked (unwalkable world) and a held Space + push read as "no longer blocked" at the jump apex (phase-through). Resolving against the pre-move feet fixes both with one reorder.
- Alternatives: step-check against a reconstructed standing surface (rejected — duplicates the pre-move feet for no gain); 3D capsule (rejected — overkill, see the physics entry).

## 2026-12-06 — Z-axis pass transposes grid indices (bug fix)
- Decision: in `resolveAxis`'s z-axis pass, the column lookup passes `(j, i)` — `j` (the width/x-cell index) as `gx`, `i` (the depth/z-cell index) as `gy` — while the loop iteration order is unchanged.
- Reason: the z pass iterates `i` over depth cells and `j` over width cells, but the lookup passed `(i, j)` as `(gx, gy)`, so every +z/-z face resolved to the wrong column (often `null` or the wrong height) and the player phased straight through +z walls — the headline "WASD walks" flow was broken, and the airborne rule (same function) phased through at any jump apex. The review's probe (2x2 `[[5,5],[7,5]]`, yaw=π) confirmed phase-through before the fix and a held-at-face result after.
- Alternatives: restructure the z pass so `i`/`j` are always x-first (rejected — rewrites the loop bounds and overlap math for a one-line fix); keep the iteration order and pass the transposed lookup (chosen — exactly the fix the review's proof of fix verified).

## 2026-12-06 — Airborne resolveAxis skip deleted (regression fix)
- Decision: the `curOverX && curOverZ` skip in `resolveAxis` — "the player's current footprint overlaps this column: never resolve it out" — is removed (both `curOverX`/`curOverZ` and the comment too); every overlapped column that is blocked by the grounded/airborne rules is clamped.
- Reason: the skip was too broad — it skipped ANY column the current footprint touched, including a taller column the player is pushing into, so an airborne player straddling a 2-block wall phase-through'd straight through it (feet below the wall top). The stand-on column is never blocked by the grounded/airborne rules anyway (grounded: `h > feetY + STEP_TOLERANCE` fails; airborne: `feetY < h` fails against the column you stand on), so the skip was redundant — all 14 existing tests pass with it removed.
- Alternatives: narrow the skip to the stand-on column only (rejected — must distinguish the two overlapped columns with extra overlap bookkeeping for no behavioural gain; the stand-on column is already never blocked); keep the skip and paper over it in the test (rejected — the file is the product, the bug is in the shipped code path).
