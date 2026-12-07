// asteroids/loop.js — the game loop: owns the simulation and the frame draw.
//
// Pure ESM module with no browser APIs at import time — the shell (main.js)
// owns the DOM, the rAF scheduler, the keyboard input and the game-over seam,
// and injects the bounds, the audio seam, the rng and the game-over callback.
// Tests drive the loop by stepping it with an injected clock — never the DOM.
//
// Contract (locked by tests/asteroids-loop.test.mjs):
//   - reset() — wave 1 spawned clear of the ship, the ship respawned at the
//     centre spawn point, clock/lasers/particles/launcher cleared, active = true.
//     reset() does NOT clear the run's over/hud state — it must be paired with
//     restartRun() from damage.js for a fresh run (the shell's restartGame()
//     always does this);
//   - stop() — active = false: the loop freezes; the scene is not cleared;
//   - resume() — active = true; the state is kept;
//   - tick(dt, input) — advance one frame: the ship, lasers, hazards, drones,
//     particles, waves and the clock. Fires the game-over seam at most once when
//     the run ends, and plays the shoot/explosion/hit/wave/game-over events;
//   - draw(ctx) — render the scene from state into the injected ctx;
//   - a large frame is clamped to MAX_DT — a stalled tab never teleports the world.
//
// World space is unchanged: x right, y down, the toroid wrapping on both axes.

import { step as stepShip, DEFAULT_HEADING } from "./ship.js";
import { stepShipDamage, contactShip, addScore } from "./damage.js";
import { setWave } from "./hud.js";
import { createLaserLauncher, tryFire, stepLauncher, stepLaser, impactOn } from "./lasers.js";
import { createWave, startWave, stepWave, destroyHazard } from "./waves.js";
import { stepDrone, wrapDelta } from "./drones.js";
import { stepParticles } from "./particles.js";
import {
  drawBackdrop, drawRock, drawDrone, drawLaser, drawParticles, drawShip, drawHud, drawBanner,
} from "./render.js";

// --- named-constant block (PRD §Tuning) ---

export const MAX_DT = 0.05;        // s — a single frame never advances the world by more than this
export const SHIP_HIT_RADIUS = 8;    // px — the ship's collision footprint (10px nose, 6px half-width)

export function createLoop({ run, bounds, rng = Math.random, audio = null, onGameOver = null } = {}) {
  if (!run || !run.ship) throw new TypeError("createLoop requires a run with a ship");

  let active = false;
  let time = 0;
  let wave = null;
  const lasers = [];
  const particles = [];
  let launcher = createLaserLauncher();
  let gameOverFired = false;
  // Reused combined hazard list — one allocation at creation, never per tick.
  const scratch = [];

  // Respawns the ship, spawns wave 1 clear of it and clears the clock and the
  // entities. This does NOT clear the run's over/hud state — the shell pairs it
  // with restartRun() (the Game Over restart seam) for a fresh run, exactly as
  // restartGame() does.
  function reset() {
    wave = createWave(1);
    const ship = run.ship;
    ship.x = bounds.w / 2;
    ship.y = bounds.h / 2;
    ship.vx = 0;
    ship.vy = 0;
    ship.heading = DEFAULT_HEADING;
    ship.flame = false;
    ship.blink = false;
    ship.invulnerable = 0;
    // The wave spawns clear of the ship — a hazard within the contact radius of
    // the spawn point would cost the player a hit on the first tick.
    startWave(wave, bounds, rng, { x: ship.x, y: ship.y });
    setWave(run.hud, wave.number);
    lasers.length = 0;
    particles.length = 0;
    launcher = createLaserLauncher();
    time = 0;
    gameOverFired = false;
    active = true;
    return loop;
  }

  function stop() {
    active = false;
    return loop;
  }

  function resume() {
    active = true;
    return loop;
  }

  function hazardsFor() {
    scratch.length = 0;
    for (let i = 0; i < wave.hazards.length; i += 1) scratch.push(wave.hazards[i]);
    for (let i = 0; i < wave.drones.length; i += 1) scratch.push(wave.drones[i]);
    return scratch;
  }

  function play(event) {
    try {
      if (audio && typeof audio.play === "function") audio.play(event);
    } catch { // a broken audio seam never breaks the loop
    }
  }

  function tick(dt, input = {}) {
    if (!active || run.over) return loop;
    dt = typeof dt === "number" && Number.isFinite(dt) ? dt : 0;
    dt = Math.min(Math.max(dt, 0), MAX_DT);
    if (dt <= 0) return loop;

    const ship = run.ship;
    time += dt;

    // the damage window (blink) keeps the ship's flashing honest
    stepShipDamage(ship, dt);

    // the ship — thrust, rotation, wrap, the toroid
    stepShip(ship, { thrust: !!input.thrust, rotate: input.rotate ?? 0 }, dt, bounds);

    // firing — the launcher cooldown and the shoot sound
    stepLauncher(launcher, dt);
    if (input.fire) {
      const laser = tryFire(launcher, ship);
      if (laser) {
        lasers.push(laser);
        play("shoot");
      }
    }

    // lasers — step, hit-test, burst, score, destroy (split) and consume
    for (let i = lasers.length - 1; i >= 0; i -= 1) {
      const laser = lasers[i];
      if (!stepLaser(laser, dt, bounds)) {
        lasers.splice(i, 1);
        continue;
      }
      const impact = impactOn(laser, hazardsFor(), bounds, rng);
      if (impact) {
        const burst = impact.particles;
        for (let j = 0; j < burst.length; j += 1) particles.push(burst[j]);
        destroyHazard(wave, impact.hit.hazard, rng);
        addScore(run, impact.points);
        play("explosion");
        lasers.splice(i, 1);
      }
    }

    // particles — age and expire
    stepParticles(particles, dt);

    // drones — chase the ship on the active wave (never on the pause/banner)
    if (wave.state === "active") {
      const drones = wave.drones;
      for (let i = 0; i < drones.length; i += 1) stepDrone(drones[i], dt, ship, bounds);
    }

    // waves — drift / completion / pause -> banner -> next wave (the next wave
    // spawns clear of the ship, so it never lands on its contact radius)
    const wasPause = wave.state === "pause";
    stepWave(wave, dt, bounds, rng, { x: ship.x, y: ship.y });
    if (wasPause && wave.state === "banner") play("wave");
    if (wave.number !== run.hud.wave) setWave(run.hud, wave.number);

    // contact — the ship vs hazards; the invulnerability window refuses the rest
    if (!run.over) {
      const hazards = hazardsFor();
      for (let i = 0; i < hazards.length; i += 1) {
        const hazard = hazards[i];
        const dx = wrapDelta(hazard.x - ship.x, bounds.w);
        const dy = wrapDelta(hazard.y - ship.y, bounds.h);
        if (Math.hypot(dx, dy) <= hazard.radius + SHIP_HIT_RADIUS) {
          const result = contactShip(ship, run, hazard, { rng });
          if (result) {
            const burst = result.particles;
            for (let j = 0; j < burst.length; j += 1) particles.push(burst[j]);
            play("hit");
          }
          break; // one contact per tick — the window bounds the rest
        }
      }
    }

    if (run.over && !gameOverFired) {
      gameOverFired = true;
      play("game-over");
      if (typeof onGameOver === "function") onGameOver();
    }
    return loop;
  }

  function draw(ctx) {
    if (!ctx || typeof ctx.fillRect !== "function") return loop;
    drawBackdrop(ctx, bounds);
    if (wave) {
      for (let i = 0; i < wave.hazards.length; i += 1) drawRock(ctx, wave.hazards[i]);
      for (let i = 0; i < wave.drones.length; i += 1) drawDrone(ctx, wave.drones[i], { time });
    }
    for (let i = 0; i < lasers.length; i += 1) drawLaser(ctx, lasers[i]);
    if (particles.length > 0) drawParticles(ctx, particles);
    drawShip(ctx, run.ship, { time });
    drawHud(ctx, run.hud);
    if (wave && wave.banner) drawBanner(ctx, wave.banner, bounds);
    return loop;
  }

  const loop = {
    get active() { return active; },
    get time() { return time; },
    get lasers() { return lasers; },
    get particles() { return particles; },
    get wave() { return wave; },
    get launcher() { return launcher; },
    get run() { return run; },
    get bounds() { return bounds; },
    reset, stop, resume, tick, draw,
  };
  return loop;
}
