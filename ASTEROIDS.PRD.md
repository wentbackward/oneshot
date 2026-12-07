## Brief
Create a complete, playable arcade action game as a serverless, browser-only app using HTML5, CSS, and JavaScript. Shared rules: `STANDARDS.md` (platform, freedom of means, finished-product standard §4).

## Concept: "Asteroid Horizon" — a fast-paced 2D top-down space shooter where the player controls a ship that rotates, thrusts, shoots lasers, and dodges/destroys incoming waves of asteroids and enemy drones.

## Requirements:
1. Fully geometric: this product is fully geometric. Every visual is drawn in code — Canvas 2D shapes, vector paths and procedural particles. No image assets and no asset-forge (this overrides `STANDARDS.md` §2).
2. Game Loop & Physics: motion is smooth at 60 fps, and game speed does not change with the frame rate. Screen wrapping, screen wrapping, and collision detection between lasers, player, and hazards.
3. UI & State: Start screen, live score, hull points (HP), wave counter, and a Game Over / Restart screen.
4. Controls: Arrow keys or WASD to move/rotate, Spacebar to shoot. Enter starts; Enter or R restarts after Game Over. F toggles full screen.
5. Polish: particle explosions on impact, sound effects, and clean retro/arcade vector styling.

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

## Finished product (`STANDARDS.md` §4)
This product must be a **finished product**, not only a working feature set: it meets `STANDARDS.md` §4 (start screen, pause menu, help, settings, exit link, complete experience, input quality, and a final human playtest). Where this PRD excludes a feature, §4 still applies.

- **Kind:** a game. It already has a start screen, waves, HP and Game Over; add the rest of §4.1.
- **Pause menu (`Esc` or `P`):** Resume, Restart, Help, Settings, Exit. The game also pauses when the window loses focus.
- **Help:** the controls (move, rotate, thrust, shoot, full screen, pause), the scoring table and the HP rule.
- **Settings:** sound on/off and volume.
- **Playable:** from the start screen, a player can fly, shoot, clear waves, lose all HP, see Game Over and play again, with no page reload.
- **Best score:** kept in browser storage and shown on the start and Game Over screens.
- The start screen and the pause menu link back to the hub (§4.1 item 5). Geometric styling applies to the menus too.
