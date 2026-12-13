// Stillwater — terrain: the pure height/slope math.
//
// No WebGL, no clock, no network — a pure function of the world
// coordinates, so the scene, the tests and the mesh builder all agree
// on one definition of the ground.
//
// heightAt(x, z) — the ground elevation in metres. Rolling hills made of
// layered sinusoidal octaves with a gaussian dip at the lake basin. Inside
// the lake bounds the height is blended down to a floor below the water
// level across the edgeBand-wide rim band (a still basin, not a ditch —
// the shore slopes down gently instead of cliffing at the rim). A
// deterministic pseudo-noise — no randomness, no external assets.
//
// colorRamp(height, slope) — an RGB tuple in [0, 1] that varies with BOTH
// the altitude (lowlands muted, heights pale) and the slope (steep faces
// grey and darker — they read as rock under sunlight).
import { tokens } from "./tokens.js";

const LAKE_CX = (tokens.lake.minX + tokens.lake.maxX) / 2;
const LAKE_CZ = (tokens.lake.minZ + tokens.lake.maxZ) / 2;

// Everything the terrain reads lives in the token file (tokens.terrain):
// the hill amplitudes, the hill shape (wavelengths and phases), the base
// height, the ramp colours, the shade factors, the altitude band anchor and
// scale and the basin dip / slope-sample widths — nothing here carries a literal.
// Hills rise far enough above the lake basin that the span measures >= 5 m
// (see tests/terrain.test.mjs). The theme is bound once and used everywhere.
const terrainTheme = tokens.terrain;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function heightAt(x, z) {
  const W = terrainTheme.waves;
  const hills =
    terrainTheme.hillA * Math.sin(x * W.wavelengths[0] + W.phases[0]) * Math.cos(z * W.wavelengths[1] + W.phases[1])
    + terrainTheme.hillB * Math.sin((x + z) * W.wavelengths[2] + W.phases[2])
    + terrainTheme.hillC * Math.sin(x * W.wavelengths[3] + W.phases[3]) * Math.sin(z * W.wavelengths[4] + W.phases[4]);
  const ddx = x - LAKE_CX;
  const ddz = z - LAKE_CZ;
  const d2 = ddx * ddx + ddz * ddz;
  const dip = terrainTheme.dipDepth * Math.exp(-d2 / (2 * terrainTheme.dipSigma * terrainTheme.dipSigma));
  let h = terrainTheme.baseHeight + hills - dip;
  // Inside the lake bounds the basin floor is held below the water level so
  // the still-water plane (a later ticket's look) always has its basin — but
  // the floor is reached by a smooth blend across the edge band, not a step:
  // at the lake rim the height falls gently back to the surrounding hills.
  if (x >= tokens.lake.minX && x <= tokens.lake.maxX && z >= tokens.lake.minZ && z <= tokens.lake.maxZ) {
    const distIn = Math.min(x - tokens.lake.minX, tokens.lake.maxX - x, z - tokens.lake.minZ, tokens.lake.maxZ - z);
    const edge = clamp(distIn / tokens.lake.edgeBand, 0, 1);
    const eased = edge * edge * (3 - 2 * edge); // smoothstep — flat at both ends
    const floor = tokens.lake.waterLevel - tokens.lake.floorDrop;
    const target = floor + (h - floor) * (1 - eased);
    h = Math.min(h, target);
  }
  return h;
}

// Finite-difference slope — the same width the mesh and the tests use.
export function slopeAt(x, z) {
  const gx = (heightAt(x + terrainTheme.slopeSample, z) - heightAt(x - terrainTheme.slopeSample, z)) / (2 * terrainTheme.slopeSample);
  const gz = (heightAt(x, z + terrainTheme.slopeSample) - heightAt(x, z - terrainTheme.slopeSample)) / (2 * terrainTheme.slopeSample);
  return Math.hypot(gx, gz);
}

// Colour stops, in sRGB-ish [0, 1] space — the low end leans muted lowland
// green-brown, the high end leans pale rock, steep faces grey toward rock.
export function colorRamp(height, slope) {
  const band = clamp((height - terrainTheme.bandOrigin) / terrainTheme.bandScale, 0, 1);
  const base = terrainTheme.rampLow.map((v, i) => v + (terrainTheme.rampHigh[i] - v) * band);
  const steep = clamp(slope / terrainTheme.slopeFull, 0, 1);
  return base.map((v, i) => clamp((v + (terrainTheme.rock[i] - v) * steep) * (1 - terrainTheme.slopeDarken * steep), 0, 1));
}

// Relative shading for the terrain mesh: the altitude band brightens the
// low-to-high range (base altitudeBase at the low end up to 1.0 at the
// top) and steep faces darken — an sRGB-ish shade factor whose band is
// [shadeFloor, 1.0] for the hillside and the lit shore band, with the
// still basin floor below it at basinFloorShade × the shadeFloor so the
// flat floor reads as a still dark lake (tokens.terrain: altitudeBase
// 0.70 / altitudeGain 0.30 / shadeFloor 0.55 / shoreBand 6.0 / shoreLift
// 1.60 / basinFloorShade 0.40). The scene converts it to linear space
// (linearise) before seeding the vertex colours, where it multiplies the
// palette material tint (so the ground stays palette-coloured) — the
// painted range is the linearised curve of the shade, not the shade
// itself (see docs/DECISIONS.md, "Terrain vertex shade is an sRGB-ish
// factor, linearised before seeding").
export function relativeShade(height, slope) {
  const waterLevel = tokens.lake.waterLevel;
  if (height < waterLevel) {
    // The still basin floor — deliberately below the [shadeFloor, 1.0]
    // hillside range, so the flat floor reads as a still dark lake
    // distinct from the rim slope and the near rise above the rim.
    return terrainTheme.shadeFloor * terrainTheme.basinFloorShade;
  }
  const band = clamp((height - terrainTheme.bandOrigin) / terrainTheme.bandScale, 0, 1);
  const steep = clamp(slope / terrainTheme.slopeFull, 0, 1);
  const altitude = terrainTheme.altitudeBase + terrainTheme.altitudeGain * band;
  let shade = altitude * (1 - terrainTheme.slopeDarken * steep);
  if (height < waterLevel + terrainTheme.shoreBand) {
    // The shore band — a height range just above the water level gets a
    // tone lift, so the shore line reads as a lit line against the dark
    // floor below it and the near rise above it.
    shade *= terrainTheme.shoreLift;
  }
  return Math.max(terrainTheme.shadeFloor, Math.min(1, shade));
}
