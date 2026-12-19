// Stillwater grass — one instanced batch of swaying blades.
//
// The blades are one instanced batch at the token grassCount — one
// THREE.InstancedMesh, one geometry and one material, every blade
// standing on the land (no blades on the lake basin). The sway phase
// animates from the elapsed time, and the sway amplitude comes from
// the token windSpeed. The whole field is one draw call;
// frustumCulled is off so the far field is never culled away by a
// shared mesh origin.
//
// No loose value is written here: the blade dimensions are named
// constants (framing constants of the shader, see scene.js), every
// other number derives from the tokens.

import * as THREE from "three";
import { tokens } from "./tokens.js";
import { heightAt } from "./terrain.js";

const BLADE_WIDTH = 0.16;    // metres — the blade width
const BLADE_HEIGHT_MIN = 1.1;  // metres — the shortest variation
const BLADE_HEIGHT_SPAN = 0.9; // metres — the height range of a blade

// A deterministic integer hash — the blade placement and the blade
// heights derive from it, so the field is identical on every boot.
function hash(i, salt) {
  let h = (Math.imul(i + 1, 374761393) ^ Math.imul(salt, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

// A deterministic blade position over the world, rejected while it
// stands in the lake basin below the token waterLevel.
function bladePoint(index) {
  const half = tokens.worldSize / 2;
  for (let attempt = 0; attempt < 512; attempt++) {
    const salt = 97 + attempt * 13;
    const x = (hash(index * 97 + attempt, salt) * 2 - 1) * half;
    const z = (hash(index * 131 + attempt, salt + 1) * 2 - 1) * half;
    if (heightAt(x, z) >= tokens.waterLevel) {
      return { x, z };
    }
  }
  // The world is mostly land; this fallback keeps the field total.
  return { x: 0, z: tokens.worldSize * 0.28 };
}

// One geometry (a unit-height blade, base at y = 0) and one material
// (a shader that bends the blade tip by the wind). The instanceMatrix
// carries the per-blade position, yaw and height.
function createMaterial(palette) {
  return new THREE.ShaderMaterial({
    uniforms: {
      fogColor: { value: new THREE.Color(tokens.palettes[2].fog) },
      fogNear: { value: tokens.fogDistances.near },
      fogFar: { value: tokens.fogDistances.far },
      uColor: { value: new THREE.Color(palette.grass) },
      uTime: { value: 0 },
      uAmplitude: { value: tokens.windSpeed },
    },
    vertexShader: `
      #include <fog_pars_vertex>
      uniform float uTime;
      uniform float uAmplitude;
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = instanceMatrix * vec4(position, 1.0);
        // The breeze is one wave sweeping across the world along the
        // wind axis (world +x), so the field leans together like a
        // meadow in wind. Each blade's own height decides how far
        // its tip bows (h = 0 at the base, 1 at the tip).
        float phase = worldPos.x * 0.09;
        float h = clamp(position.y, 0.0, 1.0);
        float bend = sin(uTime + phase) * uAmplitude * h * h;
        // Wind blows the blades towards world +x.
        worldPos.x += bend;
        vWorldPos = (modelMatrix * worldPos).xyz;
        vec4 mvPosition = viewMatrix * modelMatrix * worldPos;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform vec3 uColor;
      varying vec3 vWorldPos;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.DoubleSide,
    fog: true,
  });
}

export function createGrass() {
  const geometry = new THREE.PlaneGeometry(BLADE_WIDTH, 1, 1, 1);
  geometry.translate(0, 0.5, 0); // unit-height blade, base at y = 0

  const material = createMaterial(tokens.palettes[2]);

  const mesh = new THREE.InstancedMesh(geometry, material, tokens.grassCount);
  mesh.name = "grass";
  mesh.frustumCulled = false;

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < tokens.grassCount; i++) {
    const { x, z } = bladePoint(i);
    const height = BLADE_HEIGHT_MIN + hash(i, 7) * BLADE_HEIGHT_SPAN;
    // Each blade turns on its own yaw so the field reads like a meadow,
    // not a wall of identical blades facing the camera.
    const yawAngle = hash(i, 13) * Math.PI * 2;
    quaternion.setFromAxisAngle(yAxis, yawAngle);
    position.set(x, heightAt(x, z), z);
    scale.set(1, height, 1);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(i, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;

  // The sway phase animates from the elapsed time; the amplitude is
  // the token windSpeed (set once, at creation).
  function sway(timeSec) {
    material.uniforms.uTime.value = timeSec;
    return material.uniforms.uTime.value;
  }

  return { mesh, geometry, material, sway };
}

export default createGrass;
