// Stillwater — the ONE token file (ticket #279). Every design value lives
// here: colours, type, spacing, durations, motion, sound and the four
// palettes. Scene code and DOM UI read these names; the direction text is
// docs/design/stillwater.md. Frozen at import: values never mutate.
//
// Provenance of the `times` numbers: the checked set in the threejs skill
// (.pi/skills/threejs-oneshot/SKILL.md §12), blended with the four palette
// lines of the direction file. `fogDistance` in metres approximates the
// checked FogExp2 densities (3 / density, rounded). Retuning stays in
// this file; nothing else may hardcode a design value.

const deepFreeze = (value) => {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
};

// ---- Shell UI chrome: one look at every time of day -----------------------
// Scene colours never come from here; they come from the palettes below.
const colours = deepFreeze({
  ink: "#0e1623", // panel
  paper: "#eef2f7", // text
  caption: "#a9b5c6", // quiet text
  accent: "#f4c26b", // gold — the one thing that must draw the eye
});

// ---- Type -----------------------------------------------------------------
// Scale in px; captions never under 14 px. System stacks only — no font
// files ship, because the PRD makes every asset in code.
const type = deepFreeze({ display: 48, title: 32, subtitle: 20, body: 16, caption: 14 });
const typeFamilies = deepFreeze({
  title: '"Palatino Linotype", Palatino, Georgia, "Times New Roman", serif',
  reading: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
});

// ---- Space and shape --------------------------------------------------------
// One 4 px base scale; two radii; one 1 px border; one soft shadow.
const spacing = deepFreeze({ xs: 4, sm: 8, md: 12, base: 16, lg: 24, xl: 32, "2xl": 48, "3xl": 64 });
const radii = deepFreeze({ panel: 8, control: 4 });
const border = 1; // px
const shadow = "0 8px 24px rgba(14, 22, 35, 0.35)";

// ---- Motion -----------------------------------------------------------------
// UI durations in ms with one ease-out curve; scene motion is slow.
const durations = deepFreeze({ fast: 100, normal: 200, slow: 400 });
const easing = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const swayPeriod = 4.5; // grass sway period, s (inside the 3–6 s band)
const walkBob = deepFreeze({ amplitude: 0.03, period: 1.6 }); // m, s
const timeTransition = 1.2; // s, palette crossfade between times of day

// ---- Sound ------------------------------------------------------------------
// Soft and low. Peak gains; no sound starts before the user's first action.
const soundLevels = deepFreeze({ master: 0.8, wind: 0.08, birds: 0.1 });
// Bird chirps: G major pentatonic G A B D E in Hz. The band marks the dawn
// window on the 0–4 day axis (0 = dawn); a consumer treats start > end as
// wrapping past 4.
const birdScaleHz = deepFreeze([392.0, 440.0, 493.88, 587.33, 659.26]);
const birdBand = deepFreeze([0, 1]);

// ---- Scene ------------------------------------------------------------------
const windSpeed = 2.5; // m/s, a soft breeze
const waveSize = 0.3; // m, gentle ripples
const waterLevel = -2; // m, the lake surface below the shore path
const walkSpeed = 2.2; // m/s, a stroll
const eyeHeight = 1.7; // m, per the target-dawn prompt
const fov = deepFreeze({ default: 60, min: 45, max: 85 }); // degrees

// Quality tiers; `default` is what a first run picks. grassCount stays under
// the 100 000-blade InstancedMesh budget of the threejs skill.
const quality = deepFreeze({
  default: "medium",
  low: { grassCount: 20000, reflectionSize: 128, drawDistance: 300 },
  medium: { grassCount: 60000, reflectionSize: 256, drawDistance: 600 },
  high: { grassCount: 100000, reflectionSize: 512, drawDistance: 900 },
});

// ---- Palettes: one per time of day ------------------------------------------
// The direction file names the four moods; these numbers render them.
// Daytime moon angles stay in range but scenes use the moon only at night.
const times = deepFreeze({
  dawn: {
    sunElevation: 4,
    sunAzimuth: 200,
    skyTurbidity: 3,
    skyRayleigh: 2.0,
    skyMie: 0.004,
    skyG: 0.8,
    exposure: 0.32,
    sunColor: "#ffc4a0",
    hemiSkyColor: "#c4b0d0",
    hemiGroundColor: "#3a3428",
    fogColor: "#c8b4c2",
    waterColor: "#c9ada4", // rose-gold light on glass-flat water
    sunIntensity: 1.6,
    hemiIntensity: 0.5,
    fogDistance: 650, // thin mist on the water
    moonElevation: 8,
    moonAzimuth: 300,
  },
  noon: {
    sunElevation: 55,
    sunAzimuth: 200,
    skyTurbidity: 2,
    skyRayleigh: 1.0,
    skyMie: 0.004,
    skyG: 0.8,
    exposure: 0.38,
    sunColor: "#fff3e0",
    hemiSkyColor: "#bcd6ff",
    hemiGroundColor: "#4a5a2c",
    fogColor: "#bcd0e2",
    waterColor: "#6d9ac2", // the lake a blue mirror
    sunIntensity: 3.2,
    hemiIntensity: 0.8,
    fogDistance: 1000, // light haze on the far hills
    moonElevation: 20,
    moonAzimuth: 260,
  },
  dusk: {
    sunElevation: 3,
    sunAzimuth: 180,
    skyTurbidity: 4,
    skyRayleigh: 2.5,
    skyMie: 0.005,
    skyG: 0.8,
    exposure: 0.3,
    sunColor: "#ffa060",
    hemiSkyColor: "#d8a088",
    hemiGroundColor: "#3a2a20",
    fogColor: "#d89a72",
    waterColor: "#bf8a5c", // a bright sun path on the lake
    sunIntensity: 2.0,
    hemiIntensity: 0.45,
    fogDistance: 750, // warm haze
    moonElevation: 12,
    moonAzimuth: 290,
  },
  night: {
    sunElevation: -1.5, // just under the horizon: a dark blue glow, not black
    sunAzimuth: 180,
    skyTurbidity: 2,
    skyRayleigh: 1.0,
    skyMie: 0.005,
    skyG: 0.8,
    exposure: 0.9,
    sunColor: "#a8bcff",
    hemiSkyColor: "#3a5288",
    hemiGroundColor: "#101218",
    fogColor: "#0e1830",
    waterColor: "#131f33", // stars and hills in the water
    sunIntensity: 0.6,
    hemiIntensity: 0.5,
    fogDistance: 850,
    moonElevation: 35, // the night key light is the moon
    moonAzimuth: 270,
  },
});

export const tokens = deepFreeze({
  colours,
  type,
  typeFamilies,
  spacing,
  durations,
  easing,
  radii,
  border,
  shadow,
  soundLevels,
  birdScaleHz,
  birdBand,
  windSpeed,
  waveSize,
  swayPeriod,
  waterLevel,
  walkSpeed,
  eyeHeight,
  walkBob,
  fov,
  timeTransition,
  quality,
  times,
});

export default tokens;