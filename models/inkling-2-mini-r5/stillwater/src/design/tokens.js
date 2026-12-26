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

// ---- Shell chrome geometry (ticket #286) ------------------------------------
// The start panel and the pause menu: the share of ink in the full-screen
// dim layer between the running scene and the panel (design/ui.md: "a dim
// layer between them"), the seconds the in-world hint stays before its
// fade, the panel's maximum width and the accent focus-ring width
// (STANDARDS §4.3). Colours and type stay in the groups above; the page
// writes these as --shell-dim, --shell-panel-width and --shell-focus-ring.
const shell = deepFreeze({
  dim: 0.55, // share of ink in the dim layer (0..1): the valley stays visible behind the panel
  hintHold: 6, // s the hint stays whole before the durations.slow fade begins
  panelWidth: 384, // px, the panel's maximum width on the 4 px scale
  focusRing: 2, // px, the accent focus-ring width (the WCAG 2.x floor)
});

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

// ---- Sound synthesis (ticket #285) ---------------------------------------------
// The wind bed and the dawn birds, made in code (design/sound.md). Every
// number the synthesiser reads is named here; audio.js holds no literals.
// The wind: a looping noise buffer through a low-pass the gust LFO breathes
// on; the gain lives in the token breathing band. The birds: chirps on the
// pentatonic scale above, at random intervals, only inside birdBand.
const audio = deepFreeze({
  // The volume state's boot value; the settings panel (ticket #288) binds
  // its slider to audio.setVolume through the settings store.
  defaultVolume: 1,
  noiseSeconds: 2, // the looping white-noise buffer, s
  windLowpassHz: 400, // the wind's low-pass cutoff, Hz
  gustRateHz: 0.08, // the gust LFO rate — a ~12 s swell of filter and gain
  gustDepthHz: 160, // the gust swing about the cutoff, Hz
  breathMin: 0.7, // the breathing factor's floor (the ticket's 0.7–1.0 band)
  breathMax: 1, // the breathing factor's ceiling
  chirpIntervalMin: 2, // s between chirps, the quiet bound
  chirpIntervalMax: 7, // s between chirps, the busy bound
  chirpBlipsMin: 2, // blips per chirp, low bound (the ticket pins 2–3)
  chirpBlipsMax: 3, // blips per chirp, high bound
  chirpAttackMsMin: 5, // envelope attack, ms — sound.md's 5–20 ms hit band
  chirpAttackMsMax: 20,
  chirpDecayMsMin: 100, // envelope decay, ms — under the ticket's 300 ms cap
  chirpDecayMsMax: 280,
  blipGapMs: 60, // the silence between two blips of one chirp, ms
  chirpWave: "sine", // the blip timbre — soft, the air-and-water family
  // The offline render proof (browser-only; sound.md's browser rule). The
  // wind rides a proof trim ramped 0.0001 -> level -> 0.0001 over the two
  // ramp edges; the chirp sits clear of both edges.
  offline: deepFreeze({
    sampleRate: 48000, // Hz of the proof render
    seconds: 1.5, // the render length, s
    rampSeconds: 0.1, // the ~100 ms ramp edges, s
    chirpAtSeconds: 0.4, // where the proof places its one chirp, s
  }),
});

// ---- Scene ------------------------------------------------------------------
const windSpeed = 2.5; // m/s, a soft breeze
const waveSize = 0.3; // m, gentle ripples
const waterLevel = -2; // m, the lake surface below the shore path
const walkSpeed = 2.2; // m/s, a stroll
const eyeHeight = 1.7; // m, per the target-dawn prompt
const fov = deepFreeze({ default: 60, min: 45, max: 85, refAspect: 1.6,
  // Ticket #284 (banked debt 1, the phone portrait framing): on portrait
  // aspects the vertical FOV caps here instead of at fov.max, so the tall
  // frame holds sky gradient, hills, water and meadow with intent. The cap
  // stays below the aspect where the horizontal view still carries the sun's
  // azimuth (tests/fov.test.mjs). portraitPitch tilts the portrait boot look
  // down by this many degrees, lifting the horizon and seating the lower
  // third on readable blades; 0 would leave the near bank at the frame edge.
  portraitMax: 74,
  portraitPitch: -4 });
// refAspect is the framed desktop capture (1280x800): the horizontal coverage
// it sees is held at every aspect, the vertical FOV adapts between min/max
// (design review round 2: the pinned vertical FOV cropped the sun on phones).

// Quality tiers; `default` is what a first run picks. grassCount stays under
// the 100 000-blade InstancedMesh budget of the threejs skill. Look pass 3
// (ticket 282): the near bank read as sparse spikes on smooth ground at
// 60 000 blades over the 70 m disc (4.7 blades per square metre); medium
// rises to 90 000 (7 blades per square metre) inside the same budget, so the
// foreground and the shore band carry the blade detail the targets show.
const quality = deepFreeze({
  default: "medium",
  low: { grassCount: 20000, reflectionSize: 128, drawDistance: 300 },
  medium: { grassCount: 90000, reflectionSize: 1024, drawDistance: 600 },
  high: { grassCount: 100000, reflectionSize: 2048, drawDistance: 900 },
});

// ---- Grass (ticket #282) ---------------------------------------------------
// The meadow batch's design values, named once here so no literal hides in
// the scene modules: the placement tolerances the ticket pins, the blade
// shape of the threejs skill §9 recipe, and the blade palette. The blade is
// taller and a shade wider than the skill's default scale — the direction's
// "long grass" and the look review's near-bank blade detail ask for it.
const grass = deepFreeze({
  // Placement: a disc of this radius around the player start; a blade roots
  // only this far above the water line, on ground no steeper than this, and
  // never inside the water mask's feather (the bank-side death line).
  radius: 70, // m
  dryMargin: 0.06, // m above waterLevel (fix round 6 look 3: 0.08 -> 0.06,
  // the floor of the 0.05..1 band — the first legal root hugs the level set
  // closer, so the shore strip reads as grass edge instead of bare ring;
  // the root still never stands in the water plane)
  slopeMax: 0.6, // forward-difference slope metric ceiling
  recentreShare: 0.5, // the walker recentres past radius * this share
  // Blade shape (skill §9): a tapered plane, bent slightly, sunk a touch
  // into the ground so the root never floats. Look round 1 (ticket 282):
  // the round-1 blade read as wide flat spikes; the target's carpet is
  // THIN blades, so the width drops and the instance width scale narrows.
  bladeWidth: 0.028, // m
  bladeLength: 1, // m before the instance scale
  bladeSegments: 6, // height segments of the blade plane (fix round 6 look 1:
  // 4 segments kinked the arch into an angular bend; 6 carry the curve)
  bladeBend: 0.28, // m of tip bend at full height (fix round 6 look 1:
  // 0.12 read as a straight spike; the target's blades ARCH — the bend now
  // carries a visible curve inside the 0..0.5 band)
  rootSink: 0.03, // m below heightAt the root sits
  heightMin: 0.38, // instance scale y, low bound (round 3: short dark blades
  // fill the gaps between the tall gold ones)
  heightMax: 1.7, // instance scale y, high bound (round 3 widened the spread)
  widthScaleMin: 1.0, // instance scale x/z, low bound (fix round 5 look 2:
  // the width knob moves — the count stays ticket-fixed — so the foreground
  // carpet closes the dark ground gaps instead of showing them through)
  widthScaleMax: 1.9, // instance scale x/z, high bound (fix round 6 look 1:
  // round 5 opened the range to 2.0 and round 6 tried 2.5, but the wide
  // ribbons fused the mat into one tan wall; 1.9 keeps the arched blades
  // overlapping while the dark tuft pockets read BETWEEN them, as the target
  // shows individual blades against shadow; the count stays ticket-fixed)
  // Placement density (look round 1 findings 1-2): the radius samples with
  // a power bias so the carpet concentrates near the camera, a clump noise
  // breaks the stripe into tufts, and coverage fades up the hill and onto
  // steep ground so no band or hard top edge remains.
  radiusBias: 2.5, // r = radius * u^p; p above 0.5 biases the disc towards the player
  // (fix round 6 look 1: 1.7 -> 2.5 thickens the near canopy so the ground
  // stops reading between the blades; the band is 0.6..3 — headroom stays)
  clumpFrequency: 0.3, // per metre of the clump noise (tufts a few metres wide)
  // Fix round 283 (look 4, the mid-band tuft tiling): the clump noise gains a
  // domain warp — the placement coordinates walk by this many metres of a
  // slower noise — so the tuft clumps go irregular instead of following the
  // noise lattice's grid, and a slow tuft noise below drives per-clump scale,
  // hue and yaw spread so far-shore tufts stop repeating.
  clumpWarp: 6, // m of domain shift at the warp noise's extremes
  clumpWarpFrequency: 0.13, // per metre of the warp noise
  tuftFrequency: 0.11, // per metre of the slow tuft noise
  tuftSizeSpread: 0.3, // share of blade scale gained/lost across the tuft noise
  tuftHueShift: 0.05, // hue shift across the tuft noise, added to the jitter
  tuftYawSpin: 1.6, // rad of coherent yaw drift across the tuft noise
  clumpFloor: 0.8, // acceptance inside the sparsest tuft (fix round 6 look 1
  // and 2: 0.7 -> 0.8 — the CEILING of the 0.6..0.8 band; the cap is recorded
  // in the round-6 report and the lever banked on ticket 283/#289 rather than
  // breaking the band; it fills the dips near and mid-field)
  clumpNoiseLo: 0.3, // the clump noise window: below, the sparsest tuft
  // (moved from grass.js with the value unchanged — fix round 6 design 2)
  clumpNoiseHi: 0.85, // the clump noise window: above, full tuft (same move)
  hillFadeStart: 5, // m above the water line where coverage starts thinning
  hillFadeEnd: 12, // m above the water line where coverage reaches zero
  slopeFadeStart: 0.25, // slope metric where the thinning starts, under slopeMax
  hillSizeShrink: 0.45, // share of the blade scale lost at full hill fade
  // The shore-ring fringe (fix round 2 finding 3): this share of the batch
  // hugs the lake's level set from the bank side, between these offsets, so
  // the grass meets the water all round the lake. Fix round 3 E narrowed the
  // bare collar: a bigger share starting at the water edge, so tufts sit
  // close to the water and the band stops reading as a path.
  shoreFringeShare: 0.4, // share of the count planted on the shore ring (fix
  // round 5 look 3, seventh listing: the bare tan ring survived to the water
  // edge in four of every seven directions; the bigger share gives the edge
  // band its blade count back. Round 6 look 3 holds it at the CEILING of the
  // 0.05..0.4 band — the cap is recorded in the round-6 report)
  shoreFringeMin: 0.05, // m outward from the level set the fringe starts at
  shoreFringeMax: 4, // m outward from the level set the fringe ends at
  shoreFringeWidth: 4, // fringe blades run this many instance widths wide:
  // at shore distance a 3 cm blade is a pixel; the wider fringe closes the
  // ground gaps so the tuft reads as a reed fringe at the water (round 3 E,
  // widened round 5, round 6 look 3: 3 -> 4 — the CEILING of the 1..4 band,
  // recorded in the round-6 report)
  shoreFringeBias: 1.45, // the inward offset bias exponent u^p (fix round 4:
  // named from the grass.js literal; round 5 eases 1.7 to 1.45 so the fringe
  // spans the whole dry ring instead of hugging the feather alone)
  shoreFringeHeight: 0.7, // fringe blades run this share of the height range
  // (fix round 4 design advisory: lone tall blades rose past the near carpet
  // and crossed the open water as wire lines; the trimmed fringe stays inside
  // the carpet's reach and reads as tufts)
  // Fix round 283 (look 6, the night rim): the moon rim share of the grass
  // rim at night. The rim colour reads the live key (the moonlight), so the
  // night carpet carries a cool edge light — rim-lit silhouettes, as the
  // target's night grass shows — at a whisper over the body fill.
  nightRimShare: 0.35,
  clumpHeightCoupling: 0.5, // share of height lost at the sparsest tuft edge
  // (fix round 4 design advisory, lone blades: blade height couples to the
  // clump tone, so the density dips stay low and lone blades stop rising past
  // the carpet over the water; tuft cores keep the tall gold)
  // Blade palette: root-to-tip albedo ramp plus the per-instance HSL jitter.
  // Look pass 2 (ticket 282): the skill's ramp multiplied by the instance
  // jitter landed near-black under the dusk key; both halves lift so the
  // blades read as lit meadow, not silhouettes.
  rootColor: "#17421f", // deep saturated green (fix round 5 look 1: the dusk
  // key is orange; an albedo whose g/r ratio sits under the key's g share
  // renders warm however green it is, so the roots carry a saturated green
  // that survives the light and the mat keeps green depth at the ground)
  tipColor: "#cf9a3e", // warm gold (fix round 5 look 1: the critic's seeded
  // capture governs — the tips must read gold from the low sun while the
  // roots stay green; the instance jitter multiplies both ends of a blade
  // equally, so the hue step survives the multiply)
  hueMin: 0.22,
  hueSpan: 0.09, // round 3 C: wider hue spread — green and gold blades side by side
  saturation: 0.32,
  lightnessBase: 0.5, // round 3 C: wider swing — dark blades among gold ones
  lightnessSpan: 0.22, // fix round 6 look 2: 0.26 -> 0.22 — the per-blade
  // contrast cap steps down so the mid-band clumps read as shapes and the
  // phone speckle (white aliasing dots) loses its brightest sparks; the
  // wildness pin (lumStd) still guards the spread
  // The golden rim light on sun-facing bank tops (look review debt of #281):
  // a warm emission term weighted by how much the blade normal faces the sun.
  rimColor: "#ffab5e",
  rimStrength: 1.2, // fix round 6 design 1 (was 2.0): the rim-off bisect showed
  // the 2.0 emission coating the whole mat tan and killing the green body, so
  // the strength drops and the gold survives as a tip sheen on the faces
  // turned to the low sun (round 3: 1.5 -> 2.0; round 6: 2.0 -> 1.2, inside
  // the 0..2 band)
  // The backlit lobe (fix round 2 finding 5): the dusk sun sits ACROSS the
  // lake, so the camera-facing side of every blade faces away from it — a
  // front-facing rim can never glow in this frame. The target's gold meadow
  // is backlit translucency: light through the blade. This lobe weights the
  // face turned away from the sun, so the lit carpet glows gold at dusk.
  backlitStrength: 0.65, // share of the rim colour the backlit lobe carries
  // (round 3: 0.8 -> 0.65 so the lit tips glow without washing the mat;
  // round 5: 0.85 — the camera sees the backlit side of every blade;
  // fix round 6 design 1: eased back to 0.65 so the gold reads as a TIP
  // SHEEN on the lit face while the body keeps its green depth)
  backlitPower: 2.0, // the backlit lobe broadens by this power (fix round 6
  // design 1: 1.5 -> 2.0 narrows the lobe so the backlit gold reads as a tip
  // sheen on the faces turned to the sun's side, not a coat over the mat)
  // The eight look literals that hid in grass.js (fix round 2 design lane):
  // the blade normal's upward lean, the environment fill, the rim's height
  // ramp, the gust phase rate and the three sway amplitudes. Same values as
  // the literals they replace — the move carries no behaviour change.
  normalUp: 0.7, // the blade normal leans this far from flat towards up
  envMapIntensity: 0.5, // environment fill on the blades
  rimHeightBase: 0.1, // rim weight at the blade root (fix round 6 design 1:
  // 0.25 -> 0.1 — with the rim off the bisect the body reads deep green, so
  // the emission must sit at the tip as a sheen, not coat the whole blade)
  rimHeightGain: 1.0, // rim weight gained from root to tip (round 5 look 1:
  // the glow concentrates at the tip; round 6 design 1 takes the gain to the
  // CEILING of the 0..1 band so the sheen stays a tip and the root stays
  // shaded — the cap is recorded in the round-6 report)
  rimPower: 2.5, // the rim light broadens on sun-facing blades by this power
  // (moved from grass.js with the value unchanged — fix round 6 design 2)
  phaseX: 0.35, // rad per metre of x — the sway phase decorrelates nearby
  // blades (moved from grass.js, value unchanged — fix round 6 design 2)
  phaseZ: 0.27, // rad per metre of z (same move)
  swayZRate: 0.8, // the side sway runs a shade under the main frequency
  // (same move)
  gustPhaseRate: 0.2, // the gust envelope decorrelates by this per phase rad
  ampBase: 0.05, // m of tip sway at rest, per unit of height squared
  ampGust: 0.1, // m of extra tip sway at a full gust
  ampZ: 0.04, // m of side sway at a full gust
  // Fix round 3 (look MUST 1 and 4, design MUST 1): wildness, shade and the
  // distance fade. leanMax tilts each blade off vertical on a random axis;
  // curveSpread bends it per instance; rootShade darkens the root end so the
  // mat carries a shaded side; pocketShade darkens tuft edges (self-shadow
  // pockets); the fade start/end/colour blend far blades into one soft mat so
  // the middle ring stops aliasing into speckle (look MUST 2) and sits apart
  // from the near hill (look MUST 5, ring half only — the hill base is ticket 283).
  leanMax: 0.6, // rad of tilt at the wildest blade (uniform 0..this)
  curveSpread: 0.4, // m of per-instance tip curve, both signs (fix round 6
  // look 1: 0.3 -> 0.4 — with the geometry bend the blades ARCH and overlap
  // like the target instead of standing as spikes)
  rootShade: 0.35, // root-end diffuse multiplier of the root-to-tip shade
  // (fix round 6 design 1: 0.45 -> 0.35 deepens the root shade so the mat
  // body sits in shadow between the lit tips)
  pocketShade: 0.55, // share of albedo lost at the sparsest tuft edge
  // (fix round 6 look 1: 0.45 -> 0.55 darkens the tuft edges so the dark
  // pockets read as shadow between blades, not as ground show-through)
  distanceFadeStart: 14, // m from the eye where the far blend starts (fix
  // round 6 look 2: 18 -> 14, so the mid-band loses its per-blade contrast
  // before the speckle band even starts)
  distanceFadeEnd: 85, // m from the eye where blades are fully the mat tone
  farMatColor: "#aca469", // the soft warm mat the far blades blend into
  // The haze blend (fix round 6 look 2): beyond the mat fade the diffuse
  // melts toward the LIVE fog colour (scene.js copies scene.fog.color into
  // uHazeColor each frame), so the mid band sits back into the terrain haze
  // instead of marking on it as tan dashes.
  hazeStart: 40, // m from the eye where the haze blend starts
  hazeEnd: 140, // m from the eye where blades are fully the haze tone
  hazeMix: 0.5, // share of the haze tone at full blend (0..1)
  // The tip sheen (fix round 6 design 1): the vertex ramp holds the root
  // green through this share of the blade and runs the gold over the top,
  // so gold is a sheen on the lit tip, not a coat over the whole blade.
  tipSheenStart: 0.55,
});

// ---- Palettes: one per time of day ------------------------------------------
// The direction file names the four moods; these numbers render them.
// Every stop carries the SAME key set (ticket 283): sampleTimes in
// stillwater/src/time.js interpolates every number and colour linearly
// between the adjacent stops, so a key missing from one stop would break
// the sampler. The dusk values are the reviewed look (rounds 5-14); the
// other stops carry their mood's values in the same shape. bloomThreshold
// is gone: the ticket pins the bloom threshold to the sampled exposure
// (2.5 / exposure, SKILL.md §11) on every frame the time changes.
const times = deepFreeze({
  dawn: {
    // Fix round 283 (item 1, the dawn sun out of frame): the azimuth 200 put
    // the disc BEHIND the pinned camera, so the frame carried no sun at all.
    // The sun now sits low over the far hills inside the frame: azimuth 10
    // (inside the phone half-angle of the view, tests/dawn-light.test.mjs),
    // disc elevation 7.5 clearing the 6.5-degree saddle at that azimuth, and
    // the key elevation with it so the far rim cannot shadow the bowl.
    sunElevation: 7.5,
    sunDiscElevation: 7.5,
    sunAzimuth: 10,
    skyTurbidity: 3,
    skyRayleigh: 2.0,
    skyMie: 0.004,
    skyG: 0.8,
    // Fix round 283 (item 1): with the sun in frame the dawn frame reads a
    // shade brighter — the rose and gold sky tokens need the headroom the
    // 0.32 exposure ate.
    exposure: 0.42,
    sunColor: "#ffc4a0",
    hemiSkyColor: "#d9aec6", // fix round 283 (cluster 3): the rose fill that reaches the slopes
    hemiGroundColor: "#6d4a48", // rose earth: the dawn ground bounce carries the palette
    fogColor: "#c8b4c2",
    // Fix round 283 (item 2, the dawn water): the measured lake was brown
    // mud (82,65,51). The body lifts to rose-gold and the mirror share to
    // 1.8 so the lake carries the pink sky the way target-dawn shows.
    waterColor: "#e0bca8", // rose-gold light on glass-flat water
    // Fix round 283 pass 2: the dawn key lifts a shade — the rose light has
    // to reach the hills the way the target's low sun does, not leave them
    // as dark olive silhouettes.
    sunIntensity: 2.8, // fix round 283 pass 3: the rose light must model the slopes, not leave them olive
    hemiIntensity: 1.2, // fix round 283 (cluster 3, design 3): the rose light reaches the land
    fogDistance: 650, // thin mist on the water
    moonElevation: 8,
    moonAzimuth: 300,
    cloudCoverage: 0.1, // thin morning veil
    cloudDensity: 0.28,
    cloudColor: "#f6c6ae", // pale rose
    cloudCeilingDegrees: 26,
    skyHorizonColor: "#ffc07e", // warm gold at the horizon line (fix round 283 cluster 3: the rose-gold dawn)
    skyMidColor: "#ffcf9a", // pale gold band
    skyZenithColor: "#d78bab", // rose-pink overhead (fix round 283 cluster 3)
    skyMidDegrees: 14,
    skyZenithStartDegrees: 8,
    skyZenithDegrees: 40,
    sunCoreColor: "#ffc489", // the warm core the bloom seeds around (fix round 283: a warmer dawn sun)
    sunCoreHotColor: "#ffc98e",
    sunCoreDegrees: 2.8,
    sunHaloDegrees: 7,
    sunHaloIntensity: 0.75, // fix round 283 (look 1): lifted for the warm glow around the disc
    sunCoreIntensity: 1.8,
    sunGlowDegrees: 20, // the wide warm wash around the disc
    sunGlowIntensity: 0.28, // fix round 283 (look 1): the warm bloom the target's dawn sun carries
    // Fix round 283 (item 1): the seed was tuned against the old 0.32
    // exposure threshold (7.81); at the new 0.42 the threshold is 5.95, so
    // the seed drops to 7.2 — just over the line, the tight-halo bound the
    // dusk stop carries (tests/dawn-light.test.mjs).
    sunSeedIntensity: 7.4, // the bloom seed: just over the 2.5/exposure line;
    // the excess above it is what the bloom kernel spreads (fix round: a fat
    // excess fed the mip chain blocky rectangles)
    waterShoreTint: "#8a6a50",
    waterShoreFade: 0.6,
    // Fix round 283 (item 2): the near-water tone warms with the hour instead
    // of staying a dark green under a rose sky.
    waterNearColor: "#55483c",
    waterMirrorShare: 1.8, // the sky-mirror lift of the rose-gold mirror
    waterFresnelFloor: 0.28, // fix round 283: the dawn lake mirrors the pink sky from mid angles
    waterBodyFill: 0.5, // fix round 283: the rose body carries the dawn lake
    mistStrength: 0.7, // fix round 283 (look 2): the low mist band over the water
    meadowTipGreen: 0.45, // the dawn carpet takes a warm-green tint, tips kept gold-heavy
    waterChop: 1.0, // the reviewed still-water ripple at dawn
    ridgeHazeMix: 0.45, // fix round 283 (look 8): the dawn ridges fade into the rose haze
    groundTint: "#d9b4c0", // fix round 283 (design 3): the dawn ground carries the palette rose
    groundTintReach: 260, // fix round 283 (cluster 3): the dawn rose reaches the hills
    envIntensity: 0.7, // fix round 283 (cluster 3): a rose dawn fill over the slopes
    meadowLightColor: "#d9e2cf", // the palette-light lever: pale green lift under the low sun
    bloomStrength: 0.25,
    bloomRadius: 0.05,
    vignetteStrength: 0.22,
    vignetteSize: 0.8,
  },
  noon: {
    sunElevation: 55,
    sunDiscElevation: 55,
    sunAzimuth: 200,
    skyTurbidity: 2,
    skyRayleigh: 1.0,
    skyMie: 0.004,
    skyG: 0.8,
    exposure: 0.38,
    sunColor: "#fff3e0",
    hemiSkyColor: "#bcd6ff",
    hemiGroundColor: "#4a5a2c",
    // Fix round 283 (item 6, the milky noon): the fog tint deepens a step so
    // the grass and ridge hazes melt into a powder-blue distance instead of
    // a milk-mint wash over the hills.
    fogColor: "#a3bdd2",
    // Fix round 283 (item 5, the noon lake): the body lifts to a bright sky
    // blue and the mirror share to 1.6, so the lake mirrors the deepened blue
    // sky instead of reading dark charcoal.
    waterColor: "#66a8f0", // the lake a blue mirror, lifted toward the target sample (fix round 283 pass 4)
    waterFresnelFloor: 0.19, // fix round 283 (cluster 2): the noon lake mirrors, but the body carries the blue
    waterBodyFill: 1.9, // fix round 283 (cluster 2): the body lifts toward the token blue; the add-on body has no ambient term
    mistStrength: 0.05, // a clear noon
    meadowTipGreen: 0.8, // fix round 283 (look 5, design 4): the noon carpet reads bright green
    // Fix round 283 pass 2: the noon key eases from 3.2 and the hemi fill
    // from 0.8 — at 3.2/0.8 the dry tops blew through ACES to pale mint
    // cards with a neutral wash eating the saturation; at 2.6/0.55 the key
    // models the slopes, the hollows read dark and the tops stay dry gold.
    sunIntensity: 2.2,
    hemiIntensity: 0.55,
    // Fix round 283 pass 3: the bright-day fill eases from 0.6 — the flat
    // IBL lift plus a clipped key left the hills as pale mint cards; with the
    // fill at 0.35 the key models the slopes again and the green holds.
    envIntensity: 0.35,
    fogDistance: 2000, // crisp noon air: at 1000 the far hills read 90% fog
    // and the whole valley went milk-mint against the target's saturated green
    moonElevation: 20,
    moonAzimuth: 260,
    // Fix round 283 pass 2/3: sparse cumulus needs a lower coverage
    // threshold than 0.14's old neighbour row but the shell's threshold mask
    // opens hard-edged supports once the field is cut wide, so 0.13 at a
    // third of the density keeps discrete soft bodies on the blue without
    // sheeting over or carding the sky.
    cloudCoverage: 0.13, // sparse cumulus bodies on the blue
    cloudDensity: 0.3,
    cloudColor: "#fdf6ec", // white bodies
    cloudCeilingDegrees: 34,
    skyHorizonColor: "#d8e2ea", // a pale warm-neutral horizon
    // Fix round 283 (item 4, the slate noon sky): the zenith deepens to a
    // true blue and the ramp steepens into the framed band — the pinned
    // frame's sky tops out near 30 degrees, so a ramp completing at 55 left
    // the whole frame in the mid->zenith lerp, which read slate (92,130,156).
    skyMidColor: "#7db4dc", // the blue deepening overhead
    skyZenithColor: "#2e6cb8", // the deep blue upper sky
    skyMidDegrees: 22,
    skyZenithStartDegrees: 12,
    skyZenithDegrees: 36,
    sunCoreColor: "#fff4dc",
    sunCoreHotColor: "#fff0d0",
    sunCoreDegrees: 2.2,
    sunHaloDegrees: 6,
    sunHaloIntensity: 0.5,
    sunCoreIntensity: 2.4, // the high white sun; under the bloom threshold
    sunGlowDegrees: 16,
    sunGlowIntensity: 0.12,
    sunSeedIntensity: 16,
    waterShoreTint: "#7d5a3c",
    waterShoreFade: 0.6,
    // Fix round 283 (item 5): the gated near-water tone reads a blue slate
    // instead of a dark green under a blue mirror.
    waterNearColor: "#51708c", // fix round 283 (cluster 2): the gated near-water tone reads blue, not slate
    // Fix round 283 pass 3: the mirror share eases back — at full share the
    // pale horizon sky the lake centre mirrors greys the body; the blue comes
    // from the body with the mirror shaping it (the review's target sample is
    // the body hue).
    waterMirrorShare: 1.1, // the sky-mirror lift of the blue mirror
    waterChop: 1.0, // the reviewed still-water ripple at noon
    // Fix round 283 (item 6): the ridge haze drops to a light haze. The one
    // global 0.5 mix washed the far hills to pale mint cards; at 0.12 the
    // hill shapes keep their green and the hollows and tops read.
    ridgeHazeMix: 0.12,
    groundTint: "#ffffff",
    groundTintReach: 260, // white tint: the reach is moot, named for the key set
    meadowLightColor: "#6fbf5f", // pushes the gold-tipped blades back to green under the white noon key
    bloomStrength: 0.25,
    bloomRadius: 0.05,
    vignetteStrength: 0.22,
    vignetteSize: 0.8,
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
    // that far: at the saddle the far rim shadows the whole bowl (bisected
    // in captures). Two elevations, one sun: 6.8 lights the valley, 5.9
    // seats the disc.
    sunElevation: 6.8,
    sunDiscElevation: 5.9,
    sunAzimuth: 14,
    skyTurbidity: 6, // round 5: dust for a warm skirt; the wide gold band is the horizon glow shell
    skyRayleigh: 1.0, // look review 281 r1: the Rayleigh phase peaks at the sun azimuth (the pale column); less of it warms the column and deepens the zenith
    skyMie: 0.0003, // round 5: a whisper; 0.0015 domed the whole horizon white
    skyG: 0.85, // round 5: the lobe still hugs the sun, the skirt stops clipping
    cloudCoverage: 0.16, // thin overcast; moved here from scene.js (review S3)
    cloudDensity: 0.35, // soft cloud bodies; same values as before the move
    cloudColor: "#f2b28c", // rose-gold, the target's lit cloud hue
    cloudCeilingDegrees: 30, // look review 281 round 2 finding e: at 22 the fade ate the only body row and left the gold band, whose hue the clouds cannot contrast against; 30 keeps the bodies in the mauve-to-teal zone
    mistStrength: 0.2, // a thin dusk mist over the water
    meadowTipGreen: 0, // the dusk gold tips stay (fix round 283: the lever must not touch the reviewed dusk)
    exposure: 0.55, // round 5: a shade brighter — the fill yielded to the key
    sunColor: "#ffa058",
    hemiSkyColor: "#6fa083", // round 5: saturated sage-teal dome: shaded slopes read green, not grey
    hemiGroundColor: "#5c4b2f", // olive-warm bounce: hollows stay cool, not rust
    fogColor: "#f2ae7e", // round 7: warmer horizon gold — the middle ridges take the haze and sit back
    waterColor: "#4a5a61",
    waterShoreTint: "#7a5236",
    waterShoreFade: 0.6,
    waterNearColor: "#303d33",
    // The reviewed dusk look stays: mirror share and chop at 1, the ridge
    // haze at the reviewed 0.5, the ground tint white.
    waterMirrorShare: 1.0,
    waterChop: 1.0,
    waterFresnelFloor: 0.18, // the reviewed dusk mirror floor, named per stop
    waterBodyFill: 0.05, // the reviewed dusk body stays as banked
    ridgeHazeMix: 0.5,
    groundTint: "#ffffff",
    groundTintReach: 42, // the reviewed dusk foreground shade keeps its reach
    sunIntensity: 6.5, // round 6: the side rake carries the gold rims and the long shadows
    hemiIntensity: 1.0, // round 6: the key shapes the slopes; the fill only keeps shade green
    fogDistance: 340, // round 7: one step denser than round 6's 420 — the middle ridges carry real aerial-perspective haze while the near shore (40 m) stays crisp and the far ridge still dissolves; pinned in tests/dusk-light.test.mjs
    envIntensity: 0.55, // round 6: the environment bake lifted one step: the bowl floor keeps visible relief until the water ticket paints the lake (design review 2)
    meadowLightColor: "#ffffff", // the reviewed dusk look is untouched by the lever
    sunCoreColor: "#ff8c3a",
    sunCoreHotColor: "#ff8438", // the deeper warm centre of the disc (round 8)
    sunCoreDegrees: 3.0, // fix round 283 (look 3): the 3.2 degree dome read as
    // a soft blob at the frame scale; 3.0 keeps the seated half-disc while the
    // crisper core edge and the tighter seed carry the crisp read
    sunHaloDegrees: 8, // look review 281 round 1: the 10 deg ring bled pale; the halo tightens onto the disc
    sunHaloIntensity: 0.85, // look review 281 round 1: a shade under the round-14 glow so the band stays gold
    sunCoreIntensity: 2.05, // round 8: opaque body below the ACES white-clip point
    sunGlowDegrees: 26, // fix round 283 (look 3): 34 deg domed the wash past the
    // ridge; 26 keeps the warm spill on the nearby ridge and off the sky
    sunGlowIntensity: 0.5, // fix round 283 (look 3): a shade under the 0.6 wash
    sunSeedIntensity: 5.4, // the bloom seed: the tight radial bloom the look
    // review asks for — just over the 2.5/exposure line (4.55 at this
    // exposure), because a fat excess fed the mip chain blocky rectangles and
    // read as a diffuse white blob instead of a crisp disc (fix round 283)
    bloomStrength: 0.25, // strength of the bloom pass (was a literal in scene.js)
    bloomRadius: 0.05, // look review 281 round 1: tightened from 0.12 — the wide radius smeared the bright horizon into a pale wash over the sky
    vignetteStrength: 0.22, // corner darkening (was a literal in scene.js)
    vignetteSize: 0.8, // distance from centre where the vignette starts (was a literal)
    skyHorizonColor: "#f08a70", // rose at the horizon line (fix round 283: the
    // banded orange slab became one gradient: rose -> gold -> teal)
    skyMidColor: "#ffb45e", // the gold band melting up from the rose
    skyZenithColor: "#4aa093", // the teal the upper sky ramps to
    skyMidDegrees: 16, // the gold completes its rise here
    skyZenithStartDegrees: 5, // the teal ramp starts low and STEEP: the pinned
    // frame's sky tops out near 30 degrees, and a ramp completing at 44
    // leaves the whole frame in the gold->teal lerp, which passes through
    // olive at shallow angles (bisected in the fix-round capture). The
    // crossover sits where the haze gain washes it pale instead.
    skyZenithDegrees: 24,
    moonElevation: 12,
    moonAzimuth: 290,
  },
  night: {
    sunElevation: -1.5, // just under the horizon: a dark blue glow, not black
    sunDiscElevation: -1.5,
    sunAzimuth: 180,
    skyTurbidity: 2,
    skyRayleigh: 1.0,
    skyMie: 0.005,
    skyG: 0.8,
    exposure: 0.9,
    sunColor: "#a8bcff", // the night stop's sun slot carries the moonlight (SKILL.md §12)
    // Fix round 283 (item 7, the black hills): the measured hills sat at
    // (1,2,2). The cool fill lifts: the hemisphere carries a stronger, lighter
    // blue sky tone and the moon key a shade more — the camera-facing slopes
    // read dark blue-grey under side moonlight instead of cutting black.
    hemiSkyColor: "#6d8cc0", // fix round 283 (look 6): the cool fill lifted so the shapes read blue-grey
    hemiGroundColor: "#1a2030",
    fogColor: "#0e1830",
    waterColor: "#131f33", // stars and hills in the water
    sunIntensity: 1.0,
    hemiIntensity: 2.0, // fix round 283 (look 6): the lift that reads dark blue-grey, not crushed black
    fogDistance: 850,
    moonElevation: 9, // fix round 283 (item 2, the moon path): the night key is
    // the moon and the water's sun path reads under it. On flat water the path's
    // mirror point sits at eyeHeightAboveWater / tan(elevation) metres out along
    // the moon's azimuth; at 35 degrees that point sat 7 m out — on the bank,
    // before the water even starts (tests/night-light.test.mjs pins the band).
    // 9 degrees lands it mid-lake, and the low raking moon keeps the night
    // shadows long like the target's.
    moonAzimuth: 14, // fix round 283 (item 2): the moon sits on the camera's side
    // of the sky (azimuth 0 is the pinned view direction), inside the phone
    // frame's horizontal half-angle, so the path reads across the visible lake
    // instead of off to one side.
    cloudCoverage: 0.04, // a near-clear sky so the stars read
    cloudDensity: 0.18,
    cloudColor: "#5a6a8c", // moonlit grey-blue bodies
    cloudCeilingDegrees: 22,
    skyHorizonColor: "#2c3a5e", // the direction's faint horizon glow
    skyMidColor: "#1d2946",
    skyZenithColor: "#141c3a", // the deep indigo upper sky
    skyMidDegrees: 18,
    skyZenithStartDegrees: 10,
    skyZenithDegrees: 40,
    sunCoreColor: "#3a4668", // the disc is under the ridge at night and its core fades out
    sunCoreHotColor: "#333f60",
    sunCoreDegrees: 2.0,
    sunHaloDegrees: 6,
    sunHaloIntensity: 0.2,
    sunCoreIntensity: 0,
    sunGlowDegrees: 12,
    sunGlowIntensity: 0.06,
    sunSeedIntensity: 0, // the night sky must not bloom
    waterShoreTint: "#2a221c",
    waterShoreFade: 0.5,
    waterNearColor: "#10161e",
    waterMirrorShare: 1.0, // the reviewed night mirror keeps its share
    // Fix round 283 (item 10, the moon path): the one airbrushed smear breaks
    // into shimmering shards — the chop lifts the ripple distortion so the
    // existing ripple normals cut the reflected moon glow into glitter.
    // Pass 2: 1.5 left the outer band a soft smear; 2.4 shatters it.
    waterChop: 2.4,
    // Fix round 283 (item 6): the night ridge haze stays low so the hills
    // keep their own blue-grey tone instead of dissolving into the dark fog.
    ridgeHazeMix: 0.3, // fix round 283 (look 8): the night ridges fade toward the fog with distance
    mistStrength: 0.12, // a thin night mist on the water
    waterBodyFill: 0.25, // the night body keeps its deep blue with a moonlit lift
    meadowTipGreen: 0.55, // the night carpet cools toward the palette light
    waterFresnelFloor: 0.3, // the night mirror keeps its share under the lifted fill
    // Fix round 283 (item 8, the pale holes): the terrain albedo under the
    // night grass multiplies toward this cool dark tone near the camera, so
    // the blade gaps read dark like the blade silhouettes instead of pale
    // grey-blue holes; beyond the ground-shade distance the tint releases.
    groundTint: "#5a6478",
    groundTintReach: 42, // fix round 283 (cluster 5): the night keeps the reviewed short reach; the lifted fill carries the hills
    envIntensity: 0.5, // fix round 283 (look 6): the moonlit fill lifted a step with the hemisphere
    meadowLightColor: "#46608f", // cools and dims the carpet: the night meadow was reading bronze
    bloomStrength: 0.25,
    bloomRadius: 0.05,
    vignetteStrength: 0.22,
    vignetteSize: 0.8,
  },
});

// ---- Stars (ticket 283, SKILL.md §10) -------------------------------------
// The night sky's 4000 points: the count the skill pins, the base point
// size, the star colour and the seeded position stream (the meadow's
// seeded-rng precedent: a determinism knob, so captures and tests agree).
// Fix round 283 (look 5): the field varies in size and magnitude, one draw
// per star driving both (the bright stars are the big ones) and the squared
// draw biasing the field dim — many faint, few bright, as target-night shows.
const stars = deepFreeze({
  count: 4000,
  size: 1.6,
  sizeSpread: 1.4, // the size swing about `size`: size * (1 +- sizeSpread/2)
  magnitudeFloor: 0.25, // the dimmest star's brightness share
  magnitudeSpan: 0.75, // the brightness swing above the floor (floor+span <= 1)
  color: "#ffffff",
  seed: 283,
});

// ---- The time control (ticket 283) ----------------------------------------
// The slider geometry the ticket pins and the [/] key step, plus the track
// width the HUD strip paints (fix round 283 design 5: the width leaves the
// CSS literal for a name; the page writes it as --time-track-width). The
// markup carries min/max/step nowhere: scene.js writes them onto the element
// at boot, so the control briefly holds the HTML defaults (fix round 283
// SHOULD 3: the old comment claimed the attributes lived in the markup).
const timeControl = deepFreeze({
  min: 0,
  max: 4,
  step: 0.001,
  keyStep: 0.05,
  trackWidth: 240, // px of slider track on the HUD strip
});

// ---- Settings (ticket #288) ------------------------------------------------
// The persisted settings surface: the one storage key the localStorage
// adapter reads and writes, the mouse-sensitivity band and step the panel
// pins, the volume band and step, the fov step (the fov band itself reads
// tokens.fov min/max/default) and the numeric readout column of the
// settings rows. The quality tiers are tokens.quality; nothing here
// restates them.
const settings = deepFreeze({
  key: "stillwater.settings.v1",
  sensitivityMin: 0.2,
  sensitivityMax: 3,
  sensitivityDefault: 1, // the neutral 1:1 look (walk.js LOOK_RAD_PER_PIXEL)
  sensitivityStep: 0.1,
  volumeMin: 0,
  volumeMax: 1,
  volumeStep: 0.05,
  fovStep: 1,
  readoutWidth: 48, // px of the readout column, on the 4 px scale
});

// ---- Terrain rim light (ticket 283 banked debt) ---------------------------
// The sun-side rim on the hills: a view-grazing emission term weighted by
// how much the surface normal faces the key light. The colour reads the
// live key (the palette's light), so the rim follows the time of day; these
// two name its strength and its grazing power.
const terrainRim = deepFreeze({ strength: 0.55, power: 2.4,
  // Ticket 283 fix round (banked debt 3, flat silhouettes): the squared
  // sun-facing slope wash, warm-tinted by the live key colour, so sun-facing
  // crests carry light and shaded slopes stay cool at every hour. Fix round
  // 283 (item 11, the dusk slopes): 0.65 -> 0.85 — the dusk sun-facing slopes
  // carry a warm light gradient the review names; above ~1 the wash would
  // coat the whole mat (tests/tokens.test.mjs bands it 0.2-1.5).
  sunSideGain: 0.85 });

// ---- Terrain ridge haze (ticket 283 fix round, look 6) ----------------------
// Far slopes lighten and warm with distance: beyond `start` metres of view
// the terrain albedo mixes toward the live fog tint (the palette's warm sky
// hue at the horizon) by the per-palette ridgeHazeMix below, so the far
// ridges stack back into the haze instead of reading as cut-outs of one
// value. The near shore stays crisp: the mix is zero inside `start`. Fix
// round 283 (item 6): the mix moved OUT of this group and into the four
// palettes — one global 0.5 mix milked the noon hills to mint cards, while
// dusk keeps its reviewed 0.5.
const terrainHaze = deepFreeze({ start: 70, end: 420 });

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
  shell,
  soundLevels,
  birdScaleHz,
  birdBand,
  audio,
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
  grass,
  times,
  stars,
  timeControl,
  settings,
  terrainRim,
  terrainHaze,
});

export default tokens;