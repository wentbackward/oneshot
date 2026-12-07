// asteroids/particles.js — explosion particles: bounded lifetime/size, vector-drawn.
//
// Pure ESM module with no browser APIs — the browser renderer (render.js) consumes it
// and the tests drive it directly. Particles are the only explosion visual; the
// renderer draws them as vector shapes (no images), from the palette.
//
// Contract (locked by tests/asteroids-hazards.test.mjs):
//   - spawnExplosion() creates PARTICLE_COUNT particles at the hit point, each with a
//     bounded lifetime, size and drift speed — nothing is unbounded;
//   - stepParticles() advances them and drops the ones whose lifetime ran out.

// --- named-constant block (PRD §Tuning) ---

export const PARTICLE_COUNT = 16;
export const PARTICLE_MIN_LIFE = 0.3;   // s
export const PARTICLE_MAX_LIFE = 0.6;   // s
export const PARTICLE_MIN_SPEED = 60;   // px/s
export const PARTICLE_MAX_SPEED = 240;  // px/s
export const PARTICLE_MIN_SIZE = 1.5;   // px
export const PARTICLE_MAX_SIZE = 3.5;   // px

// Create an explosion at `{ x, y }` — a bounded burst of particles.
// `rng` is the random source (injectable for deterministic tests).
export function spawnExplosion({ x, y }, { count = PARTICLE_COUNT, rng = Math.random } = {}) {
  const particles = [];
  for (let i = 0; i < count; i += 1) {
    const angle = rng() * Math.PI * 2;
    const speed = PARTICLE_MIN_SPEED + rng() * (PARTICLE_MAX_SPEED - PARTICLE_MIN_SPEED);
    const life = PARTICLE_MIN_LIFE + rng() * (PARTICLE_MAX_LIFE - PARTICLE_MIN_LIFE);
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: PARTICLE_MIN_SIZE + rng() * (PARTICLE_MAX_SIZE - PARTICLE_MIN_SIZE),
      life,
      maxLife: life,
      age: 0,
    });
  }
  return particles;
}

// Advance every particle by one step; dead particles are dropped.
// Mutates and returns `particles`.
export function stepParticles(particles, dt) {
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    p.age += dt;
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
  return particles;
}
