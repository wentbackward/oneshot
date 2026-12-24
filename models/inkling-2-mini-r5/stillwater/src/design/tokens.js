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
  clumpFloor: 0.8, // acceptance inside the sparsest tuft (fix round 6 look 1
  // and 2: 0.7 -> 0.8 — the CEILING of the 0.6..0.8 band; the cap is recorded
  // in the round-6 report and the lever banked on #283/#289 rather than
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
  // from the near hill (look MUST 5, ring half only — the hill base is #283).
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
    // shallow water keeps the lake's warm reflected light. Fix round 3 E
    // (collar): the round-5 tone at 0.45 rendered as a pale tan path circling
    // the whole lake; the tone steps down to a deeper shore earth and the
    // weight rises to the pinned ceiling, so the waterline reads as warm
    // shallow water over bank soil instead of a pale collar.
    waterShoreTint: "#7a5236",
    waterShoreFade: 0.6, // 0-1 mix weight of the shore tone at the level set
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
  grass,
  times,
});

export default tokens;