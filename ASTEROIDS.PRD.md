## Brief
Create a complete, playable arcade action game as a serverless, browser-only app using HTML5, CSS, and JavaScript. Shared rules: `STANDARDS.md` (platform, freedom of means).

## Concept: "Asteroid Horizon" — a fast-paced 2D top-down space shooter where the player controls a ship that rotates, thrusts, shoots lasers, and dodges/destroys incoming waves of asteroids and enemy drones.

## Requirements:
1. Fully geometric: this is the collection's one fully geometric product. Every visual is drawn in code — Canvas 2D shapes, vector paths and procedural particles. No image assets and no asset-forge (this overrides `STANDARDS.md` §2).
2. Game Loop & Physics: Smooth requestAnimationFrame loop at 60 fps, frame-rate-independent movement, screen wrapping, and collision detection between lasers, player, and hazards.
3. UI & State: Start screen, live score, hull points (HP), wave counter, and a Game Over / Restart screen.
4. Controls: Arrow keys or WASD to move/rotate, Spacebar to shoot. Enter starts; Enter or R restarts after Game Over. F toggles full screen.
5. Polish: particle explosions on impact, sound effects using the browser Web Audio API (procedural beep/noise synthesis, no audio files), and clean retro/arcade vector styling.

## Gameplay detail
- **Ship handling:** thrust accelerates the ship along its heading up to a top speed; releasing thrust coasts with inertia and gradually settles to rest. A flickering engine flame shows while thrusting. Rotation is at a steady turn rate.
- **Lasers:** fire on Space with a short cooldown while held; beams wrap around the screen edges and expire after a fixed lifetime.
- **Asteroids split:** large rocks split into 2 medium, medium into 2 small, small are destroyed. Smaller rocks score less than larger ones (e.g. 20 / 10 / 5). Rocks have irregular vector outlines and varied drift speeds.
- **Drones:** enemy drones chase the player and can be shot (worth more than a rock, e.g. 25).
- **Waves:** numbered waves with rising difficulty — more large rocks each wave and, from wave 2, a growing number of drones. A wave ends when every hazard is destroyed; a short pause (about 3 s) and a wave banner precede the next.
- **Damage:** the ship starts with 3 HP; a collision costs 1 HP, bursts particles, and grants brief invulnerability (the ship blinks). 0 HP is Game Over.
- **Tuning:** gameplay values are named constants, grouped at the top of the code.

## Visual direction
- Define, before visual work, a palette (named hex list) and a contrast plan: ship, lasers and hazards pop against a dark, calm background.
- Animation direction for everything that moves: engine flame flicker, explosion particles, laser trails, invulnerability blink.
- All of it is realised in vector code and procedural animation.
