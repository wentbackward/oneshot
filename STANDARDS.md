# Shared product standards

Every PRD in this repo (`*.PRD.md`) includes these standards. A PRD can
override one only by saying so explicitly.

## 1. Platform: serverless, browser-only

- Each product is a **serverless, browser-only app**: static files that any
  ordinary static web host can serve. No application backend, no accounts,
  no server-side logic.
- One file or many is the model's choice. A multi-file app lives in its own
  folder in the sandbox and is listed under `"ship"` in the sandbox's
  `model.json` (see root `AGENTS.md`).
- Libraries, CDNs and build steps are allowed, within the "Freedom of
  means" limits in root `AGENTS.md`: exact version pins, SRI hashes on
  remote scripts, hermetic tests, recorded licences.
- After its files load, the product needs no network service, unless its
  PRD names one.
- Persistence, when a PRD asks for it, uses browser storage
  (`localStorage` / IndexedDB), with validation and safe fallback when the
  stored data is missing or corrupt.
- Audio is synthesized with the Web Audio API unless the PRD says otherwise.

## 2. Graphics: one look, decided first, rendered by asset-forge

Unless a PRD says the product is **geometric** (drawn only with code:
Canvas paths, shapes, procedural effects), its graphics follow this
pipeline:

1. **Decide the look before any visual work.** Use the
   `digital-media-designer` skill. Write down, in the sandbox
   (`docs/ART-DIRECTION.md`):
   - the **graphics type**: `pixel` (crisp, limited palette) or
     `illustrated` (painted, soft shading), and one concept line for the
     world and mood;
   - the **colour palette**: a named hex list (per theme, if the product has
     themes), with a contrast plan: gameplay pieces pop, backgrounds recede;
   - consistency anchors: light direction, outline policy, detail level;
   - the **asset list**: each image slot, its size, frames and alpha, and
     how each moving element animates (what moves, how, cadence, easing).
2. **Render the images with asset-forge.** Only asset-forge output goes
   into a product; no downloaded or hand-copied images. Every asset keeps
   its provenance (model, licence, seed, hash) in the sandbox.
3. **A human approves the look and each final asset (HITL, section 3).**
   Until approval, the product runs on placeholder art in the same slots.
4. **Adopt** the approved picks, credit any licence that needs
   attribution on the site's `about.html` (ask the human; the model does
   not edit root files), and record the decision in the sandbox's
   `docs/DECISIONS.md`.

The palette and art direction are part of the acceptance criteria of every
ticket that touches visuals.

## 3. Human in the loop (HITL): selecting and approving graphics

The loop never approves its own art. A human picks.

1. **Stage the options.** For each decision (for example "fish tank
   backdrop" or "neon theme palette"), put 2–6 numbered candidates in
   `models/<slug>/HITL/<decision>/`, plus a labelled `contact-sheet.png`
   that shows them side by side, in context where possible (the asset in a
   game screenshot).
2. **Ask.** Add the decision under "Pending decisions" in
   `models/<slug>/HITL/README.md` (what is being decided, the options, the
   licence of each, your recommendation), and open a ticket labelled
   `hitl` and `model:<slug>`.
3. **Wait, but do not stall.** Other work continues; the product keeps
   placeholder art in the affected slots.
4. **The human answers** on the ticket or in the README: one option, a
   revision request, or "none".
5. **Adopt or iterate.** Adopt the pick (section 2, step 4) and move the
   README entry to "Decided", with the date and the pick. On a revision
   request, stage new options and ask again.
