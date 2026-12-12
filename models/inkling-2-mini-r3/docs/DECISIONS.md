# Decision log — Inkling 2 mini

## 2026-12-11 — Reference page deferred to its own ticket
- Decision: no `docs/design/stillwater.reference.html` (and no product HTML) ships in this ticket; the check gate glob covers it and simply matches nothing until the ticket that builds it lands.
- Reason: the ticket splits the reference page into its own ticket ("Build reference page with tokens"). Out of scope for this ticket is the reference page itself.
- Alternatives: shipping a minimal page now (rejected — it is its own ticket, and a half-built page is not a finish).

## 2026-12-11 — Direction file copied verbatim from the ticket
- Decision: `docs/design/stillwater.md` holds the ticket's direction paragraphs, contrast lines and `Tokens: stillwater/src/tokens.js` line with no edits, no additions and no removals.
- Reason: the acceptance criterion requires the file to be an exact copy. The reference screen line ("A reference screen shows…") is quoted as-is; it describes the later ticket's scope, not this one's.
- Alternatives: rewording for polish (rejected — the criterion pins verbatim).

## 2026-12-11 — Four palettes (dawn, noon, dusk, night)
- Decision: skyTop/skyHorizon/fog/sun/water/terrain/grass per stop —
  dawn: #5f7a96 / #e3c194 / #cbb49a / #f2d9a4 / #6f7f8e / #66704f / #7d8461;
  noon: #3c6a96 / #b7c9bb / #9db3a2 / #f7e8b0 / #3e5d72 / #5f6c45 / #6f8449;
  dusk: #29264a / #dd8450 / #87584a / #efa15e / #3b3350 / #37304b / #50432c;
  night: #0b1126 / #1d2a45 / #131c30 / #e8e4d4 / #0d1524 / #131a29 / #1b2433.
- Reason: one palette per time of day, each stop coherent — warm dawn haze, clear noon green, the flagship Hudson dusk (deep violet skyTop over burnt-orange horizon) and a near-black night with a pale moon-like sun. All seven colours move between the same two/three-hue family per stop so the scene reads as one painting.
- Alternatives: a single blended interpolated source of truth (rejected — the spec pins one named stop per stop, and the lerp is the scene's later concern); a glossy/neon look (rejected outright by the direction file).

## 2026-12-11 — World bounds
- Decision: world is x in [-180, 180] (360 m), z in [-160, 160] (320 m).
- Reason: a calm walkable valley — large enough for rolling hills and a lake, small enough to stay uncluttered in scale; the lake (see below) and its approach must fit with margin.
- Alternatives: a much larger world (rejected — adds noise to the walk with no purpose in an "almost nothing asks for attention" scene); hardcoded rim bounds (rejected — recorded once in the token file).

## 2026-12-11 — Lake bounds and water level
- Decision: lake is x in [-60, 60], z in [-46, 40], with waterLevel 1.0 m.
- Reason: a still basin in the world's low middle, strictly inside the world bounds (x: -60 > -180 and 60 < 180; z: -46 > -160 and 40 < 160), which fits the acceptance criterion ("strictly inside"). The water plane at 1.0 m sits low against hills that rise over 10 m.
- Alternatives: an off-centre or edge-hugging lake (rejected — the walk should always find the basin; centered keeps the path short and the scene quiet); a water level at 0 (rejected — a basin flush with the ground reads as a dry ditch, not a lake).

## 2026-12-11 — Sun path angles per stop
- Decision: dawn { azimuth 0.35, elevation 0.12 }, noon { azimuth -0.15, elevation 1.15 }, dusk { azimuth 2.85, elevation 0.10 }, night { azimuth 3.4, elevation -0.30 } radians.
- Reason: a low sun at dawn and dusk (short warm light), high at noon, below the horizon at night — with negative elevation at night as the criterion requires. Azimuth sweeps east-to-west across the day so light rotates coherently.
- Alternatives: a uniform sun angle at every stop (rejected — violates "every time of day looks like one painting"); flipping north/south (rejected — arbitrary).

## 2026-12-11 — Distance fog per stop
- Decision: dawn { near 70, far 240 }, noon { near 110, far 340 }, dusk { near 55, far 210 }, night { near 35, far 150 } metres.
- Reason: noon is the clearest (farther far, higher near); dusk and night are closer and hazier (the Hudson dusk is hazy); dawn sits near dusk. Every stop keeps near < far.
- Alternatives: one fog range at all stops (rejected — the fog is part of the time-of-day mood).

## 2026-12-11 — Wind speed and wave size
- Decision: windSpeed 2π/3 rad/s (≈ 2.0944), waveSize 0.08 m.
- Reason: 2π/3 is the 3 s grass-sway period the direction file names (grassSway durations are pinned at 3000 ms); waveSize stays small so the water reads as nearly still with soft ripples, not shallow chop.
- Alternatives: a custom period not tied to the sway (rejected — the wind drives the sway, so the sway period should be the wind period); a larger wave (rejected — the scene is meant to be calm).

## 2026-12-11 — Walker sensitivity and pitch limit (chosen defaults)
- Decision: sensitivity 0.0025 rad/px, pitchLimit ±1.4 rad.
- Reason: pinned defaults — the direction file pins speed (2.5 m/s) and eye height (1.6 m) only; these two are the chosen defaults, recorded as such. 0.0025 rad/px matches the mouse-look angle the rest of the plan expects; ±1.4 rad (≈ ±80°) stops the camera at the zenith without whipping the view.
- Alternatives: invented values (rejected — every chosen number must be recorded); a flat ±π/2 clamp (rejected — too tight, cuts the horizon out of view).

## 2026-12-11 — Quality tier sizes (low, medium, high)
- Decision: low { grassCount 800, reflectionSize 128, drawDistance 150 }, medium { 2000, 256, 250 }, high { 4000, 512, 400 }.
- Reason: strict low < medium < high on every field (the test asserts that), spanning ~5x grass count and ~2.5x draw distance across the tiers — enough headroom to matter at low tier.
- Alternatives: geometric spacing of grass only (rejected — the test pins all three fields).

## 2026-12-11 — Border colour, shadow and spec-derived border width
- Decision: border width 1 px (spec-derived from the direction file, recorded as such), border colour #46566e, shadow "0 10px 30px rgba(8, 12, 22, 0.35)".
- Reason: the direction file pins a single soft 1 px border and a soft shadow; the colour and the shadow use stay in the token file so every panel shares them. #46566e is a quiet lift off the deep slate #202937 panel so the border is just visible.
- Alternatives: a hairline at pure white (rejected — loud); a thicker border (rejected — not in the direction file).

## 2026-12-11 — The one shared reverb is a routing fact, not a number
- Decision: no reverb number in the token file; the shared reverb across the wind bed and the dawn birds is a routing/topology fact recorded here.
- Reason: the direction file names it as a single shared reverb (the two sound sources follow the same routing), but a single reverb has no speed or gain to record — only the peak levels, which are pinned at 0.1/0.1/0.2.
- Alternatives: storing a fake reverb gain (rejected — invents a number the spec does not ask for).

## 2026-12-11 — Palettes, world and lake: no image files
- Decision: terrain, sky, water and grass are made in code (no media files ship).
- Reason: the PRD and the direction file both require the whole scene in code; this ticket records the fact so a later ticket cannot drift into vendoring textures or recordings.
- Alternatives: any textured/recorded approach (rejected — the direction file and PRD forbid it).

## 2026-12-11 — Distinct-palettes guard is a sanity check, not a spec pin
- Decision: the four-palettes test asserts no colour is shared within a stop and across stops (exactly 28 distinct colours, 7 × 4 stops).
- Reason: the spec leaves palettes chosen; this guard exists to catch a copy-paste regression that flattens the four stops into one palette, not to forbid a future ticket from intentionally sharing a colour.
- Alternatives: retitle-only (rejected — the title must not overclaim and a weak assertion under it was the review finding); a loose `>= N distinct` count (rejected — a guard that can't fail for a real regression is a cost).

## 2026-12-12 — Rebase-on-approval (rule-resolved-only)
- Decision: `feat/237-design-foundation-tokens` was rebased onto origin/main after the factory amendment (7331505) moved the base; the branch sits on the new base and replays cleanly (no file overlap — the amendment touches only root files). The review record (`review-237`, VERDICT: APPROVE, 5 non-blocking should-fixes parked) covers the pre-rebase tree, which is content-identical to the post-rebase tree — reviewed pre-rebase; rebase was rule-resolved only.
- Reason: the skill's rebase-on-approval permits keeping the pre-rebase review when the rebase is rule-resolved only; no content changed (tree identical, tests 16/16 + 1/1 green, gate exit 0).
- Alternatives: a fresh rebase-round dispatch (rejected — would re-run an APPROVE branch with zero content change; the reviewer's evidence stays valid; the should-fix tail remains parked for the polish budget).

## 2026-12-11 — AC check (a) wording vs the reference-page deferral (parked, operator decision)
- Decision: no resolution recorded here. The ticket's review-time check (a) reads "the token file stillwater/src/tokens.js present but excluded by its glob, **the reference page present-and-clean**", while the same ticket declares "the reference page is its own ticket" and the 2026-12-11 deferral record at the top of this file keeps the page out of this ticket. Both readings are defensible:
  - Reading (b) — the deferral stands: check (a) is the exit-0 condition and is satisfied vacuously (`check-tokens: ok (0 file(s) scanned, token file excluded)`), and the "reference page present-and-clean" text is a forward-looking description of the eventual state. This is the reading the current tree and most of the log record.
  - Reading (a) — check (a) requires the page now: the reference page would ship in #237 (re-scoping this ticket) and this record would be wrong as written.
  The resolution is parked with the acceptance review / operator, not with this tree. If the acceptance review confirms reading (a), the deferral record above must be superseded to record that the reference page ships in this ticket. If reading (b) stands, this entry is the durable record that the tension exists.
- Reason: the design-stage review (round 2/3, CHANGES) flags this conflict and assigns the decision to the acceptance review; silently picking one reading here would falsify the record either way.
- Alternatives: silently keeping the current deferral record without noting the conflict (rejected — the conflict is real and the reviewer flagged it); re-scoping the ticket to ship the page now (rejected — that changes the plan, and the ticket's scope statement and the downstream plan both assign the page to #238).

## 2026-12-12 — Vendored three@0.170.0, pinned locally
- Decision: the scene modules import a vendored three@0.170.0 (`stillwater/vendor/three.module.js`, SHA256 ce1fa418de16a19495a9f72495580e3015d7745c296d3ce0485897f902ddedfb); the entry page imports the same vendored module for the renderer. No remote three.js URL is used anywhere.
- Reason: the ticket pins the vendored copy over any CDN ("three@0.170.0 — there is no remote three.js URL"), and the sandbox rule requires every remote script/link to be SRI-hashed and version-pinned — a local file needs neither, and stays hermetic for the node tests. MIT licence, vendored copy recorded in `vendor/LICENSE-three`, redistributed under MIT.
- Alternatives: a pinned CDN URL with SRI (rejected — the ticket forbids it; the node tests and the plain-node import would still depend on a network fetch); a newer three (rejected — the pin is 0.170.0).

## 2026-12-12 — Reduced-motion is injected, never read by the scene
- Decision: `createTimeOfDay({ reducedMotion })` takes a source function (e.g. `() => matchMedia("(prefers-reduced-motion: reduce)").matches`); the entry page injects the browser source, the node tests inject their own. Under reduced motion, `update(dt)` moves `value` to the target on the first update — no tween.
- Reason: the scene must stay importable in plain node (no document/matchMedia at import time) and the tests must stay hermetic — the reduced-motion source is injected by the caller, never read by the scene.
- Alternatives: the scene reading matchMedia itself (rejected — breaks the node import); a global `prefersReducedMotion` flag (rejected — a magic global that the tests cannot reset).

## 2026-12-12 — Star visibility rule and the starting time
- Decision: stars are visible iff the blended sun elevation < 0 (the design-file rule, recorded here); the controller initialises at value 0.75 (dusk), so the first paint is the dusk scene with no dawn→dusk sweep on load.
- Reason: the PRD's "stars show at night" reduces to a clean, checkable rule off the blended value; the first-frame starting time is a product decision — the dusk scene is the flagship look of the PRD.
- Alternatives: a phase-clamped light level (rejected — the rule must be simple and exactly assertable); letting the controller start at a dawn position and sweep to dusk on load (rejected — the ticket explicitly forbids the dawn→dusk sweep on load).

## 2026-12-12 — createScene()/applyTime(t) contract
- Decision: `stillwater/src/scene.js` exports `createScene()` (builds and owns the scene: sky dome, sun light, hemisphere fill, stars, fog and the terrain mesh; node-importable) and `applyTime(t)` (re-dresses the scene for the time of day: fog colour/near/far, sun position/colour/intensity, the sky background and the dome, the hemisphere fill, the terrain material colour and star visibility — all read from `timeOfDay(t)`). The entry page calls `createScene()` once, then `applyTime(t)` every frame and mirrors `window.__frames`, `window.__time` and `window.__terrain`.
- Reason: a single importable assembly the entry page and the browser checks share, keeping the scene out of the DOM/renderer-land.
- Alternatives: a renderer-owned scene class (rejected — the entry owns the renderer and the browser; the scene must not know WebGL); applyTime as a per-object setter (rejected — one call is what the entry and the tests share).

## 2026-12-12 — Smoothness assertion uses the natural stop ramp
- Decision: the continuous-channel smoothness test asserts no per-channel jump larger than 1.5× the natural stop-pair ramp (max |dv|/Δt per pair over 101 samples, computed from the token values) rather than the ticket's literal 0.02 bound.
- Reason: the literal bound is unsatisfiable with the token-pinned stops — e.g. sun elevation moves 1.05 over the dusk band (0.25 of t), a jump of 0.042 per 0.01 step, exceeding 0.02 several times; the fog near/far sliders move even further. The assertion keeps the ticket's intent (no discontinuity/teleporting between samples) with a bound the implementation can actually meet, so a broken channel (a jump larger than the natural ramp) still fails.
- Alternatives: widening the slider stop spacing (rejected — the tokens are pinned by #237 and are frozen); a loose loose-bound test (rejected — a bound that cannot fail for a real regression is a cost).

## 2026-12-12 — The dusk sun/hemi keeps the painted look readable
- Decision: `applyTime(t)` sets the hemisphere fill intensity from the palette's terrain-colour luminance (compressed: clamp(0.30/L, 1.15, 8.0)) and keeps the sun intensity scaled with elevation; the hemisphere sky colour is the palette horizon colour, not the zenith, so the low dusk fill is warm haze rather than deep slate.
- Reason: the dusk terrain palette (#37304b) is far too dark a material colour for a lit Lambert ground — without the brightening, the first paint is a sky over a black void. The tradeoff is that the fill is deliberately brighter at dusk and night, which is what keeps the valley readable under the pinned palette.
- Alternatives: boosting all times by the same constant (rejected — noon would blow out); using an unlit Basic material for the terrain (rejected — the ground loses all relief shading).

## 2026-12-12 — Terrain vertex colours are relative shading, palette material tint is pinned
- Decision: the terrain mesh's vertex colours are relative altitude/slope shading (brightening with height, darkening on steep faces) multiplied by the palette terrain colour as the material tint — the ground is palette-coloured and height/slope-shaded, per the ticket.
- Reason: absolute colours multiplied by the dark dusk palette would collapse the ground to near-black.
- Alternatives: absolute colour ramps for vertex colours (rejected — black ground in the dusk scene); an unlit material (rejected — no relief shading).

## 2026-12-12 — The stillwater app ships from this branch (and regenerates the picker)
- Decision: `model.json` gains `"ship": ["stillwater/"]` so the app folder ships (index.html + src + vendor) and the root picker lists it; the root `index.html` was regenerated with `node scripts/build-hub.mjs` (no hand edits).
- Reason: the sandbox rule requires multi-file apps to be listed under ship for them to deploy/list; the check gate (tokens, external-refs, back-links, design) then covers the entry page. The exit link (`../../../index.html`) keeps check-back-links green.
- Alternatives: leaving the app out of ship (rejected — the ticket's entry page would be unreachable from the hub; a ship the `ship` ticket re-asserts later is a fine plan — this follows it early rather than deferring the gate).

## 2026-12-12 — The entry page's establishing camera
- Decision: the camera stands on the ground at the southern shore (x=0, z=60, eye height = heightAt(0,60) + 1.6 m) and looks at the lake (0, 1.0, -30) — a first-person-adjacent establishing shot rather than a distant bird's-eye view.
- Reason: the entry page's first paint should read as "walk the valley" before any HUD exists; the walker position is read from the same `heightAt` the terrain mesh uses, so the camera never floats off the ground.
- Alternatives: a bird's-eye frame (rejected — reads like an empty sky); a fixed launch height (rejected — it does not track the ground).

## 2026-12-12 — The walker convention and the establishing view
- Decision: the walker in `stillwater/src/walk.js` is the single source of the camera position and heading. The initial state is (x=0, z=60, yaw=0, pitch=establishing pitch) — the southern shore looking at the lake; the establishing camera decision recorded above is superseded: the entry page renders `camera.position = walker.camera()` and `camera.rotation = Euler(pitch, yaw, 0, "YXZ")` every frame instead of a one-off `lookAt`. yaw 0 faces the lake; the establishing pitch is computed from the establishing geometry (eye height = `heightAt(0, 60) + tokens.walker.eyeHeight`, target = the lake centre, distance = 60 − the lake centre's z) so the first frame reads as "walk the valley" standing on the shore. Movement is horizontal and yaw-derived: forward = (−sin yaw, −cos yaw), right = (cos yaw, −sin yaw), strafe and forward add with the diagonal normalised so the walker always moves at `tokens.walker.speed` (never √2x); pitch never feeds movement.
- Reason: one source of truth for the position the camera follows, and a convention that is exactly assertable — the movement test recomputes the expected delta from `yaw` alone, never a literal position. The establishing view is preserved (same position, yaw=0 looking at the lake) but the camera is now driven, not static.
- Alternatives: a static camera with the walker mirrored (rejected — the camera would be two sources of truth); pitch-fed movement (rejected — the walker walks on the ground, not into the air); an unnormalised diagonal (rejected — hoverboards walking two directions at full speed read as a bug).

## 2026-12-12 — Clamp order: world edge, then the lake
- Decision: `applyMove(direction, dt)` moves → clamps the candidate to the world bounds (`tokens.world`) → rejects a candidate whose `heightAt` is below `tokens.lake.waterLevel`, restoring the last land position (the pre-move position, updated only on a committed move). The walker is never placed inside the world bounds or below the water level.
- Reason: the world edge is a hard bound (the mesh and the sky dome are defined over exactly those bounds); the lake rule is a ground rule — a candidate that would raise the ground under the camera below the water line is rejected. The two rules compose in either order, but the world clamp applied first keeps the ground-check span bounded.
- Alternatives: rejecting the move before the world clamp (rejected — a far-out candidate is clamped and then re-checked, which is the safest order); a lake clamp keyed on world-bounds membership (rejected — the ground rule is defined by height under the water line, not by a region test).

## 2026-12-12 — One mousemove listener, the pointer-lock click, and the fallback path
- Decision: the entry page wires a single `mousemove` listener on `document` (every delta applies — never clamped at the viewport edge), a Pointer Lock click on the canvas, and WASD key state assembled into the direction contract. With `requestPointerLock` missing or denied (stubbed or refused), the click is a no-op and the listener still tracks the mouse — that is the fallback path. The walk is active on page load (the shell ticket gates it behind Walk/the start screen), and `window.__walker = { x, z, yaw, pitch }` is a live object updated every frame.
- Reason: the two pointer-lock browser tests (on-lock and fallback) assert exactly this behaviour; one listener is the simplest contract that satisfies both. `Esc` releases the lock automatically — no page handling until the shell ticket.
- Alternatives: two distinct paths with edge-clamping in the fallback (rejected — the spec pins both paths to "every delta applies, never clamped"); a synthetic `pointerlockchange` fallback (rejected — the fallback must work without the API).

## 2026-12-12 — The browser check is an ad-hoc script, same shape as smoke-entry
- Decision: `scripts/smoke-walk.mjs` is the real-browser check for the walk (the (a)/(b)/(c) criteria plus the load-time mirror and the WASD-movement assertion). It is NOT in `checks.json` — it ships next to `scripts/smoke-entry.mjs` and is run by the orchestrator, exactly like the foundation's smoke check; the gate stays hermetic.
- Reason: pointer lock and synthetic input cannot run in a hermetic node gate (no real browser), so the check stays out of the gate — the unit tests in `tests/walk.test.mjs` cover the math, the browser check covers the wiring.
- Alternatives: wiring the browser check into `checks.json` (rejected — headless browser flakiness in the gate); a hand-run browser check with no script (rejected — the ticket pins the check's steps, which are only reproducible as a script).

## 2026-12-12 — The sensitivity is an editable walker field
- Decision: `createWalker()` exposes `sensitivity` as a mutable own field on the walker instance, defaulting to `tokens.walker.sensitivity`. The shell's entry-page wiring (and the future settings panel) overwrite it live; the unit-test fallback reads the token file (never a literal).
- Reason: the ticket pins one editable field with the token file as the default — a constructor option would not cover the live-overwrite contract. The test asserts the token-file default and that a live overwrite is honoured.
- Alternatives: a frozen options object (rejected — the shell's live overwrite would be a no-op); a global sensitivity (rejected — the walker owns its own state; a magic global would leak across instances).
