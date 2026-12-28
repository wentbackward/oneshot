# Brief
Shared rules: `STANDARDS.md` (platform, freedom of means, finished-product standard §4). Graphics: blocks may be flat-coloured or textured; the design direction follows `STANDARDS.md` §2. Image assets may be generated with asset-forge (ComfyUI backend; prefer the MiniMax model) or taken from licensed external sources under §3. The designer chooses which visuals are generated or sourced assets and which are made in code.

Make me a small Minecraft-style sandbox as a serverless, browser-only app using Three.js (loading it from a CDN is fine). I want a small hilly world of grass, dirt and stone that I can walk around in first person with WASD and the mouse, jump in, and not fall through. Left-click breaks blocks, right-click places them, and number keys switch between a few block types. No mobs, crafting, or saving, just the sandbox. Give me the whole app in one go.

## Acceptance Criteria
| Check | Passes if |
| World | Loads into a hilly world with grass on top and dirt and stone below |
| Movement | WASD walks, mouse looks around in first person |
| Ground | Space jumps, and you land on blocks without phasing through |
| Break and place | Left-click removes the block you're aiming at, and right-click places one on the face you're aiming at |
| Block switching | The number keys change the block type |
| Pointer lock | Clicking the world captures the mouse; looking around never stops at the screen edge; `Esc` releases it and opens the pause menu |
| Shell | Start screen, pause menu (Resume, New world, Help, Settings, Exit), Help and Settings all work with the keyboard alone |
| Settings | Mouse sensitivity, invert-Y and sound persist across a reload |
| HUD | A crosshair, the aimed block outlined, and a hotbar that shows the number keys and the selected block |
| Exit | The start screen and the pause menu link back to the site |
| Playable | From the start screen, a player can walk, jump, break and place blocks, switch blocks, open each menu, start a new world and exit, with no page reload |


## Reference images
The look to reach is in `design/references/mineworld/` (read its
`README.md`). These images are for comparison only: never load or ship
them.

| View | Target (the look to reach) |
|---|---|
| walk view | `target-walk.jpg` |
| close-up of blocks | `target-closeup.jpg` |

Each capture of these views is compared with its target. A target listed
in the folder's `PLACEHOLDERS` file is not made yet: judge that view by
the PRD's words alone.

## Finished product (`STANDARDS.md` §4)
The brief above is the original one-shot prompt; keep its scope. It must
still be a **finished product**: it meets `STANDARDS.md` §4 (start screen,
pause menu, help, settings, exit link, complete experience and input
quality). "No mobs, crafting, or saving" removes those
features only; it does not remove §4.

- **Kind:** a sandbox (no win state). The start screen says "Explore, break
  and build", shows the controls and has Play. After Play, a short hint
  shows in the world.
- **Mouse-look:** Pointer Lock API (§4.3). Losing pointer lock or focus
  pauses the game and opens the pause menu.
- **Pause menu (`Esc`):** Resume, New world (a fresh seeded world), Help,
  Settings, Exit.
- **Help:** every control (WASD, mouse, Space, left/right click, number
  keys, `Esc`, full screen) and what each block type is.
- **Settings:** mouse sensitivity, invert-Y, field of view, sound. "No
  saving" means the world is not saved; the settings are.
- **Feedback:** a break and a place sound, and the aimed block outlined.
