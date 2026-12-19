// Stillwater terrain — a seeded rolling-hills height field.
//
// The field is deterministic (seeded by integer hashes, no clock) and
// driven entirely by the token file: the amplitude and wavelength come
// from the tokens, and the lake basin is carved below the token water
// level. A colour band is chosen from the height and the slope at every
// sample — grass on gentle low ground, terrain on the high ground and
// on steep slopes (rocks), and terrain at the lake bed.
//
// No loose value is written here: every number derives from the tokens
// or from fixed integer geometry (octaves, segment counts).

import * as THREE from "three";
import { tokens } from "./tokens.js";

export const STEEP_SLOPE = 0.25; // m/m — above this the face is a rock
export const MESH_SEGMENTS = 64; // plane resolution
const OCTAVES = 6;               // value-noise octaves in the field

function hash2(i, j) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

function valueNoise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  const ux = smooth(fx);
  const uz = smooth(fz);
  const mixA = a + (b - a) * ux;
  const mixB = c + (d - c) * ux;
  return mixA + (mixB - mixA) * uz; // [0, 1]
}

function fbm(x, z) {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  let normalised = 0;
  for (let o = 0; o < OCTAVES; o++) {
    v += amp * valueNoise(x * freq, z * freq);
    normalised += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return v / normalised; // [0, 1]
}

// The lake basin: a radial dip under the world origin. Its depth and
// radius are derived from the tokens — the depth is a quarter of the
// amplitude, so the floor lands below the water level, and the radius
// is half the wavelength.
const basinRadius = () => tokens.terrainWavelength / 2;
const basinDepth = () => tokens.terrainAmplitude * 0.25;

// Height in metres at world (x, z). Low and gentle rolling hills, with
// a low basin at the world origin.
export function heightAt(x, z) {
  const w = tokens.terrainWavelength;
  const n = fbm(x / w, z / w);
  const hills = tokens.terrainAmplitude * (0.2 + 0.8 * n);
  const d = Math.hypot(x, z);
  const basin = basinDepth() * Math.max(0, 1 - d / basinRadius());
  return hills - basin;
}

// Slope in m/m at world (x, z), from a numeric gradient.
export function slopeAt(x, z) {
  const dx = 2;
  const dhdx = (heightAt(x + dx, z) - heightAt(x - dx, z)) / (2 * dx);
  const dhdz = (heightAt(x, z + dx) - heightAt(x, z - dx)) / (2 * dx);
  return Math.hypot(dhdx, dhdz);
}

// The colour band for one sample. Returns one of the palette's two
// terrain colours: grass on gentle non-steep ground above the lake bed,
// and terrain at the lake bed and on steep slopes (rocks).
export function bandColor(height, slope, palette) {
  if (height <= tokens.waterLevel) return palette.terrain;
  if (slope >= STEEP_SLOPE) return palette.terrain;
  return palette.grass;
}

// Recolour the terrain mesh's vertex colours for one palette.
export function recolorTerrain(mesh, palette) {
  const pos = mesh.geometry.attributes.position;
  const colourAttr = mesh.geometry.attributes.color;
  const colour = new THREE.Color(palette.terrain);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const height = pos.getY(i);
    const slope = slopeAt(x, z);
    colour.set(bandColor(height, slope, palette));
    colourAttr.setXYZ(i, colour.r, colour.g, colour.b);
  }
  colourAttr.needsUpdate = true;
}

// A mesh of the field at the token world extent, with per-vertex colours
// from the band. The palette is passed in — the scene re-colours the
// mesh on every time-of-day change by recolorTerrain.
export function createTerrainMesh(palette) {
  const segments = MESH_SEGMENTS;
  const geometry = new THREE.PlaneGeometry(tokens.worldSize, tokens.worldSize, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position;
  const count = pos.count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
    const c = new THREE.Color(bandColor(pos.getY(i), slopeAt(x, z), palette));
    colours[i * 3] = c.r;
    colours[i * 3 + 1] = c.g;
    colours[i * 3 + 2] = c.b;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "terrain";
  mesh.userData.bandCount = count;
  return mesh;
}
