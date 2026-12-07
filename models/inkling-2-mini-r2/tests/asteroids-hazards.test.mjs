#!/usr/bin/env node
// tests/asteroids-hazards.test.mjs — asteroid hazards, lasers, waves, particles, HUD for Asteroid Horizon.
//
// Covers the acceptance criteria for "Asteroid combat, waves and HUD" (#200):
//   lasers — Space fires one laser per cooldown window while held; a laser wraps
//   around the screen edges before expiring; a laser expires after its fixed lifetime;
//   a laser hitting a hazard spawns bounded explosion particles at the hit point;
//   lasers render as a fading trail of segments with decaying alpha, drawn from the palette;
//   rocks — destroying a large rock spawns exactly 2 medium rocks of half size, a medium
//   spawns 2 small, a small is gone; scoring is 20/10/5 per size; every rock's outline is
//   an irregular >=5-vertex polygon that differs between instances of the same size;
//   drift speeds vary within the documented range;
//   waves — a wave completes only when every live hazard (including split children) is
//   destroyed, then a ~3 s pause, a wave banner, then the next wave with more large rocks;
//   HUD — the HUD reflects the score/hull/wave after a hit; particles are drawn as vector
//   shapes (not images), drawn from the palette.
//
// Run: node tests/asteroids-hazards.test.mjs
import { PALETTE } from "../asteroids/palette.js";
import { createShip } from "../asteroids/ship.js";
import {
  MIN_VERTEX_COUNT,
  ROCK_RADII,
  ROCK_POINTS,
  MIN_DRIFT_SPEED,
  MAX_DRIFT_SPEED,
  createRock,
  splitRock,
} from "../asteroids/hazards.js";
import {
  LASER_SPEED,
  LASER_COOLDOWN,
  LASER_LIFETIME,
  createLaserLauncher,
  createLaser,
  tryFire,
  stepLauncher,
  stepLaser,
  stepLasers,
  hitTest,
  impactOn,
} from "../asteroids/lasers.js";
import {
  PARTICLE_COUNT,
  PARTICLE_MIN_LIFE,
  PARTICLE_MAX_LIFE,
  PARTICLE_MIN_SPEED,
  PARTICLE_MAX_SPEED,
  PARTICLE_MIN_SIZE,
  PARTICLE_MAX_SIZE,
  spawnExplosion,
  stepParticles,
} from "../asteroids/particles.js";
import {
  WAVE_PAUSE_SECONDS,
  WAVE_BANNER_SECONDS,
  SHIP_SPAWN_MARGIN,
  largeRockCount,
  createWave,
  startWave,
  stepWave,
  destroyHazard,
} from "../asteroids/waves.js";
import { wrapDelta } from "../asteroids/drones.js";
import { MAX_HULL, createHud, addScore, applyDamage, setWave } from "../asteroids/hud.js";
import { drawLaser, drawParticles, drawHud } from "../asteroids/render.js";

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
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

// Deterministic RNG so the outline/drift tests are hermetic (not flaky).
function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BOUNDS = { w: 800, h: 600 };

// --- laser firing: cooldown, heading, wrap, expiry ---

check("Space fires a laser while held — no more than one laser per cooldown window", () => {
  const ship = createShip({ x: 300, y: 300, heading: 0 });
  const launcher = createLaserLauncher();
  const dt = 1 / 60;
  const spawns = [];
  let t = 0;
  for (let i = 0; i < 120; i += 1) { // hold Space for 2 s
    const laser = tryFire(launcher, ship);
    if (laser) spawns.push(t);
    stepLauncher(launcher, dt);
    t += dt;
  }
  assert(spawns.length >= 2, `held Space should fire repeatedly, got ${spawns.length} shots`);
  for (let i = 1; i < spawns.length; i += 1) {
    const gap = spawns[i] - spawns[i - 1];
    assert(gap >= LASER_COOLDOWN - 1e-9, `gap ${gap.toFixed(3)}s between shots < cooldown ${LASER_COOLDOWN}s`);
  }
});

check("a laser fires along the ship's heading from the ship's position", () => {
  const heading = Math.PI / 4;
  const ship = createShip({ x: 100, y: 100, heading });
  const launcher = createLaserLauncher();
  const laser = tryFire(launcher, ship);
  assert(laser, "first shot should fire immediately");
  assert(laser.x === ship.x && laser.y === ship.y, "laser should start at the ship");
  assert(Math.abs(laser.vx - Math.cos(heading) * LASER_SPEED) < 1e-9, `vx ${laser.vx} not along heading`);
  assert(Math.abs(laser.vy - Math.sin(heading) * LASER_SPEED) < 1e-9, `vy ${laser.vy} not along heading`);
  assert(laser.life === LASER_LIFETIME, "laser should start at full lifetime");
});

check("a laser is refused while the cooldown is still running", () => {
  const ship = createShip({ x: 100, y: 100, heading: 0 });
  const launcher = createLaserLauncher();
  assert(tryFire(launcher, ship), "first shot should fire");
  assert(tryFire(launcher, ship) === null, "second shot inside the cooldown window must be refused");
  stepLauncher(launcher, LASER_COOLDOWN * 0.5);
  assert(tryFire(launcher, ship) === null, "shot still refused halfway through the cooldown");
  stepLauncher(launcher, LASER_COOLDOWN * 0.6);
  assert(tryFire(launcher, ship), "shot should be allowed after the cooldown elapsed");
});

check("a laser wraps around the screen edges before expiring", () => {
  const laser = createLaser({ x: BOUNDS.w - 2, y: 300, heading: 0 });
  const lifeBefore = laser.life;
  stepLaser(laser, 0.05, BOUNDS); // 620 * 0.05 = 31 px past the right edge
  assert(laser.x >= 0 && laser.x < 40, `laser should reappear near the left edge, got x=${laser.x.toFixed(2)}`);
  assert(laser.life > lifeBefore - 0.05 - 1e-9, "laser should still be alive after a wrap");
  const left = createLaser({ x: 2, y: 300, heading: Math.PI });
  stepLaser(left, 0.05, BOUNDS);
  assert(left.x > BOUNDS.w - 40, `laser past the left edge should reappear on the right, got x=${left.x.toFixed(2)}`);
  const bottom = createLaser({ x: 400, y: BOUNDS.h - 2, heading: Math.PI / 2 });
  stepLaser(bottom, 0.05, BOUNDS);
  assert(bottom.y >= 0 && bottom.y < 40, `laser past the bottom edge should reappear on the top, got y=${bottom.y.toFixed(2)}`);
});

check("a laser expires after its fixed lifetime", () => {
  const laser = createLaser({ x: 100, y: 100, heading: 0 });
  assert(laser.life === LASER_LIFETIME, "laser should start at the fixed lifetime");
  assert(stepLaser(laser, LASER_LIFETIME + 0.01, BOUNDS) === false, "laser past its lifetime should expire");
  assert(laser.life <= 0, "expired laser should have no life left");
});

check("stepLasers drops expired lasers and keeps live ones", () => {
  const live = createLaser({ x: 100, y: 100, heading: 0 });
  const dead = createLaser({ x: 200, y: 100, heading: 0 });
  dead.life = 0.01;
  const lasers = [live, dead];
  stepLasers(lasers, 0.5, BOUNDS);
  assert(lasers.length === 1, `expected 1 live laser, got ${lasers.length}`);
  assert(lasers[0] === live, "the expired laser should be removed and the live one kept");
});

// --- rocks: outlines, drift, splitting, scoring ---

check("each rock's outline is an irregular >=5-vertex polygon that differs between instances of the same size", () => {
  const rng = mulberry32(42);
  const a = createRock({ size: "large", x: 50, y: 50, rng });
  const b = createRock({ size: "large", x: 50, y: 50, rng });
  assert(a.outline.length >= MIN_VERTEX_COUNT && a.outline.length <= 8, `outline has ${a.outline.length} vertices`);
  assert(b.outline.length >= MIN_VERTEX_COUNT);
  const radii = a.outline.map((v) => Math.hypot(v.x, v.y));
  const spread = Math.max(...radii) - Math.min(...radii);
  assert(spread > 0.5, `outline radius spread too small (${spread.toFixed(2)}px) — looks like a regular polygon`);
  const key = (rock) => rock.outline.map((v) => `${v.x.toFixed(3)},${v.y.toFixed(3)}`).join("|");
  assert(key(a) !== key(b), "two same-size rocks drew identical outlines");
  assert(a.radius === ROCK_RADII.large && b.radius === ROCK_RADII.large, "both rocks should be large");
  assert(a.size === "large" && b.size === "large");
});

check("drift speeds vary within the documented range", () => {
  const rng = mulberry32(9);
  const rocks = Array.from({ length: 12 }, () => createRock({ size: "medium", x: 10, y: 10, rng }));
  const speeds = rocks.map((r) => Math.hypot(r.vx, r.vy));
  for (const s of speeds) {
    assert(s >= MIN_DRIFT_SPEED - 1e-9 && s <= MAX_DRIFT_SPEED + 1e-9,
      `speed ${s.toFixed(1)} outside [${MIN_DRIFT_SPEED}, ${MAX_DRIFT_SPEED}]`);
  }
  assert(new Set(speeds.map((s) => s.toFixed(3))).size > 1, "all rocks share the same drift speed");
});

check("destroying a large rock spawns exactly 2 medium rocks of half size", () => {
  const rock = createRock({ size: "large", x: 100, y: 100, rng: mulberry32(1) });
  const halfRadius = rock.radius / 2;
  const { points, children } = splitRock(rock, mulberry32(2));
  assert(points === 20, `large rock should score 20, got ${points}`);
  assert(children.length === 2, `expected exactly 2 medium rocks, got ${children.length}`);
  for (const child of children) {
    assert(child.size === "medium", `child should be medium, got ${child.size}`);
    assert(Math.abs(child.radius - halfRadius) < 1e-9, `child radius ${child.radius} should be half the large radius ${halfRadius}`);
    assert(child.radius === ROCK_RADII.medium);
  }
});

check("destroying a medium rock spawns exactly 2 small rocks", () => {
  const rock = createRock({ size: "medium", x: 100, y: 100, rng: mulberry32(3) });
  const halfRadius = rock.radius / 2;
  const { points, children } = splitRock(rock, mulberry32(4));
  assert(points === 10, `medium rock should score 10, got ${points}`);
  assert(children.length === 2, `expected exactly 2 small rocks, got ${children.length}`);
  for (const child of children) {
    assert(child.size === "small", `child should be small, got ${child.size}`);
    assert(Math.abs(child.radius - halfRadius) < 1e-9, `child radius ${child.radius} should be half of ${halfRadius}`);
    assert(child.radius === ROCK_RADII.small);
  }
});

check("destroying a small rock removes it (no children)", () => {
  const rock = createRock({ size: "small", x: 100, y: 100, rng: mulberry32(5) });
  const { points, children } = splitRock(rock, mulberry32(6));
  assert(points === 5, `small rock should score 5, got ${points}`);
  assert(children.length === 0, `small rock should spawn no children, got ${children.length}`);
});

check("scoring is 20/10/5 per size", () => {
  assert(ROCK_POINTS.large === 20, `large should be 20, got ${ROCK_POINTS.large}`);
  assert(ROCK_POINTS.medium === 10, `medium should be 10, got ${ROCK_POINTS.medium}`);
  assert(ROCK_POINTS.small === 5, `small should be 5, got ${ROCK_POINTS.small}`);
});

// --- particles ---

check("explosion particles are bounded in lifetime, size and speed", () => {
  const particles = spawnExplosion({ x: 50, y: 60 }, { rng: mulberry32(3) });
  assert(particles.length === PARTICLE_COUNT, `expected ${PARTICLE_COUNT} particles, got ${particles.length}`);
  for (const p of particles) {
    assert(p.life <= PARTICLE_MAX_LIFE + 1e-9 && p.life >= PARTICLE_MIN_LIFE - 1e-9,
      `lifetime ${p.life.toFixed(3)} outside [${PARTICLE_MIN_LIFE}, ${PARTICLE_MAX_LIFE}]`);
    assert(p.size <= PARTICLE_MAX_SIZE + 1e-9 && p.size >= PARTICLE_MIN_SIZE - 1e-9,
      `size ${p.size.toFixed(2)} outside [${PARTICLE_MIN_SIZE}, ${PARTICLE_MAX_SIZE}]`);
    const speed = Math.hypot(p.vx, p.vy);
    assert(speed <= PARTICLE_MAX_SPEED + 1e-9 && speed >= PARTICLE_MIN_SPEED - 1e-9,
      `speed ${speed.toFixed(1)} outside [${PARTICLE_MIN_SPEED}, ${PARTICLE_MAX_SPEED}]`);
  }
});

check("explosion particles advance and expire over their lifetime", () => {
  const particles = spawnExplosion({ x: 0, y: 0 }, { rng: mulberry32(7) });
  assert(particles.length === PARTICLE_COUNT);
  stepParticles(particles, 0.1);
  assert(particles.length === PARTICLE_COUNT, "particles should still be alive after 0.1 s");
  const moved = particles.filter((p) => Math.hypot(p.vx, p.vy) > 0);
  assert(moved.length === PARTICLE_COUNT);
  const displaced = particles.reduce((sum, p) => sum + Math.hypot(p.x, p.y), 0);
  assert(displaced > 0, "particles should have moved after 0.1 s");
  stepParticles(particles, PARTICLE_MAX_LIFE + 0.1);
  assert(particles.length === 0, "all particles should be expired after their lifetime");
});

// --- impact flow: laser hits hazard -> particles + points ---

check("a laser hitting a hazard bursts explosion particles at the hit point and reports the points", () => {
  const rng = mulberry32(31);
  const rock = createRock({ size: "large", x: 400, y: 350, rng });
  const laser = createLaser({ x: rock.x, y: rock.y, heading: 0 });
  const impact = impactOn(laser, [rock], BOUNDS, rng);
  assert(impact, "a laser at the rock must hit");
  assert(impact.points === 20, `large rock should score 20, got ${impact.points}`);
  assert(impact.particles.length === PARTICLE_COUNT, "impact should spawn particles");
  for (const p of impact.particles) {
    assert(Math.hypot(p.x - rock.x, p.y - rock.y) < 1e-9, "particles spawn at the hit point");
  }
});

check("a laser that misses the hazards produces no impact", () => {
  const rock = createRock({ size: "large", x: 500, y: 400, rng: mulberry32(1) });
  const laser = createLaser({ x: 10, y: 10, heading: 0 });
  assert(hitTest(laser, [rock], BOUNDS) === null, "laser far from the rock must miss");
  assert(impactOn(laser, [rock], BOUNDS) === null, "a miss must not spawn an impact");
});

// --- waves ---

check("a wave completes only when every live hazard (including split children) is destroyed", () => {
  const wave = createWave(1);
  startWave(wave, BOUNDS, mulberry32(4));
  const initial = wave.hazards.length;
  assert(initial === largeRockCount(1), `wave 1 should start with ${largeRockCount(1)} large rocks, got ${initial}`);
  const { children } = destroyHazard(wave, wave.hazards[0], mulberry32(5));
  assert(children.length === 2, "destroying one large rock should drop 2 medium children");
  assert(wave.hazards.length === initial - 1 + 2, "children should live in the same wave");
  for (let i = 0; i < 30; i += 1) {
    stepWave(wave, 1 / 60, BOUNDS, mulberry32(60 + i));
  }
  assert(wave.state === "active", `wave must not complete while split children live (state ${wave.state})`);
  assert(wave.banner === null, "no banner while hazards are live");
});

check("after the last hazard is destroyed, the wave pauses ~3 s, banners, then spawns the next wave with more large rocks", () => {
  const wave = createWave(1);
  startWave(wave, BOUNDS, mulberry32(4));
  let i = 0;
  while (wave.hazards.length > 0) {
    destroyHazard(wave, wave.hazards[0], mulberry32(100 + i));
    i += 1;
    assert(i < 60, "wave failed to empty — splitting bug?");
  }
  assert(wave.hazards.length === 0);

  stepWave(wave, 1 / 60, BOUNDS, mulberry32(7));
  assert(wave.state === "pause", `wave should pause after the last hazard, got ${wave.state}`);
  assert(Math.abs(wave.timer - WAVE_PAUSE_SECONDS) < 1e-9, `pause timer ${wave.timer} should start at WAVE_PAUSE_SECONDS`);

  stepWave(wave, 1.5, BOUNDS, mulberry32(8));
  assert(wave.state === "pause", `pause should still be running at 1.5 s, got ${wave.state}`);

  stepWave(wave, 1.6, BOUNDS, mulberry32(9));
  assert(wave.state === "banner", `after the pause the wave should show a banner, got ${wave.state}`);
  assert(wave.banner && wave.banner.text === "WAVE 2", `banner should announce the next wave, got ${wave.banner && wave.banner.text}`);

  stepWave(wave, WAVE_BANNER_SECONDS + 0.05, BOUNDS, mulberry32(10));
  assert(wave.state === "active", `after the banner the next wave should begin, got ${wave.state}`);
  assert(wave.number === 2, `the next wave should be numbered 2, got ${wave.number}`);
  assert(wave.hazards.length === largeRockCount(2), `wave 2 should have ${largeRockCount(2)} large rocks, got ${wave.hazards.length}`);
  assert(largeRockCount(2) > largeRockCount(1), "the next wave should have more large rocks");
});

check("destroyHazard reports a rock's own points, not the size lookup", () => {
  const wave = createWave(1);
  startWave(wave, BOUNDS, mulberry32(21));
  const rock = wave.hazards[0];
  assert(rock, "wave 1 should spawn rocks");
  rock.points = 50;
  const { points } = destroyHazard(wave, rock, mulberry32(22));
  assert(points === 50, `destroyHazard must report the rock's own points (50), got ${points}`);
});

check("a wave spawned with an avoid point never places a hazard within its radius + the safety margin of the avoid point", () => {
  const avoid = { x: BOUNDS.w / 2, y: BOUNDS.h / 2 };   // the ship's spawn point
  for (const waveNumber of [1, 2]) {
    for (const seed of [11, 22, 33]) {
      const wave = createWave(waveNumber);
      startWave(wave, BOUNDS, mulberry32(seed), avoid);
      for (const hazard of [...wave.hazards, ...wave.drones]) {
        const d = Math.hypot(wrapDelta(hazard.x - avoid.x, BOUNDS.w), wrapDelta(hazard.y - avoid.y, BOUNDS.h));
        assert(d > hazard.radius + SHIP_SPAWN_MARGIN,
          `wave ${waveNumber} (seed ${seed}) hazard spawned ${d.toFixed(1)}px of the avoid point — margin ${hazard.radius + SHIP_SPAWN_MARGIN}px`);
      }
    }
  }
});

check("the next wave spawned through the banner transition is spawned clear of the ship's avoid point", () => {
  const avoid = { x: BOUNDS.w / 2, y: BOUNDS.h / 2 };   // the ship's position at the transition
  const wave = createWave(1);
  startWave(wave, BOUNDS, mulberry32(4));
  wave.hazards = [];       // drain — the wave completes on the next step
  wave.drones = [];
  stepWave(wave, 0.01, BOUNDS, mulberry32(7), avoid);
  assert(wave.state === "pause", `paused, not ${wave.state}`);
  stepWave(wave, WAVE_PAUSE_SECONDS + 0.05, BOUNDS, mulberry32(8), avoid);
  assert(wave.state === "banner", `banner, not ${wave.state}`);
  stepWave(wave, WAVE_BANNER_SECONDS + 0.05, BOUNDS, mulberry32(9), avoid);
  assert(wave.state === "active" && wave.number === 2,
    `wave 2 active, not ${wave.state} (wave ${wave.number})`);
  for (const hazard of [...wave.hazards, ...wave.drones]) {
    const d = Math.hypot(wrapDelta(hazard.x - avoid.x, BOUNDS.w), wrapDelta(hazard.y - avoid.y, BOUNDS.h));
    assert(d > hazard.radius + SHIP_SPAWN_MARGIN,
      `wave 2 hazard spawned ${d.toFixed(1)}px of the avoid point — margin ${hazard.radius + SHIP_SPAWN_MARGIN}px`);
  }
});

check("a wave's large rocks are spawned inside the bounds at the reported count", () => {
  const wave = createWave(1);
  startWave(wave, BOUNDS, mulberry32(12));
  for (const hazard of wave.hazards) {
    assert(hazard.size === "large");
    assert(hazard.x >= hazard.radius && hazard.x <= BOUNDS.w - hazard.radius, `rock out of bounds: x=${hazard.x}`);
    assert(hazard.y >= hazard.radius && hazard.y <= BOUNDS.h - hazard.radius, `rock out of bounds: y=${hazard.y}`);
  }
  const rng = mulberry32(13);
  const two = createWave(2);
  startWave(two, BOUNDS, rng);
  assert(two.hazards.length === largeRockCount(2));
});

// --- HUD ---

check("the HUD reflects the score/hull/wave after a laser hit", () => {
  const hud = createHud({ wave: 1 });
  assert(hud.score === 0 && hud.hull === MAX_HULL && hud.maxHull === MAX_HULL && hud.wave === 1);
  const rng = mulberry32(11);
  const rock = createRock({ size: "large", x: 300, y: 300, rng });
  const laser = createLaser({ x: rock.x, y: rock.y, heading: 0 });
  const impact = impactOn(laser, [rock], BOUNDS, rng);
  addScore(hud, impact.points);
  assert(hud.score === 20, `score after hitting a large rock should be 20, got ${hud.score}`);
  assert(hud.hull === MAX_HULL, "a hazard hit must not cost hull");
  setWave(hud, 2); // the wave has advanced past the completed one
  assert(hud.wave === 2, `wave should reflect the advance, got ${hud.wave}`);
});

check("damage reduces the hull and never below zero", () => {
  const hud = createHud({});
  applyDamage(hud, 2);
  assert(hud.hull === MAX_HULL - 2, `hull should drop by 2, got ${hud.hull}`);
  applyDamage(hud, 5);
  assert(hud.hull === 0, `hull should clamp at 0, got ${hud.hull}`);
  assert(applyDamage(hud) === hud, "applyDamage should return the hud");
});

check("applyDamage ignores a negative or non-finite amount and hull never exceeds maxHull", () => {
  const hud = createHud({});
  applyDamage(hud, -2);
  assert(hud.hull === MAX_HULL, `hull must be unchanged by a negative amount, got ${hud.hull}`);
  applyDamage(hud, NaN);
  assert(hud.hull === MAX_HULL, `hull must be unchanged by a non-finite amount, got ${hud.hull}`);
  applyDamage(hud, 5);
  assert(hud.hull === 0, `hull should clamp at 0, got ${hud.hull}`);
  applyDamage(hud, Infinity);
  assert(hud.hull === 0, `hull must be unchanged by Infinity, got ${hud.hull}`);
  assert(hud.hull >= 0 && hud.hull <= hud.maxHull, `hull ${hud.hull} outside [0, ${hud.maxHull}]`);
});

check("addScore and setWave ignore non-finite values", () => {
  const hud = createHud({ wave: 1 });
  addScore(hud, NaN);
  assert(hud.score === 0, `score must be unchanged by a non-finite amount, got ${hud.score}`);
  addScore(hud, Infinity);
  assert(hud.score === 0, `score must be unchanged by Infinity, got ${hud.score}`);
  addScore(hud, 15);
  assert(hud.score === 15, `score should grow by a finite amount, got ${hud.score}`);
  setWave(hud, NaN);
  assert(hud.wave === 1, `wave must be unchanged by a non-finite value, got ${hud.wave}`);
  setWave(hud, Infinity);
  assert(hud.wave === 1, `wave must be unchanged by Infinity, got ${hud.wave}`);
  setWave(hud, 2);
  assert(hud.wave === 2, `wave should be set by a finite value, got ${hud.wave}`);
});

// --- renderers (recording ctx — vector shapes, palette colours) ---

class RecordingCtx {
  constructor() {
    this.globalAlphas = [];
    this.strokeStyles = [];
    this.fillStyles = [];
    this.texts = [];
    this.rects = [];
    this.arcRadii = [];
    this.drawImageCalls = 0;
    this._alpha = 1;
  }
  save() {}
  restore() {}
  translate() {}
  rotate() {}
  beginPath() {}
  closePath() {}
  moveTo() {}
  lineTo() {}
  stroke() { this.strokeStyles.push(this.strokeStyle); }
  fill() { this.fillStyles.push(this.fillStyle); }
  fillRect(x, y, w, h) { this.rects.push({ x, y, w, h, style: this.fillStyle }); }
  arc(x, y, r) { this.arcRadii.push(r); }
  fillText(t) { this.texts.push(String(t)); }
  drawImage() { this.drawImageCalls += 1; }
  get globalAlpha() { return this._alpha; }
  set globalAlpha(v) { this.globalAlphas.push(v); this._alpha = v; }
}

check("lasers render as a fading trail of segments with decaying alpha, drawn from the palette", () => {
  const ctx = new RecordingCtx();
  const laser = createLaser({ x: 500, y: 300, heading: 0.3 });
  drawLaser(ctx, laser, { segmentCount: 5 });
  assert(ctx.strokeStyles.length === 5, `expected 5 trail segments, got ${ctx.strokeStyles.length}`);
  const alphas = ctx.globalAlphas.slice(0, 5);
  for (let i = 1; i < alphas.length; i += 1) {
    assert(alphas[i] < alphas[i - 1], `alpha must decay: ${alphas.join(" -> ")}`);
  }
  for (const style of ctx.strokeStyles) {
    assert(style === PALETTE.LASER, `trail segment stroke ${style} not from the palette`);
  }
  assert(ctx.drawImageCalls === 0, "lasers must be vector, not image");
  assert(ctx.fillStyles.length >= 1, "the laser head should render");
  assert(ctx.fillStyles.includes(PALETTE.LASER), "the laser head should come from the palette");
});

check("explosion particles render as vector shapes, not images, drawn from the palette", () => {
  const particles = spawnExplosion({ x: 10, y: 20 }, { rng: mulberry32(3) });
  const ctx = new RecordingCtx();
  drawParticles(ctx, particles);
  assert(ctx.arcRadii.length === particles.length, "each particle should be drawn as a shape");
  assert(ctx.drawImageCalls === 0, "particles must be vector, not image");
  for (const style of ctx.fillStyles) {
    assert(Object.values(PALETTE).includes(style), `particle fill ${style} not from the palette`);
  }
  assert(Math.max(...ctx.arcRadii) <= PARTICLE_MAX_SIZE + 1e-9, "particle radius out of bounds");
});

check("the HUD renders the score, hull (as pips) and wave from the palette", () => {
  const hud = createHud({ hull: 2, wave: 3 });
  hud.score = 35;
  const ctx = new RecordingCtx();
  drawHud(ctx, hud);
  const text = ctx.texts.join(" ");
  assert(/SCORE\s*35/.test(text), `score missing from HUD text: ${text}`);
  assert(/WAVE\s*3/.test(text), `wave missing from HUD text: ${text}`);
  assert(/HULL/.test(text), `hull missing from HUD text: ${text}`);
  assert(ctx.rects.length === hud.maxHull, `expected ${hud.maxHull} hull pips, got ${ctx.rects.length}`);
  const live = ctx.rects.filter((r) => r.style === PALETTE.SHIP).length;
  const lost = ctx.rects.filter((r) => r.style === PALETTE.DIM).length;
  assert(live === hud.hull && lost === hud.maxHull - hud.hull, `pips: ${live} live / ${lost} lost, expected ${hud.hull} live`);
  for (const r of ctx.rects) {
    assert(Object.values(PALETTE).includes(r.style), `pip style ${r.style} not from the palette`);
  }
  assert(ctx.drawImageCalls === 0, "the HUD must be vector, not image");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
