# Decision log — One-Shot (factory)

Loop-level decisions (factory config, gate rules, pipeline changes) are recorded
here, one entry per decision, chronologically. Sandbox-level decisions live in
`models/<slug>/docs/DECISIONS.md`.

## 2026-12-06 — #171 reviewed pre-rebase; rebase was rule-resolved only

The code review of `feat/171-wire-into-picker` (review-171) returned VERDICT: APPROVE
against commit `90b9b06`. The branch then sat on a stale base (main advanced with the
apparatus commit `73198d4`), so the owning implementer rebased onto origin/main per the
standing instruction. The rebase replayed the single docs commit with zero conflicts and
the resulting tree content is identical to the reviewed tree (`git diff 90b9b06 1f6c86b`
carries only the apparatus commit from main; the branch-vs-main diff remains the same
+6-line DECISIONS entry). Per skill §4 the APPROVE was kept rather than re-reviewed:
"reviewed pre-rebase; rebase was rule-resolved only". The should-fix (record the
browser-smoke evidence on the ticket) was discharged in the same round and its evidence
is commented on #171.

## 2026-12-20 — One curated three.js skill and reference photos for 3D products

r4 built STILLWATER with flat colours (`MeshBasicMaterial`, no tone
mapping, no environment light), although `design/3d.md` asked for more.
Small models need code they can copy, not art direction alone.

- `.pi/skills/threejs-oneshot/SKILL.md`: ONE way to do each part of an
  outdoor scene on three@0.187.0 (renderer, Sky add-on, fog, light rig,
  terrain, Water add-on, instanced grass, bloom chain, times of day).
  Its code blocks were extracted and rendered as one module in headless
  Chrome at dawn, noon, dusk and night, with no console errors. Three is
  copied into the sandbox (`vendor/`), so no CDN, no SRI and hermetic tests.
  Curated from two MIT skill sets (pinned commits, licences in
  `LICENSE-THIRD-PARTY.md`). Not used: dgreenheck/webgpu-claude-skill (no
  licence) and the generators that need API keys. `install.sh` copies only
  `.pi/skills/devloop*`, so a multipi install does not touch this skill.
- `design/references/stillwater/`: 8 CC0 / public-domain photos (2 per
  time of day) from Wikimedia Commons, licence checked through the API,
  credits in `CREDITS.md`. For judging captures only; `design/` is not
  shipped.

## 2026-12-20 — The three.js skill knows no product; the PRD names its images

The first version of `threejs-oneshot` carried STILLWATER renders and
a lake-specific terrain. A skill serves every three.js PRD, so:

- `SKILL.md` is general: a "which sections you need" table, core
  sections for any scene and optional outdoor modules. The example
  terrain feature is a generic basin. The renders (`expected/`) are
  removed: they were below the bar we want.
- Each PRD names its own images in a "Reference images" section, from
  `design/references/<product>/`.
- STILLWATER gets six target slots (`target-*.jpg`): the look to reach,
  to be made with asset-forge (MiniMax). Until then they are labelled
  placeholders, and the README holds the prompt for each. A target
  overrules a photo; the CC0 photos stay for real light and colour.

## 2026-12-20 — STILLWATER targets made with Z-Image Turbo, not MiniMax

spark-02 had only about 14–20 GiB free, and MiniMax-H3 needs about
30 GiB while it loads. Z-Image Turbo (Apache-2.0) is already in
asset-forge and fits. It was called through asset-forge's own graph
builder with the README prompts, because the forge "background" template
asks for flat 2D game backdrops. 2 candidates per slot; the picks and
their seeds are in `design/references/stillwater/CREDITS.md`. A MiniMax
rerun can replace any target later, under the same file name.

## 2026-12-20 — A look stage: a pictures-only critic for every graphics product

- New review stage `look` (role `look-critic`, a project role in
  `.pi/agents/`; `install.sh` does not overwrite it). It sees only the
  captures and the reference images the active PRD names, never the
  code. Rubric: matches-references, light-and-contrast, depth,
  surface-detail, polish (all image-only), threshold 0.7, max_rounds 6.
- Generic: `scripts/stage-references.mjs` reads `docs.prd`, finds the
  PRD's "Reference images" section and copies the named images from the
  BASE (trusted paths), so a branch cannot change its own references.
  Files listed in the folder's `PLACEHOLDERS` are skipped. A PRD with no
  section, or no ready image, gets "score matches-references 1": SHEETS,
  2048 and others are not blocked. The other four items still judge the
  pictures.
- It runs on tickets that change `models/*/**` html, css, js, mjs, ts,
  glsl or tokens; the existing `design` stage (code-aware) is unchanged.
- PRDs with graphics now name their images: STILLWATER (ready),
  MINEWORLD, FISHTANK, 3D-ANIMATION, ENDLESS-DESCENT, BRICKBREAKER
  (placeholders with generator prompts in `design/references/<product>/`).
- Cost: every product ticket that changes render files runs one more
  capture and one more vision-model child.

## 2026-12-20 — Reference targets regenerated with MiniMax-H3

MiniMax-H3 (asset-forge) gave clearly better targets than Z-Image Turbo;
the earlier memory limit on spark-02 was page cache. The user chose 20
of 44 candidates: STILLWATER (all six, replacing the Z-Image ones),
MINEWORLD, FISHTANK, 3D-ANIMATION, BRICKBREAKER and ENDLESS-DESCENT
combat. The ENDLESS-DESCENT hub stays a placeholder: neither candidate
was good. Licence: MiniMax-H3-Image Community License (attribution;
territory excludes the US, EU, UK and South Korea without a waiver;
recorded in each `CREDITS.md`). The images are design references and
are never shipped.
