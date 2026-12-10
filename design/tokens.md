# Tokens

A token is a named design value. The token file is the only place where
design values are written. This makes the look consistent, and it makes a
later change of the look a change to one file.

## Format

Use the form that fits the product. All of these are good:

- CSS custom properties in one stylesheet (`--color-surface: #1c2940;`),
- one JS or TS module that exports a frozen object,
- one JSON file that a build step turns into CSS and code.

One source only. When CSS and script both need a value, generate one
from the other, or read the CSS property from script. Do not keep two
lists by hand.

## Name by role, not by value

Use names that say what the value is for: `color-surface`,
`color-text`, `color-danger`, `space-2`, `duration-fast`. Do not use
names that say what it is: `dark-blue`, `12px`. A role name stays true
when the theme changes.

## The set

**Colour**

- 2 or 3 surface colours (background, panel, raised panel).
- 2 text colours (normal, quiet).
- 1 accent, used rarely: the one thing that must draw the eye.
- State colours as the product needs: success, warning, danger.
- Product colours: pieces, teams, biomes, chart series.
- Build a palette from one or two hues. Make steps in lightness. Colours
  that share a hue family look related. Avoid pure black and pure white:
  a slightly tinted dark and light look more natural.
- A useful split: about 60% dominant colour, 30% supporting, 10% accent.

**Contrast**

- Normal text on its background: a contrast ratio of at least 4.5:1.
- Large text (24 px and more) and important shapes: at least 3:1.
- You can let the gate check your pairs. Write them in
  `docs/design/<product>.md`, one per line, in this form.
  `scripts/check-design.mjs` computes the ratio of each line:

  ```
  - contrast: #e8eef7 on #0b1220
  - contrast: #ffd166 on #141f30 (large)
  ```

- Pieces the user acts on must stand out from the background by
  lightness, not only by hue. Some users do not see hue differences.

**Type**

- Two families at most: one for titles, one for reading.
- A scale with a fixed ratio, for example 14, 16, 20, 25, 31, 39 px
  (ratio 1.25). Use only sizes from the scale. The minimum is 14 px.
- Two or three weights.
- Numbers that change (score, timer, table columns) use tabular figures
  (`font-variant-numeric: tabular-nums`), so the text does not shake.

**Space and shape**

- One spacing scale from a base of 4 px: 4, 8, 12, 16, 24, 32, 48, 64.
  Use only these steps for margins, gaps and padding.
- One or two corner radii. One border width. One shadow style, or none.

**Motion**

- Durations: fast (about 100 ms), normal (about 200 ms), slow (about
  400 ms).
- One or two easing curves. See `motion.md`.

**Sound**

- A master level and one level for each group: effects, ambience, music.
- The base note or scale of the cues. See `sound.md`.

## Themes

A theme is a second set of values for the same token names. Code never
asks "which theme is active?" to choose a colour. Code reads the token;
the theme changes the value of the token.

## The check

A check keeps the token file the only source: let the sandbox gate fail
when a colour is written outside it. Write this check for your product's own source layout (for
example: search the source files for `#rgb`, `#rrggbb`, `rgb(` and
`hsl(` outside the token file) and add it to `checks.json`.
