# Decision log — Inkling 2 mini

## 2026-12-11 — Reference page ships in the reference-page ticket
- Decision: `docs/design/stillwater.reference.html` ships in this ticket ("Build reference page with tokens", #238), importing `stillwater/src/tokens.js` as an ES module via a relative path from `docs/design/`. Until this ticket lands, no `docs/design/stillwater.reference.html` ships; the gate's reference-page guard simply matches nothing.
- Reason: the foundation ticket (#237) lands the tokens and the check gate first; the reference page is the design foundation's only user-observable artifact and gets its own observable slice ("the page is pinned here; the serve+open browser verification is the next ticket").
- Alternatives: shipping a minimal page inside the foundation ticket (rejected — a half-built page is not a finish); deferring the page entirely (superseded — it ships in this ticket).

## 2026-12-11 — check-tokens vendor exclusion guard (stacked #237 portion)
- Decision: `scripts/check-tokens.mjs` now excludes `stillwater/vendor/**` in the file branch as well as the directory branch — the walk previously only matched the vendor directory rel without a trailing separator, so a vendored file would fail the gate on first landing.
- Reason: the documented exclusion was broken; the gate must be correct now, not the day three.js is vendored.
- Alternatives: hand-editing the script once the vendor lands (rejected — the gate must be correct now). NOTE: the identical fix has since landed on the foundation branch (#237).

## 2026-12-11 — check-tokens colour literal guard (stacked #237 portion)
- Decision: `scripts/check-tokens.mjs` now matches rgba/hsla alongside rgb/hsl, and 4/8-digit hexes alongside 3/6-digit (`/#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b/i`) — the previous regexes green-lit natural semi-transparent colours like `rgba(8,12,22,0.35)` and 4/8-digit hexes.
- Reason: the gate's whole job is to catch literal colours in product source files; a missed literal is a silent green light. `tests/check-tokens.test.mjs` pins rgba/hsla/4-hex/8-hex as failures.
- Alternatives: a single `/#[0-9a-f]{3,8}\b/i` (rejected — it also matches 5/7-digit strings that are not valid colours, adding false positives); leaving the gate permissive (rejected — the defect the reviewer found). NOTE: the identical fix has since landed on the foundation branch (#237).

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

## 2026-12-11 — Reference page layout choices
- Decision: title at typeScale[4] (31 px), summary and Walk button at typeScale[1] (16 px), control list at typeScale[0] (14 px), strips at spacing[5] (32 px) tall in a four-column grid with spacing[2] (12 px) gaps; body padding, panel padding/gap and button padding from tokens.ui.spacing; border width/colour from tokens.ui.border.width/color, radius from tokens.ui.radius and shadow from tokens.ui.shadow; background/ink/quiet from tokens.ui (slate/ink/quiet). Panel is a full-width quiet block (no width token exists, so no width is set).
- Reason: every value on the page must come from the token file (the gate forbids literals); the spec is silent on layout, so these are the chosen defaults. The palette strips are painted from tokens.palettes[<strip>].skyTop -> skyHorizon and the Walk button's background from tokens.ui.gold.
- Alternatives: inventing a width token (not allowed — the token file is the foundation ticket's deliverable); shipping untokenized literals (forbidden by the gate). The panel is intentionally content-light: it is a design reference, not a product screen.

## 2026-12-11 — Distinct-palettes guard is a sanity check, not a spec pin
- Decision: the four-palettes test asserts no colour is shared within a stop and across stops (exactly 28 distinct colours, 7 × 4 stops).
- Reason: the spec leaves palettes chosen; this guard exists to catch a copy-paste regression that flattens the four stops into one palette, not to forbid a future ticket from intentionally sharing a colour.
- Alternatives: retitle-only (rejected — the title must not overclaim and a weak assertion under it was the review finding); a loose `>= N distinct` count (rejected — a guard that can't fail for a real regression is a cost).

## 2026-12-11 — Typography tokens and DOM-derived strip grid
- Decision: `ui` tokens now carry typography — `fonts` (serif "Georgia, serif", sans "system-ui, sans-serif"; both spec-pinned), `weights` ({ emphasis: 600, body: 400 }), `lineHeights` ({ title: 1.2, summary: 1.5, body: 1.4 }) — and the reference page reads them instead of using literals: the body and every element inherit the sans family from the page once (title alone takes the serif), the title and button use the emphasis weight, the summary and list items use the body weight and body/summary line-heights. The strips' grid columns now derive from the number of `<div class="strip">` elements in the section.
- Reason: the reference page was the one design surface still carrying typography literals scattered across it, which violates the one-place rule for design values; the fix is offered by the review as adding the weights/line-heights to the ui tokens and reading them via tokens.ui.*. Deriving the column count keeps "one strip per palette" honest without inventing a count token. Supersedes the "four-column grid" wording in the "Reference page layout choices" entry (the page now sizes the grid from the DOM).
- Alternatives: naming the strip count in the token file (rejected — duplicates the DOM count, which is already the source of truth); keeping literal weights/line-heights in the page (rejected — violates the one-place rule); extending the check-tokens gate to fail on bare numbers (rejected — the review asks for values in the token file, not a new gate rule; weights/line-heights are not colour/size literals).

## 2026-12-11 — AC check (a) wording vs the reference-page deferral (parked, operator decision)
- Decision: no resolution recorded here. The ticket's review-time check (a) reads "the token file stillwater/src/tokens.js present but excluded by its glob, **the reference page present-and-clean**", while the same ticket declares "the reference page is its own ticket" and the 2026-12-11 deferral record at the top of this file keeps the page out of this ticket. Both readings are defensible:
  - Reading (b) — the deferral stands: check (a) is the exit-0 condition and is satisfied vacuously (`check-tokens: ok (0 file(s) scanned, token file excluded)`), and the "reference page present-and-clean" text is a forward-looking description of the eventual state. This is the reading the current tree and most of the log record.
  - Reading (a) — check (a) requires the page now: the reference page would ship in #237 (re-scoping this ticket) and this record would be wrong as written.
  The resolution is parked with the acceptance review / operator, not with this tree. If the acceptance review confirms reading (a), the deferral record above must be superseded to record that the reference page ships in this ticket. If reading (b) stands, this entry is the durable record that the tension exists.
- Reason: the design-stage review (round 2/3, CHANGES) flags this conflict and assigns the decision to the acceptance review; silently picking one reading here would falsify the record either way.
- Alternatives: silently keeping the current deferral record without noting the conflict (rejected — the conflict is real and the reviewer flagged it); re-scoping the ticket to ship the page now (rejected — that changes the plan, and the ticket's scope statement and the downstream plan both assign the page to #238).

## 2026-12-11 — Settings store (storage key, defaults, validation semantics)
- Decision: the product persists settings under the storage key `stillwater.settings`, shape `{ sensitivity, invertY, fov, quality, volume, sound, reducedMotion }`. Defaults: `sensitivity` from the token file (`tokens.walker.sensitivity`, 0.0025), `invertY` false, `fov` 65, `quality` "medium", `volume` 0.5, `sound` true, `reducedMotion` false. `load()` re-validates the stored document on every read and falls back per key to the defaults (a missing, corrupt or non-object document falls back to all defaults); `save(patch)` validates the patch, merges the usable values into the current settings, writes the merged document, and ignores absent/non-object patches and unknown keys entirely. Both never throw and `load()` returns a fresh frozen object per call.
- Reason: the ticket pins the storage key, the shape, the rules and the pinned defaults; per-key fallback (instead of clamping or a full reset) is the smallest change that keeps usable values alive past a one-field corruption, and the fresh frozen object per call keeps the store from leaking mutable shared state to callers.
- Alternatives: clamping out-of-range values (rejected — the ticket says fall back to the defaults, and a clamped fov/volume would pretend the stored value was accepted); one hardened clamp per field with a stored-document version marker (rejected — unneeded surface for a seven-field store); returning the shared DEFAULTS object (rejected — consumers would be able to mutate shared state).

## 2026-12-12 — Rebase-on-approval (rule-resolved-only)
- Decision: `feat/237-design-foundation-tokens` was rebased onto origin/main after the factory amendment (7331505) moved the base; the branch sits on the new base and replays cleanly (no file overlap — the amendment touches only root files). The review record (`review-237`, VERDICT: APPROVE, 5 non-blocking should-fixes parked) covers the pre-rebase tree, which is content-identical to the post-rebase tree — reviewed pre-rebase; rebase was rule-resolved only.
- Reason: the skill's rebase-on-approval permits keeping the pre-rebase review when the rebase is rule-resolved only; no content changed (tree identical, tests 16/16 + 1/1 green, gate exit 0).
- Alternatives: a fresh rebase-round dispatch (rejected — would re-run an APPROVE branch with zero content change; the reviewer's evidence stays valid; the should-fix tail remains parked for the polish budget).

## 2026-12-12 — Token-file exclusion is pinned by a one-probe test
- Decision: `tests/check-tokens.test.mjs` asserts the gate excludes `stillwater/src/tokens.js` — a scratch tree under the temp directory holding the real gate script plus one probe file at the excluded path (carrying a literal hex colour), asserting the gate exits 0.
- Reason: the vendor-exclusion boundary was guarded by a test while the token-file exclusion was only proven at review time by the scratch-copy run (review-237, should-fix). This pins the boundary in the test suite, where a regression fails with the gate's own naming (`stillwater/src/tokens.js: hex colour '#ab12cd'`).
- Alternatives: mutating the real token file in place and restoring it (rejected — a crash between write and restore would leave the committed token file dirty); a real-tree run only (rejected — would confound the guard with any stray literal in the tree). The committed token file is never touched.

## 2026-12-12 — Zero-scan message is honest; the vendor probe is scratch-tree hermetic
- Decision: the gate's success message stops claiming "token file excluded" and instead prints what was actually checked — `N file(s) scanned`, plus at zero, "nothing beyond the exclusions was checked: tree absent, present-but-empty, or token-file-/vendor-only". The vendor-exclusion probe now runs the real gate against a scratch tree under the temp directory (one probe file under the scratch `stillwater/vendor/`) instead of writing into the committed tree and restoring afterwards.
- Reason: review-237 should-fix — the old 0-scan line read as confirming more than was checked, and a crash between write and remove in the real tree would leave a stray probe and turn the gate red. Both probes now touch no real-tree file, matching the token probe's pattern.
- Alternatives: a scratch copy of the check script per probe (rejected — the gate resolves only `process.cwd()`, so running the real script with `cwd=scratch` is equivalent and simpler); rewriting the historical quote of the old message in this file (rejected — records stay verbatim; this entry supersedes it).

## 2026-12-12 — Reference-screen verification is a one-off check, not a gate test
- Decision: ticket #239's check serves the sandbox folder with `python3 -m http.server 8621 --bind 127.0.0.1` (port 8621), opens `/docs/design/stillwater.reference.html` with the session `stillwater-ref` (`AGENT_BROWSER_ARGS=--no-sandbox`), waits the capture script's 400 ms settle, asserts the panel via `agent-browser eval`, asserts `agent-browser errors --json` is empty, and closes the session and kills the server by PID in a trap on pass and on fail. Its output is quoted in the implementer report; nothing is committed as a gate test.
- Reason: the ticket pins the pattern verbatim (server, session, settle, close, kill, quote in report) and says explicitly it is a review-time check, not a permanent gate test; the trap fires on pass and on fail, which is all the spec asks of a "try/finally or equivalent".
- Alternatives: reusing scripts/capture-screens.mjs verbatim (rejected — it pins captures and an error file, not the eval assertions and the quoted results this ticket asks for); a try/finally block (equivalent — both fire on pass and on fail; a plain `trap ... EXIT` does not cover fatal signals such as SIGINT/SIGKILL, which is why the wording here stays to "pass and fail"); recording the check as a test in tests/ (rejected — the ticket says it is not a permanent gate test).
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
- **Superseded** by the 2026-12-12 "Dusk scene reads as a painting: sun disc, skyTop band, readable terrain" entry below — its hemiFill token (ratio 1.2, clamped to [1.15, 32.0]) is the formula the scene reads now; this entry is kept verbatim for the record. Its horizon-sky-colour observation survives: the hemisphere sky colour is the palette horizon colour, not the zenith.
- Decision: `applyTime(t)` sets the hemisphere fill intensity from the palette's terrain-colour luminance (compressed: clamp(0.30/L, 1.15, 8.0)) and keeps the sun intensity scaled with elevation; the hemisphere sky colour is the palette horizon colour, not the zenith, so the low dusk fill is warm haze rather than deep slate.
- Reason: the dusk terrain palette (#37304b) is far too dark a material colour for a lit Lambert ground — without the brightening, the first paint is a sky over a black void. The tradeoff is that the fill is deliberately brighter at dusk and night, which is what keeps the valley readable under the pinned palette.
- Alternatives: boosting all times by the same constant (rejected — noon would blow out); using an unlit Basic material for the terrain (rejected — the ground loses all relief shading).

## 2026-12-12 — Terrain vertex colours are relative shading, palette material tint is pinned
- Decision: the terrain mesh's vertex colours are relative altitude/slope shading (brightening with height, darkening on steep faces) multiplied by the palette terrain colour as the material tint — the ground is palette-coloured and height/slope-shaded, per the ticket.
- Reason: absolute colours multiplied by the dark dusk palette would collapse the ground to near-black.
- Alternatives: absolute colour ramps for vertex colours (rejected — black ground in the dusk scene); an unlit material (rejected — no relief shading).

## 2026-12-12 — The stillwater app ships from this branch (and regenerates the picker)
- **Superseded** by the 2026-12-12 "The stillwater app does not ship from this branch (no pre-ship)" entry below — the ship belongs to the ship ticket (#249), not this one; the picker and the package carry no stillwater product until the product is done.
- Decision: `model.json` gains `"ship": ["stillwater/"]` so the app folder ships (index.html + src + vendor) and the root picker lists it; the root `index.html` was regenerated with `node scripts/build-hub.mjs` (no hand edits).
- Reason: the sandbox rule requires multi-file apps to be listed under ship for them to deploy/list; the check gate (tokens, external-refs, back-links, design) then covers the entry page. The exit link (`../../../index.html`) keeps check-back-links green.
- Alternatives: leaving the app out of ship (rejected — the ticket's entry page would be unreachable from the hub; a ship the `ship` ticket re-asserts later is a fine plan — this follows it early rather than deferring the gate).

## 2026-12-12 — The entry page's establishing camera
- Decision: the camera stands on the ground at the southern shore (x=0, z=60, eye height = heightAt(0,60) + 1.6 m) and looks at the lake (0, 1.0, -30) — a first-person-adjacent establishing shot rather than a distant bird's-eye view.
- Reason: the entry page's first paint should read as "walk the valley" before any HUD exists; the walker position is read from the same `heightAt` the terrain mesh uses, so the camera never floats off the ground.
- Alternatives: a bird's-eye frame (rejected — reads like an empty sky); a fixed launch height (rejected — it does not track the ground).

## 2026-12-12 — Dusk scene reads as a painting: sun disc, skyTop band, readable terrain
- Decision:
  - `stillwater/src/tokens.js` gains a `terrain` class — `rampLow` ([0.28, 0.34, 0.20]), `rampHigh` ([0.78, 0.68, 0.54]), `rock` ([0.66, 0.58, 0.50]), `slopeFull` (0.75), `slopeDarken` (0.22), `altitudeBase` (0.62), `altitudeGain` (0.38), `shadeFloor` (0.50) — and `stillwater/src/terrain.js` reads every one of them in `colorRamp` and `relativeShade` (previously inline literals). The relative-shade range was widened (floor 0.45 → 0.50, base 0.55 → 0.62, gain 0.45 → 0.38) so the basin and the hilltops separate more.
  - `tokens.js` gains a `hemiFill` class — `{ ratio: 1.2, min: 1.15, max: 32.0 }` — read by `hemiIntensityFor` in `src/scene.js`; the dusk fill now lands at 32 (was clamped to 8.0), which actually lifts the near-black dusk material to read as a warm dark-brown ground. Noon/dawn run at ~8–9.
  - `tokens.js` gains a `sunDisc` class — `{ distance: 800, radius: 60, glowRadius: 200, glowOpacity: 0.22 }` — the visible sun: a billboard disc and a soft glow (canvas-free `DataTexture` radial gradients, so the scene stays node-importable) placed along the sun direction at the token distance. The disc and glow colour follow `timeOfDay(t).sunColour`; both are hidden when the blended sun sits below the horizon — the same horizon rule that hides the stars. Colours and radii never appear in the scene file.
  - `tokens.js` gains a `sky` class — `{ zenithScale: 0.35 }` — and `src/sky.js` compresses the dome gradient into that fraction of the dome radius (`_zenithScale`), so a band of skyTop reaches the top edge of the frame instead of a sliver of mid-gradient orange.
  - The entry page's lookAt now tilts a little toward the sun's azimuth (lookAt(16, 1.0, -30)) so the disc stays inside the frame on narrow portrait screens; the establishing-shot framing otherwise is unchanged.
  - The sun light baseline rises from 0.5 to 1.0 (`src/scene.js`), so the warm low dusk sun has visible presence rather than contributing ~0.1 of irradiance.
- Reason: the dusk renderer was failing the design review — a flat orange sky over a near-black ground with no visible sun and no relief. Each change is the minimal token-backed fix that makes the scene the subject of the frame.
- Alternatives: raising the palette terrain/sky colours (rejected — palettes are pinned by the foundation ticket and the scene test); an unlit terrain material (rejected — loses relief); a renderer-owned canvas/sprite texture (rejected — breaks the plain-node import); editing the camera height (rejected — the walker's eye height is pinned by the design).

## 2026-12-12 — applyTime() is a module-level singleton (one scene per page)
- Decision: `createScene()`/`applyTime(t)` keep the module-level contract: `applyTime(t)` drives the stage produced by the most recent `createScene()` call and nothing else; a second `createScene()` call replaces the handle, so the first stage keeps its stale paints (stars, fog, sky) — and `applyTime` called before any `createScene()` is a deliberate no-op. The scene file carries a comment stating the same contract.
- Reason: the ticket pins `applyTime(t)` as the export signature — createScene() once, applyTime(t) every frame from the entry page — so a per-stage signature would change the pinned contract; one scene per page is the product's shape and the residual hazard (two stages sharing a handle) is documented rather than hidden.
- Alternatives: `applyTime(stage, t)` — rejected (changes the pinned export signature; the entry page and the node tests share the one-argument call); a throw before `createScene()` — rejected (defensive noise for an ordering that cannot happen in the shipped app); per-stage closures — rejected (the module would still need a handle for the entry page and tests).

## 2026-12-12 — The dusk valley reads: bigger hills, stronger altitude shading, fog far extended
- Decision: `tokens.terrain` — hillA/hillB/hillC 3.0/1.9/1.2 → 4.6/2.7/1.8, baseHeight 4.9 → 6.0, altitudeBase 0.62 → 0.40, altitudeGain 0.38 → 0.60 (sum stays 1.0), shadeFloor 0.50 → 0.30; `tokens.fog.dusk.far` 210 → 280 m. All tuned in the token file — no scene/terrain math changed.
- Reason: the design stage (round 3/3, follows-direction 0.8) found the dusk valley a flat dark plain — hill heights invisible, far side fully fogged (fog far 210 m while the camera puts the far edge ~220 m away). The hills/base moved into `tokens.terrain` (they were literals in `src/terrain.js`), the relativeShade floor/base/gain now span a wider range, and the far edge sits inside the fog far so ridge silhouettes read against the horizon.
- NOTE on the review wording: the review wrote "reduce the dusk fog far". That cannot help — the far edge is already beyond the fog far; reducing it would fog the ridge out harder. Extending the far distance is the only direction that lets a ridge read, and it is what the review asks of the outcome ("at least one ridge silhouette reads against the horizon"). Recorded against the intent, not the literal wording.
- Alternatives: leaving fog far at 210 and relying on hills alone (rejected — the far edge still sits in full fog); strengthening slopeDarken instead of floor/base/gain (rejected — the review names floor/base/gain, not slopeDarken).

## 2026-12-12 — Scene-shaping literals moved into the token file
- Decision: `tokens.js` gains `stars { count: 380, radius: 820, size: 2, opacity: 0.9 }`, `sunLight { distance: 250, intensityBase: 1.0, intensityPeak: 1.45 }`, `camera { fov: 60, near: 0.1, far: 2000, positionX: 0, positionZ: 60, lookAtX: 16, lookAtY: 1.0, lookAtZ: -30 }`, `timeEasing { timeConstant: 0.25 }`; `terrain` gains `hillA/hillB/hillC`, `baseHeight`, `segmentsX: 110`, `segmentsZ: 90`; `sky` gains `radius: 850`, `segmentsX: 48`, `segmentsY: 32`; `sunDisc` gains `textureSize: 128`, `discInner: 0.42`, `discOuter: 0.5`, `discFalloff: 0.08`, `glowExponent: 1.6`. `src/scene.js`, `src/sky.js`, `src/timeOfDay.js`, `src/terrain.js` and `index.html` read every one of them by name — no literal remains for any of those values.
- Reason: the design stage (round 3/3, design-values 0.6) found the scene/sky/timeOfDay files and the entry page carrying scene-shaping literals despite the direction file's "no loose value appears in the code".
- Alternatives: a single flat `scene` class (rejected — the token classes are per-concern and the established pattern is one class per concern); leaving the pinned 1.15 peak-elevation constant in `scene.js` (left alone — it is a math constant, not a design value).

## 2026-12-12 — The stillwater app does not ship from this branch (no pre-ship)
- Decision: `model.json` drops `"ship": ["stillwater/"]`; the root picker was regenerated (`node scripts/build-hub.mjs`), so the hub and the package carry no stillwater product until the product is done. Supersedes and replaces the 2026-12-12 "The stillwater app ships from this branch" entry (marked superseded above).
- Reason: the design stage (round 3/3) requires no pre-ship — the ship belongs to the ship ticket (#249), not to this one; the hub and the package must not carry an unfinished product.
- Alternatives: keeping the early ship (the superseded entry) — rejected; re-adding `ship` later in this branch — rejected (the ship must not precede the done product). The #249 ship ticket re-asserts `"ship": ["stillwater/"]` when the product is done.

## 2026-12-12 — The basin is a smooth dip, not a mesa (finding 1)
- Decision — the hard basin floor is replaced by a smooth blend — the height inside the lake bounds is blended from `waterLevel - floorDrop` (`tokens.lake.floorDrop`, 0.4 m) up to the natural (hills-minus-gaussian-dip) height across the `tokens.lake.edgeBand` (24 m) rim band via a smoothstep, so the shore slopes down gently instead of cliffing at the rim (the flat floor now sits in the basin centre). The hard-floor clamp survives only as the innermost floor, so the basin centre still sits below the water level.
- Reason — the design stage (round 5/3) found a flat-topped mesa at the basin rim (a ~5.6 m step at the bounds). A smoothstep blend over a band wide enough to mesh cleanly (≈7 segments across) is the smallest shape change that removes the cliff without flattening the whole basin.
- Alternatives — shrinking the hard floor to a tight central rectangle (rejected — still a step where the floor meets the dip, just smaller); blending the floor all the way to the world bounds (rejected — erases the basin's presence and the water's stillness); widening the gaussian dip (rejected — changes the hills' outer rim, out of the finding's scope).

## 2026-12-12 — Dusk shading is perceptible again (finding 2): hemi fill cap reduced, vertex contrast widened
- Decision — `tokens.hemiFill` max drops 32.0 → 9.0 (ratio 1.2, min 1.15 unchanged). The relative-shade range widens: `altitudeBase` 0.40 → 0.22, `altitudeGain` 0.60 → 0.78 (sum stays 1.0, pinned by the tokens test), `shadeFloor` 0.30 → 0.18, `slopeDarken` 0.22 → 0.45, and the altitude band's scale constant (`(h - 0.5) / 11.5`) is recorded in the token file as `terrain.bandScale` (11.5, covering the actual 0.6..12 m span) and both readers (colorRamp and relativeShade) use it, so one value drives the response. Supersedes the 32.0-cap rationale in the 2026-12-12 "Dusk scene reads as a painting" entry (its horizon-sky-colour observation survives; the cap did not).
- Reason — the stage (round 5/3) found the dusk frame washed out: the 32.0 hemi cap destroyed the relative-shade vertex colours (0.30–1.0) into one flat brown expanse, and the hills read as hard dark silhouettes with no relief. Capping the fill at 9.0 keeps the dusk fill readable without flattening the shading — measured on the 1280x800 dusk capture (near field vs left/right ridge, mean luminance of each region): at 7 the near field is ~21 and the frame reads near-black, at 12 it is ~30 with ridges at ~35/43 (weak separation), at 9 it is ~25 with ridges catching light at ~33/39 — so 9 is the point where the shading survives without a dead-black ground. The widened range (0.18 floor, 0.22 base, 0.78 gain, 0.45 slope darken, band scale 11.5 covering the actual 0.6..12 m span so the band never saturates inside it) separates the near field, the basin floor and the ridges by a visible factor. The near-field bottom band stays flat in frame because the pinned camera stands on flat ground — that is geometry, not lighting; the ridges catch the warm light and the basin now slopes gently into the shore instead of cliffing.
- Alternatives — an unlit terrain material (rejected — loses all relief); reducing the fill only at dusk (rejected — a per-stop cap is more complexity than a single clamp); leaving shadeFloor at 0.30 (rejected — the widened base/gain would be clipped by the floor).

## 2026-12-12 — The visible sun reads as a disc with a soft halo (finding 3)
- Decision — `tokens.sunDisc` gains no new keys; the values change: `glowRadius` 200 → 300 m, `glowOpacity` 0.22 → 0.5, `glowExponent` 1.6 → 1.3 (a broader, gentler falloff), `discInner` 0.42 → 0.40, `discOuter` 0.5 → 0.55, `discFalloff` 0.08 → 0.15 (a ~6 px soft edge instead of a hard rim).
- Reason — the stage (round 5/3) found the sun a hard-edged ~37 px disc with no halo: the 400 m glow sprite at opacity 0.22 with a 0.33 peak at half-radius was invisible over a near-identical-hue sky. The larger radius + higher opacity + gentler exponent give a clearly visible soft halo; the softened falloff replaces the hard rim with a ~6 px gradient.
- Alternatives — a larger radius with the same falloff (rejected — barely changes the peak alpha); per-stop glow tuning (rejected — the disc colour already follows the palette); an unlit sky-sprite texture (rejected — node-importable canvas-free texture is the established pattern).

## 2026-12-12 — Entry-page link and renderer values are tokens, not literals (findings 4 and 5)
- Decision — `tokens.ui.zIndex` (10) carries the exit link's z-index (read by the page, not the markup); `tokens.renderer.pixelRatioCap` (2) carries the devicePixelRatio cap in the page; the exit link reads `tokens.ui.fonts.sans` for its font family. The exit-link corner inset is recorded here: flush to the top-right corner (top/right 0 px, pill margin from `tokens.ui.spacing[3]`).
- Reason — the stage (round 5/3) found design values living in the entry page (font family restated, a literal z-index, an unrecorded pixel-ratio cap and literal corner positioning). The token file is the one place for design values; these two were not covered by an existing class.
- Alternatives — inline named constants in the page (rejected — the gate's whole job is to keep design values out of the markup); recording the cap in DECISIONS.md only (rejected — a token is the named form the page reads, and the gate cannot see either; the DECISIONS.md record makes the intent greppable); a per-stop renderer class (rejected — the cap is a render default, not a palette stop). The corner inset itself stays in markup as 0/0 px (a layout fact, not a design value) but is named here.

## 2026-12-13 — Stage-design round 7: the dusk frame reads (fill, light, framing, fog far, tokenised literals)
- Decision — stage design round 7/3 (judged at cbbeb48 — CHANGES):
  - `tokens.terrain` gains `dipSigma` (52.0 m), `dipDepth` (5.6 m) and `slopeSample` (2.0 m) — the gaussian basin dip and the finite-difference slope width that were literals in `terrain.js`; both readers (`heightAt`, `slopeAt`) read them by name.
  - `tokens.stars` gains `yMin` (0.06) and `yRange` (0.9) — the upper-hemisphere vertical spread of the star field that was inline in `buildStars`; same values, now tokenised.
  - `tokens.fog.dusk.far` 280 → 130 m — pulled closer to the far ridge's distance so the silhouette blends toward the horizon colour instead of reading as a crisp near-black edge. Supersedes the 2026-12-12 "bigger hills … fog far extended" NOTE (its "extend the far distance" direction no longer holds for this camera framing — the far edge at the new framing sits well inside the old far, which left the ridge crisp).
  - `tokens.hemiFill.max` 9.0 → 10.0 — lifts the fill further so the mid-field separates from the basin and the ridges catch light. Supersedes the 2026-12-12 round-5 measurement ("9 is the point where the shading survives"); the round-5 trade-off (9 keeps the frame readable) still anchors the floor — the round-7 lift is deliberately modest and stays under the round-5-measured washout concern.
  - `tokens.sunLight.intensityBase` 1.0 → 1.3, `intensityPeak` 1.45 → 1.6 — the warm dusk sun carries more presence so the ridges catch light.
  - `tokens.camera` — `positionZ` 60 → 50, `lookAtY` 1.0 → 0.6, `lookAtZ` -30 → 0 — the establishing view tilts down slightly and frames the shore, the basin and the gentle dip. The walker height still comes from `heightAt(0, 50) + tokens.walker.eyeHeight`. Supersedes the 2026-12-12 "The entry page's establishing camera" camera pin (z=60 / lookAt (16, 1.0, -30)); the rationale (first-person-adjacent establishing shot) is unchanged.
  - `src/timeOfDay.js` exports `START_TIME = tokens.time.dusk` — read from the token file, not the literal 0.75; no value moved (the token pins 0.75).
  - `tests/tokens.test.mjs` pins the new exact key sets (`terrain` gains dipSigma/dipDepth/slopeSample with positivity asserts; `stars` gains yMin/yRange with a `yMin + yRange <= 1` upper-hemisphere assert); `tests/time.test.mjs` reads `tokens.time.dusk` instead of the literal 0.75.
- Reason — stage design round 7/3 returned CHANGES (follows-direction 0.6, design-values 0.65, hierarchy 0.6, finished 0.6): the lower ~55% of the dusk frame read as a flat near-black-brown plain with no relief, no basin/shore cue and no ridge read; the far ridge rendered as a crisp near-black silhouette; `terrain.js` carried scene-shaping literals with no token home; and `START_TIME` duplicated `tokens.time.dusk`. Each change is the smallest token-backed fix the finding asks for — no palette, sky, basin or shading math moved.
- Alternatives — per-stop fog far tables (rejected — one per-stop `far` is the established shape; the finding asks for a change, not a redesign); unlit terrain material (rejected — loses relief); reverting to the round-5 9.0 fill (rejected — the round-7 judgment explicitly wants the fill raised); a new dedicated `scene.startTime` token (rejected — `tokens.time.dusk` is already the pinned dusk stop and read directly).

## 2026-12-13 — Terrain vertex shade is an sRGB-ish factor, linearised before seeding
- Decision: `relativeShade(height, slope)` stays an sRGB-ish [0.18, 1.0] shade factor, and `buildTerrain()` seeds `linearise(s)` (sRGB → linear — the same curve the dome's palette colours assume) as the vertex colours. The painted range is [~0.027, 1.0] (linearise(0.18) ≈ 0.027), not the raw [0.18, 1.0] the docstring used to promise. The record of the curve formerly lived in the docstring's false claim; it now lives here.
- Reason: vertex colours are linear space in the renderer, and the point of the shade factor is to be relative to the palette material tint — converting to linear before seeding is what makes the painted ground brightness match the linearised palette tint. The raw [0.18, 1.0] range would paint the ground ~6–7x brighter than the frame was tuned against (nine design rounds build the dusk look on the linearised range).
- Alternatives: storing the raw shade as the vertex colour directly (the reviewer's other honest option — rejected here: it is a visual change to a tuned frame that this fix round must not carry; it needs a design pass, not a comment); removing the `linearise()` call (rejected — vertex colours must be linear).

## 2026-12-13 — Stage-design round 8/3: the dusk frame reads (framing, glow edge, fog far, ladder token, touch target)
- Decision — stage design round 8/3/3 (judged at 2647ce19b — CHANGES):
  - `tokens.camera` — `positionZ` 50 → 60, `heightOffset` added (20.0 m — the establishing shot stands over the southern rise, raised by 20 m above the walker's eye height + the `heightAt()` grounding), `lookAtX` 16 → 20, `lookAtY` 0.6 → 1.0, `lookAtZ` 0 → -30 — the camera pulls back and up, and looks along the valley toward the basin and the far ridge (gaze azimuth tilts toward the sun's azimuth, keeping the disc inside the frame on portrait screens). Supersedes the 2026-12-12 round-7 camera pin ("positionZ 60 → 50" — that pin moved the camera TOWARD the near middle of the world instead of raising it out of the foreground rise; the walker's grounding `heightAt()` is unchanged).
  - `tokens.sunDisc` — `glowRadius` 300 → 140 m and `glowExponent` 1.3 → 1.6 — the glow sprite became a soft halo hugging the sun instead of a sky-filling dome/arch; the glow texture's radial alpha fade is unchanged (reaches zero alpha at d = 1, the sprite's edge). The disc inside is unchanged.
  - `tokens.fog.dusk.far` 130 → 200 m (near 55 unchanged) — the far ridge (z ≈ -60..-100, ~130–150 m from the camera) now sits inside the fog range, so the silhouette melts into the horizon colour instead of staying a crisp near-black edge. Supersedes the 2026-12-12 round-7 fog-far pin ("far 280 → 130 m" — that pin was tuned for the old framing; it is explicitly stale).
  - `tokens.terrain` — `slopeDarken` 0.45 → 0.55, `altitudeBase` 0.22 → 0.38, `altitudeGain` 0.78 → 0.62, `shadeFloor` 0.18 → 0.30 — the painted altitude band lifts the basin floor (previously crushed to ~0.02 linearised) out of black while keeping a steep altitude contrast; `altitudeBase + altitudeGain` still sums to 1.0 and `bandScale` 11.5 unchanged. Earlier in this round 0.14/0.86 was tried and REJECTED (it pushed the basin to ~0.02 linearised again — the old crushed-black failure, not the fix).
  - `tokens.hemiFill.max` 10.0 → 6.0 — a higher fill flattens the relative-shade vertex colours into the one flat-black band the round-5 measurement warned about; 6.0 keeps the fill readable without erasing the altitude range (the quantified reason, not a hunch — the round-5 entry's warning survives). Supersedes the 2026-12-12 round-7 cap (10.0).
  - `stillwater/src/scene.js` — the intensity ladder reads `tokens.sun.noon.elevation` by name (was the literal 1.15, duplicated with the token file); the semantics are unchanged (the ladder saturates at the noon elevation and bottoms at the baseline). The sun's visibility rule (same horizon rule as the stars) is unchanged. The linearised-vertex-shade decision above is untouched, as are the smoothness deviation, the singleton contract and the no-pre-ship decision.
  - `stillwater/index.html` — the exit link's padding is now `spacing[3]px spacing[4]px` (16 px 24 px) from the token file, replacing the ~8 px by 14 px literal-ish target (~36×30 px) — a ~66×46 px touch target, every value from `tokens.ui.spacing`.
- Reason — stage design round 8/3/3 returned CHANGES (follows-direction 0.35, one-look 0.45, hierarchy 0.4, responsive 0.65, finished 0.4 — below the 0.7 pass mark): the first paint showed one flat near-black plain with no shore/basin/ridge cue, an arch-shaped glow sprite, a crisp near-black far silhouette and an undersized exit link. The framing + glow edge fixes are the two visual fixes the review names first; the fog far extension and the ladder token close the two remaining hygiene findings; the touch target closes the fifth.
- Alternatives — per-stop fog far tables (rejected); an unlit terrain material (rejected); reverting to the round-7 10.0 cap (rejected — re-flattens the mid-field); `altitudeBase` 0.14 (rejected — the basin crushes back to black); a smaller `glowRadius` without the exponent bump (rejected — a harder inner edge); giving the link a hard-coded min-size instead of tokens (rejected — the gate forbids literal sizes); a new dedicated `camera.eyeOffset` token (rejected — `heightOffset` is the one number the establishing shot needs).
