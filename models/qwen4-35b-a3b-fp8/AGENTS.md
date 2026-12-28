# Sandbox: Qwen4 35B A3B FP8 (`models/qwen4-35b-a3b-fp8/`)

This folder is the sandbox of the model **Qwen4 35B A3B FP8**. Everything this model
builds lives here. The root `AGENTS.md` explains the collection and the rules
for all sandboxes; this file holds the rules for this sandbox only.

## Layout

- Products: a top-level `*.html` here, or a multi-file app in its own
  folder. List each app folder in `model.json` under `"ship": ["app/"]`:
  every file in it deploys, and its `index.html` is the entry. The root
  picker (`../../index.html`) lists every top-level `.html` and every
  shipped `<folder>/index.html` automatically, labelled by its `<title>`.
  Nothing else in the sandbox deploys.
- `index.html` (optional) is this model's own hub. It must link each product
  by a bare relative href (`href="game.html"`) and link back to the picker
  with `href="../../index.html"`.
- `checks.json` is this sandbox's gate: `{"checks": [ "<shell command>", ... ]}`.
  Each command runs with this folder as the working directory. Add checks
  as you add capabilities.
- `tests/*.test.mjs` are the test suites (plain `node`, hermetic).
- `docs/DECISIONS.md` is this sandbox's decision log.
- `docs/design/<product>.capture.json` is the capture plan of one
  product (its key screens). A written design direction, when the
  product has one, is `docs/design/<product>.md`. `docs/CREDITS.md`
  lists each asset that is not made in code.
- Any build tooling (`package.json`, `src/`, `scripts/`, `assets/`) also
  lives here, never at the repo root.

## Rules

- Work only inside `models/qwen4-35b-a3b-fp8/`. Do not read, copy or edit other
  `models/*/` folders: each model must solve the PRDs on its own.
- The PRDs (`../../*.PRD.md`) and `../../STANDARDS.md` are read-only
  inputs. So is the design guide, `../../design/` (start with its
  `README.md`).
- Look, motion and sound (`STANDARDS.md` §2): the product looks, moves
  and sounds like one product. Follow the PRD's direction where it gives
  one; choose where it gives none. Keep design values in one place. Make
  media in code first. The gate runs `../../scripts/check-design.mjs`.
- Freedom of means: libraries, CDNs, build steps and several files are all
  allowed, within the limits in the root `AGENTS.md` ("Freedom of means"):
  pinned versions, SRI hashes on remote scripts, hermetic tests, licences
  recorded. The gate runs `../../scripts/check-external-refs.mjs`.
- Each product links back to `index.html` (this sandbox's hub), if you
  build one.
- Every product is a finished MVP (`../../STANDARDS.md` §4): an opening
  screen, a menu, help, settings, an exit link back to the site and a
  complete experience. Plan the shell ticket with the feature tickets. The gate runs
  `../../scripts/check-back-links.mjs`.
- The product works end to end, and functional tests prove it from the
  user's side (§4.4). Each key screen is in the capture plan, and
  `node ../../scripts/capture-screens.mjs --out <dir>` captures it with
  no page errors. Work moves out of scope only to a named, open ticket.
- Keep the 60 fps target: no allocation churn in hot paths.
