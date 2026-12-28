# Fish Tank — PRD

Build a calm, living aquarium as a serverless, browser-only app in TypeScript on HTML5 Canvas: a scene you can leave running and simply watch. Fish swim the way real fish swim, everything respects gravity and buoyancy, and the user can gently interact. Shared rules: `STANDARDS.md` (platform, freedom of means, design direction §2, finished-product standard §4).
Graphics: image assets may be generated with asset-forge (ComfyUI backend; prefer the MiniMax model) or taken from licensed external sources under `STANDARDS.md` §3. The designer chooses which visuals are generated or sourced assets and which are made in code. Nothing pins a run to assets a previous run generated: every run makes or picks its own.

**The first test of this product is a human watching it for two minutes: it must feel peaceful and natural.** Every requirement below serves that.

## 1. Architecture & Spatial Engine
- Isolate simulation physics (`src/sim/`) from rendering (`src/render/`) and UI controls (`src/ui/`).
- A uniform spatial hash grid (`src/sim/spatialGrid.ts`) for O(1) average-case neighbour queries, so the simulation sustains 60 FPS with 250+ active entities.
- Deterministic fixed-timestep stepping (`dt`) and seeded randomness, for reproducible tests.

## 2. Natural motion — how fish must move (normative)

A generic flocking/swarm algorithm is **not** acceptable on its own. Steering forces (separation, alignment, cohesion, avoidance, seeking) may drive decisions, but the motion they produce must obey these rules:

- **Fish swim forward, along their body.** A fish always moves in the direction its head points. No sideways sliding, no swimming backwards, no turning on the spot.
- **Turns are smooth arcs.** Turn rate is limited, and the turning radius grows with speed and body length. No right-angle turns, no instant reversals, no square, box or polygon patrol paths. The body visibly bends into a turn (spine curvature), and a sharp turn costs speed.
- **Fish swim level.** Real fish travel mostly horizontally. Pitch stays within a small band (about ±25° from horizontal); depth changes are gentle climbing or diving glides. No fish travels straight up or straight down. Tall-bodied fish (angelfish) stay upright and glide horizontally; they never move like a lift.
- **Neutral buoyancy.** A resting fish holds its depth, hovering with small fin movements and a slow, irregular drift. It does not sink, and it does not bob on a regular sine wave.
- **Speed varies like a living thing.** Cruising speed varies by species and individual. Tetras use burst-and-glide (quick tail beats, then coasting); angelfish cruise slowly and pause to hover; the predator cruises slowly and only bursts when it strikes. Acceleration and braking are eased — never a jump in speed.
- **Tail and body follow speed.** Tail-beat frequency and amplitude scale with swimming speed and turning; a gliding fish barely moves its tail.
- **Walls and obstacles are avoided early, never bounced off.** Fish begin turning well before a wall, the surface, the substrate, a rock or a plant. No billiard-ball reflections.
- **Schools look like fish schools.** Tetras form loose, polarized schools: all facing roughly the same way, spaced about 1–2 body lengths apart, wheeling slowly as one group whose shape changes organically. No orbiting around a centre point, no jitter, no fish passing through each other. Startled, they scatter in a fast burst, then calmly regroup.
- **Depth preferences.** Tetras school in mid-water; angelfish prefer the middle and lower water near plants; the predator patrols in long, slow loops through the whole tank.

## 3. Gravity, buoyancy and water (normative)
- **Food pellets** float at the surface for a moment, then sink slowly under water drag, drifting with the current, and settle on the substrate. Uneaten food fades away after a while.
- **Bubbles** rise from emitters, speed up to a gentle terminal velocity, wobble side to side, and pop at the surface.
- **Kelp and plants** are buoyant: they stand upright from their anchor, sway slowly with the current, bend aside when a fish passes, and spring back (multi-segment verlet/spring strands).
- **Rocks** rest on the substrate. A placed rock settles onto the floor; nothing solid floats.
- **Marine snow and debris** drift slowly downward.
- **Water current** is slow and smooth, varying gently over time; it affects food, bubbles, plants and drifting particles consistently.

## 4. Species & behaviour
- **Schooling Tetras/Minnows:** cohesive schools (as in §2) that scatter rapidly when the predator approaches or the user taps the glass, then regroup.
- **Grazing Angelfish/Discus:** slow, independent cruisers that forage near the bottom plants and drift towards dropped food.
- **Apex Predator (e.g. a small shark or pike):** patrols the tank, stalks isolated prey when its hunger crosses a threshold, and rests after feeding. Keep it gentle: no gore; prey that is caught simply disappears, and the population recovers over time so the tank never empties.

## 5. Calm by design
- Slow overall tempo; no flashing, no sudden full-screen changes.
- A soft palette and a quiet, low-contrast backdrop; living things are the focus.
- The Day / Dusk / Bioluminescent Night lighting cycle changes slowly (minutes per phase) and smoothly.
- Optional ambient sound (soft water and bubble textures), off by default.

## 6. Environment & interactivity
- **Toolbar tools:**
  - *Drop Food:* spawns pellets (as in §3); fish detect pellets within a sensory radius and compete to eat them.
  - *Tap Glass:* an expanding ripple ring at the cursor that startles nearby fish.
  - *Place/Remove Rocks & Kelp:* rocks become collision obstacles; kelp as in §3.
- **Atmosphere:** soft caustic light patterns on the floor, rising bubbles, a layered parallax substrate, and a seeded habitat (plant tufts, anemones, pebbles, marine snow), so each tank looks lived-in.

## 7. Telemetry & Persistence
- A collapsible HUD showing real-time FPS, entity counts by species, spatial-grid cell utilization, and simulation speed controls (`Pause`, `1x`, `2x`, `4x`).
- Save/load the tank layout (placed rocks, kelp, species counts, lighting mode) to `localStorage` as JSON with schema validation.

## 8. Verification & Checks
- Unit tests for spatial grid neighbour accuracy vs. brute-force distance checks, steering force clamping, kelp spring stability, and tank JSON serialization/validation.
- **Motion tests** for §2 and §3, over long seeded runs: heading never changes faster than the turn-rate limit; pitch stays within its band; velocity always points along the body (within a small tolerance); speed changes are continuous; no fish ever moves vertically for long; resting fish hold depth; pellets end on the substrate; rocks rest on the floor; bubbles only rise.
- A benchmark: 1,000 fixed-timestep updates with 200 entities complete well under the real-time budget, with no NaN coordinates and no out-of-bounds escapes.
- **Motion evidence:** the capture plan (STANDARDS.md §4.4) holds a sequence of pictures of the running tank, a few seconds apart, so a reviewer can judge the motion and the mood.

## 9. Look, motion and sound
The design direction follows STANDARDS.md §2. For this product it must also cover:
- One palette per lighting phase (Day / Dusk / Night) and per element group (backdrop, substrate, plants, fish), so each occupies a deliberate contrast band.
- The backdrop is a bare tank: no fish, no plants and no glass in it, because the product layers its own plants and fish over it.
- Fish **animation** stays procedural: textured fish bodies ride the articulated spine, and the undulation follows §2.
- Motion for everything that moves: tail undulation, fin sculling, kelp sway, bubble wobble, caustic drift, food sinking.


## Reference images
The look to reach is in `design/references/fishtank/` (read its
`README.md`). These images are for comparison only: never load or ship
them.

| View | Target (the look to reach) |
|---|---|
| the tank by day | `target-day.jpg` |
| the tank at dusk | `target-dusk.jpg` |
| the tank at night | `target-night.jpg` |
| close-up of fish | `target-fish.jpg` |

Each capture of these views is compared with its target. A target listed
in the folder's `PLACEHOLDERS` file is not made yet: judge that view by
the PRD's words alone.

## Finished product (`STANDARDS.md` §4)
This product must be a **finished product**, not only a working feature set: it meets `STANDARDS.md` §4 (start screen, pause menu, help, settings, exit link, complete experience and input quality). Where this PRD excludes a feature, §4 still applies.

- **Kind:** a toy that is meant to be watched (no win state). It keeps running when the window loses focus, safely (§4.3), and the pause menu still pauses it.
- **Start screen:** "Enter the tank", one line about the scene, and the hint "Click to drop food, tap the glass to startle the fish". After Start, the same hint shows briefly in the scene.
- **Pause menu (`Esc`):** Resume, Reset tank (a new seeded layout), Help, Settings, Exit.
- **Playable:** from the start screen, a user can enter the tank, watch the fish move naturally, drop food and see the fish eat it, tap the glass and see them startle, and reset the tank.
- **Help:** each tool (drop food, tap glass), each species and how it behaves, the lighting cycle and the HUD.
- **Settings:** sound (ambient water, if there is any), show/hide the HUD, the lighting-cycle speed, reduced motion.
