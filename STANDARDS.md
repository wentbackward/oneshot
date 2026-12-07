# Shared product standards

Every PRD in this repo (`*.PRD.md`) includes these standards. A PRD can
override one only by saying so explicitly.

**The one-shot goal.** Each PRD is built in one autonomous run, and the
result must be a **finished product**: small in scope (an MVP — minimum
viable product), but complete, polished and ready for a stranger to use
without help. The PRD sets the features. Section 4 sets the finish that
every product has, whatever its PRD says. When a PRD says "no X" (no
enemies, no saving), it removes that feature only. It never removes the
finish in section 4.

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
- Audio can be synthesized with the Web Audio API or use open-licensed
  sound files (section 2.1), unless the PRD says otherwise.

## 2. Graphics and media: one look, decided first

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
2. **Get the media from any allowed source (section 2.1)**: render it with
   asset-forge, draw it in code, or use open-licensed media from the web.
   Mix them as the look needs. Every asset must fit the art direction:
   recolour, crop or resize found media to the palette when its licence
   allows changes.
3. **A human approves the look and each final asset (HITL, section 3).**
   An icon set, a font or a sound pack counts as one decision. Until
   approval, the product runs on placeholder art in the same slots.
4. **Adopt** the approved picks, add each asset to the credits (section
   2.1), and record the decision in the sandbox's `docs/DECISIONS.md`.

The palette and art direction are part of the acceptance criteria of every
ticket that touches visuals.

### 2.1 Media sources and licences

The collection is open source, so models have a wide choice of media:
images, sprites, textures, icons, fonts, 3D models, sounds and music.

**Allowed sources:**

- **asset-forge** (the `digital-media-designer` skill), for generated
  images.
- **Code**: Canvas, SVG, CSS, shaders, Web Audio synthesis.
- **Open-licensed media from the web**, under one of these licences: CC0
  or public domain, CC BY, CC BY-SA, SIL Open Font License, MIT, Apache
  2.0, BSD or ISC. Examples of good sources: Kenney, OpenGameArt (check
  the licence of each file), game-icons.net, Lucide, Tabler Icons, Google
  Fonts (download the files; do not link to Google's servers), Poly Haven,
  Freesound (CC0 or CC BY only).

**Not allowed:**

- NonCommercial (NC) or NoDerivatives (ND) licences, "free for personal
  use", or no clear licence. If you cannot find the licence, do not use
  the file.
- Media taken from commercial games, films or brands, or that copies their
  characters, logos or look, whatever the licence on the page says.

**Rules for every asset that is not generated in code:**

- **Copy it into the sandbox** (vendor it). Do not hotlink media from
  another site at run time: links break, and other sites can track
  visitors. Libraries may still load from a pinned CDN (root `AGENTS.md`,
  "Freedom of means").
- **Record its provenance** in the sandbox's `docs/CREDITS.md`, one row per
  asset or set: file path, source URL (or the asset-forge model and seed),
  author, licence, and the changes you made. Keep the licence text in the
  sandbox when the licence asks for it.
- **Credit it in the product.** The product's Help screen (section 4.1)
  has a Credits part that lists each asset that needs attribution (CC BY,
  CC BY-SA, OFL and others), with the author and the licence. The site's
  `about.html` credits only the shared tools; the model does not edit it.

## 3. Human in the loop (HITL): selecting and approving graphics

The loop never approves its own art. A human picks.

1. **Stage the options.** For each decision (for example "game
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

## 4. Product completeness: a finished MVP

A product is not done when its acceptance criteria pass. It is done when a
stranger can open it, understand it, use it, stop, and leave. Plan tickets
for this section from the start, not as an afterthought.

### 4.1 The product shell (required in every product)

1. **Start screen.** The title, a one-line description, a clear Start
   action and a short summary of the controls. Nothing moves the player
   before they choose Start.
2. **Pause menu.** `Esc` (and a visible button on touch screens) pauses
   and opens a menu: Resume, Restart (or New world / Reset), Help,
   Settings and Exit. Restart works without a page reload.
3. **Help.** A screen, reachable from the start screen and the pause menu,
   that lists every control (keyboard, mouse, touch) and explains the goal
   and the rules in a few lines.
4. **Settings.** At least: sound on/off and volume (when there is sound),
   and every setting the product's input needs (for example mouse
   sensitivity and invert-Y for mouse-look, difficulty for a game).
   Settings persist in browser storage, with safe fallback (section 1).
   A PRD's "no saving" means no saved progress; settings still persist.
5. **Exit.** A visible link back to the sandbox hub (`index.html`) or, when
   the sandbox has no hub, to the site picker (`../../index.html`), on the
   start screen and in the pause menu.
   `scripts/check-back-links.mjs` checks this in the sandbox gate.
6. **Feedback.** Every action answers within 100 ms (sound, motion or a
   visible change). The current state is always visible: score, health,
   progress, the selected tool or block, as the product needs.

### 4.2 A complete experience

- **A game** has a goal, rising challenge, visible progress (score,
  level, health or wave), an end state (win and/or lose) with a summary
  screen, and a way to play again. Keep a local best score when the game
  has a score.
- **A sandbox, toy or showcase** (no win state) still has a purpose the
  user can see in the first ten seconds, an on-screen hint of what to try,
  and a reset ("New world", "Reset view").
- Features the PRD names are complete: no half-built menus, dead buttons,
  "coming soon" text or debug output in the shipped product.

### 4.3 Input and platform quality

- **Mouse-look uses the Pointer Lock API** (a browser feature that captures
  the mouse, so looking never stops at the screen edge). Click to capture;
  `Esc` releases it and opens the pause menu.
- **Immersive products should consider pointer lock** (games, ambient
  scenes, experiences), so the cursor does not get in the way and the
  mouse never stops at the screen edge. The design decides. If the product
  needs pointing, it can draw its own cursor inside the scene. Menus show
  the normal cursor. Touch screens have no pointer lock, so the product
  must also work without it.
- Losing focus (tab switch, window blur, pointer-lock exit) pauses the
  product. The product never runs on behind the user's back, unless its
  PRD says it is meant to be watched; then it keeps running safely.
- The product fills and follows the window: it handles resize and offers
  full screen (`F`, or a button).
- Keyboard focus is visible in the menus, and every menu works with the
  keyboard alone.
- No errors or warnings in the browser console during normal use.
- Text is readable: high contrast on the playfield and a minimum 14 px
  font size.

### 4.4 Definition of done

1. The loop plans a **product shell ticket** (4.1) alongside the feature
   tickets, and tests the shell like any other behaviour (menus open and
   close, Restart resets the state, settings persist across a reload).
2. The last ticket of every PRD is a **playtest** (HITL, section 3): the
   loop lists how to run the product and a checklist of 4.1–4.3, opens a
   ticket labelled `hitl` and `model:<slug>`, and a human plays the
   product. The product is done only when the human says so. Their
   findings become new tickets.
3. **The product works end to end before the playtest.** A set of parts
   that pass their own tests is not a product. Before the loop opens the
   playtest ticket, a user can start the product, use every feature the
   PRD names, reach its end state or reset, and leave.
4. **Functional tests prove it from the user's side.** The product has
   functional tests that use it as a user does: they load the real
   product, use its controls and check what the user sees. Together they
   prove that the product works from start to end. They run in the gate,
   so they also catch regressions (a feature that worked before but is now
   broken). Tests of separate parts alone do not prove this.
5. **Deferred work needs a real ticket.** A ticket, an implementer or a
   reviewer can move work out of scope only by naming the number of an
   open ticket that will do it. If no such ticket exists, the work is in
   scope now.
