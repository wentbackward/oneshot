# Brief
Shared rules: `STANDARDS.md` (platform, freedom of means, design direction §2, finished-product standard §4). Graphics: image assets may be generated with asset-forge (ComfyUI backend; prefer the MiniMax model) or taken from licensed external sources under `STANDARDS.md` §3. The designer chooses which visuals — terrain, sky, water and grass included — are generated or sourced assets and which are made in code and shaders.

Make me a calm first-person walk through a valley at dusk, as a serverless, browser-only app using Three.js (loading it from a CDN is fine). I want rolling hills, a still lake and long grass that moves in the wind, under a sky that I can move from dawn to night with a slider. The light, the sky colour and the fog change together, so every time of day looks like one painting. I walk with WASD and look with the mouse, and I stay on the ground. There is no goal: it is a place to be in. Give me the whole app in one go.

## Acceptance Criteria
| Check | Passes if |
| Terrain | Loads into rolling hills made from noise, coloured by height and slope, with a lake in a low basin |
| Movement | WASD walks, mouse looks around in first person; the walker follows the ground and cannot walk into the lake or off the edge of the world |
| Sky and light | A sky with a sun; the slider sets the time of day (dawn, noon, dusk, night) and the sun position, light colour, sky colour and fog change together; stars show at night |
| Water | The lake reflects the sky and the hills, with soft moving ripples, and reflects more at low angles (Fresnel) |
| Grass | Many grass blades, drawn as one instanced batch, sway in the wind |
| Fog | Distance fog blends the far hills into the sky colour at every time of day |
| Sound | A wind sound and quiet birds at dawn, made in code or from licensed audio assets; both follow the volume setting |
| Photo mode | One key hides every control and the HUD, and a second key saves the current view as a PNG |
| Pointer lock | Clicking the world captures the mouse; looking around never stops at the screen edge; `Esc` releases it and opens the pause menu |
| Shell | Start screen, pause menu (Resume, Time of day, Help, Settings, Exit), Help and Settings all work with the keyboard alone |
| Settings | Mouse sensitivity, invert-Y, field of view, render quality, volume and reduced motion persist across a reload |
| Performance | Holds 60 fps at the default quality on a mid-range laptop; the low quality setting lowers the grass count, the water reflection size and the draw distance |
| Exit | The start screen and the pause menu link back to the site |
| Playable | From the start screen, a user can walk, look, change the time of day, take a photo, open each menu and exit, with no page reload |

## Look, motion and sound
The design direction follows `STANDARDS.md` §2. For this product it must
also cover:

- The mood: calm and still, like a landscape painting. Nothing in the
  scene asks for attention.
- One palette for each time of day (dawn, noon, dusk, night). The sky,
  fog, water, terrain and grass take their colours from that palette, and
  the scene moves smoothly between palettes as the time changes.
- The colours, wind speed, wave size, fog distances and sun path are named
  design values in one place.
- Motion: slow and soft (grass sway, ripples, the walk). With reduced
  motion on, the grass and the water are still and the time of day changes
  without animation.
- Sound: soft and low; no sound starts before the user's first action.

## Reference images
The look to reach is in `design/references/stillwater/` (read its
`README.md`). These images are for comparison only: never load or ship
them.

| View | Target (the look to reach) | Real photos (light and colour) |
|---|---|---|
| Walk at dawn | `target-dawn.jpg` | `dawn-1.jpg`, `dawn-2.jpg` |
| Walk at noon | `target-noon.jpg` | `noon-1.jpg`, `noon-2.jpg` |
| Walk at dusk | `target-dusk.jpg` | `dusk-1.jpg`, `dusk-2.jpg` |
| Walk at night | `target-night.jpg` | `night-1.jpg`, `night-2.jpg` |
| Grass, close | `target-grass.jpg` | — |
| Water, close | `target-water.jpg` | — |

Each capture of the walk (see "Screens to capture") is compared with the
target for the same view. A target listed in the folder's `PLACEHOLDERS`
file is not made yet: compare with the photos instead.

## Finished product (`STANDARDS.md` §4)
The brief above is the original one-shot prompt; keep its scope. It must
still be a **finished product**: it meets `STANDARDS.md` §4 (start screen,
pause menu, help, settings, exit link, complete experience and input
quality). "There is no goal" removes a win state only; it does not remove
§4.

- **Kind:** a showcase (no win state). The start screen shows the valley
  behind the title, says "Walk the valley", shows the controls and has
  Walk. After Walk, a short hint shows in the world.
- **Mouse-look:** Pointer Lock API (§4.3). Losing pointer lock or focus
  pauses the walk and opens the pause menu.
- **Pause menu (`Esc`):** Resume, Time of day (the slider), Help,
  Settings, Exit. Pausing stops the walk; the scene may keep moving
  softly.
- **Help:** every control (WASD, mouse, the time slider and its keys,
  photo mode, `Esc`, full screen).
- **Settings:** mouse sensitivity, invert-Y, field of view, render quality
  (low, medium, high), volume, reduced motion.
- **Screens to capture (§4.4):** the start screen, the walk at dawn, noon,
  dusk and night, the pause menu, Help and Settings.
- **Out of scope:** collisions other than the ground and the lake edge,
  building, creatures, weather, saving anything other than the settings.
