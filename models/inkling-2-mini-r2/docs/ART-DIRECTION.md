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
| `board` | `#141f30` | Board surface — one step lighter than the backdrop |
| `cell` | `#1c2940` | Empty cell — one step lighter than the surface |
| `ink` | `#eef4fb` | Text on dark surfaces (titles, menus, captions) |
| `dim` | `#8fa3bd` | Secondary text, captions, hints |
| `accent` | `#ffd166` | The win tile and highlights — the loudest gold, reserved |
| `inkDark` | `#16233a` | Text on every light tile (2–1024) — dark ink on the light face |
| tile `2` | `#f6e7c8` | Soft cream — dimmest tile |
| tile `4` | `#f2d07e` | Light gold |
| tile `8` | `#f0b35e` | Amber |
| tile `16` | `#f09a4d` | Warm orange |
| tile `32` | `#ee7528` | Burnt orange — the hottest warm tier |
| tile `64` | `#2e9e89` | Deep teal — the first high-tier tile |
| tile `128` | `#37b18f` | Teal |
| tile `256` | `#3ec4a0` | Bright teal |
| tile `512` | `#28c9bd` | Teal |
| tile `1024` | `#5ad6b4` | Bright mint — the highest teal tier |
| tile `2048` | `#ffd166` | Gold — the win tile, the single loudest tier |
| tile `4096+` | `#ffffff` | Near-white — the board's highest tier |

(18 distinct hexes across 19 named rows — the palette ships 19 rows, with the
peak white shared across 4096/8192/16384+.)

### Contrast plan (board recedes, tiles pop)

- **Surfaces recede in flat steps:** background `#0b1220` → board `#141f30`
  → empty cell `#1c2940`, each one faint step lighter (L 0.006 → 0.013 → 0.022), so the page is never a flat hole and never competes with tiles
  below the 4.5:1 threshold the tiles clear.
- **Warm band (2–32)**: cream → gold → amber → orange → burnt orange.
  Contrast vs the board declines 13.5:1 → 11.1 → 8.9 → 7.4 → 5.7 as the tier
  heats up — the higher tiers stay warm, hot and identical in kind, so the
  low tiers stay calm.
- **Teal high band (64–1024):** deep teal → bright mint, luminance and
  contrast vs the board ascend together 5.0 → 6.2 → 7.6 → 8.0 → 9.2 as the
  tier grows — the high tiles are visually louder than the warm band, and
  the teal/amber hue break makes the band boundary unmistakable.
- **The 2048 win gold** (`#ffd166`, 11.5:1 on the board) is the single loudest
  tier in the 2–2048 range: louder than any teal tier (peak 9.2:1 at 1024)
  and its warm-band cousins (burnt orange, 5.7:1), so the moment a 2048 first
  appears, the trophy reads instantly off the settled board. 4096+ (white,
  16.6:1) is the deliberate outlier above it, keeping the same hard 2 px
  top-left light lip shared by every tile.
- **Text on tiles** is dark ink (`#16233a`) throughout the light warm band
  and teal band (4.8:1 at 64, 8.8:1 at 1024 — every tier passes 4.5:1, verified
  per-tier); white ink is used only on dark surfaces. The
  text color never flips by tier — one rule, deterministic, easy to audit.
- Contrast measured against the cell (`#1c2940`): warm band 11.9 → 5.0,
  teal band 4.4 → 8.1, gold 10.1, white 14.6.

All ratios above are computed (WCAG relative luminance, `#141f30`/`#1c2940`
against the tier hexes) — not estimated.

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
