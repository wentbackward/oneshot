# Design guide

This guide is a shared, read-only input, like `STANDARDS.md`. The
standards say what must be true of every product (`STANDARDS.md` §2).
This guide is advice: methods, options and reasons that help you reach a
good result. Nothing in it is a rule, and it does not choose a style for
you. Use as much of it as the product needs.

Read only the files your task needs.

| File | Read it when |
|---|---|
| `direction.md` | you choose the look, motion and sound of a product |
| `tokens.md` | you create or change the token file |
| `motion.md` | anything moves or gives feedback |
| `sound.md` | the product makes any sound |
| `2d.md` | you draw with DOM, CSS, SVG or Canvas 2D |
| `3d.md` | you draw a 3D scene (three.js code: `.pi/skills/threejs-oneshot/SKILL.md`) |
| `references/` | you compare captures with the images your PRD names (one folder per product; the `look` stage does this) |
| `ui.md` | you build menus, forms, tables or a business application |
| `review.md` | you check a screen, or review another agent's work |

## The method

The same six steps work for a game, an ambient scene, a tool and a
business application.

1. **Brief.** Decide who the product is for, the mood, one reference
   world and what the product is not (`direction.md`).
2. **Tokens.** Turn the brief into named values: colours, type sizes,
   spacing, durations, easing, sound levels (`tokens.md`).
3. **Reference screen.** Build one real screen with the real tokens
   before the feature work. Look at it. Change the tokens until the
   screen fits the brief.
4. **Build on the tokens.** Every later screen and sound takes its values
   from the token file. Write no loose value.
5. **Look and listen.** Open the real product in a real browser. Capture
   each key screen (`scripts/capture-screens.mjs`). Compare each picture
   with the brief and the reference screen (`review.md`). Fix what
   differs.
6. **Repeat step 5** after each change to the look or the sound.

Step 5 is the step that most improves the result. A product that no one
looked at is never good.

## Sources of open-licensed media

When code cannot give the result, these sources have media with
licences that `STANDARDS.md` §3 accepts. Check the licence of each file.

- Images, sprites and models: Kenney, OpenGameArt, Poly Haven.
- Icons: game-icons.net, Lucide, Tabler Icons.
- Fonts: Google Fonts (download the files into the sandbox).
- Sounds: Freesound (CC0 or CC BY files only).

## Three rules that prevent most problems

- **Decide once, in one place.** One direction, one set of tokens.
- **Fewer things, used consistently.** A small palette, two font
  families, one easing family and one family of sounds look and sound
  designed. Many unrelated choices look accidental.
- **Contrast makes meaning.** The thing the user must see or hear first
  is the strongest. Everything else is quieter.
