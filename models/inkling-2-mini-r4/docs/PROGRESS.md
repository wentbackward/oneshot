# Progress — STILLWATER.PRD.md
<!-- multipi:ledger prd=STILLWATER.PRD.md -->

## Acceptance Criteria
- [x] Loads into rolling hills made from noise, coloured by height and slope, with a lake in a low basin — #257
- [ ] WASD walks, mouse looks around in first person — #258
- [ ] The walker follows the ground and cannot walk into the lake or off the edge of the world — #258
- [x] A sky with a sun; the sun position, light colour, sky colour and fog change together; stars show at night — #257
- [ ] The slider sets the time of day (dawn, noon, dusk, night) — #259
- [x] The lake reflects the sky and the hills, with soft moving ripples, and reflects more at low angles (Fresnel) — #257
- [ ] Many grass blades, drawn as one instanced batch, sway in the wind — #258
- [x] Distance fog blends the far hills into the sky colour at every time of day — #257
- [ ] A wind sound made in code, and quiet birds at dawn; both follow the volume setting — #264
- [ ] One key hides every control and the HUD, and a second key saves the current view as a PNG — #265
- [ ] Clicking the world captures the mouse; looking around never stops at the screen edge; Esc releases it and opens the pause menu — #266
- [ ] Start screen, pause menu (Resume, Time of day, Help, Settings, Exit), Help and Settings all work with the keyboard alone — #259
- [ ] Mouse sensitivity, invert-Y, field of view, render quality, volume and reduced motion persist across a reload — #259
- [ ] Holds 60 fps at the default quality on a mid-range laptop; the low quality setting lowers the grass count, the water reflection size and the draw distance — #269
- [ ] The start screen and the pause menu link back to the site — #259
- [ ] From the start screen, a user can walk, look, change the time of day, take a photo, open each menu and exit, with no page reload — #268

## Look, motion and sound
- [ ] Calm and still, like a landscape painting. Nothing in the scene asks for attention. — #267
- [x] One palette for each time of day (dawn, noon, dusk, night). The sky, fog, water, terrain and grass take their colours from that palette, and the scene moves smoothly between palettes as the time changes. — #256
- [x] The colours, wind speed, wave size, fog distances and sun path are named design values in one place. — #256
- [ ] Motion: slow and soft (grass sway, ripples, the walk). With reduced motion on, the grass and the water are still and the time of day changes without animation. — #267
- [ ] Sound: soft and low; no sound starts before the user's first action. — #264

## Finished product (`STANDARDS.md` §4)
- [ ] Kind: a showcase (no win state). The start screen shows the valley behind the title, says 'Walk the valley', shows the controls and has Walk. After Walk, a short hint shows in the world. — #259
- [ ] Mouse-look: Pointer Lock API (§4.3). Losing pointer lock or focus pauses the walk and opens the pause menu. — #266
- [ ] Pause menu (Esc): Resume, Time of day (the slider), Help, Settings, Exit. Pausing stops the walk; the scene may keep moving softly. — #259
- [ ] Help: every control (WASD, mouse, the time slider and its keys, photo mode, Esc, full screen). — #266
- [ ] Settings: mouse sensitivity, invert-Y, field of view, render quality (low, medium, high), volume, reduced motion. — #259
- [ ] Screens to capture: the start screen, the walk at dawn, noon, dusk and night, the pause menu, Help and Settings. — #259
