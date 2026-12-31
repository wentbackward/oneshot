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

export const TILE_SRC = 16; // pixels of art per tile
export const TILE_PX = 128; // atlas pixels per tile (×8 nearest-neighbour)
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
  grass: [1.1, 1.02, 0.8], // toward yellow-green
  // Round 3 (fix 4): 1.16 on the red channel pushed lit dirt faces to
  // salmon-pink (measured hue 14-20 deg on the round-3 captures). 1.06 /
  // 0.99 / 0.78 keeps the orange-brown direction at a paint hue near 30 deg,
  // inside the reference band of 20-30 deg, while the grass win stays.
  dirt: [1.06, 0.99, 0.78],
  stone: [1, 1, 1], // the stone reads cool in the references
};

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
    // Grass blades: mostly even green, sparse darker and lighter flecks.
    for (let i = 0; i < TILE_SRC * TILE_SRC; i++) {
      let f = 0.9 + rand() * 0.2;
      const roll = rand();
      if (roll < 0.14) f *= 0.8;
      else if (roll < 0.2) f *= 1.14;
      put(i, shade(palette.grass, f));
    }
  } else if (kind === "grassSide") {
    // Earth with a grass cap: each column overhangs 3–5 rows, some blades
    // hang one row deeper. Canvas row 0 is the top of the block face. The
    // earth rows below the cap carry the dirt colour, never the grass one
    // (review finding 1: the old tile closed over grass for the whole tile).
    for (let x = 0; x < TILE_SRC; x++) {
      const depth = 3 + Math.floor(rand() * 3);
      for (let y = 0; y < TILE_SRC; y++) {
        const i = y * TILE_SRC + x;
        const isGrass = y < depth || (y === depth && rand() < 0.3);
        if (isGrass) {
          put(i, shade(palette.grass, 0.86 + rand() * 0.22));
        } else {
          let f = 0.9 + rand() * 0.2;
          const roll = rand();
          if (roll < 0.08) f *= 0.8; // dark pebble
          else if (roll < 0.14) f *= 1.24; // light pebble speck (fix 6)
          put(i, shade(palette.dirt, f));
        }
      }
    }
  } else if (kind === "dirt") {
    // Earth: even brown with dark pebbles and light pebble specks. The
    // light specks came back in round 3 (fix 6): the warmth pass had
    // flattened them to 1.15, too faint to read at capture distance.
    for (let i = 0; i < TILE_SRC * TILE_SRC; i++) {
      let f = 0.9 + rand() * 0.2;
      const roll = rand();
      if (roll < 0.08) f *= 0.78;
      else if (roll < 0.14) f *= 1.24;
      put(i, shade(palette.dirt, f));
    }
  } else {
    // Stone: grey plates divided by CONNECTED dark crack veins. Round-4
    // residual 3: speckle alone read plain beside the reference
    // cracked-pebble stone, so three walks cross the tile (two down, one
    // across) and each wraps in its own column/row, which keeps the vein
    // continuous when the tile repeats over a block face. A half-width
    // shoulder darkens the plate edges beside a vein so the plates read as
    // separate facets; the plate interiors carry the light specks.
    const cracked = new Set();
    const shoulder = new Set();
    const at = (x, y) => {
      const wx = ((x % TILE_SRC) + TILE_SRC) % TILE_SRC;
      const wy = ((y % TILE_SRC) + TILE_SRC) % TILE_SRC;
      return wy * TILE_SRC + wx;
    };
    // Two vertical walks (one column per row) and one horizontal walk (one
    // row per column), each jittering sideways as it goes. Every walk closes
    // on its own start column/row, so the vein stays continuous where the
    // tile repeats over the next block face.
    const verticals = [];
    for (let w = 0; w < 2; w++) {
      let x = Math.floor(rand() * TILE_SRC);
      const wrap = x;
      const col = new Array(TILE_SRC);
      for (let y = 0; y < TILE_SRC; y++) {
        col[y] = x;
        if (y < TILE_SRC - 1 && rand() < 0.45) x = (x + (rand() < 0.5 ? 1 : TILE_SRC - 1)) % TILE_SRC;
      }
      col[TILE_SRC - 1] = wrap; // close the wrap: stacked faces stay cracked
      verticals.push(col);
    }
    const horizontal = new Array(TILE_SRC);
    {
      let y = Math.floor(rand() * TILE_SRC);
      const wrap = y;
      for (let x = 0; x < TILE_SRC; x++) {
        horizontal[x] = y;
        if (x < TILE_SRC - 1 && rand() < 0.45) y = (y + (rand() < 0.5 ? 1 : TILE_SRC - 1)) % TILE_SRC;
      }
      horizontal[TILE_SRC - 1] = wrap;
    }
    for (const col of verticals) {
      for (let y = 0; y < TILE_SRC; y++) cracked.add(at(col[y], y));
    }
    for (let x = 0; x < TILE_SRC; x++) cracked.add(at(x, horizontal[x]));
    for (const i of cracked) {
      const x = i % TILE_SRC;
      const y = (i - x) / TILE_SRC;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = at(x + dx, y + dy);
        if (!cracked.has(j) && rand() < 0.5) shoulder.add(j);
      }
    }
    for (let i = 0; i < TILE_SRC * TILE_SRC; i++) {
      let f;
      if (cracked.has(i)) f = 0.6;
      else if (shoulder.has(i)) f = 0.8;
      else {
        f = 0.96 + rand() * 0.1;
        if (rand() < 0.05) f *= 1.18; // light speck on the plates
      }
      put(i, shade(palette.stone, f));
    }
  }
  return px;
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