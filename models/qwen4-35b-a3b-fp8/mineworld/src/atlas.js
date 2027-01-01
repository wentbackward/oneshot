// atlas.js — one canvas atlas holds every block face texture (ticket 304).
//
// All faces of all three block types live in this one canvas: grass top,
// grass side, dirt and stone, each a 16×16 pixel tile drawn in code and
// blitted at ×8 with smoothing off, so edges stay crisp. Every colour is
// derived from the token file's grass, dirt and stone channels; the numbers
// here are brightness factors, paint-time warmth multipliers and layout,
// never literal colours. The token hexes are pinned (ticket 304 review C):
// the warm afternoon mood is added at paint time by PAINT_WARMTH below,
// which shifts the grass tint toward yellow-green and the dirt tint toward
// orange-brown before the tiles are painted. A seeded PRNG keeps the atlas
// identical for a given world seed.

import { hexToRgb } from "./tokens.js";

export const TILE_SRC = 32; // pixels of art per tile
export const TILE_PX = 128; // atlas pixels per tile (x4 nearest-neighbour)
// Gutter of replicated edge pixels around every tile. Face UVs reach the
// tile rect exactly, so without a gutter the linear and mip filters blend
// half of the NEIGHBOURING tile's column into every face edge: a 1 px
// foreign-colour stripe on every block boundary, a strict per-block repeat
// (round-4, walk capture). Eight atlas pixels cover mip levels 0..3, which
// spans every distance the captures use.
export const GUTTER_PX = 8;
export const CELL_PX = TILE_PX + 2 * GUTTER_PX; // one guttered tile cell
export const ATLAS_PX = CELL_PX * 2; // a 2×2 atlas: 288×288

// Tile layout, top-left origin in cell indices.
const TILES = {
  grassTop: { col: 0, row: 0 },
  grassSide: { col: 1, row: 0 },
  dirt: { col: 0, row: 1 },
  stone: { col: 1, row: 1 },
};

// CanvasTexture uploads with flipY = true: canvas row 0 lands at v = 1.
// Convert a tile's painted rectangle (inside its guttered cell) to the UV
// rectangle a face maps onto.
function tileRect(tile) {
  const u0 = (tile.col * CELL_PX + GUTTER_PX) / ATLAS_PX;
  const u1 = (tile.col * CELL_PX + GUTTER_PX + TILE_PX) / ATLAS_PX;
  const v1 = 1 - (tile.row * CELL_PX + GUTTER_PX) / ATLAS_PX;
  const v0 = 1 - (tile.row * CELL_PX + GUTTER_PX + TILE_PX) / ATLAS_PX;
  return { u0, v0, u1, v1 };
}

export function atlasRects() {
  return {
    grassTop: tileRect(TILES.grassTop),
    grassSide: tileRect(TILES.grassSide),
    dirt: tileRect(TILES.dirt),
    stone: tileRect(TILES.stone),
  };
}

// The source pixel rectangle of one tile's painted art inside the atlas
// canvas (ticket 310): what a painter slices from. The rect spans the FULL
// painted tile, TILE_PX: buildAtlas blits the 16 px art upscaled ×8, so a
// TILE_SRC-sized rect reads only the top-left 2×2 texels blown up — the
// four-colour corner crop review round 2 caught on the hotbar icons
// (should-fix 1). The hotbar icons draw the very tiles the world wears,
// so the hotbar and the blocks can never drift apart — one art source,
// never two.
export function tilePixelRect(kind) {
  const tile = TILES[kind];
  if (!tile) throw new Error(`unknown atlas tile kind: ${kind}`);
  return { x: tile.col * CELL_PX + GUTTER_PX, y: tile.row * CELL_PX + GUTTER_PX, size: TILE_PX };
}

// Deterministic PRNG (mulberry32): the same seed always draws the same art.
function mulberry32(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

// Paint-time warmth (ticket 304, look findings 1 and 4): per-channel
// multipliers applied to the token-derived tints before painting. The
// tokens stay pinned; this is where the warm afternoon sits in the paint.
// Decision logged in docs/DECISIONS.md.
export const PAINT_WARMTH = {
  // Ticket 312 look round 5 (anti-oscillation directive): the reference
  // lawn (target-walk grassLit) reads hue 71 sat 0.82 val 0.60 and the
  // close-up floor hue 68; round 4 painted hue ~75. The red lift rises and
  // the blue cut deepens one step so the tile mean lands at or under the
  // sampled hue, still yellow-green and saturated (reference-match pins the
  // band). The old [1.35, 1.12, 0.5] readings live in atlas.test.
  grass: [1.45, 1.1, 0.45],
  // The sun token is a deep warm yellow: multiplied onto a neutral grey it
  // painted the lit stone face beige (ticket 312 carry-over, the cream
  // highlight). The dirt paint keeps the round-3 orange-brown (reference
  // cliff hue near 30 deg). Look round 5: the reference stone is a LIGHT
  // COOL grey (target-closeup stoneLit val 0.74 sat 0.03 hue 227, stoneShade
  // val 0.57 hue 220) while round 4 painted val 0.39 with cracks at 0.34 -
  // "dark charcoal with thick black squiggles". The stone coefficients rise
  // above 1 with the blue channel leading so the base sits cool and light;
  // the warm key then lifts the lit face into the reference highlight.
  // Round 6: the blue lead widened and the base lifted (0.96/1.0/1.14 read
  // the shaded face at lum 74, crushed under the reference's 0.57 val):
  // 1.08/1.10/1.20 keeps the base light enough that the shaded stone sits
  // above the readable floor while the lit face under the warm key lands
  // neutral like the reference stoneLit (183,184,188) instead of cream.
  // Round 7 (confirmed delta 5): the stone reads right, but the DIRT tile
  // still carries the round-3 orange. The reference lit dirt wall
  // (target-closeup dirtWallLit) reads 108,74,64 in sRGB, hue 14 sat 0.41 val
  // 0.42 — a dark brown with grain; the round-6 paint rendered hue 29 sat
  // 0.70 val 0.80, a saturated orange. The in-page albedo sweep showed the
  // hue rides the albedo LEVEL: a bright albedo under the pinned warm key
  // sits in the sRGB highlight crush, where the blue channel collapses and
  // the hue climbs to 38; darkening the tile toward the reference's val
  // takes the crush out and the hue with it. Blue holds up to the red
  // channel's share: brown, not orange. The in-page albedo sweep settled the
  // ratio: green down, blue well up against the red channel's share.
  dirt: [0.51, 0.38, 0.45],
  stone: [1.08, 1.1, 1.2],
};

// The stone tile's two named shade factors, exported so the test asserts the
// shipped numbers instead of regexing this source (review-312 r2 carry).
// Cracks paint at one soft shade under the base; the cell rims sit one soft
// shade dark against the lit plates. Both stay light: the reference cracks
// are thin LOW-CONTRAST grey cells, not black squiggles (round 4 sat at
// 0.34 and the judge rejected it). Pinned by reference-match.test.mjs.
export const STONE_CRACK_SHADE = 0.58;
export const STONE_RIM_SHADE = 0.78;

function warmTint(rgb, warmth) {
  return [clamp255(rgb[0] * warmth[0]), clamp255(rgb[1] * warmth[1]), clamp255(rgb[2] * warmth[2])];
}

// Paint one tile's pixels into a Uint8ClampedArray (RGBA, 16×16).
// palette holds the three scene colours ({ grass, dirt, stone }); each kind
// picks its own: the grass top and the grass cap are grass, the earth rows
// under the cap and the dirt tile are dirt, the stone tile is stone.
// Exported so the census test can check the side tile's colours (finding 1).
export function paintTile(kind, palette, rand) {
  const px = new Uint8ClampedArray(TILE_SRC * TILE_SRC * 4);
  const shade = (rgb, factor) => [
    clamp255(rgb[0] * factor),
    clamp255(rgb[1] * factor),
    clamp255(rgb[2] * factor),
  ];
  const put = (i, rgb) => {
    px[i * 4] = rgb[0];
    px[i * 4 + 1] = rgb[1];
    px[i * 4 + 2] = rgb[2];
    px[i * 4 + 3] = 255;
  };

  if (kind === "grassTop") {
    // Grass blades: even green base with flecks, plus eight blade clumps
    // a shade lighter or darker so one tile does not read as a single
    // repeated checker at close range (ticket 312). Look round 3 finding 8:
    // the clumps were the near field's "large soft blotches" — at ±16% over
    // three pixels they smeared into patches at capture scale — so they drop
    // to ±7% and the per-pixel fleck span widens to carry the grain at
    // pixel-cluster scale, the scale the reference lawn keeps.
    const clumps = [];
    for (let c = 0; c < 8; c++) {
      clumps.push({
        x: Math.floor(rand() * TILE_SRC),
        y: Math.floor(rand() * TILE_SRC),
        f: rand() < 0.5 ? 1.07 : 0.93,
      });
    }
    const clumpAt = (x, y) => {
      for (const cl of clumps) {
        const dx = Math.min(Math.abs(x - cl.x), TILE_SRC - Math.abs(x - cl.x));
        const dy = Math.min(Math.abs(y - cl.y), TILE_SRC - Math.abs(y - cl.y));
        if (dx <= 1 && dy <= 1) return cl.f;
      }
      return 1;
    };
    for (let y = 0; y < TILE_SRC; y++) {
      for (let x = 0; x < TILE_SRC; x++) {
        const i = y * TILE_SRC + x;
        let f = 0.78 + rand() * 0.44;
        // The reference lawn is a visible pixel mosaic: paired-pixel
        // checker plus wider swing than a flat blade field.
        if (((x >> 1) + (y >> 1)) & 1) f *= 1.05;
        const roll = rand();
        if (roll < 0.1) f *= 0.9;
        else if (roll < 0.18) f *= 1.08;
        put(i, shade(palette.grass, f * clumpAt(x, y)));
      }
    }
  } else if (kind === "grassSide") {
    // Earth with a grass cap (ticket 312 look round 3, findings 6 and 3).
    // The reference reads the cut as a BOLD grass band over the earth, not a
    // fringe: the cap runs nine to eleven rows of the thirty-two, drips at
    // the quarter columns and stops at row eleven so the earth census below
    // stays clean. Under every cap edge a two-row contact seam (half and
    // seven-tenths of the earth pixel) sits: the soft shadow line under each
    // tread lip the look rounds kept asking for, painted on the face where
    // the reference shows it instead of borrowed from vertex AO.
    for (let x = 0; x < TILE_SRC; x++) {
      let depth = 9 + Math.floor(rand() * 3);
      if (rand() < 0.25) depth += 1 + Math.floor(rand() * 2);
      depth = Math.min(depth, 11);
      for (let y = 0; y < TILE_SRC; y++) {
        const i = y * TILE_SRC + x;
        if (y < depth) {
          put(i, shade(palette.grass, 0.86 + rand() * 0.22));
        } else if (y === depth || y === depth + 1) {
          const c = dirtPixel(palette, rand);
          // Round 5: the contact seam softened. At 0.5/0.7 the seam rows mip
          // averaged into the near-black slits the round-4 judge read as
          // holes on the shaded slope; the reference keeps its cap seam a
          // soft shade, not a cut.
          const f = y === depth ? 0.62 : 0.78;
          put(i, [c[0] * f, c[1] * f, c[2] * f]);
        } else {
          put(i, dirtPixel(palette, rand));
        }
      }
    }
  } else if (kind === "dirt") {
    // Earth: brown base with dense pebbles, light pebble specks, rare
    // white grit and six soil clumps, at the reference's fine grain.
    // Round 6: the clumps were three-pixel squares, which at closeup scale
    // (a face spans the frame) read as pebble CLUSTERS against the
    // reference's salt-and-pepper. They shrink to single pixels and lose a
    // shade of contrast; the per-pixel jitter in dirtPixel carries the grain.
    const clumps = [];
    for (let c = 0; c < 6; c++) {
      clumps.push({
        x: Math.floor(rand() * TILE_SRC),
        y: Math.floor(rand() * TILE_SRC),
        f: rand() < 0.5 ? 1.08 : 0.92,
      });
    }
    for (let y = 0; y < TILE_SRC; y++) {
      for (let x = 0; x < TILE_SRC; x++) {
        let cf = 1;
        for (const cl of clumps) {
          if (x === cl.x && y === cl.y) cf = cl.f;
        }
        const c = dirtPixel(palette, rand);
        put(y * TILE_SRC + x, [clamp255(c[0] * cf), clamp255(c[1] * cf), clamp255(c[2] * cf)]);
      }
    }
  } else {
    // Stone: light cool-grey cobble. Nine wrapped cell seeds divide the tile
    // into rounded cells (toroidal distance, so the pattern wraps on every
    // face); the cracks are ONE pixel wide at low contrast (the reference's
    // thin polygonal cells) and the cell rims sit one soft shade dark, not
    // two (round 4: 0.34-black two-pixel mortar read as thick black
    // squiggles on dark charcoal).
    const seeds = [];
    for (let s = 0; s < 9; s++) {
      seeds.push({ x: rand() * TILE_SRC, y: rand() * TILE_SRC, f: 0.92 + rand() * 0.12 });
    }
    const cellOf = (x, y) => {
      let best = 0;
      let bestD = Infinity;
      let second = Infinity;
      for (let s = 0; s < seeds.length; s++) {
        const dx = Math.abs((((x - seeds[s].x) % TILE_SRC) + TILE_SRC * 1.5) % TILE_SRC - TILE_SRC / 2);
        const dy = Math.abs((((y - seeds[s].y) % TILE_SRC) + TILE_SRC * 1.5) % TILE_SRC - TILE_SRC / 2);
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          second = bestD;
          bestD = d;
          best = s;
        } else if (d < second) second = d;
      }
      return { cell: best, rim: second - bestD < 2.6 };
    };
    const cracked = new Set();
    const at = (x, y) =>
      (((y % TILE_SRC) + TILE_SRC) % TILE_SRC) * TILE_SRC + (((x % TILE_SRC) + TILE_SRC) % TILE_SRC);
    // Two vertical walks (one column per row) and one horizontal walk, each
    // jittering sideways; every walk closes on its own start column/row, so
    // a crack stays continuous where the tile repeats over the next face.
    for (let w = 0; w < 2; w++) {
      let x = Math.floor(rand() * TILE_SRC);
      const wrap = x;
      for (let y = 0; y < TILE_SRC; y++) {
        // Round 5: one pixel of crack, low contrast. Two pixels of mortar at
        // this tile scale read as thick squiggles at block scale; the
        // reference cracks are hairline polygonal cells.
        cracked.add(at(x, y));
        if (y < TILE_SRC - 1 && rand() < 0.45) x = (x + (rand() < 0.5 ? 1 : TILE_SRC - 1)) % TILE_SRC;
      }
      cracked.add(at(wrap, 0));
    }
    // Two horizontal walks: one per course of cobbles, so every cell row
    // meets its mortar. One walk left whole courses without a seam.
    for (let w = 0; w < 2; w++) {
      let y = Math.floor(rand() * TILE_SRC);
      const wrap = y;
      for (let x = 0; x < TILE_SRC; x++) {
        cracked.add(at(x, y));
        if (x < TILE_SRC - 1 && rand() < 0.45) y = (y + (rand() < 0.5 ? 1 : TILE_SRC - 1)) % TILE_SRC;
      }
      cracked.add(at(0, wrap));
    }
    for (let y = 0; y < TILE_SRC; y++) {
      for (let x = 0; x < TILE_SRC; x++) {
        const i = y * TILE_SRC + x;
        if (cracked.has(i)) {
          put(i, shade(palette.stone, STONE_CRACK_SHADE));
          continue;
        }
        const { cell, rim } = cellOf(x, y);
        let f = rim ? STONE_RIM_SHADE : seeds[cell].f;
        if (!rim && rand() < 0.06) f *= 1.14; // light speck on the plates
        put(i, shade(palette.stone, f));
      }
    }
  }
  return px;
}

// One dirt pixel of the earth rows: base brown with dark pebbles, light
// pebble specks and rare white grit, shared by the dirt tile and the
// grass-side cap so both earth surfaces read the same (ticket 312).
// Round 7 (confirmed delta 5): the reference lit wall keeps 39% of its
// pixels under 0.78 of the median with lumSd 53.1 — dense pebble grain.
// The round-6 grain was a +-10% base with sparse specks (tile lumSd 15.8,
// dark share near zero). Pebbles now carry 30% of the pixels at two
// contrast directions (nearly four pixels in ten), the base swings wider,
// so the face reads grain at capture scale instead of a flat wash.
function dirtPixel(palette, rand) {
  const roll = rand();
  let f;
  // Round 7 (confirmed delta 5): the reference cliff face carries dense
  // pebble grain (sample-reference dirtWallLit darkShare 0.39); the round-6
  // paint rendered 0.00-0.08 dark pixels under the key. The dark band widens
  // and deepens, the light band and base swing widen with it: grain the eye
  // and the mip-filtered capture both read.
  if (roll < 0.34) f = 0.3 + rand() * 0.06; // dark pebble
  else if (roll < 0.42) f = 1.02 + rand() * 0.06; // light pebble
  else if (roll < 0.44) return [204, 176, 118]; // warm grit speck
  else f = 0.8 + rand() * 0.3; // base swing
  // Per-pixel hue jitter: the reference cliff face mixes yellow, orange
  // and dark earth pixels, not one tint at three brightnesses.
  return [
    clamp255(palette.dirt[0] * f),
    clamp255(palette.dirt[1] * f * (0.92 + rand() * 0.2)),
    clamp255(palette.dirt[2] * f * (0.8 + rand() * 0.35)),
  ];
}

// Build the atlas canvas and the UV rectangles the box faces map onto.
export function buildAtlas(tokens, seed) {
  const palette = {
    grass: warmTint(hexToRgb(tokens["--color-grass"]), PAINT_WARMTH.grass),
    dirt: warmTint(hexToRgb(tokens["--color-dirt"]), PAINT_WARMTH.dirt),
    stone: warmTint(hexToRgb(tokens["--color-stone"]), PAINT_WARMTH.stone),
  };

  const canvas = document.createElement("canvas");
  canvas.width = ATLAS_PX;
  canvas.height = ATLAS_PX;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;

  const art = document.createElement("canvas");
  art.width = TILE_SRC;
  art.height = TILE_SRC;
  const artCtx = art.getContext("2d");

  for (const [kind, tile] of Object.entries(TILES)) {
    const rand = mulberry32(seed * 7919 + tile.col * 31 + tile.row * 7 + kind.length);
    artCtx.putImageData(new ImageData(paintTile(kind, palette, rand), TILE_SRC, TILE_SRC), 0, 0);
    const x = tile.col * CELL_PX + GUTTER_PX;
    const y = tile.row * CELL_PX + GUTTER_PX;
    ctx.drawImage(art, 0, 0, TILE_SRC, TILE_SRC, x, y, TILE_PX, TILE_PX);
    // Replicate the four edges (and corners) into the gutter: the blend at
    // a face edge then reads the tile's own colour, never a neighbour's.
    const g = GUTTER_PX;
    ctx.drawImage(art, 0, 0, TILE_SRC, 1, x, y - g, TILE_PX, g); // top
    ctx.drawImage(art, 0, TILE_SRC - 1, TILE_SRC, 1, x, y + TILE_PX, TILE_PX, g); // bottom
    ctx.drawImage(art, 0, 0, 1, TILE_SRC, x - g, y, g, TILE_PX); // left
    ctx.drawImage(art, TILE_SRC - 1, 0, 1, TILE_SRC, x + TILE_PX, y, g, TILE_PX); // right
    ctx.drawImage(art, 0, 0, 1, 1, x - g, y - g, g, g); // corners
    ctx.drawImage(art, TILE_SRC - 1, 0, 1, 1, x + TILE_PX, y - g, g, g);
    ctx.drawImage(art, 0, TILE_SRC - 1, 1, 1, x - g, y + TILE_PX, g, g);
    ctx.drawImage(art, TILE_SRC - 1, TILE_SRC - 1, 1, 1, x + TILE_PX, y + TILE_PX, g, g);
  }
  return { canvas, rects: atlasRects() };
}
