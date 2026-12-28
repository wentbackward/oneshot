Product Requirement Document (PRD): Brick Breaker

Shared rules: `STANDARDS.md` (platform, freedom of means, design direction §2, finished-product standard §4).
Graphics: image assets may be generated with asset-forge (ComfyUI backend; prefer the MiniMax model) or taken from licensed external sources under `STANDARDS.md` §3. The designer chooses which visuals are generated or sourced assets and which are made in code.


1. Product Overview

The goal is to build a classic, responsive, and fully playable Arkanoid-style brick-breaker game as a serverless, browser-only app. It has three play modes, a rich library of hand-designed levels, falling power-ups, selectable visual themes, and local high scores.

2. Core Game Loop & Mechanics

• The Paddle: Positioned at the bottom of the screen. Moves left and right via mouse/touch or keyboard inputs.
• The Ball: Spawns on the paddle. Launches upward on click/tap, Space or Enter, in a slightly randomised direction, and bounces off walls, the paddle, and bricks.
• The Bricks: Arranged in a grid at the top of the screen. Brick types:
	• Durability tiers: 1-hit, 2-hit and 3-hit bricks, each with its own colour and point value. A damaged brick shows visible wear (darker shade and a crack per hit taken) and a non-lethal hit plays a short "chip" sound.
	• Fixed (unbreakable) bricks: deflect the ball, never break, score nothing, and do not count towards clearing the level.
• Win/Loss:
	• Win: Destroy all breakable bricks on the screen.
	• Loss: Allow the ball to fall below the bottom edge of the screen when out of lives.

3. UI/UX & Layout Structure

The interface must fit cleanly on a single screen without scrolling, on short viewports too, utilizing a clean "retro arcade" theme. The stage keeps its aspect ratio and grows to fill the viewport.

Section	Component	Functionality
Top Bar	HUD (Heads-Up Display)	Displays Score, Current Level, High Score, and Remaining Lives (represented by small paddle icons or hearts), plus active timed power-ups.
Center	Game Canvas	The playfield where physics, collision detection, and gameplay happen.
Overlay	Screens (Start / Pause / Game Over)	Absolute-positioned HTML overlays for game states, featuring CTA buttons (e.g., "Start Game", "Try Again").

The start screen holds every pre-run setting, each persisted in browser storage: play mode, difficulty, theme, ball speed, sound (mute + volume), fast-forward strength. It also shows a legend of every power-up capsule and the top-five leaderboard.

4. Feature Requirements & Specifications


🎮 Play Modes

• Classic: landscape arena (e.g. 960×600). The standard power-up set and drop rate.
• Exciting: the classic arena with about twice the capsule drop rate and three extra, explosive capsules (see Power-Ups).
• Alleyway: a portrait arena (e.g. 480×800) for tall screens and phones, with its own portrait level set — tall corridors and vertical structures, not squeezed landscape walls.

🧱 Levels — a data-driven level library

• Minimum 25 distinct levels for the landscape arena and 25 for the portrait (Alleyway) arena. Levels are not random; each is designed.
• Levels are data, not code: define a level data model (e.g. a JSON-like table) that holds per level at least an id, a name, the brick grid (one character or code per cell: empty, each durability tier, fixed) and optional per-level modifiers (e.g. ball speed factor, capsule drop factor). Adding a level means adding data only.
• Levels progress from easy to hard: denser walls, more multi-hit and fixed bricks, shapes that need angled shots (gates, tunnels, overhangs, pockets behind fixed walls). Show the level name on the level banner.
• After the last level, the sequence repeats at a higher speed.
• Tests validate the whole library: every level has at least one breakable brick, every grid has the right size, and no breakable brick is sealed off completely by fixed bricks.

⚙️ Difficulty

• Easy / Normal / Hard presets: easier means slower serve, wider paddle and more capsules; harder means faster, narrower and fewer.
• A ball-speed slider (50–150 %, 5 % steps, a notch at 100 %, live readout, double-click resets) scales ball speed, capsule fall speed and keyboard paddle speed.
• Settings are snapshotted when a run starts; changes during a run apply to the next run.

🎯 Gameplay Mechanics

• Ball-Paddle Physics: The ball's bounce angle must change dynamically based on where it hits the paddle (e.g., hitting the far left edge sends the ball sharp left). Bricks sit far enough from the side walls that every column is reachable by an angled shot.
• Progression: Winning a level immediately clears the board and spawns the next, more challenging brick layout.
• Power-Ups (capsules dropped from destroyed bricks; timed effects last long enough to matter, around 10–12 s, and show their remaining time):
	• Expand Paddle: Temporarily increases paddle width.
	• Extra Ball: Spawns a second ball into active play.
	• Sticky Paddle: The ball catches on the paddle and waits for user click to launch again.
	• Extra Life: Restores one life.
	• Score Multiplier: Brick points ×2 for a time.
	• Exciting mode only: Invulnerable Ball (smashes straight through breakable bricks, with a glow), Multiball ×10 (every ball fans out into ten), Blast Radius (brick hits detonate and damage nearby bricks).

⏩ Time Warp

• Holding the right mouse button fast-forwards the game (strength 1.5× / 2× / 3×, chosen on the start screen; off is an option). Releasing returns to normal speed.

⌨️ Control Schemes

• Desktop: Left/Right Arrow keys or A/D keys. Smooth tracking via Mouse cursor movement across the playfield. Space or Enter launches. Escape or P pauses and resumes. F toggles native full screen (a button too).
• Mobile / Touch: Direct drag-and-drop touch tracking anywhere along the horizontal axis of the screen.
• Testing aid: secret keys skip to the next level (Shift+L) or the previous one (Shift+K).

💾 Sound & Data Persistence

• Sound: sound effects for ball hit, wall bounce, brick break, brick chip, power-up catch and game over. Sound can be muted and its volume set.
• Local Storage: High score and a local top-five leaderboard persist in the browser so they remain intact upon refreshing the page. A button resets them. Corrupt stored values fall back to safe defaults.

5. Technical Constraints

• Platform: a serverless, browser-only app (one file or several — see STANDARDS.md).
• Performance: a stable 60 FPS, with no stutter during play, even with many balls, capsules and particles on screen.
• Responsive Scaling: The playfield must scale dynamically to fit mobile viewports and desktop resolutions seamlessly.

6. Look, motion and sound

The design direction follows STANDARDS.md §2. For this product it must also cover:

• Three selectable themes — Classic, Neon and Minimal — each with its own palette and its own look for: background, paddle, ball and ball trail, brick skins per tier, debris, and capsule icons. The choice persists.
• Gameplay pieces pop, backgrounds recede. Motion for everything that moves (ball trail, brick wear and break debris, capsule fall, paddle expand).


## Reference images
The look to reach is in `design/references/brickbreaker/` (read its
`README.md`). These images are for comparison only: never load or ship
them.

| View | Target (the look to reach) |
|---|---|
| Classic theme in play | `target-classic.jpg` |
| Neon theme in play | `target-neon.jpg` |
| Minimal theme in play | `target-minimal.jpg` |

Each capture of these views is compared with its target. A target listed
in the folder's `PLACEHOLDERS` file is not made yet: judge that view by
the PRD's words alone.

## Finished product (`STANDARDS.md` §4)
This product must be a **finished product**, not only a working feature set: it meets `STANDARDS.md` §4 (start screen, pause menu, help, settings, exit link, complete experience and input quality). Where this PRD excludes a feature, §4 still applies.

- **Kind:** a game. It already has start, pause and Game Over overlays and the settings on the start screen; add the rest of §4.1.
- **Pause menu (`Esc` or `P`):** Resume, Restart run, Help, Settings, Exit. Settings changed during a run apply to the next run, as section 4 says.
- **Help:** the controls per input (keyboard, mouse, touch), the three modes, every power-up with its icon, and the scoring rules.
- **Playable:** from the start screen, a player can play each mode through its levels, catch power-ups, lose or win, see the leaderboard and play again, with no page reload.
- **Win screen:** after the last level of an arena, with the final score and the leaderboard.
- The start screen and the pause menu link back to the hub (§4.1 item 5).
