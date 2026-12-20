// Stillwater tokens — one place for every design value.
// This file holds every colour, type size, spacing step, duration,
// sound level, motion speed, scene extent and camera feel.
// No loose value is written anywhere else (STANDARDS.md §2).

// Camera feel: eyeHeight is the height of the walker's eye.
// It sets the height of the camera at a calm stroll.

// Motion speed: walkSpeed and windSpeed are the motion speed.
// They set the pace of the walk and the pace of the wind.

// Scene extent: worldSize is the scene extent.
// It sets the size of the valley in metres.

// Shape: cornerRadius is the one corner radius.
// It is used for quiet panels and hairline borders.

// Four palettes, one per time of day. Each palette holds seven colours:
// sky, fog, water, terrain, grass, sun and light. The fog colour is tied
// to the sky. The accent is the warm sun-gold of the sun colour, used for
// the start and key actions.
const dawn = Object.freeze({
  name: "dawn",
  sky: "#f6bc8b",       // peach
  fog: "#e2a79c",       // rose
  water: "#ecb18e",     // still mirror of the sky
  terrain: "#6f8f56",   // warm green valley
  grass: "#84a35a",     // warm green with sunlit tips
  sun: "#ffd07a",       // warm gold sun
  light: "#ffe0b3",     // warm gold light
});

const noon = Object.freeze({
  name: "noon",
  sky: "#7db8e4",       // clear blue
  fog: "#d9e8f2",       // pale
  water: "#9cc3da",     // still mirror of the sky
  terrain: "#5a7f47",   // green valley
  grass: "#79a24f",     // green with sunlit tips
  sun: "#fdf2cd",       // warm white sun
  light: "#fff4d2",     // warm white light
});

const dusk = Object.freeze({
  name: "dusk",
  sky: "#db6a3d",       // ember
  fog: "#d9a08f",       // rose
  water: "#cf6e4a",     // still mirror of the sky
  terrain: "#3f3c26",   // deep olive-brown valley
  grass: "#5f5c36",     // warm olive grass
  sun: "#ff9440",       // low orange sun
  light: "#ffd7a0",     // warm gold light
});

const night = Object.freeze({
  name: "night",
  sky: "#1c2233",       // deep indigo
  fog: "#3a4358",       // slate
  water: "#232b3b",     // still mirror of the sky
  terrain: "#232f29",   // dark green valley
  grass: "#2c3a2d",     // dark green grass
  sun: "#e8ecfa",       // cool moon
  light: "#a7b8d6",     // cool moonlight
});

export const tokens = Object.freeze({
  palettes: Object.freeze([dawn, noon, dusk, night]),

  // The scene extent: the size of the valley in metres.
  worldSize: 400,
  // The camera feel: the height of the walker's eye in metres.
  eyeHeight: 1.7,
  // The camera feel: the largest pitch the camera may reach, in degrees —
  // a comfortable range, so the view never flips over the top.
  maxPitchDegrees: 80,
  // The motion speed: the walk and the wind, in metres per second.
  walkSpeed: 2.5,
  windSpeed: 2.0,

  // The water ripple size in metres, and the wave wavelength the ripple
  // oscillates over, in metres.
  waveSize: 0.15,
  rippleWavelength: 12,
  // The rolling hills: amplitude in metres, wavelength in metres.
  terrainAmplitude: 14,
  terrainWavelength: 90,
  // The lake surface height in metres (a low basin in the valley).
  waterLevel: 3.5,
  // The grass blades, drawn as one instanced batch.
  grassCount: 12000,

  // Distance fog: the near and far distances in metres (near < far).
  fogDistances: Object.freeze({ near: 60, far: 260 }),
  // The sun elevation in degrees per palette; night is the moon below
  // the horizon. The sun falls below the horizon at night; the moon
  // rides the sky at this elevation instead.
  sunPath: Object.freeze({ dawn: 10, noon: 65, dusk: 6, night: -25 }),
  moonElevation: 26,

  // Type families and the one type scale, from title 40 px to small 14 px.
  fonts: Object.freeze({
    display: "Georgia, 'Times New Roman', serif",
    body: "'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
  }),
  typeScale: Object.freeze({ title: 40, heading: 25, body: 16, small: 14 }),
  spacingScale: Object.freeze([4, 8, 12, 16, 24, 32, 48, 64]),
  durations: Object.freeze({ fast: 100, normal: 200, slow: 400 }),
  cornerRadius: 12,
  // The hairline: the one panel border width.
  hairline: 1,

  // Sound levels, each in 0..1. No sound starts before the first user action.
  // dawnBirdCutoff is the time of day (0 = dawn) below which the birds sound;
  // at the cutoff the bird group is 0, so no birds sound by noon. The
  // master level token is kept for reference and is deliberately unused —
  // the shell volume setting is the single sound control.
  soundLevels: Object.freeze({ master: 0.75, wind: 0.55, birds: 0.3, dawnBirdCutoff: 1 / 6 }),

  // Sound construction — the wind bed and the dawn birds, made in code
  // (no audio files). windBufferSeconds sets the looped noise buffer
  // length; windFilterHz and windFilterQ set the low-pass on the bed;
  // birdPitchHz and birdHarmonics set the partial oscillators;
  // envelopePeak is the chirp envelope's peak (before the bird group
  // level); chirpRateHz and chirpDepth set the chirp LFO.
  sound: Object.freeze({
    windBufferSeconds: 2,
    windFilterHz: 420,
    windFilterQ: 0.6,
    birdPitchHz: 2500,
    birdHarmonics: Object.freeze([1, 1.42, 2.11]),
    envelopePeak: 0.55,
    chirpRateHz: 2.2,
    chirpDepth: 0.45,
  }),

  // The shell's stored settings — the defaults. Mouse sensitivity is the
  // camera feel (radians per pixel); the field of view is the camera feel
  // (degrees); volume is the sound level (0..1, no sound yet — the sound
  // ticket lands it); reduced motion is the motion gate; the render quality
  // names the quality the scene was built at.
  defaults: Object.freeze({
    mouseSensitivity: 0.0025,
    invertY: false,
    fieldOfView: 60,
    renderQuality: "medium",
    volume: 0.75,
    reducedMotion: false,
  }),

  // Render quality levels (low, medium, high) — the low setting lowers
  // the grass count and the water reflection size, the high setting
  // raises them. The default is the token defaults' medium level.
  renderQualities: Object.freeze({
    low: Object.freeze({ grassScale: 0.4, reflectionSize: 256 }),
    medium: Object.freeze({ grassScale: 1, reflectionSize: 512 }),
    high: Object.freeze({ grassScale: 1.25, reflectionSize: 1024 }),
  }),

  // The start screen hint: how long it stays in the world after Walk, in ms.
  hintMs: 5000,

  // The time-of-day slider step — arrows move the slider by this much.
  timeStep: 0.05,

  // The focus outline: the ring width and the offset from the element,
  // in px — painted inline from tokens.
  focusRingWidth: 2,
  focusRingOffset: 2,

  // The quiet-panel shadow — the one place the overlay panel floats
  // over the canvas.
  shadow: "0 12px 48px rgba(12, 10, 8, 0.5)",

  // The scrim behind the pause menu and dialogs — a quiet darkening of
  // the scene while they are up.
  scrim: "rgba(13, 10, 8, 0.55)",
});

export default tokens;
