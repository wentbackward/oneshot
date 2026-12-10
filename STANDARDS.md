# Shared product standards

These standards apply to every PRD in this repo (`*.PRD.md`). A PRD
overrides a standard only when it says so explicitly.

Each PRD is built in one autonomous run. The result is a **finished
product**: small in scope, but complete and ready for a stranger to use
without help. When a PRD says "no X" (no saving, no sound), it removes
that feature only. It never removes the finish in section 4.

## 1. Platform

- Each product is a **serverless, browser-only app**: static files that a
  static web host serves. No application backend, no accounts, no
  server-side logic.
- A multi-file app lives in its own folder in the sandbox and is listed
  under `"ship"` in the sandbox's `model.json`.
- Libraries and remote files follow "Freedom of means" in root
  `AGENTS.md`.
- After its files load, the product needs no network service, unless its
  PRD names one.
- Persistence uses browser storage. The product validates stored data and
  falls back safely when the data is missing or corrupt.

## 2. Look, motion and sound

- **One look.** The colours, type, shapes, motion and sounds of a product
  belong together on every screen.
- **The PRD leads.** Where the PRD gives design direction, the product
  follows it.
- **Design values live in one place.** Each colour, type size, spacing
  step, duration and sound level has a name and one definition. All
  other code uses the name.
- **Code first.** Media is made in code, unless code cannot give the
  result the product needs.
- **Sound.** No sound starts or stops with a click. Many sounds at once
  do not distort.
- **Motion.** The product honours the browser's reduced-motion
  preference.
- A written design direction lives in the sandbox's
  `docs/design/<product>.md`.

`scripts/check-design.mjs` checks reduced motion and contrast in the
sandbox gate. `design/README.md` is the guide to the craft.

## 3. Media sources and licences

These rules apply to every asset that is not made in code: images,
sprites, textures, icons, fonts, 3D models, sounds and music.

- **Licence.** The asset has one of these licences: CC0 or public domain,
  CC BY, CC BY-SA, SIL Open Font License, MIT, Apache 2.0, BSD or ISC. An
  asset with a NonCommercial (NC) or NoDerivatives (ND) licence, a "free
  for personal use" licence, or no clear licence is not used.
- **No copies of commercial work.** No media from commercial games, films
  or brands, and no media that copies their characters, logos or look,
  whatever licence the page shows.
- **Fit.** The asset fits the look of the product.
- **Copy it into the sandbox.** The product loads no media from another
  site at run time.
- **Record it** in the sandbox's `docs/CREDITS.md`, one row for each
  asset or set: file path, source URL (or the generator, model and seed),
  author, licence and the changes made. Keep the licence text in the
  sandbox when the licence requires it.
- **Credit it in the product.** The Help screen (section 4.1) lists each
  asset that needs attribution, with the author and the licence.

## 4. Product completeness

A product is done when a stranger can open it, understand it, use it,
stop and leave.

### 4.1 The product shell

A product "runs in real time" when it changes without user input: a
game, a simulation, an animated scene.

1. **Opening.** On load, the user sees the name of the product, what it
   does and how to begin. A product that runs in real time shows a start
   screen with a Start action and a short summary of the controls, and
   nothing runs before the user chooses Start.
2. **Menu.** Help, Settings and Exit are reachable from every screen. In
   a product that runs in real time, `Esc` (and a visible button on touch
   screens) pauses and opens the menu, and the menu also has Resume and
   Restart (or New / Reset). Restart works without a page reload.
3. **Help.** A screen that lists every control (keyboard, mouse, touch)
   and explains the purpose of the product and how to use it in a few
   lines.
4. **Settings.** Sound on/off and volume (when there is sound), and every
   setting the product's input needs. Settings persist in browser
   storage. A PRD's "no saving" means no saved work or progress; settings
   still persist.
5. **Exit.** A visible link back to the sandbox hub (`index.html`) or,
   when the sandbox has no hub, to the site picker (`../../index.html`),
   on the opening screen and in the menu.
   `scripts/check-back-links.mjs` checks this in the sandbox gate.
6. **Feedback.** Every action answers within 100 ms (sound, motion or a
   visible change). The state that the user needs is always visible: for
   example the score, the selection, or whether the work is saved.

### 4.2 A complete experience

- **A game** has a goal, rising challenge, visible progress, an end state
  with a summary screen, and a way to play again. A game with a score
  keeps a local best score.
- **A tool or application** lets the user do each of its main tasks from
  start to end. It has a clear state when it is empty, when it is busy
  and when an operation fails. It does not lose the user's work without
  a warning.
- **A product to watch or explore** has a purpose the user sees in the
  first ten seconds, an on-screen hint of what to try, and a reset.
- Features the PRD names are complete: no half-built menus, dead buttons,
  "coming soon" text or debug output.

### 4.3 Input and platform quality

- **Mouse-look uses the Pointer Lock API.** A click captures the mouse;
  `Esc` releases it and opens the menu.
- **Immersive products should consider pointer lock**, so the cursor does
  not get in the way. Menus show the normal cursor. The product also
  works without pointer lock.
- A product that runs in real time pauses when it loses focus (tab
  switch, window blur, pointer-lock exit), unless its PRD says it is
  meant to be watched.
- The product fills the window and follows a resize. A product that runs
  in real time offers full screen (`F`, or a button).
- Keyboard focus is visible, and every menu and dialog works with the
  keyboard alone.
- No errors or warnings in the browser console during normal use.
- Text is readable: high contrast and a minimum 14 px font size.

### 4.4 Definition of done

1. **The shell is tested** like any other behaviour: for example, menus
   open and close, Restart resets the state, settings persist across a
   reload.
2. **The product works end to end.** A user opens the product, uses
   every feature the PRD names, finishes or resets, and leaves.
3. **Functional tests prove it from the user's side.** They load the real
   product, use its controls and check what the user sees. They run in
   the gate. Tests of separate parts alone do not prove this.
4. **The product can be seen.** Each key screen (opening, main use,
   menu, help, settings, and each end state or main dialog) is in the
   product's capture plan,
   `docs/design/<product>.capture.json`. `scripts/capture-screens.mjs`
   follows the plan in a real browser and saves a picture of each screen
   at a desktop size and a phone size, with no page errors.
5. **Deferred work needs a real ticket.** Work moves out of scope only to
   an open ticket, named by its number. If no such ticket exists, the
   work is in scope now.
