// stillwater/src/colour.js — the terrain colour ramp (STILLWATER PRD, "Terrain").
//
// A pure ES module: no three.js, no CDN. It imports the waterLevel token for
// the sand band and the position band from height.js, so the ramp and the
// ground always agree.
//
// The named ramp constants below are the ONE declared exception to the
// one-place colour rule (recorded in docs/DECISIONS.md): the terrain ramp
// palette, written as 0-1 float triplets so no hex literal enters the tree.

import { tokens } from './design/tokens.js';
import { bandNoise, patchNoise, warpDistance } from './height.js';
import { smooth } from './smooth.js';

const { waterLevel } = tokens;

export const SAND = [0.6, 0.52, 0.28]; // fix round 2 finding 3: dry-grass earth, not pale sand — the round-12 lift made the ring the brightest area in the frame
export const SAND_WET = [0.4, 0.32, 0.19]; // the damp trough tone of the shore grain; pairs with SAND so the band breaks into dry crests and wet troughs instead of one flat fill
export const GRASS_LOW = [0.13, 0.26, 0.1]; // deep green: shadow slopes read green
export const GRASS_HIGH = [0.34, 0.44, 0.16];
export const DEEP_HOLLOW = [0.1, 0.33, 0.09]; // round 7: lifted a step — the shaded hollows keep the bowl's relief at dusk; round 13: lifted again with the hollow shade so the floor keeps its lifted value UNDER the shade
export const HOLLOW_MID = [0.22, 0.52, 0.15]; // round 7: lifted a step — the second hollow green reads in shade; round 13: lifted with the shade
export const DRY_GRASS = [0.55, 0.47, 0.22]; // dry gold on the tops
export const DIRT = [0.4, 0.27, 0.16];
export const STONE = [0.45, 0.42, 0.33]; // round 5: warm stone; the old grey ROCK read as a smudge
// Fix round 283 (look 7): the dried-olive lean the mid-band floor carries at
// distance — a green-DOMINANT dry tone with the green channel's own value
// kept close to the meadow greens, so the stripe reads varied and dry
// without losing the green lead or compressing the slope-ramp separation the
// ramp pins hold at every sample.
export const FLOOR_DRY = [0.38, 0.47, 0.16];

// Shore-band geometry (look review round 3, narrowed round 5). A hard
// threshold on the 2 m terrain lattice stepped the sand factor 0.81 in one
// cell: a stair-stepped patch up close and a hard-edged pale band across the
// phone frame. The band is a soft ramp: a small core at the water line, a
// wide-enough fade above and below, and a metre-scale meander so the
// shoreline reads as an organic edge. Round 5 narrowed the fades: the wide
// fades put sand over the whole basin wall, which read as a grey ring.
const SAND_CORE = 1.1; // m, half-height of the fully sand ring at the water line (fix round 2 finding 3: narrowed from 1.2 so the bare margin tightens)
const SAND_FADE = 3.4; // m, above AND below the water line where the fade reaches grass (narrowed from 3.6)
const SAND_WARP = 0.3; // m, peak-to-peak meander of the shore contour

// Shore-band break-up and earth mixing (fix round 4 design advisories and
// code review 282 SHOULD: the round-14 literals get names, as SAND and
// SAND_CORE already carry). Values unchanged — the move is naming only.
const GRAIN_GAIN_LOBE = 4.5; // gain of the ~4 m lobe noise in the shore grain
const GRAIN_GAIN_RIPPLE = 3.2; // gain of the ~2.8 m ripple noise in the shore grain
const EARTH_FACTOR = 0.4; // the dirt family troughs to this share of SAND_WET
const SHORE_DIRT_MIX_FLOOR = -0.3; // the crossfade's lower edge, below the
// reachable floor of abs() on purpose: the water line itself already reads
// ~84 % earth (code review 282: the edge was unreachable and the comment's
// "within 1.2 m" claim did not match the window)
const SHORE_DIRT_MIX_TOP = 0.1; // m: the crossfade to the dirt family
// completes this far from the water line, so only a thin sand line hugs it

// Hollow shade (look review round 13, ticket 280): the bowl read as a flat
// plain because its floor carried the same warm olive as the shore — the
// shore-to-floor drop showed no cue. A subtle multiplier darkens the hollow
// so the enclosed dish sits back in the frame: full in the bowl core, gone
// by the shore ring radially and by waterLevel + SHADE_H_UP vertically, so
// the lit shore, the sand band and the rim stay bright while the dish reads
// recessed. Applied BEFORE the sand mix, so the water-line ring keeps its
// value and draws the dish edge.
const SHADE_R_IN = 14; // m, inner radius of full shade — the dish floor
const SHADE_R_OUT = 46; // m, where the radial shade hands over to the bank toe
const SHADE_H_UP = 9; // m above the water line where the shade reaches zero:
// the shade climbs the far bank wall so the dish reads ENCLOSED, not as a
// stain in a plain (look review round 13, pass 3)
export const HOLLOW_SHADE = 0.24; // peak darkening of the hollow (subtle, not a stain)

// Sand weight of the shore band at (x, z) with the given height (m), 0..1:
// 1 at the water line, falling to 0 away from it. Exported so the ramp tests
// can pin how softly the band fades (look review round 3: no hard step).
export function sandFactor(x, z, height) {
  const warped = height + SAND_WARP * (bandNoise(x, z) - 0.5);
  const rise = 1 - smooth(SAND_CORE, SAND_FADE, Math.max(warped - waterLevel, 0));
  const fall = 1 - smooth(SAND_CORE, SAND_FADE, Math.max(waterLevel - warped, 0));
  return rise * fall;
}

// Colour of the ground at (x, z) with the given height (m) and slope
// (0 = flat). Channels are 0-1. Round 5 rebuilt the ramp as BROKEN
// POSITION BANDS (look review: "greener hollows, drier tops, dirt on steep
// slopes, sand near the waterline"): every band keys on position — height,
// slope, distance to the water line, slow position noise — so the basin
// floor and the shore ring read as varied grass, dry top and soil, not
// uniform speckle. The fine texture lives in detail.js as a whisper.
export function colourFor(x, z, height, slope) {
  const band = bandNoise(x, z);
  let r = GRASS_LOW[0] + (GRASS_HIGH[0] - GRASS_LOW[0]) * band;
  let g = GRASS_LOW[1] + (GRASS_HIGH[1] - GRASS_LOW[1]) * band;
  let b = GRASS_LOW[2] + (GRASS_HIGH[2] - GRASS_LOW[2]) * band;

  // Hollows sink a step deeper green: the low ground of the bowl keeps a wet
  // meadow tone while the tops dry out (the height bands separate by >= 0.08
  // in the green lead, pinned in colour.test.mjs). Round 6: the hollow blend
  // caps at 0.8 and targets TWO greens mixed by the patch noise, so the floor
  // reads as several meadow tones instead of one dark-green disc.
  const hollow = 0.8 * (1 - smooth(waterLevel + 2, waterLevel + 10, height));
  const hollowRaw = 0.6 * patchNoise(x * 0.3 + 13.7, z * 0.3 - 6.2)
    + 0.4 * bandNoise(x * 0.7 - 4.4, z * 0.7 + 2.8);
  // The two meadow greens meet through a contrast curve over the noise, so
  // the floor reads as several distinct tones instead of a linear wash
  // (look review round 6). The window brackets the noise's mid-range.
  const hollowTone = smooth(0.2, 0.7, hollowRaw);
  const hollowR = DEEP_HOLLOW[0] + (HOLLOW_MID[0] - DEEP_HOLLOW[0]) * hollowTone;
  const hollowG = DEEP_HOLLOW[1] + (HOLLOW_MID[1] - DEEP_HOLLOW[1]) * hollowTone;
  const hollowB = DEEP_HOLLOW[2] + (HOLLOW_MID[2] - DEEP_HOLLOW[2]) * hollowTone;
  r += (hollowR - r) * hollow;
  g += (hollowG - g) * hollow;
  b += (hollowB - b) * hollow;

  // Broad dry mottle on the mid ground: a 40 m band, not a blotch field, so
  // the hills read as grass with dry patches at a glance.
  const mottle = smooth(0.55, 0.95, bandNoise(x * 0.5 + 17.3, z * 0.5 - 8.1)) * 0.3;
  r += (DRY_GRASS[0] - r) * mottle;
  g += (DRY_GRASS[1] - g) * mottle;
  b += (DRY_GRASS[2] - b) * mottle;

  // Soft metre-scale patches: sparse dry and dirt blotches at 12-18 m, so
  // the ground keeps patches at dusk without the blotchy repeat round 2
  // found. Windows start higher and the weights stay low.
  const patch = smooth(0.5, 0.95, patchNoise(x * 0.35 + 9.1, z * 0.35 - 4.3)) * 0.26;
  r += (DRY_GRASS[0] - r) * patch;
  g += (DRY_GRASS[1] - g) * patch;
  b += (DRY_GRASS[2] - b) * patch;
  const blotch = smooth(0.65, 1.0, patchNoise(x * 0.25 + 31.7, z * 0.25 - 12.9)) * 0.1;
  r += (DIRT[0] - r) * blotch;
  g += (DIRT[1] - g) * blotch;
  b += (DIRT[2] - b) * blotch;

  // Fix round 283 (look 7, the mid-band): the flat bowl floor between the
  // shore and the hills read as one saturated green stripe with a hard top
  // seam, because the detail maps fade past 80 m and the floor carried no
  // colour of its own at that range. The floor gains the hills' fate: a slow
  // dried-olive lean keyed to radial distance AND modulated by a slow noise,
  // so the stripe carries tonal variation and fades into the haze instead of
  // cutting across the hills. The window opens past the near shore and
  // closes under the hill tops, which own their dry ramp.
  const floorMod = 0.45 + 0.55 * patchNoise(x * 0.18 + 5.2, z * 0.18 - 3.1);
  const floorDry = smooth(35, 130, Math.hypot(x, z))
    * (1 - smooth(waterLevel + 8, waterLevel + 16, height))
    * floorMod;
  r += (FLOOR_DRY[0] - r) * floorDry * 0.25;
  g += (FLOOR_DRY[1] - g) * floorDry * 0.25;
  b += (FLOOR_DRY[2] - b) * floorDry * 0.25;

  // Dry gold on the tops; the green band stays wide below it. Round 12: one
  // step drier (0.7 -> 0.8) so the ridge tops read dry at distance, as the
  // target's drier tops do.
  const dry = smooth(12, 30, height) * 0.8;
  r += (DRY_GRASS[0] - r) * dry;
  g += (DRY_GRASS[1] - g) * dry;
  b += (DRY_GRASS[2] - b) * dry;

  // Steep slopes carry warm dirt; only the steepest wall shows warm stone.
  // Round 6: the basin wall grades near 0.35 (slope metric ~0.05), flat
  // ground stays under 0.02, so the ramp opens at 0.02 and the height gate
  // keeps it off the dry tops: the steep INNER bank shows soil, the middle
  // hills and the flat floor stay green.
  const bankZone = 1 - smooth(4, 8, height);
  const dirt = smooth(0.02, 0.05, slope) * bankZone;
  r += (DIRT[0] - r) * dirt;
  g += (DIRT[1] - g) * dirt;
  b += (DIRT[2] - b) * dirt;

  const stone = smooth(0.42, 0.6, slope);
  r += (STONE[0] - r) * stone;
  g += (STONE[1] - g) * stone;
  b += (STONE[2] - b) * stone;

  // Round 12 (look review): the far ridges read as flat single-tone cutouts.
  // The slope-driven soil above was gated to the basin bank (bankZone), so
  // high slopes carried no slope colour at distance. The target varies slope
  // colour at distance — green faces, drier tops, bare earth on steep ground
  // — so a wider, softer dirt window opens on high slopes; stone still owns
  // the cliffs. The gentle-slope green-gold pins and the floor pins keep
  // their floors: the window stays shut under slope 0.10 and under 8 m.
  const highDirt = smooth(0.1, 0.26, slope) * smooth(8, 16, height) * 0.6;
  r += (DIRT[0] - r) * highDirt;
  g += (DIRT[1] - g) * highDirt;
  b += (DIRT[2] - b) * highDirt;

  // Round 8 (look review): the mid-ground slopes were a uniform wash — "a
  // blurry mottle with no small shapes". Where the ground tilts, an ~8 m
  // noise field breaks the surface into dry-grass and dirt patches at mid
  // scale, as the noon target's hillsides show. The tilt gate stays shut on
  // flat ground (slope metric 0.02), so the basin floor keeps its meadow.
  // At extreme grades the dirt ramp already owns the surface, so the dry
  // side of the split closes there and the patches stay dirt-on-dirt: the
  // steep/flat slope separation the ramp tests pin stays intact.
  const tilt = smooth(0.015, 0.06, slope);
  const breakN = smooth(0.45, 0.9, patchNoise(x * 0.55 + 23.4, z * 0.55 - 11.8));
  const dryPick = smooth(0.3, 0.8, patchNoise(x * 0.4 + 51.3, z * 0.4 - 27.6))
    * (1 - smooth(0.15, 0.25, slope));
  const breakW = tilt * breakN * 0.34;
  const breakR = DRY_GRASS[0] + (DIRT[0] - DRY_GRASS[0]) * dryPick;
  const breakG = DRY_GRASS[1] + (DIRT[1] - DRY_GRASS[1]) * dryPick;
  const breakB = DRY_GRASS[2] + (DIRT[2] - DRY_GRASS[2]) * dryPick;
  r += (breakR - r) * breakW;
  g += (breakG - g) * breakW;
  b += (breakB - b) * breakW;

  // Round 13 (look review): the hollow shade, keyed to the WARPED bowl
  // distance so the shaded hollow follows the meandering rim instead of
  // ruling an oval stain. Radial window over the bowl, vertical window under
  // the shore level; the sand band (below) keeps its value and draws the dish
  // edge against the shaded floor.
  const bowlShade = HOLLOW_SHADE
    * (1 - smooth(SHADE_R_IN, SHADE_R_OUT, warpDistance(x, z)))
    * (1 - smooth(waterLevel + 2.5, waterLevel + SHADE_H_UP, height));
  r *= 1 - bowlShade;
  g *= 1 - bowlShade;
  b *= 1 - bowlShade;

  // Sand only as a ring at the water line, not the whole basin wall:
  // round 2 found the floor reading as brown dirt, round 5 found the wide
  // fades putting sand over the wall. The ring hugs the water line. Round 6:
  // the ring carries a dirt mottle, so the near shore reads as shore soil and
  // grass stain, not a flat tan blur (look review round 6).
  const sand = sandFactor(x, z, height);
  // Round 12: the band carries more soil (0.3 -> 0.45), so the far shore reads
  // as sand and shore dirt mixed, the dirt-and-sand band of the review.
  const shoreMottle = 0.45 * smooth(0.3, 0.8, patchNoise(x * 0.35 + 41.2, z * 0.35 - 18.6));
  // Round 14 (look review): the bank read as a flat smooth tan fill with
  // faint streaks — plastic. The 13 m shore mottle is too slow to break a
  // band this thin and the detail map's whisper is too faint at the shore's
  // grazing key. Two finer noise fields (a ~4 m lobe and a ~2.8 m ripple)
  // expand around the mid tone and clip, so the band breaks into distinct
  // dry crests and damp troughs at the shore's own scale; the dirt mottle
  // then stains the broken sand.
  const grain = Math.min(1, Math.max(0,
    0.5 + GRAIN_GAIN_LOBE * (patchNoise(x * 1.15 + 57.9, z * 1.15 - 33.4) - 0.5)
      + GRAIN_GAIN_RIPPLE * (patchNoise(x * 1.6 - 12.6, z * 1.6 + 44.8) - 0.5)));
  // Two tones per family, so the metre-scale breakup survives whichever
  // family owns the band: the sand family crests and troughs between
  // SAND_WET and SAND, the dirt family between a dark wet earth and DIRT.
  const sandR = SAND_WET[0] + (SAND[0] - SAND_WET[0]) * grain;
  const sandG = SAND_WET[1] + (SAND[1] - SAND_WET[1]) * grain;
  const sandB = SAND_WET[2] + (SAND[2] - SAND_WET[2]) * grain;
  const earthR = SAND_WET[0] * EARTH_FACTOR + (DIRT[0] - SAND_WET[0] * EARTH_FACTOR) * grain;
  const earthG = SAND_WET[1] * EARTH_FACTOR + (DIRT[1] - SAND_WET[1] * EARTH_FACTOR) * grain;
  const earthB = SAND_WET[2] * EARTH_FACTOR + (DIRT[2] - SAND_WET[2] * EARTH_FACTOR) * grain;
  // Fix round 3 E: the wide sand fade read as a pale path round the whole
  // lake, and the shallow bed read as a pale ribbon through the feathered
  // water. Either side of the water line the band crossfades to the dirt
  // family, so only a thin sand line hugs the water and the collar reads as
  // broken shore soil crossed by the fringe tufts — the target's
  // dirt-in-small-patches, not a bare collar. The window is narrow on
  // purpose: the mix floor sits below the reachable floor of abs(), so the
  // water line itself already reads ~84 % earth and the crossfade completes
  // within SHORE_DIRT_MIX_TOP (code review 282: the comment used to claim
  // 1.2 m; the window the captures judged stays, the comment tells the
  // truth).
  const dirtBreak = smooth(SHORE_DIRT_MIX_FLOOR, SHORE_DIRT_MIX_TOP, Math.abs(height - waterLevel));
  const dirtR = sandR + (earthR - sandR) * dirtBreak;
  const dirtG = sandG + (earthG - sandG) * dirtBreak;
  const dirtB = sandB + (earthB - sandB) * dirtBreak;
  r += (dirtR + (DIRT[0] - dirtR) * shoreMottle - r) * sand;
  g += (dirtG + (DIRT[1] - dirtG) * shoreMottle - g) * sand;
  b += (dirtB + (DIRT[2] - dirtB) * shoreMottle - b) * sand;

  return { r, g, b };
}
