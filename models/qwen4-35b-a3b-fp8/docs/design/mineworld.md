Warm daylight voxel world. Calm, crisp, "Minecraft-like but more refined" (the
prompt in `design/references/mineworld/README.md`). Cubic hills of grass, dirt
and stone under a soft blue sky. A low warm sun from the side. Distant hills
fade into sky-coloured haze. Every block face carries a small pixel texture
drawn in code. Soft corner shading where blocks meet.

Interface: dark blue-tinted panels float over the world. Square 2 px corners.
One warm amber accent marks the selected hotbar slot, the focus ring and the
primary button. Off-white text, never pure white. One monospace family for
title, HUD and buttons gives the blocky character. Body text sits at 16 px in
the same family.

- Tokens: `mineworld/style/tokens.css` — every colour, type size, spacing
  step, corner radius, duration, easing and sound level is a named CSS custom
  property here. Script code reads the scene colours from the same file.
- Surfaces: background `#141b26`, panel `#1b2432`, raised `#232f42`.
- Text: normal `#e9eef5`, quiet `#a7b4c4`. Accent `#f5a83c`. Aim outline
  `#fff3d6` with a dark backing `#221a12`.
- Scene: sky `#87b5e0`, horizon and fog `#cfe0ee`, sun `#ffe3b3`, fill
  `#bcd0e4`. Grass `#5f8f3e`, dirt `#7a5a3d`, stone `#8b8b90`.
- Type scale 14, 16, 20, 25, 31 px. Weights 400 and 700.
- Spacing steps 4, 8, 12, 16, 24, 32, 48, 64 px. Corner radii 2 px and 6 px.
- Motion: 100, 200 and 400 ms durations, one ease-out cubic curve.
  `prefers-reduced-motion` removes menu slide and fade.
- Sound: master level 0.8, effects 1.0. Cues are short dry clicks and thuds
  synthesised in code.

Contrast pairs, checked by `scripts/check-design.mjs`:

- contrast: #e9eef5 on #1b2432
- contrast: #a7b4c4 on #1b2432
- contrast: #f5a83c on #141b26 (large)
