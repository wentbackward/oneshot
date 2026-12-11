The scene is calm and still, like a Hudson River School landscape painting of a valley at dusk: nothing in it asks for attention, the walker is a small speck in a large quiet world. The reference world is that painting — hazy rolling hills, a still dark lake, long grass in low light. It is not neon, not glossy, not busy, not cute.

Palette: one set of colours per time of day (dawn, noon, dusk, night) — sky top, sky horizon, fog, sun, water, terrain and grass all come from the same palette, and the scene moves smoothly between palettes as the slider moves. The slider sweeps t in [0, 1]: dawn at t=0, noon at t=0.5, dusk at t=0.75, night at t=1; the dawn band is t <= 0.25 (closer to dawn than to noon). The sun path, fog distances, wind speed, wave size, walker speed and eye height and the quality tiers (grass count, reflection size, draw distance — low < medium < high) are named design values in one token file; no loose value appears in the code. The walker walks at 2.5 m/s with a 1.6 m eye height.

UI: a quiet panel on a dark slate, gold accent used rarely (the Walk button, the selected menu row, the photo hint). Colours: ink #f2ecdd on deep slate #202937 panels, gold #e6c07b, quiet text #b8bfae. Type: serif titles (Georgia), system-sans body (system-ui); a scale of 14/16/20/25/31/39 px (ratio 1.25), minimum 14 px, tabular figures for numbers. Spacing: 4/8/12/16/24/32/48/64 px steps; corner radius 10 px; one soft 1 px border and a soft shadow — no loud glow.

Motion: slow and soft — grass sway (3 s period), soft moving ripples, eased camera, gentle fades; durations fast 100 ms / normal 200 ms / slow 400 ms. With reduced motion on, the grass and the water are still and time-of-day changes instant. Sound: soft and low — a filtered-noise wind bed and faint dawn birds, one shared reverb, peaks at or under 0.2 for effects and 0.1 for ambience (bird peak 0.1), no sound starts before the first user action, and both follow the volume setting.

A reference screen shows the tokens in use: a start-screen-like panel with the title, a short summary, the control list and an accent Walk button, plus the palette strips for dawn, noon, dusk and night, read from the token file.

- contrast: #f2ecdd on #202937
- contrast: #b8bfae on #202937
- contrast: #e6c07b on #202937 (large)

Tokens: stillwater/src/tokens.js
Motion: active — grass sway, ripples, camera easing and time-of-day transitions (all frozen or instant under reduced motion).
