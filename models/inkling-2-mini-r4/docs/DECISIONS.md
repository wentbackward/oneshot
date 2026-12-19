# Decision log — Inkling 2 mini
- 2026-12-18 — #256 Corner radius (12 px) tokenized, because quiet panels need one shape value. Per-time-of-day capture steps land with the scene ticket.
- 2026-12-19 — #257 Discarded the stale 'blocked on #256' commit and moved the branch to the merged #256 base, since #256 is now merged (e67ed94).
- 2026-12-19 — #257 The scene boots at dusk (2/3) as the design's reference screen; the walk ticket moves the camera to the walker's eye
- 2026-12-19 — #257 Reflection texture is 512px square, a fixed standard size for the reflector's render target (no token exists)
- 2026-12-19 — #257 Boot loads three@0.170.0 via the same import map and lockfile as the tests — browser CDN refused
- 2026-12-19 — #257 The heavenly sphere is the sun by day (elevation ≥ 0) and hidden at night; stars carry the night look
- 2026-12-19 — #257 Supersedes 2026-12-19 #257: the page loads three.js via the pinned jsdelivr import map (three@0.170.0), the same version the locked devDependency pins for tests
- 2026-12-19 — #263 hairline: 1px — the one panel border width, kept from the existing reference-page literal so the panel keeps the same look; the spec leaves the value to the token file. Alternatives: 2px for a heavier hairline, or a fractional 0.5px for crispness — both change the look the reference page shows.
- 2026-12-19 — #263 HTML files get JS comment rules inside <script> blocks and <!-- --> elsewhere, so the no-literal check never skips an HTML line that is not a comment and never scans JS as HTML; alternatives: treat every HTML line as HTML (would scan JS comments as values) or drop HTML script blocks from the scan entirely (loses the sandbox's one reference page)
