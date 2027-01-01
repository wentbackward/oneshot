// atlas.test.mjs — ticket #304 review finding 1: the grass side tile must
// paint its earth rows with the DIRT colour, not with the grass colour.
// The old tile closed over base = grass for the whole tile, so every grass
// side in the world read as pure green.
//
// Pure Node, no browser: paintTile draws pixel arrays with no DOM, so the
// colour census runs in milliseconds. The colours come from the product's
// own token file (parsed here, never hardcoded); the PRNG is inlined so the
// census is deterministic. Run from the sandbox folder:
//   node tests/atlas.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import * as atlas from "../mineworld/src/atlas.js";
import * as mesher from "../mineworld/src/mesher.js";
import { GRASS, DIRT, STONE } from "../mineworld/src/world.js";

const TILE = atlas.TILE_SRC; // pixels of art per tile, read from the product module

// Deterministic PRNG (same recipe as the product's, inlined so the test
// does not depend on the module's internals beyond paintTile itself).
function mulberry32(seed) {
  let a = seed | 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The palette the product builds from its tokens: one entry per colour the
// tiles may use. Parsed from tokens.css so the test states the product's
// own values, never its own literals.
async function tokenPalette() {
  const file = path.join(import.meta.dirname, "..", "mineworld", "style", "tokens.css");
  const css = await readFile(file, "utf8");
  const grab = (name) => {
    const m = css.match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})`));
    assert.ok(m, `token ${name} missing from tokens.css`);
    const n = parseInt(m[1].slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  return { grass: grab("--color-grass"), dirt: grab("--color-dirt"), stone: grab("--color-stone") };
}

// Channel-order classifications, loose enough for the shading factors the
// painter applies (0.72..1.16) but strict enough to tell the three hues:
// greenish = grass (g leads), brownish = dirt (r > g > b), greyish = stone.
const greenish = ([r, g, b]) => g > r && g > b;
const brownish = ([r, g, b]) => r > g && g > b;
const greyish = ([r, g, b]) => {
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  return hi - lo <= 0.2 * hi;
};

const pixelAt = (px, x, y) => [px[y * TILE * 4 + x * 4], px[y * TILE * 4 + x * 4 + 1], px[y * TILE * 4 + x * 4 + 2]];
const rows = (px, from, to) => {
  const out = [];
  for (let y = from; y < to; y++) for (let x = 0; x < TILE; x++) out.push(pixelAt(px, x, y));
  return out;
};
const share = (pixels, classify) => pixels.filter(classify).length / pixels.length;

test("atlas: the grass side tile paints earth below the grass cap, not grass", async () => {
  assert.equal(typeof atlas.paintTile, "function", "atlas.js must export paintTile(kind, palette, rand)");
  const palette = await tokenPalette();
  const px = atlas.paintTile("grassSide", palette, mulberry32(304));

  // The cap: the top rows are grass green (the cap runs nine to eleven rows
  // deep with the ticket-312 drip, so rows 0..2 are always inside it).
  const capShare = share(rows(px, 0, 3), greenish);
  assert.ok(capShare >= 0.9, `grass cap missing: only ${(capShare * 100).toFixed(0)}% green in rows 0..2`);

  // The earth: every pixel below the deepest drip (row 10) is dirt brown.
  // This is the exact regression of finding 1: the old tile painted these
  // rows green (lower-half census: greenish 128/128, brownish 0/128).
  const earth = rows(px, 12, TILE);
  const brownShare = share(earth, brownish);
  const greenShare = share(earth, greenish);
  assert.ok(brownShare >= 0.95, `earth rows not dirt: only ${(brownShare * 100).toFixed(0)}% brownish`);
  assert.equal(greenShare, 0, `earth rows still green: ${greenShare * earth.length} of ${earth.length} pixels`);
});

test("atlas: grass top, dirt and stone tiles each paint their own hue", async () => {
  assert.equal(typeof atlas.paintTile, "function", "atlas.js must export paintTile(kind, palette, rand)");
  const palette = await tokenPalette();
  const all = (kind) => rows(atlas.paintTile(kind, palette, mulberry32(7)), 0, TILE);

  assert.ok(share(all("grassTop"), greenish) >= 0.95, "grassTop tile is not grass green");
  assert.ok(share(all("dirt"), brownish) >= 0.95, "dirt tile is not dirt brown");
  assert.ok(share(all("stone"), greyish) >= 0.95, "stone tile is not stone grey");
});

// Review round 2, look 12/13: the pale and pinkish faces were blamed on
// faces sampling outside the painted tiles. This census pins the other
// half of that claim: every face of every box type maps its four UVs onto
// exactly one painted tile rectangle, inside the unit square. (The atlas
// is a 2x2 grid that covers the whole canvas, so a rect inside the unit
// square is inside a painted tile by construction.)
test("atlas: every box face maps its UVs inside one painted tile, never outside", async () => {
  assert.equal(
    typeof mesher.applyAtlasUVs,
    "function",
    "mesher.js must export applyAtlasUVs(geometry, rects, type)",
  );
  // The committed vendor copy, the same file mesher.js imports and the
  // browser import map serves: the gate checkout has no node_modules.
  const THREE = await import("../vendor/three-0.187.0/build/three.module.js");
  const rects = atlas.atlasRects();
  const painted = Object.values(rects);
  for (const [name, type] of [["grass", GRASS], ["dirt", DIRT], ["stone", STONE]]) {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    mesher.applyAtlasUVs(geometry, rects, type);
    const uv = geometry.attributes.uv;
    assert.equal(uv.count, 24);
    for (let face = 0; face < 6; face++) {
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (let i = face * 4; i < face * 4 + 4; i++) {
        const u = uv.getX(i);
        const v = uv.getY(i);
        assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1, `${name} face ${face} escapes the unit square: (${u}, ${v})`);
        u0 = Math.min(u0, u); u1 = Math.max(u1, u);
        v0 = Math.min(v0, v); v1 = Math.max(v1, v);
      }
      const inside = painted.some((r) =>
        Math.abs(r.u0 - u0) < 1e-6 && Math.abs(r.u1 - u1) < 1e-6 &&
        Math.abs(r.v0 - v0) < 1e-6 && Math.abs(r.v1 - v1) < 1e-6,
      );
      assert.ok(inside, `${name} face ${face} spans (${u0},${v0})-(${u1},${v1}), which is not one painted tile rect`);
    }
    geometry.dispose();
  }
});
// Ticket #312 look round 2 finding 7: the lawn tops sit duller and darker
// than the reference's warm yellow-green turf. Measured against
// design/references/mineworld/target-walk.jpg the turf mean reads hue 69-75
// deg, saturation near 0.8 and value near 0.6: yellow-green, saturated and
// bright, not the cool mid green a low blue channel leaves behind. The test
// pins the painted tile in that band, so the paint warmth can drift no more
// than the reference allows. Pure node: paintTile draws pixel arrays.
test("atlas: the grass top tile paints the reference's warm yellow-green turf", async () => {
  const tokens = await tokenPalette();
  const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  const palette = {
    grass: tokens.grass.map((v, i) => clamp255(v * atlas.PAINT_WARMTH.grass[i])),
    dirt: tokens.dirt.map((v, i) => clamp255(v * atlas.PAINT_WARMTH.dirt[i])),
    stone: tokens.stone.map((v, i) => clamp255(v * atlas.PAINT_WARMTH.stone[i])),
  };
  const px = atlas.paintTile("grassTop", palette, mulberry32(12345));
  let r = 0, g = 0, b = 0;
  const n = TILE * TILE;
  for (let i = 0; i < n; i++) {
    r += px[i * 4];
    g += px[i * 4 + 1];
    b += px[i * 4 + 2];
  }
  r /= n;
  g /= n;
  b /= n;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const df = mx - mn || 1;
  const hue = mx === g ? 60 * ((b - r) / df + 2) : mx === r ? 60 * ((g - b) / df) : 60 * ((r - g) / df + 4);
  const sat = df / mx;
  const val = mx / 255;
  assert.ok(hue >= 62 && hue <= 82, `grass tile hue ${hue.toFixed(1)} deg outside the 62-82 yellow-green band`);
  assert.ok(sat >= 0.68, `grass tile saturation ${sat.toFixed(2)}: the turf reads dull, not the reference's saturated green`);
  assert.ok(val >= 0.55, `grass tile value ${val.toFixed(2)}: the turf reads darker than the reference lawn`);
});
