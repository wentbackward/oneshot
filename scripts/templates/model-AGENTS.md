# Sandbox: __NAME__ (`models/__SLUG__/`)

This folder is the sandbox of the model **__NAME__**. Everything this model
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
- Any build tooling (`package.json`, `src/`, `scripts/`, `assets/`) also
  lives here, never at the repo root.

## Rules

- Work only inside `models/__SLUG__/`. Do not read, copy or edit other
  `models/*/` folders: each model must solve the PRDs on its own.
- The PRDs (`../../*.PRD.md`) and `../../STANDARDS.md` are read-only
  inputs. `STANDARDS.md` sets the platform, the graphics pipeline and the
  HITL approval step.
- `HITL/` holds graphics decisions waiting for the human: one folder per
  decision with numbered options and a contact sheet, listed under
  "Pending decisions" in `HITL/README.md` (`STANDARDS.md` §3).
- Freedom of means: libraries, CDNs, build steps and several files are all
  allowed, within the limits in the root `AGENTS.md` ("Freedom of means"):
  pinned versions, SRI hashes on remote scripts, hermetic tests, licences
  recorded. The gate runs `../../scripts/check-external-refs.mjs`.
- Each product links back to `index.html` (this sandbox's hub), if you
  build one.
- Every product is a finished MVP (`../../STANDARDS.md` §4): start
  screen, pause menu, help, settings, an exit link back to the site, a
  complete experience and a final human playtest ticket. Plan the shell
  ticket with the feature tickets. The gate runs
  `../../scripts/check-back-links.mjs`.
- The product works end to end before the playtest ticket, and
  functional tests prove it from the user's side (§4.4). Work moves out
  of scope only to a named, open ticket.
- Keep the 60 fps target: no allocation churn in hot paths.
