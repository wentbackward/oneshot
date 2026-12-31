# Progress — MINEWORLD.PRD.md
<!-- multipi:ledger prd=MINEWORLD.PRD.md -->

## Brief
- [x] A small Minecraft-style sandbox as a serverless, browser-only app using Three.js — #304

## Acceptance Criteria
- [x] World: Loads into a hilly world with grass on top and dirt and stone below — #304
- [x] Movement: WASD walks, mouse looks around in first person — #305
- [x] Ground: Space jumps, and you land on blocks without phasing through — #305
- [x] Break and place: Left-click removes the block you're aiming at, and right-click places one on the face you're aiming at — #309
- [ ] Block switching: The number keys change the block type — #310
- [x] Pointer lock: Clicking the world captures the mouse; looking around never stops at the screen edge — #305
- [x] Pointer lock: Esc releases it and opens the pause menu — #306
- [x] Shell: Start screen, pause menu (Resume, New world, Help, Settings, Exit) open and close — #308
- [x] Shell: Help and Settings all work with the keyboard alone — #308
- [x] Settings: Mouse sensitivity, invert-Y and sound persist across a reload — #308
- [ ] HUD: A crosshair and a hotbar that shows the number keys and the selected block — #310
- [x] HUD: The aimed block is outlined — #309
- [x] Exit: The start screen and the pause menu link back to the site — #306
- [ ] Playable: From the start screen, a player can walk, jump, break and place blocks, switch blocks, open each menu, start a new world and exit, with no page reload — #313

## Reference images
- [ ] The walk view matches design/references/mineworld/target-walk.jpg — #312
- [ ] The close-up of blocks matches design/references/mineworld/target-closeup.jpg — #312
- [ ] The reference images are never loaded or shipped by the product — #312

## Finished product (`STANDARDS.md` §4)
- [x] The start screen says "Explore, break and build", shows the controls and has Play; after Play, a short hint shows in the world — #306
- [x] Mouse-look uses the Pointer Lock API; losing pointer lock or focus pauses the game and opens the pause menu — #306
- [x] The pause menu has Resume, New world (a fresh seeded world), Help, Settings, Exit — #308
- [x] Help lists every control (WASD, mouse, Space, left/right click, number keys, Esc, full screen) and what each block type is — #307
- [x] Settings covers mouse sensitivity, invert-Y, field of view, sound; the settings persist across a reload — #308
- [ ] Feedback: a break and a place sound play on break and place — #311
- [x] Feedback: the aimed block is outlined — #309
