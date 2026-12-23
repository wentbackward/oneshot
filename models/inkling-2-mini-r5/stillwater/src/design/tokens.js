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
// Minimum tap-target height for touch chrome (design review of #280): the
// accessibility floor is 44 px; this grows it onto the 4 px scale. The page
// writes it as --tap-target; the exit chip uses it as min-height.
const tapTarget = 48; // px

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
const fov = deepFreeze({ default: 60, min: 45, max: 85, refAspect: 1.6 }); // degrees
// refAspect is the framed desktop capture (1280x800): the horizontal coverage
// it sees is held at every aspect, the vertical FOV adapts between min/max
// (design review round 2: the pinned vertical FOV cropped the sun on phones).

// Quality tiers; `default` is what a first run picks. grassCount stays under
// the 100 000-blade InstancedMesh budget of the threejs skill.
const quality = deepFreeze({
  default: "medium",
  low: { grassCount: 20000, reflectionSize: 128, drawDistance: 300 },
  medium: { grassCount: 60000, reflectionSize: 1024, drawDistance: 600 },
  high: { grassCount: 100000, reflectionSize: 2048, drawDistance: 900 },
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
    // Look review round 6: the sun sat dead ahead of the pinned camera
    // (azimuth 12 rendered centre-frame in the old field), so every
    // camera-facing slope was in shadow and the hills read flat and dim.
    // Round 6 swings the sun to the LEFT of the frame (a camera looking
    // down +z sees +x on its left): slopes facing left catch the gold,
    // shadows rake right across the basin. The azimuth stays inside the
    // phone frame's horizontal half-angle (22.9 degrees at fov.max).
    // Round 8 (design review): the disc rested one tenth of a degree under
    // the ridge; round 14 (look review) found that read as "a small clipped
    // orange dot". The disc now SEATS on the ridge: its centre sits at the
    // saddle the pinned frame sees (5.92 degrees from the height field, in
    // tests/dusk-light.test.mjs), the base grazes the ridge and the dome
    // reads as a half-disc, as in target-dusk.jpg. The key light cannot drop
    // that far: at the saddle the far rim shadows the whole bowl (bisected in
    // captures). Two elevations, one sun: 6.8 lights the valley, 5.9 seats
    // the disc.
    sunElevation: 6.8,
    // Round 8 (design review): the VISIBLE disc is drawn lower than the key
    // light; round 14 seats it ON the ridge as a half-disc. The light cannot
    // drop that far: at the saddle the far rim shadows the whole bowl
    // (bisected in captures). Two elevations, one sun: 6.8 lights the valley,
    // 5.9 seats the disc.
    sunDiscElevation: 5.9,
    sunAzimuth: 14,
    skyTurbidity: 6, // round 5: dust for a warm skirt; the wide gold band is the horizon glow shell
    skyRayleigh: 1.0, // look review 281 r1: the Rayleigh phase peaks at the sun azimuth
    // (the pale column); less of it warms the column and deepens the zenith
    skyMie: 0.0003, // round 5: a whisper; 0.0015 domed the whole horizon white
    skyG: 0.85, // round 5: the lobe still hugs the sun, the skirt stops clipping
    cloudCoverage: 0.16, // thin overcast; moved here from scene.js (review S3)
    cloudDensity: 0.35, // soft cloud bodies; same values as before the move
    // Look review 281 round 1: the tokens claimed a cloud layer that never
    // read (the vendored sky branch cannot carve bodies at its field scale,
    // and the glow shell painted over the band). clouds.js is the renderer
    // that honours both tokens; these two name its look: a rose-gold tint
    // and the altitude at which the layer is gone.
    cloudColor: "#f2b28c", // rose-gold, the target's lit cloud hue
    cloudCeilingDegrees: 30, // look review 281 round 2 finding e: at 22 the fade ate the
    // only body row and left the gold band, whose hue the clouds cannot
    // contrast against; 30 keeps the bodies in the mauve-to-teal zone
    exposure: 0.55, // round 5: a shade brighter — the fill yielded to the key
    sunColor: "#ffa058",
    hemiSkyColor: "#6fa083", // round 5: saturated sage-teal dome: shaded slopes read green, not grey
    hemiGroundColor: "#5c4b2f", // olive-warm bounce: hollows stay cool, not rust
    fogColor: "#f2ae7e", // round 7: warmer horizon gold — the middle ridges take the haze and sit back
    // Look review 281 round 2 finding a: the old #bf8a5c rendered the near
    // half as a muddy brown-purple wash. A deep desaturated slate-teal keeps
    // the near water dark and clear, so the mirrored shapes stay readable
    // and the sun path still reads as the one bright column on it.
    waterColor: "#4a5a61",
    // The waterline mask's shore fade (look review 281 round 2 findings c/d,
    // rebuilt round 5 finding 1): inside fadeM the mirror blends toward this
    // tone, so the mirrored shore dirt dissolves into the water body instead
    // of seaming against it. The round-2 tone was a deep clear slate at 0.85
    // weight, and the round-4 wider feather exposed it as a near-black navy
    // collar along every waterline. The round-5 transition picks up the warm
    // shore light instead: a warm earth-gold tone at a lighter weight, so the
    // shallow water keeps the lake's warm reflected light.
    waterShoreTint: "#9a7050",
    waterShoreFade: 0.45, // 0-1 mix weight of the shore tone at the level set
    // Look review 281 round 6 finding 2: beyond the mirror camera's cone the
    // mirror sample clamps to the frustum rim's sky colour — the lavender-blue
    // blotch on the near-middle water, matching nothing reflected above it.
    // The patch's gate fades the sample to this dark near-shore tone instead:
    // near water stays dark and clear, the reflection grows only towards the
    // horizon, as ref-target-water.jpg has it. The tone is the shaded bank's
    // own dark green-slate, so the near water reads as deep clear water.
    waterNearColor: "#303d33",
    // Look review 281 round 2 finding f: the upper sky ramped gold straight
    // into plain blue. A teal veil over the sky shell ramps the upper sky
    // toward teal above the gold horizon band, as the target's sky does.
    zenithTealColor: "#55a294",
    zenithTealStartDegrees: 12, // the veil starts just above the gold band's fade end
    zenithTealDegrees: 35, // full teal by this altitude
    zenithTealIntensity: 0.85, // alpha of the veil at full altitude
    sunIntensity: 6.5, // round 6: the side rake carries the gold rims and the long shadows
    hemiIntensity: 1.0, // round 6: the key shapes the slopes; the fill only keeps shade green
    fogDistance: 340, // round 7: one step denser than round 6's 420 — the middle ridges
    // carry real aerial-perspective haze while the near shore (40 m) stays crisp
    // and the far ridge still dissolves; pinned in tests/dusk-light.test.mjs
    envIntensity: 0.55, // round 6: the environment bake lifted one step: the bowl floor
    // keeps visible relief until the water ticket paints the lake (design review 2)
    // The physical sky disc clamps to white at this exposure; the look
    // review asks for an orange core on the ridge. A small additive core
    // at the sun direction supplies it; the ridge occludes its lower part.
    // Round 5 dropped the radiance from 10 (a white blob) to a warm band.
    // Round 8 (design review): even 4.2 clipped through ACES to a pale
    // cream disc (tone 0.997/0.912/0.763). The disc is now an OPAQUE body
    // (scene.js normal-blends it), radiating at 2.05 with a deeper hot hue:
    // through ACES the body lands orange (0.95/0.64/0.31), under the bloom
    // threshold so it does not bloom back to milk, and the ridge clips its
    // base. The additive halo around it stays a whisper.
    sunCoreColor: "#ff8c3a",
    sunCoreHotColor: "#ff8438", // the deeper warm centre of the disc (round 8)
    sunCoreDegrees: 3.2, // round 14: the 2 degree cap read as a small clipped dot; a 3.2 degree disc seats a readable dome on the ridge
    sunHaloDegrees: 8, // look review 281 round 1: the 10 deg ring bled pale; the halo tightens onto the disc
    sunHaloIntensity: 0.85, // look review 281 round 1: a shade under the round-14 glow so the band stays gold
    sunCoreIntensity: 2.05, // round 8: opaque body below the ACES white-clip point
    // Round 4 kept the glints out of the bloom with roughness 1. Round 8 puts
    // the threshold ABOVE the disc radiance: the disc body stays out of the
    // bloom (a bloomed disc clips back to milk); the glow is the halo and
    // the horizon shell.
    bloomThreshold: 2.6,
    // Design review round 1: the post chain left its anonymous literals in
    // scene.js — a hole in the one-place rule. The bloom and vignette knobs
    // are dusk tokens now; the move carries the reviewed values unchanged.
    bloomStrength: 0.25, // strength of the bloom pass (was a literal in scene.js)
    bloomRadius: 0.05, // look review 281 round 1: tightened from 0.12 — the wide radius smeared the bright horizon into a pale wash over the sky
    vignetteStrength: 0.22, // corner darkening (was a literal in scene.js)
    vignetteSize: 0.8, // distance from centre where the vignette starts (was a literal)
    // Round 5: the target's wide gold-to-teal sky is not something the
    // physical Preetham sky art-directs (raising Mie domed the horizon
    // white). A full-around additive horizon glow shell supplies the band:
    // warm at the horizon, fading out by horizonGlowDegrees of altitude.
    horizonGlowColor: "#ff9a4d",
    horizonGlowDegrees: 22, // look review 281 r1: the fade end; the band is
    // gone before the upper sky, so the zenith keeps its teal
    horizonGlowStartDegrees: 12, // the plateau: full gold from the horizon up
    horizonGlowIntensity: 1.0, // alpha of the warm band at the horizon line;
    // above 1 NormalBlending subtracts the sky and reads magenta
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
  tapTarget,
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