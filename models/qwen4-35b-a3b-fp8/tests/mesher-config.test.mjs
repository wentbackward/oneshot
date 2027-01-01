// mesher-config.test.mjs — ticket #304 review round 3: tuning facts the
// look stage named by mechanism, re-pointed at the round-4 merged mesh.
// (1) The round-3 checkerboard quilt on the tops was NOT per-block tint:
// three 0.187 ignores mesh.instanceColor unless the material sets
// vertexColors, so the tint never reached the screen. The quilt was the
// corner AO term darkening one corner of every top that had a +1 diagonal
// neighbour; the remapped AO never darkens a lone corner. (2) The merged
// geometry must carry one AO shade per VERTEX as a regular attribute: the
// round-4 review found the shades riding an InstancedBufferAttribute,
// which three binds with divisor 1, so every vertex of block j read float
// j — a borrowed tint, and the corner shading never rendered. The CPU-side
// audit here cannot see that delivery bug alone; frame-ao.test.mjs probes
// the rendered pixels for it. (3) Cast shadows may stay, but the shadow
// texel must be fine enough that a cast edge reads crisp instead of
// smearing. Pure Node, no browser. Run from the sandbox folder:
//   node tests/mesher-config.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
// The gate's checkout has no node_modules (ticket #304 fix round), so the
// test loads three from the committed vendor copy — the same file the
// browser import map serves and mesher.js imports, one instance here.
import * as THREE from "../vendor/three-0.187.0/build/three.module.js";
import {
  buildBlockMeshes,
  createBlockMaterials,
  computeBlockAO,
  AO_SHADE,
  LIP_SEAT,
} from "../mineworld/src/mesher.js";
const ALLOWED_SOME = AO_SHADE.concat(AO_SHADE.map((v) => v * LIP_SEAT));
import { createWorld, GRID, ROWS, AIR, GRASS } from "../mineworld/src/world.js";
import { WORLD_SEED } from "../mineworld/src/config.js";
import { atlasRects } from "../mineworld/src/atlas.js";
import { SCENE_TUNING } from "../mineworld/src/scene-tuning.js";

// Criterion (look 5): a top whose four side neighbours stand level and
// whose sky above is open must carry full brightness on every corner,
// whatever the diagonal columns do. The round-3 mapping darkened a lone
// corner to 0.82, so plateaus next to a +1 diagonal flipped block to
// block. Audited on the CPU-side shade values (computeBlockAO); the
// on-screen delivery has its own GPU guard in frame-ao.test.mjs.
test("mesher: flat tops carry no per-block corner darkening", () => {
  const world = createWorld(WORLD_SEED);
  let plateaus = 0;
  let withDiagonal = 0;
  let darkCorners = 0;
  for (let y = 1; y < ROWS; y++) {
    for (let z = 0; z < GRID; z++) {
      for (let x = 0; x < GRID; x++) {
        if (world.cell(x, y, z) !== GRASS || world.cell(x, y + 1, z) !== AIR) continue;
        const level =
          world.cell(x + 1, y, z) !== AIR && world.cell(x - 1, y, z) !== AIR &&
          world.cell(x, y, z + 1) !== AIR && world.cell(x, y, z - 1) !== AIR &&
          world.cell(x + 1, y + 1, z) === AIR && world.cell(x - 1, y + 1, z) === AIR &&
          world.cell(x, y + 1, z + 1) === AIR && world.cell(x, y + 1, z - 1) === AIR;
        if (!level) continue;
        plateaus++;
        // the discriminating case: a diagonal column two or more above,
        // which makes the corner AO cell solid
        const diagonal =
          world.cell(x + 1, y + 1, z + 1) !== AIR || world.cell(x + 1, y + 1, z - 1) !== AIR ||
          world.cell(x - 1, y + 1, z + 1) !== AIR || world.cell(x - 1, y + 1, z - 1) !== AIR;
        if (diagonal) withDiagonal++;
        // only the +y face (vertices 8..11) shows on a top; the four side
        // faces of a cap block are buried or in contact and darken by design
        const shades = computeBlockAO(world, x, y, z);
        for (let v = 8; v < 12; v++) {
          if (shades[v] !== 1) darkCorners++;
        }
      }
    }
  }
  assert.ok(plateaus >= 5, `only ${plateaus} plateau tops found to audit`);
  assert.ok(withDiagonal >= 1, "no plateau top has a diagonal neighbour: the audit cannot fail");
  assert.equal(
    darkCorners,
    0,
    `${darkCorners} corners of flat tops carry corner darkening: the round-3 quilt mechanism`,
  );
});

// Criterion (round-4 must-fix 1, CPU half): the merged geometry carries one
// AO shade per vertex as a REGULAR BufferAttribute — 24 shades for every
// exposed block, values exactly the per-block corner shades computeBlockAO
// derives. An InstancedBufferAttribute fails the type check: divisor 1
// would deliver one float per instance, the round-4 delivery bug.
test("mesher: the merged geometry holds one per-vertex AO shade for every exposed block", () => {
  const world = createWorld(WORLD_SEED);
  const scene = new THREE.Scene();
  const materials = createBlockMaterials({}); // the map is unused by this audit
  const blocks = buildBlockMeshes(scene, world, { rects: atlasRects() }, materials);
  const grass = blocks.meshes.get(GRASS);
  assert.ok(grass, "no grass mesh built");
  const geometry = grass.geometry;
  const ao = geometry.getAttribute("aAO");
  assert.ok(ao, "the merged geometry carries no aAO attribute");
  assert.ok(
    !(ao instanceof THREE.InstancedBufferAttribute),
    "aAO rides an instanced attribute: divisor 1 delivers one borrowed float per instance (round-4 must-fix 1)",
  );
  assert.equal(ao.count, geometry.getAttribute("position").count, "aAO does not have one value per vertex");
  assert.equal(ao.count, blocks.stats().grass * 24, "the grass mesh does not hold 24 vertices per exposed block");

  // Every stored value is one of the four AO shades (Float32 storage
  // rounds the literals, so compare with a tolerance).
  for (let i = 0; i < ao.count; i++) {
    assert.ok(
      ALLOWED_SOME.some((s) => Math.abs(s - ao.array[i]) < 1e-6),
      `vertex ${i} carries shade ${ao.array[i]}, outside AO_SHADE`,
    );
  }

  // Multiset equality: the attribute holds exactly the corner shades of
  // every exposed grass block, recomputed here from the world.
  const expected = [];
  const solid = (x, y, z) => world.cell(x, y, z) !== AIR;
  for (let y = 0; y < ROWS; y++) {
    for (let z = 0; z < GRID; z++) {
      for (let x = 0; x < GRID; x++) {
        if (world.cell(x, y, z) !== GRASS) continue;
        const open =
          !solid(x + 1, y, z) || !solid(x - 1, y, z) ||
          !solid(x, y + 1, z) || !solid(x, y - 1, z) ||
          !solid(x, y, z + 1) || !solid(x, y, z - 1);
        if (!open) continue;
        expected.push(...computeBlockAO(world, x, y, z));
      }
    }
  }
  expected.sort((a, b) => a - b);
  const actual = Array.from(ao.array).sort((a, b) => a - b);
  assert.deepEqual(actual, expected, "the stored AO shades differ from the per-block corner shades");
});

// Criterion (look 7): cast shadows may stay, but the shadow texel must be
// fine enough that a cast edge reads crisp instead of smearing. Texel size =
// shadow camera width / map size in world units; above 0.08 the penumbra
// swallows the caster (round 3 measured 0.146 at 1024 over extent 75).
test("scene: shadow texel world size keeps cast edges crisp", () => {
  const texel = (2 * SCENE_TUNING.shadowExtent) / SCENE_TUNING.shadowMapSize;
  assert.ok(
    texel <= 0.08,
    `shadow texel is ${texel.toFixed(3)} world units: coarse shadows smear into blobs (look 7)`,
  );
});