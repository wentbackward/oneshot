// main.js — MineWorld entry point (ticket 304): builds the world, starts
// the frame loop and exposes the window.mineworld hook the tests read.
//
// The hook: block get/set, the seed, a ready flag, drawCalls() (the true
// per-frame total of renderer.info.render.calls, scene + shadow + post
// passes together — the scene itself draws single digits; the mandated
// composer chain brings the per-frame total under the 50-call budget,
// review observation 10), frames() (a monotonic count of rendered frames),
// stats() (instance counts per block type), setView() (place the camera for
// captures and inspection), setAll() (many block writes, one rebuild) and
// stage (the renderer/scene/camera handles for
// tuning and debugging). The draw-call count deviates from skill §14 on
// purpose: the product ships the §11 composer chain, so the loop keeps
// renderer.info.autoReset off and resets info by hand at the start of each
// frame (recorded in docs/DECISIONS.md).

import * as THREE from "three";
import { loadTokens } from "./tokens.js";
import { createWorld, WORLD_SEED } from "./world.js";
import { buildAtlas } from "./atlas.js";
import { buildBlockMeshes, createBlockMaterials } from "./mesher.js";
import { createStage } from "./scene.js";

async function main() {
  const tokens = await loadTokens();
  const world = createWorld(WORLD_SEED);

  const canvas = document.getElementById("scene");
  const stage = createStage(canvas, tokens);

  // One canvas atlas, one texture, three materials (one per block type).
  const atlas = buildAtlas(tokens, WORLD_SEED);
  const texture = new THREE.CanvasTexture(atlas.canvas);
  texture.colorSpace = THREE.SRGBColorSpace; // colour maps are sRGB (§15)
  texture.magFilter = THREE.NearestFilter; // crisp pixel edges
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.min(4, stage.renderer.capabilities.getMaxAnisotropy());
  const materialByType = createBlockMaterials(texture);

  let blocks = buildBlockMeshes(stage.scene, world, atlas, materialByType);
  function rebuild() {
    blocks.dispose();
    blocks = buildBlockMeshes(stage.scene, world, atlas, materialByType);
  }

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const timer = new THREE.Timer();
  let frames = 0;
  let lastCalls = 0;

  const hook = {
    ready: false,
    seed: WORLD_SEED,
    get: (x, y, z) => world.get(x, y, z),
    set(x, y, z, type) {
      const changed = world.set(x, y, z, type);
      if (changed) rebuild();
      return changed;
    },
    // Many writes, one rebuild: the capture plan and the tests carve shafts
    // of blocks, and a rebuild per write costs a second each on software GL.
    setAll(changes) {
      let changed = false;
      for (const [x, y, z, type] of changes) changed = world.set(x, y, z, type) || changed;
      if (changed) rebuild();
      return changed;
    },
    drawCalls: () => lastCalls,
    frames: () => frames,
    stats: () => blocks.stats(),
    // Place the camera for captures and inspection (the capture plan in
    // docs/design/mineworld.capture.json uses it for the walk view and the
    // close-up, look stage requirement 8). The loop keeps rendering, so the
    // next frame shows the new view.
    setView(position, target) {
      const ok = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
      if (!ok(position) || !ok(target)) throw new Error("setView needs two [x, y, z] arrays");
      stage.camera.position.set(position[0], position[1], position[2]);
      stage.camera.lookAt(target[0], target[1], target[2]);
    },
    // Renderer, scene, camera, sky, lights and composer: the tuning and
    // debugging surface the stage captures and the tests may read.
    stage,
  };
  window.mineworld = hook;

  stage.renderer.setAnimationLoop(() => {
    timer.update();
    // Clouds drift with the sky's time uniform; reduced motion freezes them.
    if (!reducedMotion.matches) {
      stage.sky.material.uniforms.time.value = timer.getElapsed();
    }
    // True per-frame draw-call total: reset by hand, then everything this
    // frame draws (scene, shadow and post passes) accumulates (§14 note).
    stage.renderer.info.reset();
    stage.composer.render();
    frames++;
    lastCalls = stage.renderer.info.render.calls;
    hook.ready = true;
  });
}

main().catch((error) => {
  console.error(error);
  const fatal = document.getElementById("fatal");
  if (fatal) {
    fatal.hidden = false;
    fatal.textContent = "MineWorld could not start: " + error.message;
  }
});