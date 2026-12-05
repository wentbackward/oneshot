# Decision log — Inkling 2 mini

## 2026-12-04 — Flat-coloured blocks, one concept line

- Decision: the world is built from flat-coloured blocks (no textures, no asset-forge, no HITL approval). Concept line: a cheerful, sunlit hilly meadow — bright green grass caps, warm brown dirt and grey stone below, on a soft blue sky.
- Reason: the PRD permits flat-coloured blocks explicitly; the analyst plan scopes textures/asset-forge/HITL out of this ticket, and there is nothing to stage or approve before the look exists.
- Alternatives considered: textured blocks via asset-forge + HITL approval (deferred to a later ticket/look decision, not this one); uncoloured placeholder grey (worse contrast, no concept).

## 2026-12-04 — three@0.149.0 UMD build via CDN

- Decision: pin `three@0.149.0` (UMD `build/three.min.js`), loaded from jsDelivr with `integrity="sha384-…"` and `crossorigin="anonymous"`; MIT licence (three.js).
- Reason: the UMD build still ships at 0.149.0 and gives a plain global `THREE`, so the product's inline script is a classic `<script>` — bootable in the hermetic node:vm test (with THREE stubbed) with identical markup as the browser. The UMD build was removed from 0.161.0 on.
- Alternatives considered: ES-module build + import map (needs an extra boot shim for the vm test and a more complex boot contract); newest three (no UMD build, would force module imports and a different test harness).

## 2026-12-04 — Deterministic heightfield, one InstancedMesh per block type

- Decision: world spec is a 24×24 column heightfield (base height 3, hill amplitude 4, value-noise lattice step 7, seeded mulberry32 PRNG with a fixed seed), normalized to span the full base-to-peak range; each column stacks cells 0…height-1 — grass on top, dirt directly beneath the grass and in the middle, stone at the bottom. Rendering uses one InstancedMesh per block type (3 draw calls for the whole world).
- Reason: deterministic output keeps the hermetic boot test stable and the product identical across loads; value noise at a 7-cell lattice gives smooth hilly crests without obvious lattice artefacts; InstancedMesh keeps the draw-call count flat as the world grows (break/place lands in later tickets with per-cell matrices).
- Alternatives considered: fully procedural boolean-noise or ridge-noise (more tuning, no benefit at this scale); one mesh per block (~three thousand meshes — unacceptable for the budget).
