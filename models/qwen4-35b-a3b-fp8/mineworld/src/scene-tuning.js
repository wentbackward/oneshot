// scene-tuning.js — the scene tuning constants, ticket 304.
//
// Moved out of scene.js for the gate's node test loop: scene.js imports
// three and its addons through the browser import map, which the gate's
// clean checkout (no node_modules, nothing installed) cannot resolve,
// yet mesher-config.test.mjs must audit SCENE_TUNING (the shadow texel
// size guard, the fog placement). The constants are pure numbers and
// ride here byte-identical; scene.js keeps every three-dependent
// behaviour and imports the constants from here.

export const SCENE_TUNING = {
  // Sky shape, tuned toward the token palette by capture-and-sample rounds
  // (ticket 304 review findings 2 and 3). The old pair (rayleigh 2.2,
  // mie 0.004) measured as a milky white wash; the census below is from
  // the fixed tuning: sky-top blue-minus-red 88, against the sky token's
  // 89.
  turbidity: 2,
  rayleigh: 1.0,
  // Round two measured the wide milky burn: the mie coefficient and the
  // bloom pass do not move it (the sky's own radiance near the sun is
  // saturated at every mie value), so the glow is shrunk with the bloom
  // pass and the exposure, and the census now measures the milky AREA
  // instead of one fixed corner pixel (frame-census.test.mjs).
  mie: 0.0002,
  mieG: 0.8,
  // Round two: the old scale drew long stretched streaks. A higher scale
  // (smaller noise cells), lower coverage and density and a higher
  // elevation read as small round puffs with soft edges.
  cloudScale: 0.0006,
  cloudCoverage: 0.32,
  cloudDensity: 0.4,
  cloudElevation: 0.6,
  // Low warm sun from the side: the view looks north-west, so a west sun
  // rakes across it without the disc in frame.
  sunElevation: 30,
  sunAzimuth: 315,
  // Light and atmosphere. Exposure feeds the hue-preserving rolloff pass
  // below (the built-in operator is off). The key carries the daylight:
  // round two measured the lit dirt faces washing to salmon because the
  // cool hemisphere fill and the sky environment diluted the warm sun
  // (review B, finding 7). The fill is trimmed so lit faces keep their
  // hue while shaded faces stay readable.
  exposure: 0.9,
  sunIntensity: 24,
  // The fill carries every shaded face (the sky environment is off, see
  // below) and lifts cast-shadowed tops out of black: measured a shadowed
  // grass top at (25,44,11) with hemi 1.1 and (42,70,22) at 2.6, while the
  // lit top barely moves (200 to 207), so the sun stays dominant.
  hemiIntensity: 2.6,
  // The sky environment is raw sky radiance, far brighter than a bounce
  // light should be: measured at 0.3 its cool blue reflected additively
  // onto lit dirt and lifted green and blue, turning the lit earth rows
  // salmon (review round 2, look 12/13: 68 dash pixels at 0.3, 1 at 0).
  // It stays off; the hemisphere fill carries the shading side instead,
  // warmed by the dirt bounce below so shaded faces stay brown (look 7).
  environmentIntensity: 0,
  // Linear distance fog in the sky's own horizon radiance (review round 3,
  // fixes 1 and 7; round 4 residual 4 pushes far out). The curve carries
  // three measured jobs: fogNear sits beyond the near and mid terraces so
  // they stay saturated and shaded; the rim ring (67-122 blocks from the
  // two captured views) sits MID-GRADIENT, so nothing saturates into a flat
  // sheet past fogFar and the rim melts gradually instead of cutting out;
  // and the colour equals the sky horizon band, sampled once below, so no
  // seam marks where fog meets sky. The ridge still hides the world edge
  // geometrically.
  fogNear: 55,
  fogFar: 160,
  // Shadows: one box over the world centre until the player exists. The
  // round-3 smudges on the tops were coarse-map penumbra; the round-4 beat
  // was the texel grid marching against the block grid on grazing terrace
  // steps. Tightening the extent to the near terrain lands the texel at
  // 72/2048 = 0.035 world units, fine enough that the beat stops reading as
  // a strict per-step repeat, and the rim walls fall outside the frustum
  // where the grazing acne lived (guard: mesher-config).
  shadowMapSize: 2048, // skill §14 value, restored for crisp cast edges
  shadowExtent: 36,
  shadowNear: 1,
  shadowFar: 400,
  // Post chain (§11): bloom sees the scene before exposure. The threshold
  // sits above the pale horizon band's radiance (review round 3, fix 7): at
  // 3.89 the high-pass passed that band and the software-GL mip blur laid a
  // bright diagonal wedge into the start sky. Above the band the wedge is
  // gone and only genuine highlights (cloud silver, any sun disc) bloom.
  bloomStrength: 0.15,
  bloomRadius: 0.2,
  bloomThresholdDivisor: 8, // bloom threshold in HDR radiance, before the rolloff
  vignetteStrength: 0.35,
  vignetteSize: 0.8,
  // Camera: the stage's opening pose, an overlook from inside the
  // south-east hills, looking across the world. Standing inside (not past
  // the rim) keeps the outer walls — which moiré at grazing angles in
  // software GL — out of the frame and matches the walk-view references;
  // the rim ridge still hides the edge (review finding 5, decision logged).
  // From the first frame the player body owns the camera (ticket 305); this
  // pose seeds the fog-colour sample taken at start-up.
  cameraFov: 55,
  cameraNear: 0.1,
  cameraFar: 20000,
  cameraPosition: [86, 34, 86],
  cameraTarget: [40, 10, 40],
  worldCenter: [48, 10, 48],
};
