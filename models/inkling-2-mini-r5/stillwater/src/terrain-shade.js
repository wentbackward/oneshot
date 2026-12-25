// stillwater/src/terrain-shade.js — the terrain rim and haze injection (pure).
//
// The hills carry two injections on top of the standard material:
//  - the rim light (ticket 283 banked debt 3): a view-grazing emission
//    weighted by how much the normal faces the key light, plus the squared
//    sun-facing slope wash that shades every slope by the sun direction;
//  - the ridge haze (ticket 283 fix round, look 6): beyond the token start
//    the albedo mixes toward the live fog tint, so the far ridges lighten
//    and warm with distance instead of stacking as one-value cut-outs.
//
// Pure on purpose (the sky-gradient.js pattern): the fragment source is
// composed here and the hermetic suite pins the composer's OUTPUT — every
// uniform the block uses is declared, the block splices after the normal
// maps, where `normal`, `vViewPosition` and `diffuseColor` all exist. The
// silent-failure class this guards is real: an undeclared uniform fails the
// whole program and three skips the mesh without a sound, which is how the
// hills vanished from every capture at the first attempt.

// The uniform declarations, prepended to the fragment source (a declaration
// inside main() is not legal GLSL). The set matches the block's exactly —
// tests/terrain-rim.test.mjs pins both directions.
export const TERRAIN_RIM_UNIFORM_GLSL = `
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform float uRimPower;
uniform vec3 uRimSunDir;
uniform float uSunSideGain;
uniform vec3 uRidgeTint;
uniform float uRidgeStart;
uniform float uRidgeEnd;
uniform float uRidgeMix;
uniform vec3 uGroundTint;
uniform float uTintReach;
`;

// The tint's reach is a per-stop token (fix round 283 cluster 3/5): dawn
// carries its rose across the whole visible land, the night keeps the
// reviewed short reach so the lifted fill carries the hills instead of a
// darkening multiplier. A construction tolerance per stop, not a colour.

// The injected block: crest rim, sun-side slope wash, ridge haze. The frame
// loop writes uRimColor/uRimSunDir/uSunSideGain from the blended key and the
// sampled sun elevation (the slope wash is gated by the daylight gate, so it
// dies with the sun), and uRidgeTint from the live fog colour.
export function terrainRimFragmentGlsl() {
  return `// terrain-rim: crest rim, sun-side slope wash, ridge haze
  {
    vec3 rimView = normalize(vViewPosition);
    float rimFacing = max(dot(normal, rimView), 0.0);
    float rimSun = max(dot(normal, uRimSunDir), 0.0);
    float rim = pow(1.0 - rimFacing, uRimPower) * rimSun * uRimStrength;
    // The squared sun-facing slope wash: sun-facing crests carry the warm
    // key, shaded slopes stay cool, at every hour the slider lands on.
    float sunSide = rimSun * rimSun;
    totalEmissiveRadiance += uRimColor * (rim + sunSide * uSunSideGain);
    // The ridge haze: far slopes mix toward the live fog tint (the palette's
    // warm sky hue), keyed on the view distance, so the far ridges stack
    // back into the haze instead of reading as cut-outs of one value.
    float ridgeD = length(vViewPosition);
    float ridgeMix = uRidgeMix * smoothstep(uRidgeStart, uRidgeEnd, ridgeD);
    diffuseColor.rgb = mix(diffuseColor.rgb, uRidgeTint, ridgeMix);
    // The ground shade (fix round 283 item 8): near the camera the albedo
    // multiplies toward the palette's ground tint, so the night terrain under
    // the grass reads dark between the black blades instead of pale grey-blue
    // holes; past uTintReach the tint releases to white.
    diffuseColor.rgb *= mix( uGroundTint, vec3( 1.0 ), smoothstep( 0.0, uTintReach, ridgeD ) );
  }`;
}

// The composer: declarations on top, the block spliced after the normal-map
// fragment (the caller passes the vendored normal chunk's replacement). The
// map fragment replacement is the caller's; this function owns the rim half.
export function terrainRimPatchFragment(fragmentShader, normalGlsl) {
  return TERRAIN_RIM_UNIFORM_GLSL + fragmentShader.replace(
    "#include <normal_fragment_maps>",
    `${normalGlsl}\n${terrainRimFragmentGlsl()}`,
  );
}