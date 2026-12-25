// tests/terrain-rim.test.mjs — the terrain rim and haze injection must
// compile (ticket 283 banked debt 3; fix round item 12 converts the old
// scene.js source-text pins to behaviour pins on the pure module).
//
// The silent-failure class this guards: a uniform referenced by the injected
// GLSL but never declared in the shader source fails the whole program, and
// three then skips the mesh without a sound — the hills vanished from every
// capture while the rest of the frame rendered. The pins now read the OUTPUT
// of the pure composer (terrain-shade.js), not the scene's source text: a
// reformat of scene.js cannot break them, and a semantic tear in the GLSL
// still cannot hide behind one.
//
// Hermetic: the pure module only. No three, no DOM, no source-text reads.
// Run: node tests/terrain-rim.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import {
  TERRAIN_RIM_UNIFORM_GLSL,
  terrainRimFragmentGlsl,
  terrainRimPatchFragment,
} from "../stillwater/src/terrain-shade.js";

// Every uniform identifier the injected block uses must carry a declaration
// in the declaration block: the undeclared-uniform lesson, on the composer's
// own outputs.
test("every uniform the rim block uses is declared in GLSL", () => {
  const block = terrainRimFragmentGlsl();
  const used = [...new Set(block.match(/u[A-Z][A-Za-z0-9]*/g) ?? [])];
  assert.ok(used.length > 0, "the block references uniforms");
  for (const id of used) {
    assert.match(
      TERRAIN_RIM_UNIFORM_GLSL,
      new RegExp(`uniform\\s+(?:vec3|float)\\s+${id}\\s*;`),
      `${id} is declared as a uniform`,
    );
  }
});

// The composer splices: declarations at the top of the fragment source (a
// declaration inside main() is not legal GLSL), the rim block after the
// normal maps, where `normal`, `vViewPosition` and `diffuseColor` exist.
test("the composer prepends the declarations and splices the block after the normal maps", () => {
  const stub = [
    "uniform float dummy;",
    "void main() {",
    "#include <normal_fragment_maps>",
    "  vec4 dummyColor = vec4(0.0);",
    "}",
  ].join("\n");
  const out = terrainRimPatchFragment(stub, "NORMAL_GLSL_MARKERS");
  const declAt = out.indexOf("uniform vec3 uRimColor");
  const markerAt = out.indexOf("NORMAL_GLSL_MARKERS");
  const blockAt = out.indexOf(terrainRimFragmentGlsl().trim().split("\n")[0]);
  assert.ok(declAt === 0 || out.slice(0, declAt).trim() === "", "the declarations lead the source");
  assert.ok(markerAt > declAt, "the normal markers sit below the declarations");
  assert.ok(blockAt > markerAt, "the rim block is spliced after the normal maps");
  assert.ok(!out.includes("#include <normal_fragment_maps>"), "the marker is consumed");
});

// The fix round (283) banked debt 3 restated: the hills read as flat
// single-colour silhouettes. The block shades each slope by the sun
// direction — a squared sun-facing term warmed by the live key colour — and
// the fix round adds the ridge haze: far slopes mix toward the live fog
// tint so the far ridges lighten and warm with distance. Both read their
// knobs and directions by name.
test("the rim block shades slopes by the sun direction and hazes the ridges", () => {
  const block = terrainRimFragmentGlsl();
  assert.match(block, /uSunSideGain/, "the slope-shade gain is used by name");
  assert.match(block, /uRimSunDir/, "the slope shade reads the sun direction");
  assert.match(block, /uRidgeTint/, "the ridge haze tint is used by name");
  assert.match(block, /uRidgeStart/, "the ridge haze start is used by name");
  assert.match(block, /uRidgeEnd/, "the ridge haze end is used by name");
  assert.match(block, /uRidgeMix/, "the ridge haze mix is used by name");
  assert.match(block, /length\(vViewPosition\)/, "the ridge haze keys on the view distance");
  // Fix round 283 (look 8): the night terrain under the grass read pale
  // grey-blue between the black blades. The ground tint darkens the terrain
  // albedo near the camera, keyed on the same view distance.
  assert.match(block, /uGroundTint/, "the ground shade tint is used by name");
});

// The declaration block declares every uniform the block uses AND nothing
// the frame loop never writes (an unused declaration is dead weight; a
// missing one is the silent-failure class).
test("the declaration block matches the block's uniform set", () => {
  const used = [...new Set(terrainRimFragmentGlsl().match(/u[A-Z][A-Za-z0-9]*/g) ?? [])];
  const declared = [...new Set(TERRAIN_RIM_UNIFORM_GLSL.match(/u[A-Z][A-Za-z0-9]*/g) ?? [])];
  assert.deepEqual([...used].sort(), [...declared].sort());
});
