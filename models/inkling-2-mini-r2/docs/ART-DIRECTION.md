# 2048 — Art direction (code-drawn, no image assets)

Style, palette, anchors and animation direction for the 2048 product. It is
written before any visual work (STANDARDS.md §2); per the no-image-assets
decision in `docs/DECISIONS.md`, no asset-forge staging and no §3 HITL
approval is needed — the look is CSS/DOM code, exactly as the PRD's §6
expects ("a CSS/DOM board with animations and no images").

## Style

- **Style: `pixel`.** Crisp, flat-colour, hard-edged — geometric tiles and a
  geometric shell, not painted illustration. A pixel look is achievable
  entirely in code (flat hex fills, hard 2 px edges, no gradients, no blur);
  it also keeps every future asset, if one is ever added, on the same
  palette.
- **Concept line (world and mood):** a quiet dark arcade cabinet at dusk —
  a calm, deep-navy board where warm golden tiles glow, growing brighter and
  more saturated as they merge, so the player watches the numbers light up
  and swallow the dark.

## Palette (single named palette — no selectable themes)

Named `Gilded Depth`. Every colour the code or CSS may use lives here;
states (empty cells, win, game over) reuse these, not new hexes.

| Token | Hex | Job |
|---|---|---|
| `background` | `#0b1220` | Page backdrop — the darkest surface, recedes hardest |
| `board` | `#141f30` | Board surface — slightly lighter than the backdrop |
| `cell` | `#1c2940` | Empty cell on the board — a faint step from the surface |
| `ink` | `#eef4fb` | Primary text on dark surfaces; the lit face of text on tiles |
| `dim` | `#8fa3bd` | Secondary text, captions, hints |
| `accent` | `#ffd166` | The win tile and highlights — the loudest gold, reserved |
| `inkDark` | `#16233a` | Text on light tiles (2–8) — dark ink on the light face |
| tile `2` | `#f6e7c8` | Soft cream — dimmest tile, lowest contrast step |
| tile `4` | `#f2cf7e` | Light gold |
| tile `8` | `#f0a95e` | Amber |
| tile `16` | `#ec7f49` | Warm orange |
| tile `32` | `#e2574c` | Coral red |
| tile `64` | `#d23f63` | Rose red |
| tile `128` | `#b14fc4` | Violet |
| tile `256` | `#7f63d8` | Purple |
| tile `512` | `#4f7ed8` | Blue |
| tile `1024` | `#3fc4b8` | Teal |
| tile `2048` | `#ffd166` | Gold — the win tile, the single loudest colour |
| tile `4096` | `#ffffff` | Near-white — the board's highest tier |
| tile `8192` | `#ffffff` | Same white with the top-most hard outline (shared fill) |
| tile `16384+` | `#ffffff` | Same white; outline carries the tier distinction |

(18 distinct hexes across 21 named rows — the 4096/8192/16384+ tiers share the white fill.)

### Contrast plan (board recedes, tiles pop; contrast ramp by magnitude)

- **Background → board → cell** step down in luminance by exactly one flat
  step (`#0b1220` → `#141f30` → `#1c2940`): the dark surfaces recede one
  step at a time, so the board never reads as a flat black hole but never
  competes with the tiles.
- **Every tile pops.** Tiles are all far lighter than the board (warm
  cream/gold/orange/white against `#141f30`); the dimmest (`#f6e7c8`) sits
  above 8:1 on the board. The ramp is **luminance ascending by magnitude**:
  `2 < 4 < 8 < …` — higher magnitude, brighter and more saturated — so the
  highest tile on the board is always the most visually dominant.
- **Win tier outranks everything.** `2048` is `#ffd166` — the same gold as
  `accent`, the single loudest colour in the palette — and 4096+ collapses
  into near-white with a brighter hard outline. The 2048 tile therefore
  reads as a trophy, not just another step.
- **Text on tiles** flips by luminance: `inkDark` (`#16233a`) on the light
  tiles (2–8), `ink` (`#eef4fb`) on the saturated/darker tiles (16+).
  `inkDark` on `#f6e7c8` is > 10:1; `ink` on `#ec7f49` and darker is > 4.5:1
  throughout the ramp.

## Consistency anchors

- **Light direction:** top-left. The hard outline is a 2 px darker shade of
  the tile, shifted 2 px down-right (bottom edge darker, top-left edge
  carries the faint light step); the cell state shows the same 2 px inset
  outline in `#1c2940`, never a gradient.
- **Outline policy:** hard 2 px outline on every tile and every control;
  2 px radius or none on the tile face (keep `border-radius` ≤ 4 px so the
  pixel look survives); **no drop shadows, no blurs, no gradients** — ever.
- **Detail level:** one flat colour per tile, one number, hard edges.
  Secondary detail (the cell inset, the win glow) is limited to the flat
  outline; nothing decorative is added on top.

## Animation direction (code-drawn, driven by CSS transitions)

All animation lives on the DOM layer; the engine never measures pixels.
Frame counts assume 60 fps (`1 frame ≈ 16.7 ms`).

| Element | What moves | How | Frames | Cadence | Easing |
|---|---|---|---|---|---|
| **Tile spawn** | A new tile node, entering a cell | Scale `0.3 → 1.0` + opacity `0 → 1`, eased to rest | ~9 (150 ms) | Single, once per spawned tile | `ease-out-back` (slight overshoot, then settles) |
| **Tile slide** | The tile node from its old cell to its new cell | `transform: translate` along the direction; duration fixed regardless of distance | ~10 (160 ms) | Once per move; slides of the same move start together | `ease-out-cubic` |
| **Merge pop** | The merged tile node, at the end of the slide | Scale `1.0 → 1.18 → 1.0` | ~7 (120 ms) | Once per merge, starting on the frame the slide lands | `ease-out-cubic` in, `ease-in-out` out |

Notes:
- Slide starts at the same instant for every tile in the move; the merge pop
  is attached to the merged tile's slide-landing, so no pop fires before its
  slide.
- A fresh 2/4 drawn after a move is a spawn like any other: it enters after
  the move's slides settle (staggered no more than one frame).
- The win tile can flash `accent` (no new motion); game over reuses `dim`/`ink`.

## Asset list: none (code-drawn)

No image assets, frames or icon sheets are produced or staged. Every visual
element (board, cells, tiles, text, animations) is CSS/DOM. The asset-forge
toolchain is **not** used and no §3 HITL staging exists for this product; a
textured or pixel-art upgrade is a new ticket (see `docs/DECISIONS.md`).
