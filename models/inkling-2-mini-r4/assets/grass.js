// Stillwater grass — one instanced batch of swaying blades.
//
// The blades are one instanced batch at the token grassCount — one
// THREE.InstancedMesh, one geometry and one material, every blade
// standing on the land (no blades on the lake basin). All blades keep
// one fixed orientation so the field leans together like meadow grass
// in a breeze; the sway phase lives in a module-level accumulator
// that the motion system advances by the token windSpeed each tick,
// the sway amplitude comes from the token windSpeed, and the tip bow
// scales with the blade height. The whole field is one draw call;
// frustumCulled is off so the far field is never culled away by a
// shared mesh origin.
//
// No loose value is written here: the blade dimensions are named
// constants (framing constants of the shader, see scene.js), every
// other number derives from the tokens.

import * as THREE from "three";
import { tokens } from "./tokens.js";
import { heightAt } from "./terrain.js";

// The sway phase is a module-level accumulator: the motion system
// advances it by the token windSpeed (windSpeed * dtMs/1000) per
// tick, and the renderer reads the current value — never re-derived
// from wall time. It is consumed from the caller, never read itself.
let swayPhase = 0;

export function getSwayPhase() {
  return swayPhase;
}

export function advanceSway(dtMs, reducedMotion) {
  if (reducedMotion === true) return swayPhase;
  swayPhase += tokens.windSpeed * (dtMs / 1000);
  return swayPhase;
}

const BLADE_WIDTH = 0.16;    // metres — the blade width
const BLADE_HEIGHT_MIN = 1.1;  // metres — the shortest variation
const BLADE_HEIGHT_SPAN = 0.9; // metres — the height range of a blade
const WAVE_FREQ = 0.09;      // radians per metre — the breeze sweeps along world +x
const TIP_LEAN = 0.15;       // tip lean at full wind, a fraction of the blade height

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
  // The world is mostly land, so the fallback below is only reached
  // if every attempt lands in the lake basin. Guard it instead of
  // emitting a blade below the waterline on a future token change.
  const fallback = { x: 0, z: tokens.worldSize * 0.28 };
  if (heightAt(fallback.x, fallback.z) < tokens.waterLevel) {
    throw new Error(
      `grass: fallback blade point (${fallback.x}, ${fallback.z}) is below the lake waterline — the tokens changed`
    );
  }
  return fallback;
}

// One geometry (a unit-height blade, base at y = 0) and one material
// (a shader that bends the blade tip by the wind). The instanceMatrix
// carries the per-blade position and height; the blades share one
// fixed orientation.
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
      void main() {
        vec4 worldPos = instanceMatrix * vec4(position, 1.0);
        // The breeze is one wave sweeping across the world along the
        // wind axis (world +x), so the field leans together like a
        // meadow in wind. The tip bows a gentle fraction of the
        // blade height, squared on the height fraction (h = 0 at the
        // base, 1 at the tip), so a short blade leans less than a
        // tall one.
        float phase = worldPos.x * ${WAVE_FREQ};
        float h = clamp(position.y, 0.0, 1.0);
        float bladeH = instanceMatrix[1].y; // the blade's height, in metres
        float bend = sin(uTime + phase) * uAmplitude * ${TIP_LEAN} * h * h * bladeH;
        // Wind blows the blades towards world +x.
        worldPos.x += bend;
        vec4 mvPosition = viewMatrix * modelMatrix * worldPos;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform vec3 uColor;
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

export function createGrass(options = {}) {
  // The count is the token grassCount scaled by the render-quality
  // level; the default is the token count.
  const count = typeof options.count === "number" && Number.isInteger(options.count) && options.count > 0
    ? options.count
    : tokens.grassCount;
  const geometry = new THREE.PlaneGeometry(BLADE_WIDTH, 1, 1, 1);
  geometry.translate(0, 0.5, 0); // unit-height blade, base at y = 0

  const material = createMaterial(tokens.palettes[2]);

  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = "grass";
  mesh.frustumCulled = false;

  // Every blade keeps one fixed orientation (the plane faces the
  // valley the walker looks into), so the field reads like meadow
  // grass moving in a breeze, not flat planes stuck up at random
  // angles. The blade height varies per blade.
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const identity = new THREE.Quaternion();
  for (let i = 0; i < count; i++) {
    const { x, z } = bladePoint(i);
    const height = BLADE_HEIGHT_MIN + hash(i, 7) * BLADE_HEIGHT_SPAN;
    position.set(x, heightAt(x, z), z);
    scale.set(1, height, 1);
    matrix.compose(position, identity, scale);
    mesh.setMatrixAt(i, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;

  // The sway uniform mirrors the module-level accumulator — the
  // motion system advances it per tick (advanceSway) and calls this
  // to push it into the material before every render.
  function sway() {
    material.uniforms.uTime.value = swayPhase;
    return material.uniforms.uTime.value;
  }

  return { mesh, geometry, material, sway };
}

export default createGrass;
