#!/usr/bin/env node
// ================================================================
// Unit tests — the importable scene (stillwater/src/scene.js)
//
// Proves the scene assembles and drives the valley, in plain node —
// no DOM, no WebGL, no matchMedia: the renderer lives in the entry
// page only. The vendored three@0.170.0 is imported by the modules
// that build the scene.
//
//  1. the vendored three@0.170.0 module is present and imports in node
//     (and cannot drift from the pinned version);
//  2. createScene() owns the scene, its sky dome, sun light, stars,
//     fog and terrain mesh;
//  3. the terrain mesh spans the token-file world bounds;
//  4. the scene applies distance fog — colour + near/far from the
//     token file, set when the time changes, at t = 0, 0.5, 0.75, 1;
//  5. the terrain material colour follows the palette terrain colour;
//  6. the sky background colour + dome colour follow the palette sky
//     colours (zenith ≈ skyTop, background = skyHorizon);
//  7. the sun light moves (position + colour) with the time;
//  8. the stars are visible at night (t = 1) and hidden by day (t = 0, 0.5).
//
// Run: node tests/scene.test.mjs
// ================================================================
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let sceneModule = null;
let vendored = null;
let tokens = null;
let timeOfDay = null;
let loadError = null;
try {
  vendored = await import(path.join(root, "stillwater/vendor/three.module.js"));
  sceneModule = await import(path.join(root, "stillwater/src/scene.js"));
  tokens = (await import(path.join(root, "stillwater/src/tokens.js"))).tokens;
  timeOfDay = (await import(path.join(root, "stillwater/src/timeOfDay.js"))).timeOfDay;
} catch (err) {
  loadError = err;
}

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok   - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL - ${name}\n       ${err.message}`);
  }
}

function requireModules() {
  if (loadError) throw new Error(`scene module did not load: ${loadError.message}`);
  assert.ok(vendored && typeof vendored === "object", "vendored three.module.js did not load");
  assert.ok(sceneModule && typeof sceneModule === "object", "scene module did not load");
  assert.equal(typeof sceneModule.createScene, "function", "scene module must export createScene");
  assert.equal(typeof sceneModule.applyTime, "function", "scene module must export applyTime");
  assert.ok(tokens && typeof tokens === "object", "tokens module did not load");
}

function newStage() {
  const stage = sceneModule.createScene();
  return stage;
}

// 1. vendored three pinned at 170 ─────────────────────────────────────────────
check("the vendored three@0.170.0 module is present and pinned", () => {
  requireModules();
  assert.equal(
    vendored.REVISION,
    "170",
    `vendored three.module.js must be three@0.170.0, found REVISION "${vendored.REVISION}"`
  );
});

// 2. the scene owns its objects ────────────────────────────────────────────────
check("createScene() owns the scene, sky dome, sun light, fog, stars and terrain", () => {
  requireModules();
  const stage = newStage();
  assert.ok(stage, "createScene() must return the stage");
  assert.ok(stage.scene && typeof stage.scene === "object", "stage must carry the Three.js scene");
  assert.ok(stage.skyDome && typeof stage.skyDome === "object", "stage must carry the sky dome");
  assert.ok(stage.sunLight && typeof stage.sunLight === "object", "stage must carry the sun light");
  assert.ok(stage.stars && typeof stage.stars === "object", "stage must carry the stars");
  assert.ok(stage.terrain && typeof stage.terrain === "object", "stage must carry the terrain mesh");
  assert.ok(stage.terrain.geometry && typeof stage.terrain.geometry === "object", "terrain must carry its geometry");
  assert.ok(stage.terrain.material && typeof stage.terrain.material === "object", "terrain must carry its material");
});

// 3. terrain spans the token-file world bounds ─────────────────────────────────
check("the terrain mesh spans the token-file world bounds", () => {
  requireModules();
  const stage = newStage();
  const pos = stage.terrain.geometry.attributes.position;
  const { minX, maxX, minZ, maxZ } = tokens.world;
  let xMin = Infinity;
  let xMax = -Infinity;
  let zMin = Infinity;
  let zMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (x < xMin) xMin = x;
    if (x > xMax) xMax = x;
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
    if (z < zMin) zMin = z;
    if (z > zMax) zMax = z;
  }
  assert.ok(Math.abs(xMin - minX) < 1e-3 && Math.abs(xMax - maxX) < 1e-3, `terrain x extent ${xMin}..${xMax} must span ${minX}..${maxX}`);
  assert.ok(Math.abs(zMin - minZ) < 1e-3 && Math.abs(zMax - maxZ) < 1e-3, `terrain z extent ${zMin}..${zMax} must span ${minZ}..${maxZ}`);
  assert.ok(yMax - yMin >= 5, `terrain height span ${(yMax - yMin).toFixed(2)} m must be >= 5 m`);
  assert.ok(yMax > tokens.lake.waterLevel, `terrain must rise above the water level (max ${yMax.toFixed(2)} m)`);
  assert.ok(yMin < tokens.lake.waterLevel, `terrain must dip below the water level (min ${yMin.toFixed(2)} m)`);
  // vertex colours exist — the ground is height/slope-coloured
  assert.ok(stage.terrain.geometry.attributes.color, "terrain geometry must carry vertex colours");
  assert.equal(stage.terrain.geometry.attributes.color.count, pos.count, "vertex colours must match the vertex count");
});

// 4. distance fog set when the time changes ─────────────────────────────────────
check("the scene applies distance fog with the palette colour and near/far at t = 0, 0.5, 0.75, 1", () => {
  requireModules();
  const stage = newStage();
  for (const [name, t] of [["dawn", 0], ["noon", 0.5], ["dusk", 0.75], ["night", 1]]) {
    sceneModule.applyTime(t);
    assert.ok(stage.scene.fog, `fog must be set at t=${t}`);
    assert.ok(stage.scene.fog.near < stage.scene.fog.far, `fog near (${stage.scene.fog.near}) must be < far (${stage.scene.fog.far}) at t=${t}`);
    assert.equal(stage.scene.fog.color.getHexString(), tokens.palettes[name].fog.slice(1), `fog colour at t=${t} must match palette ${name}`);
    assert.equal(stage.scene.fog.near, tokens.fog[name].near, `fog near at t=${t} must match palette ${name}`);
    assert.equal(stage.scene.fog.far, tokens.fog[name].far, `fog far at t=${t} must match palette ${name}`);
  }
});

// 5. terrain material colour follows the palette ───────────────────────────────
check("the terrain material colour follows the palette terrain colour", () => {
  requireModules();
  const stage = newStage();
  for (const [name, t] of [["dawn", 0], ["noon", 0.5], ["dusk", 0.75], ["night", 1]]) {
    sceneModule.applyTime(t);
    assert.equal(
      stage.terrain.material.color.getHexString(),
      tokens.palettes[name].terrain.slice(1),
      `terrain material colour at t=${t} must match palette ${name}`
    );
  }
});

// 6. sky follows the palette ───────────────────────────────────────────────────
check("the sky background and dome follow the palette sky colours", () => {
  requireModules();
  const stage = newStage();
  for (const [name, t] of [["dawn", 0], ["dusk", 0.75], ["night", 1]]) {
    sceneModule.applyTime(t);
    const bg = stage.scene.background;
    assert.ok(bg && typeof bg === "object", `sky background must be set at t=${t}`);
    assert.equal(bg.getHexString(), tokens.palettes[name].skyHorizon.slice(1), `sky background at t=${t} must match palette ${name} horizon`);
    // the zenith vertex of the dome carries the skyTop colour
    const pos = stage.skyDome.geometry.attributes.position;
    const col = stage.skyDome.geometry.attributes.color;
    let zenithY = -Infinity;
    for (let i = 0; i < pos.count; i += 1) {
      const y = pos.getY(i);
      if (y > zenithY) zenithY = y;
    }
    let r = 0;
    let g = 0;
    let b = 0;
    let zenithCount = 0;
    for (let i = 0; i < pos.count; i += 1) {
      if (Math.abs(pos.getY(i) - zenithY) < 1e-3) {
        r += col.getX(i);
        g += col.getY(i);
        b += col.getZ(i);
        zenithCount += 1;
      }
    }
    assert.ok(zenithCount > 0, `no zenith vertex at t=${t}`);
    r /= zenithCount;
    g /= zenithCount;
    b /= zenithCount;
    const top = tokens.palettes[name].skyTop;
    const h = top.slice(1);
    const expected = [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
    // sRGB-linear conversion: vertex colours are stored in linear space;
    // compare against the linearised palette colour.
    const linearise = (s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
    for (const [i, v] of [expected[0], expected[1], expected[2]].entries()) {
      const stored = [r, g, b][i];
      assert.ok(
        Math.abs(stored - linearise(v)) < 0.05,
        `zenith colour at t=${t} component ${i} is ${stored.toFixed(3)}, expected ≈ ${linearise(v).toFixed(3)} (palette ${name} skyTop ${top})`
      );
    }
  }
});

// 6b. the sky gradient is smooth and single-band ─────────────────────────────
check("the frame's top edge reads the zenith colour — the gradient caps just above the frame's top edge", () => {
  requireModules();
  const stage = newStage();
  sceneModule.applyTime(0.75); // dusk — the first-paint time
  const pos = stage.skyDome.geometry.attributes.position;
  const col = stage.skyDome.geometry.attributes.color;
  // The cap sits just above the frame's top edge (~300 m at this framing),
  // so the vertices just below the cap — the frame's top band — carry the
  // pinned zenith colour, not a muddy slate. Vertices in the horizon band
  // carry the horizon colour, so the gradient is genuine across the frame.
  const capY = tokens.sky.radius * tokens.sky.zenithScale;
  const top = tokens.palettes.dusk.skyTop;
  const h = top.slice(1);
  const linearize = (s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
  const topLin = [0, 1, 2].map((c) => linearize(parseInt(h.slice(c * 2, c * 2 + 2), 16) / 255));
  const horizon = tokens.palettes.dusk.skyHorizon;
  const hh = horizon.slice(1);
  const horizonLin = [0, 1, 2].map((c) => linearize(parseInt(hh.slice(c * 2, c * 2 + 2), 16) / 255));
  let inBand = 0;
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i);
    if (y < capY - 30 || y >= capY) continue;
    inBand += 1;
    const stored = [col.getX(i), col.getY(i), col.getZ(i)];
    const dTop = Math.hypot(stored[0] - topLin[0], stored[1] - topLin[1], stored[2] - topLin[2]);
    assert.ok(
      dTop < 0.03,
      `vertex at y=${y.toFixed(1)} stores colour ${stored.map((v) => v.toFixed(3))} (distance ${dTop.toFixed(3)} from linearised skyTop) — the frame's top band must read the zenith colour`
    );
  }
  assert.ok(inBand > 10, `only ${inBand} vertices in the frame-top band just below the cap (${capY.toFixed(1)} m) — nothing to pin`);
  let horizonCount = 0;
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i);
    if (y <= 0 || y >= 30) continue;
    horizonCount += 1;
    const stored = [col.getX(i), col.getY(i), col.getZ(i)];
    const dHorizon = Math.hypot(stored[0] - horizonLin[0], stored[1] - horizonLin[1], stored[2] - horizonLin[2]);
    assert.ok(
      dHorizon < 0.05,
      `horizon-band vertex at y=${y.toFixed(1)} stores colour ${stored.map((v) => v.toFixed(3))} (distance ${dHorizon.toFixed(3)} from linearised skyHorizon) — the gradient must still span the frame`
    );
  }
  assert.ok(horizonCount > 0, "no horizon-band vertices in the dome");
});

// 7. sun light moves with the time ────────────────────────────────────────────
check("the sun light position and colour follow the time", () => {
  requireModules();
  const stage = newStage();
  sceneModule.applyTime(0);
  const posDawn = stage.sunLight.position.clone();
  const colourDawn = stage.sunLight.color.getHexString();
  sceneModule.applyTime(0.5);
  const posNoon = stage.sunLight.position.clone();
  const colourNoon = stage.sunLight.color.getHexString();
  sceneModule.applyTime(1);
  const posNight = stage.sunLight.position.clone();
  const colourNight = stage.sunLight.color.getHexString();
  assert.ok(posDawn.distanceTo(posNoon) > 1, "sun position at dawn must differ from noon");
  assert.ok(posNoon.distanceTo(posNight) > 1, "sun position at noon must differ from night");
  assert.equal(colourDawn, tokens.palettes.dawn.sun.slice(1), "sun light colour at t=0 must match palette dawn");
  assert.equal(colourNoon, tokens.palettes.noon.sun.slice(1), "sun light colour at t=0.5 must match palette noon");
  assert.equal(colourNight, tokens.palettes.night.sun.slice(1), "sun light colour at t=1 must match palette night");
});

// 7b. the intensity ladder follows the token noon elevation ─────────────────────
check("the sun light intensity saturates at noon, bottoms at night, follows the token ladder", () => {
  requireModules();
  const stage = newStage();
  sceneModule.applyTime(0.5);
  assert.equal(stage.sunLight.intensity, tokens.sunLight.intensityPeak, "intensity at noon (elevation equals the noon elevation) must saturate at intensityPeak");
  sceneModule.applyTime(1);
  assert.equal(stage.sunLight.intensity, tokens.sunLight.intensityBase, "intensity at night (below the horizon) must bottom at intensityBase");
  sceneModule.applyTime(0.75);
  const o = timeOfDay(0.75);
  const expected = tokens.sunLight.intensityBase + (tokens.sunLight.intensityPeak - tokens.sunLight.intensityBase) * Math.max(0, o.sunElevation / tokens.sun.noon.elevation);
  assert.ok(Math.abs(stage.sunLight.intensity - expected) < 1e-9, `dusk intensity ${stage.sunLight.intensity} must follow the token ladder (expected ${expected})`);
});

// 8. the visible sun disc ──────────────────────────────────────────────────────
check("the sun disc follows the sun position and is hidden at night", () => {
  requireModules();
  const stage = newStage();
  assert.ok(stage.sunDisc && typeof stage.sunDisc === "object", "stage must carry the sun disc");
  assert.ok(stage.sunDisc.disc && typeof stage.sunDisc.disc === "object", "sun disc must carry the disc sprite");
  assert.ok(stage.sunDisc.glow && typeof stage.sunDisc.glow === "object", "sun disc must carry the glow sprite");
  const o = timeOfDay(0.75);
  sceneModule.applyTime(0.75);
  const d = tokens.sunDisc.distance;
  const dist = Math.hypot(stage.sunDisc.position.x, stage.sunDisc.position.y, stage.sunDisc.position.z);
  const expected = Math.hypot(o.sunPosition[0], o.sunPosition[1], o.sunPosition[2]) * d;
  assert.ok(Math.abs(dist - expected) < 1e-3, `sun disc distance ${dist.toFixed(1)} must ride the token distance (${expected.toFixed(1)} m)`);
  assert.ok(Math.abs(stage.sunDisc.position.x - o.sunPosition[0] * d) < 1e-3, "sun disc x must follow the sun position");
  assert.ok(Math.abs(stage.sunDisc.position.y - o.sunPosition[1] * d) < 1e-3, "sun disc y must follow the sun position");
  assert.equal(stage.sunDisc.visible, true, "sun disc must be visible at dusk (t = 0.75)");
  assert.equal(stage.sunDisc.disc.material.color.getHexString(), o.sunColour.slice(1), "disc colour must follow the palette sun colour");
  assert.equal(stage.sunDisc.glow.material.color.getHexString(), o.sunColour.slice(1), "glow colour must follow the palette sun colour");
  sceneModule.applyTime(1);
  assert.equal(stage.sunDisc.visible, false, "sun disc must be hidden at night (t = 1)");
  sceneModule.applyTime(0);
  assert.equal(stage.sunDisc.visible, true, "sun disc must be visible at dawn (t = 0)");
});

// 9. star visibility ─────────────────────────────────────────────────────────
check("the stars are visible at night and hidden by day", () => {
  requireModules();
  const stage = newStage();
  sceneModule.applyTime(1);
  assert.equal(stage.stars.visible, true, "stars must be visible at night (t = 1)");
  sceneModule.applyTime(0);
  assert.equal(stage.stars.visible, false, "stars must be hidden by dawn (t = 0)");
  sceneModule.applyTime(0.5);
  assert.equal(stage.stars.visible, false, "stars must be hidden by noon (t = 0.5)");
});

// 8b. the glow halo fades to zero well before the sprite edge ────────────────
check("the glow halo peaks at the sun and reaches zero well before the sprite edge", () => {
  requireModules();
  const stage = newStage();
  const tex = stage.sunDisc.glow.material.map;
  assert.ok(
    tex && tex.image && tex.image.data instanceof Uint8Array,
    "glow sprite must carry a DataTexture map"
  );
  const { data, width, height } = tex.image;
  const alphaAt = (d) => {
    const px = Math.floor(width / 2 + d * (width / 2));
    const py = Math.floor(height / 2);
    const i = (py * width + px) * 4;
    return data[i + 3] / 255;
  };
  assert.ok(alphaAt(0.1) > 0.5, `halo at the core is bright (got ${alphaAt(0.1).toFixed(2)})`);
  assert.equal(alphaAt(0.95), 0, `halo reaches zero well before the sprite edge (got ${alphaAt(0.95).toFixed(3)})`);
  assert.equal(alphaAt(1.0), 0, "halo is fully clear at the sprite edge");
});

// Summary ─────────────────────────────────────────────────────────────────────
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
