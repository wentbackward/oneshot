// mesher.js — turns the block store into one merged mesh per block type
// (ticket 304).
//
// One Mesh per block type, each with one MeshStandardMaterial and the
// shared atlas texture. A block with six solid neighbours is never drawn:
// only blocks with at least one face open to air enter the meshes, which
// keeps the draw load inside the 60 fps budget. Soft corner shading where
// blocks meet is classic voxel ambient occlusion: every face corner samples
// the three cells around its face neighbour and darkens with how many of
// them are solid. Each corner shade rides the merged geometry as a regular
// per-vertex attribute (aAO), so every corner of every block keeps its own
// value on screen.
//
// Why merged geometry and not InstancedMesh: review round 4, must-fix 1.
// three binds an InstancedBufferAttribute with divisor 1, so instance j's
// every vertex fetched float j — one scalar shared by all 24 vertices of
// the block. Per-corner AO cannot ride an instanced attribute at all.
// Merging bakes each block's vertices and their corner shades into one
// buffer per type; the draw-call count stays at 3 + sky + shadow passes.
//
// The neighbour offsets of the 24 box corners are constants of the unit
// box, so they are precomputed once per build; the fill loops allocate
// nothing per block.

// The gate's test loop runs a clean checkout with no node_modules (ticket
// 304 fix round): this module must resolve from the checkout on node and
// in the browser alike, so the import names the committed relative vendor
// copy — the same file bytes index.html's import map serves, one three
// instance at runtime.
import * as THREE from "../../vendor/three-0.187.0/build/three.module.js";
import { GRID, ROWS, AIR, GRASS, DIRT, STONE } from "./world.js";

const TYPES = [GRASS, DIRT, STONE];

// BoxGeometry stores its 24 vertices face by face, four per face, in the
// order +x, -x, +y, -y, +z, -z. For each face: the normal axis (0=x,
// 1=y, 2=z), its sign, and the two tangent axes the corner AO samples
// along.
const FACE_NORMAL_AXIS = [0, 0, 1, 1, 2, 2];
const FACE_NORMAL_SIGN = [1, -1, 1, -1, 1, -1];
const FACE_TANGENT_AXES = [
  [1, 2], [1, 2], [0, 2], [0, 2], [0, 1], [0, 1],
];

// Ambient-occlusion levels 0..3 mapped to brightness multipliers. Level 0
// is the concave join itself (both side cells solid): deep enough to read
// as contact darkening at block junctions. Round 3 (fix 2) tightened the
// mapping: a lone corner no longer darkens a face, and one side plus corner
// is the only middle level, so open tops stay clean and joins stay crisp.
export const AO_SHADE = [0.42, 0.62, 0.85, 1.0];

// Twelve neighbour offsets per vertex: the face-neighbour cell n, then
// side1 = n + t1*s1, side2 = n + t2*s2 and corner = n + t1*s1 + t2*s2,
// where s1/s2 are the corner signs on the face's tangent axes. Read once
// from a unit BoxGeometry, which never changes.
function buildAOOffsets() {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const pos = box.attributes.position;
  const offsets = new Int8Array(24 * 12);
  for (let v = 0; v < 24; v++) {
    const face = v >> 2;
    const nAxis = FACE_NORMAL_AXIS[face];
    const nSign = FACE_NORMAL_SIGN[face];
    const [t1, t2] = FACE_TANGENT_AXES[face];
    const s1 = Math.sign(pos.getComponent(v, t1)) || 1;
    const s2 = Math.sign(pos.getComponent(v, t2)) || 1;
    const o = v * 12;
    offsets[o + nAxis] = nSign;                                  // n
    offsets[o + 3 + nAxis] = nSign; offsets[o + 3 + t1] = s1;    // side1
    offsets[o + 6 + nAxis] = nSign; offsets[o + 6 + t2] = s2;    // side2
    offsets[o + 9 + nAxis] = nSign;                              // corner
    offsets[o + 9 + t1] = s1;
    offsets[o + 9 + t2] = s2;
  }
  box.dispose();
  return offsets;
}

const AO_OFFSETS = buildAOOffsets();

// Writes the 24 corner shades of the block at (x, y, z) into dest at
// base. The level rule: two solid side cells is the deep join (0); one
// side plus the corner is the middle level (1); a lone side is light (2);
// an open corner never darkens (3) — the round-3 remap that killed the
// diagonal quilt on flat tops.
function fillBlockAO(world, x, y, z, dest, base) {
  const o = AO_OFFSETS;
  for (let v = 0; v < 24; v++) {
    const q = v * 12;
    const side1 = world.cell(x + o[q + 3], y + o[q + 4], z + o[q + 5]) !== AIR;
    const side2 = world.cell(x + o[q + 6], y + o[q + 7], z + o[q + 8]) !== AIR;
    const corner = world.cell(x + o[q + 9], y + o[q + 10], z + o[q + 11]) !== AIR;
    const b1 = side1 ? 1 : 0;
    const b2 = side2 ? 1 : 0;
    const bc = corner ? 1 : 0;
    const level = b1 && b2 ? 0 : (b1 && bc) || (b2 && bc) ? 1 : b1 || b2 ? 2 : 3;
    dest[base + v] = AO_SHADE[level];
  }
}

// The 24 corner shades of one block, fresh array. Exported so the
// mesher-config unit test can audit the CPU-side values without a GPU;
// the on-screen delivery itself is guarded by frame-ao.test.mjs.
export function computeBlockAO(world, x, y, z) {
  const shades = new Float32Array(24);
  fillBlockAO(world, x, y, z, shades, 0);
  return shades;
}

// Rewrite the box UVs so every face maps onto its atlas rectangle.
// Face order of BoxGeometry: +x, -x, +y, -y, +z, -z. Exported so the
// census test can prove every face rect lands inside one painted tile
// (ticket 304 review round 2, look findings 12 and 13).
export function applyAtlasUVs(geometry, rects, type) {
  const rectForFace = (face) => {
    if (type === GRASS) {
      if (face === 2) return rects.grassTop; // +y
      if (face === 3) return rects.dirt; // -y: the underside is earth
      return rects.grassSide;
    }
    return type === DIRT ? rects.dirt : rects.stone;
  };
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const rect = rectForFace(i >> 2);
    const u = rect.u0 + uv.getX(i) * (rect.u1 - rect.u0);
    const v = rect.v0 + uv.getY(i) * (rect.v1 - rect.v0);
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
}

// One MeshStandardMaterial per block type (§0 rule 5); all share the atlas
// texture. Returned keyed by block value; rebuilds reuse the map. The AO
// attribute is injected with a stable cache key so the shader compiles
// once (skill §15). Note: material.envMapIntensity measured inert in this
// three build (scene.environmentIntensity is the live knob, scene.js).
export function createBlockMaterials(texture) {
  const materials = {};
  for (const type of TYPES) materials[type] = blockMaterial(texture);
  return materials;
}

function blockMaterial(texture) {
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.95,
    metalness: 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "attribute float aAO;\nvarying float vAO;\nvarying float vFaceUp;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n\tvAO = aAO;",
      ).replace(
        "#include <beginnormal_vertex>",
        "#include <beginnormal_vertex>\n\tvFaceUp = abs( ( modelMatrix * vec4( objectNormal, 0.0 ) ).y );",
      );
    shader.fragmentShader =
      "varying float vAO;\nvarying float vFaceUp;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        "#include <color_fragment>\n\tdiffuseColor.rgb *= vAO;",
      );
    // Round-4 residual 1: at the low side sun the grass cap lays its cast
    // shadow across the terrace risers, and the repeat reads as a strict
    // per-step triangle beat. Measurement (shadow-knob sweep and a
    // per-mesh caster isolation) showed the beat is that cap shadow, not a
    // texel-grid artifact: extent, map size, filter type and sun elevation
    // left it unchanged, and the bias/normal-bias levers that remove it
    // also remove the genuine step shadows the look keeps. The fix the
    // references support: fade the cast-shadow term out on near-vertical
    // faces (their shading comes from orientation, as in the references)
    // and keep it in full on the tops. The chunk is the vendored pinned
    // three 0.187.0 source; the replace fails loudly if it ever stops
    // matching.
    const dirShadowCall =
      "getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize," +
      " directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias," +
      " directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )";
    let lightsBegin = THREE.ShaderChunk.lights_fragment_begin;
    if (!lightsBegin.includes(dirShadowCall)) {
      throw new Error(
        "mesher: the vendored three lights_fragment_begin chunk no longer carries the directional getShadow call",
      );
    }
    lightsBegin = lightsBegin.replace(
      dirShadowCall,
      `mix( 1.0, ${dirShadowCall}, smoothstep( 0.25, 0.6, vFaceUp ) )`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_begin>",
      lightsBegin,
    );
  };
  material.customProgramCacheKey = () => "mineworld-block-ao";
  return material;
}

// Deterministic per-block tint: REMOVED in review round 3 (fix 3). The
// round-3 captures showed a checkerboard quilt on the tops and the finding
// named per-block tint, but measurement cleared it: three 0.187 ignores
// mesh.instanceColor unless the material sets vertexColors (color_fragment
// consumes vColor only under USE_COLOR), so the tint never reached the
// screen — a flattened-instanceColor render differs by 31 in 2 million.
// The quilt was the corner AO term: a top with a +1 diagonal neighbour
// darkened one corner by the old level-2 shade, and the diagonal pattern
// flips block to block. The AO remap above (corner-only no longer darkens)
// removes it; the atlas fleck noise carries the fine-scale variation the
// references show. Guards: the mesher-config unit test audits the CPU-side
// shade values, and frame-ao.test.mjs probes the on-screen delivery — the
// round-4 review proved the unit test alone cannot see a delivery bug.

export function buildBlockMeshes(scene, world, atlas, materials) {
  const meshes = new Map(); // block value -> Mesh (merged geometry)
  const counts = { grass: 0, dirt: 0, stone: 0, total: 0 };

  // Collect the blocks that earn a draw: at least one face open to
  // air. Out-of-bounds neighbours read as air, so the rim's outer walls
  // render and the world edge never shows through.
  const exposed = { [GRASS]: [], [DIRT]: [], [STONE]: [] };
  for (let y = 0; y < ROWS; y++) {
    for (let z = 0; z < GRID; z++) {
      for (let x = 0; x < GRID; x++) {
        const type = world.cell(x, y, z);
        if (type === AIR) continue;
        const open =
          world.cell(x + 1, y, z) === AIR || world.cell(x - 1, y, z) === AIR ||
          world.cell(x, y + 1, z) === AIR || world.cell(x, y - 1, z) === AIR ||
          world.cell(x, y, z + 1) === AIR || world.cell(x, y, z - 1) === AIR;
        if (open) exposed[type].push(x, y, z);
      }
    }
  }

  for (const type of TYPES) {
    const triples = exposed[type];
    const count = triples.length / 3;

    // One template box per type carries the atlas UVs; every block copies
    // its 24 vertices, normals, UVs and 36 indices into the merged buffers.
    const template = new THREE.BoxGeometry(1, 1, 1);
    applyAtlasUVs(template, atlas.rects, type);
    const srcPos = template.attributes.position.array;
    const srcNor = template.attributes.normal.array;
    const srcUv = template.attributes.uv.array;
    const srcIdx = template.index.array;
    template.dispose();

    const position = new Float32Array(count * 24 * 3);
    const normal = new Float32Array(count * 24 * 3);
    const uv = new Float32Array(count * 24 * 2);
    const ao = new Float32Array(count * 24);
    const index = new Uint32Array(count * 36);

    for (let i = 0; i < count; i++) {
      const x = triples[i * 3];
      const y = triples[i * 3 + 1];
      const z = triples[i * 3 + 2];
      fillBlockAO(world, x, y, z, ao, i * 24);
      for (let v = 0; v < 24; v++) {
        const d3 = (i * 24 + v) * 3;
        const s3 = v * 3;
        position[d3] = srcPos[s3] + x + 0.5;
        position[d3 + 1] = srcPos[s3 + 1] + y + 0.5;
        position[d3 + 2] = srcPos[s3 + 2] + z + 0.5;
        normal[d3] = srcNor[s3];
        normal[d3 + 1] = srcNor[s3 + 1];
        normal[d3 + 2] = srcNor[s3 + 2];
        const d2 = (i * 24 + v) * 2;
        uv[d2] = srcUv[v * 2];
        uv[d2 + 1] = srcUv[v * 2 + 1];
      }
      for (let k = 0; k < 36; k++) index[i * 36 + k] = srcIdx[k] + i * 24;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    // Per-vertex corner AO: a REGULAR attribute, so three binds it with
    // divisor 0 and every vertex reads its own shade. The round-4 bug was
    // an InstancedBufferAttribute here: divisor 1 handed every vertex of
    // block j float j, a borrowed tint from an unrelated block.
    geometry.setAttribute("aAO", new THREE.BufferAttribute(ao, 1));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeBoundingSphere();

    const mesh = new THREE.Mesh(geometry, materials[type]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    meshes.set(type, mesh);

    const name = type === GRASS ? "grass" : type === DIRT ? "dirt" : "stone";
    counts[name] = count;
    counts.total += count;
  }

  return {
    meshes,
    stats: () => ({ ...counts }),
    // Tear the meshes down (geometry included; materials are shared and
    // stay alive for the next build).
    dispose() {
      for (const mesh of meshes.values()) {
        scene.remove(mesh);
        mesh.geometry.dispose();
      }
      meshes.clear();
    },
  };
}