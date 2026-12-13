// Stillwater — design tokens.
//
// One place for every design value the product uses: UI colours and type,
// the four time-of-day palettes, the world/lake bounds, the sun path, fog
// distances, wind, wave size, walker defaults, quality tiers, the terrain
// ramp and shade factors, the hemisphere fill, the visible sun disc and the
// sky gradient, durations and sound peaks. Product code reads from this module and nothing else — a
// loose colour, size or count in a product source file fails the sandbox
// gate (scripts/check-tokens.mjs).
//
// Values pinned by docs/design/stillwater.md are exact; the rest are chosen
// defaults recorded in docs/DECISIONS.md. The export is frozen (including
// the nested objects and arrays) so a token cannot be mutated at run time.

function freezeDeep(node) {
  if (node === null || typeof node !== "object" || Object.isFrozen(node)) return node;
  for (const value of Object.values(node)) freezeDeep(value);
  return Object.freeze(node);
}

const internal = {
  // UI — serif titles (Georgia), system-sans body, scale 14/16/20/25/31/39 px
  // (ratio 1.25), 1.25 spacing steps, corner radius 10 px.
  ui: {
    ink: "#f2ecdd",
    quiet: "#b8bfae",
    gold: "#e6c07b",
    slate: "#202937",
    // Typography — Georgia serif titles, system-sans body (spec-pinned),
    // an emphasis weight of 600 and body weight of 400 (chosen defaults),
    // and chosen line-heights (title 1.2, summary 1.5, body 1.4).
    fonts: { serif: "Georgia, serif", sans: "system-ui, sans-serif" },
    weights: { emphasis: 600, body: 400 },
    lineHeights: { title: 1.2, summary: 1.5, body: 1.4 },
    typeScale: [14, 16, 20, 25, 31, 39],
    spacing: [4, 8, 12, 16, 24, 32, 48, 64],
    radius: 10,
    border: { width: 1, color: "#46566e" },
    shadow: "0 10px 30px rgba(8, 12, 22, 0.35)",
    // z-index of the entry page's corner exit link (above the canvas).
    zIndex: 10,
  },

  // One palette per time of day. skyTop, skyHorizon, fog, sun, water,
  // terrain and grass all come from the same set, so the scene moves as one.
  palettes: {
    dawn: {
      skyTop: "#5f7a96",
      skyHorizon: "#e3c194",
      fog: "#cbb49a",
      sun: "#f2d9a4",
      water: "#6f7f8e",
      terrain: "#66704f",
      grass: "#7d8461",
    },
    noon: {
      skyTop: "#3c6a96",
      skyHorizon: "#b7c9bb",
      fog: "#9db3a2",
      sun: "#f7e8b0",
      water: "#3e5d72",
      terrain: "#5f6c45",
      grass: "#6f8449",
    },
    dusk: {
      skyTop: "#29264a",
      skyHorizon: "#dd8450",
      fog: "#87584a",
      sun: "#efa15e",
      water: "#3b3350",
      terrain: "#37304b",
      grass: "#50432c",
    },
    night: {
      skyTop: "#0b1126",
      skyHorizon: "#1d2a45",
      fog: "#131c30",
      sun: "#e8e4d4",
      water: "#0d1524",
      terrain: "#131a29",
      grass: "#1b2433",
    },
  },

  // Slider position t in [0, 1]: dawn at t=0, noon at t=0.5, dusk at t=0.75,
  // night at t=1; the dawn band (closer to dawn than to noon) ends at t=0.25.
  time: { dawn: 0, noon: 0.5, dusk: 0.75, night: 1, dawnBandMax: 0.25 },

  // World bounds — a 360 by 320 m walkable island. The lake sits strictly
  // inside them (see DECISIONS.md).
  world: { minX: -180, maxX: 180, minZ: -160, maxZ: 160 },

  // Lake — a still basin, strictly inside the world bounds. The floor
  // sits floorDrop under the water level; the height blends from the
  // natural rim height to the floor across the whole elliptical basin
  // (the shore slopes down gently instead of cliffing at the rim).
  lake: { minX: -60, maxX: 60, minZ: -46, maxZ: 40, waterLevel: 1.0, floorDrop: 0.4 },

  // Sun path — angles in radians. Elevation goes negative at night.
  sun: {
    dawn: { azimuth: 0.35, elevation: 0.12 },
    noon: { azimuth: -0.15, elevation: 1.15 },
    dusk: { azimuth: 2.85, elevation: 0.10 },
    night: { azimuth: 3.4, elevation: -0.30 },
  },

  // Distance fog, in metres, near before far at every stop.
  fog: {
    dawn: { near: 70, far: 240 },
    noon: { near: 110, far: 340 },
    dusk: { near: 55, far: 200 },
    night: { near: 35, far: 150 },
  },

  // Wind and the size of the soft moving ripples (metres).
  windSpeed: (2 * Math.PI) / 3,
  waveSize: 0.08,

  // Walker — speed and eye height pinned by the design direction;
  // sensitivity and pitchLimit are chosen defaults.
  walker: { speed: 2.5, eyeHeight: 1.6, sensitivity: 0.0025, pitchLimit: 1.4 },

  // Quality tiers — grass count, reflection size and draw distance each
  // strictly low < medium < high.
  tiers: {
    low: { grassCount: 800, reflectionSize: 128, drawDistance: 150 },
    medium: { grassCount: 2000, reflectionSize: 256, drawDistance: 250 },
    high: { grassCount: 4000, reflectionSize: 512, drawDistance: 400 },
  },

  // Terrain — the ramp colours, the relative-shade factors, the hill
  // amplitudes/base and the mesh segment counts the mesh builder and
  // colorRamp both read (src/terrain.js, src/scene.js).
  terrain: {
    hillA: 5.5,
    hillB: 4.5,
    hillC: 2.0,
    baseHeight: 11.5,
    segmentsX: 170,
    segmentsZ: 140,
    rampLow: [0.28, 0.34, 0.20],
    rampHigh: [0.78, 0.68, 0.54],
    rock: [0.66, 0.58, 0.50],
    slopeFull: 0.75,
    slopeDarken: 0.55,
    altitudeBase: 0.70,
    altitudeGain: 0.30,
    shadeFloor: 0.55,
    bandScale: 11.5,
    // The altitude band's low-end anchor (metres) — the height at which the
    // band starts at 0 (the band saturates at bandOrigin + bandScale).
    bandOrigin: 0.5,
    // The hill shape — the wavelength/phase pairs of the five sine octaves
    // heightAt stacks (src/terrain.js): hillA over x and z, hillB over x+z, hillC over x and z.
    waves: {
      wavelengths: [0.021, 0.017, 0.011, 0.043, 0.037],
      phases: [0.7, -0.3, 1.9, -2.1, 0.4],
    },
    // The lake basin's gaussian dip (metres) and the finite-difference slope
    // width (metres) the heightAt/slopeAt math reads (src/terrain.js).
    dipSigma: 56,
    dipDepth: 6.5,
    slopeSample: 2.0,
    // The shore band — a height range just above the lake water level that
    // gets the tone lift in relativeShade: shoreLift multiplies the shade for
    // heights in [waterLevel, waterLevel + shoreBand), so the shore line reads
    // as a wide lit strip against the dark basin floor and the near rise
    // (src/terrain.js).
    shoreBand: 6.0,
    shoreLift: 1.6,
    // The still basin floor — the heights below the lake water level (the
    // still-water basin) get a deeper shade floor rather than the altitude
    // shading, so the basin reads as a carved hollow distinct from the rim
    // and the near rise (src/terrain.js).
    basinFloorShade: 0.40,
    // The floor-blend range — the still basin floor blends smoothly from
    // the floor tone up to the hillside shade across the range from
    // (waterLevel - floorBlendOffset) to (waterLevel - floorBlendOffset + floorBlendWidth),
    // so the rim transition eases in across the band, never as a step.
    floorBlendOffset: 0.6,
    floorBlendWidth: 1.2,
  },

  // Hemisphere fill — the fill brightens with the palette's terrain
  // luminance so the ground stays readable alongside the sun. Capped at
  // 8.0 — the near-field shade/fill lift recorded in DECISIONS.md; keeps
  // the fill from flattening the altitude range while lifting the flat
  // band. luminanceFloor (0.012)
  // is the minimum luminance denominator the ratio divides by — the guard
  // that stops the fill exploding on a near-black palette.
  hemiFill: { ratio: 1.2, min: 1.15, max: 8.0, luminanceFloor: 0.012 },

  // The visible sun — a billboard disc and a soft glow drawn at the sun
  // position (src/scene.js). The distance keeps the disc inside the sky
  // dome (tokens.sky.radius) so the dome is always behind it.
  sunDisc: {
    distance: 800,
    radius: 85,
    glowRadius: 180,
    glowOpacity: 0.55,
    textureSize: 128,
    discInner: 0.40,
    discOuter: 0.55,
    discFalloff: 0.15,
    glowExponent: 2.2,
    // The halo fades to zero at this fraction of the sprite radius — the
    // falloff reaches zero well before the sprite edge (0.85), so the halo
    // reads as one soft halo, not an arc-edged ring.
    glowFade: 0.85,
  },

  // The sky dome — the radius and the segment counts (src/sky.js) and
  // the zenith gradient scale (shade reaches 1 at zenithScale of the
  // dome radius — the cap sits just above the frame's top edge (~300 m
  // at the established framing), so the frame's top band reads the
  // pinned deep-violet skyTop and the cap is never seen inside the frame).
  sky: { zenithScale: 0.35, radius: 850, segmentsX: 96, segmentsY: 256 },

  // The stars — count, radius, dot material, opacity and the vertical
  // spread of the upper hemisphere they ride (src/scene.js).
  stars: { count: 380, radius: 820, size: 2, opacity: 0.9, yMin: 0.06, yRange: 0.9 },

  // The sun light — distance and the intensity ladder (src/scene.js).
  sunLight: { distance: 250, intensityBase: 1.3, intensityPeak: 1.6 },

  // The entry page's renderer (stillwater/index.html).
  renderer: {
    pixelRatioCap: 2, // devicePixelRatio is clamped to this cap
    frameTimeClamp: 0.05, // the frame-time step, clamped to this (s) — the controller never sees a huge dt on a stall
  },

  // The entry-page camera framing (stillwater/index.html). The camera
  // stands over the southern rise, is raised by heightOffset above the
  // ground (the establishing shot — a painterly view of the shore, the
  // basin and the far ridge, not a first-person-adjacent one), and looks
  // along the valley toward the sun.
  camera: {
    fov: 60,
    near: 0.1,
    far: 2000,
    positionX: 0,
    positionZ: 100,
    heightOffset: 38.0,
    lookAtX: 20,
    lookAtY: 0.20,
    lookAtZ: -50,
  },

  // The time-of-day easing time constant in seconds (src/timeOfDay.js).
  timeEasing: { timeConstant: 0.25 },

  // Durations (ms). The 3 s grass sway is the wind period.
  durations: { fast: 100, normal: 200, slow: 400, grassSway: 3000 },

  // Sound peaks — ambience and the dawn bird bed stay low, effects cap at 0.2.
  // The one shared reverb is a routing fact recorded in docs/DECISIONS.md, not a number.
  sound: { ambiencePeak: 0.1, birdPeak: 0.1, effectCeiling: 0.2 },
};

export const tokens = freezeDeep(internal);
