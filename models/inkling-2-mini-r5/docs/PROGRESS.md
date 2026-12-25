# Progress — STILLWATER.PRD.md
<!-- multipi:ledger prd=STILLWATER.PRD.md -->

### Brief
- [x] A calm first-person walk through a valley at dusk — #284
- [x] A serverless, browser-only app using Three.js — #280
- [x] Terrain, sky, water and grass made in code and shaders, with no image or model files — #282
- [x] Rolling hills, a still lake and long grass that moves in the wind — #282
- [x] A sky that moves from dawn to night with a slider — #283
- [x] The light, the sky colour and the fog change together, so every time of day looks like one painting — #283
- [x] WASD walks, the mouse looks around, and the walker stays on the ground — #284
- [ ] No goal: it is a place to be in — #286

### Acceptance Criteria
- [x] Terrain: Loads into rolling hills made from noise, coloured by height and slope, with a lake in a low basin — #280
- [x] Movement: WASD walks, mouse looks around in first person; the walker follows the ground and cannot walk into the lake or off the edge of the world — #284
- [x] Sky and light: A sky with a sun; the slider sets the time of day (dawn, noon, dusk, night) and the sun position, light colour, sky colour and fog change together; stars show at night — #280
- [x] Water: The lake reflects the sky and the hills, with soft moving ripples, and reflects more at low angles (Fresnel) — #281
- [x] Grass: Many grass blades, drawn as one instanced batch, sway in the wind — #282
- [x] Fog: Distance fog blends the far hills into the sky colour at every time of day — #280
- [x] Sound: A wind sound made in code, and quiet birds at dawn; both follow the volume setting — #285
- [ ] Photo mode: One key hides every control and the HUD, and a second key saves the current view as a PNG — #287
- [x] Pointer lock: Clicking the world captures the mouse; looking around never stops at the screen edge; Esc releases it and opens the pause menu — #284
- [ ] Shell: Start screen, pause menu (Resume, Time of day, Help, Settings, Exit), Help and Settings all work with the keyboard alone — #286
- [ ] Settings: Mouse sensitivity, invert-Y, field of view, render quality, volume and reduced motion persist across a reload — #288
- [ ] Performance: Holds 60 fps at the default quality on a mid-range laptop; the low quality setting lowers the grass count, the water reflection size and the draw distance — #289
- [ ] Exit: The start screen and the pause menu link back to the site — #286
- [ ] Playable: From the start screen, a user can walk, look, change the time of day, take a photo, open each menu and exit, with no page reload — #290

### Look, motion and sound
- [ ] The mood: calm and still, like a landscape painting. Nothing in the scene asks for attention. — #286
- [x] One palette for each time of day (dawn, noon, dusk, night). The sky, fog, water, terrain and grass take their colours from that palette, and the scene moves smoothly between palettes as the time changes. — #283
- [x] The colours, wind speed, wave size, fog distances and sun path are named design values in one place. — #279
- [x] Motion: slow and soft (grass sway, ripples, the walk). With reduced motion on, the grass and the water are still and the time of day changes without animation. — #283
- [x] Sound: soft and low; no sound starts before the user's first action. — #285
- [ ] (new) Water look consensus: the lake ships as-is. The look stage reached its six-round cap without agreement on the frame — pale shore ring, blocky mirrored hills, striped sun glitter, patchy teal sky, uniform copper lake body. Deferred to a later iteration by operator decision 2026-12-23 (trail: #281 comment 8000982881)
- [ ] (new) Meadow look consensus: the meadow ships as-is at the six-round look cap of #282. Open deltas — coverage continuity from canopy to waterline on the side arcs, per-arc shore collar, low-sun rim response on blades, arched blade flow on phone. The palette-light lever is owned by #283. Carried by operator posture 2026-12-24, following the water-look precedent (trail: #282 comments 8019948271, 8020034060)
- [ ] (new) Sky look consensus: #283 ships as-is at its look round cap, six in-scope palette deltas open — dawn frame brown/ochre against a pastel-pink and pale-gold target; noon sky desaturated with a milky horizon and mint hills; cloud shaped but reading as a smeared beige stain (shape crisp or drop at clear-sky stops); dawn mist a hard violet stripe with a maroon band under it; noon ridge layers barely separating; night hills holding a green cast. Retune lives in the named tokens under `tokens.times` and `tokens.clouds`; a later look pass owns the hues. Structural contract proven and tested: time axis, four stops, moon path, determinism pins, 208 s capture budget against the hard 300 s prepare limit. Carried under the operator absorb-or-block rule and the ship-as-is precedents of #281 and #282 (trail: #283 cap-escalation comment 8057941442, look overrule of record)

### Reference images
- [ ] Each capture of the walk is compared with the target for the same view; a target listed in the folder's PLACEHOLDERS file is compared with the photos instead — #290

### Finished product (`STANDARDS.md` §4)
- [ ] Kind: a showcase (no win state). The start screen shows the valley behind the title, says "Walk the valley", shows the controls and has Walk. After Walk, a short hint shows in the world. — #286
- [ ] Mouse-look: Pointer Lock API (§4.3). Losing pointer lock or focus pauses the walk and opens the pause menu. — #286
- [ ] Pause menu (`Esc`): Resume, Time of day (the slider), Help, Settings, Exit. Pausing stops the walk; the scene may keep moving softly. — #286
- [ ] Help: every control (WASD, mouse, the time slider and its keys, photo mode, `Esc`, full screen). — #288
- [ ] Settings: mouse sensitivity, invert-Y, field of view, render quality (low, medium, high), volume, reduced motion. — #288
- [ ] Screens to capture (§4.4): the start screen, the walk at dawn, noon, dusk and night, the pause menu, Help and Settings. — #290
