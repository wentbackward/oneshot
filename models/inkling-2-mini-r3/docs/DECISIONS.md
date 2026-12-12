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
- Alternatives: reusing scripts/capture-screens.mjs verbatim (rejected — it pins captures and an error file, not the eval assertions and the quoted results this ticket asks for); a try/finally block (equivalent — both fire on pass and on fail; a plain `trap ... EXIT` does not cover fatal signals such as SIGINT/SIGTERM/SIGKILL, which is why the wording here stays to "pass and fail"); recording the check as a test in tests/ (rejected — the ticket says it is not a permanent gate test).
