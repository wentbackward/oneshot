# STILLWATER reference images

`STILLWATER.PRD.md` names these images. They show what the product must
look like. They are NOT product assets.

- Do not copy, load or ship these files from a product. The PRD makes
  every visual in code. `scripts/package-oneshot.sh` does not ship
  `design/`.
- Compare your captures (`scripts/capture-screens.mjs`) with the image
  for the same view.

There are two kinds of image:

- **Targets** (`target-*.jpg`): the look to reach. Each is one frame of
  the product as it should look, made with an image generator. When a
  capture and a target differ, the target is right.
- **Photos** (`dawn-1.jpg` … `night-2.jpg`): real places. Use them for
  real light, colour and haze. They contain things the product does not
  have (trees, fences, peaks): ignore those.

## Targets

All six targets were made with asset-forge (Z-Image Turbo), from the
prompts below. Some show small things the product does not have (a far
hut, a lone tree, a bird): ignore those, as with the photos. To replace a
target, save the new image under the same name and update its row in
`CREDITS.md`. A target listed in a `PLACEHOLDERS` file in this folder is
not made yet: ignore it.

| File | View | Prompt for the image generator |
|---|---|---|
| `target-dawn.jpg` | walk view at dawn | First-person view at eye height, 1.7 m, from long grass on the shore of a small still lake in a valley of soft rolling green hills, at dawn. Pale pink and gold sky, low sun just above the far hills, thin mist on the glass-flat water, the hills mirrored in the lake. Real-time 3D game render, physically based lighting, ACES tone mapping, soft atmospheric haze, subtle bloom on the sun, high detail grass in the foreground. No people, no buildings, no trees, no text. 16:9. |
| `target-noon.jpg` | walk view at noon | Same view at noon. Clear blue sky with a few soft cumulus clouds, high sun, bright green rolling hills with colour variation (darker in hollows, drier on tops, bare earth on steep slopes), the lake a clear blue mirror of sky and hills, light haze on the far hills, crisp short shadows under the grass. Real-time 3D game render, physically based lighting. No people, no buildings, no trees, no text. 16:9. |
| `target-dusk.jpg` | walk view at dusk | Same view at dusk. Low orange sun on the far ridge, warm gold-to-teal sky, long soft shadows across the hills, the grass rim-lit gold against the sun, a bright sun path on the still lake, warm haze in the distance. Real-time 3D game render, physically based lighting, subtle bloom. No people, no buildings, no trees, no text. 16:9. |
| `target-night.jpg` | walk view at night | Same view at night. Deep blue sky full of stars with a faint glow at the horizon, moonlight from the side, dark blue-grey hills with their shapes still readable, the stars and the hills reflected in the glass-flat lake, grass silhouettes in the foreground. Real-time 3D game render. No people, no buildings, no trees, no text. 16:9. |
| `target-grass.jpg` | close-up, grass | Close view at knee height into long wild meadow grass on a hillside in late afternoon sun. Thin tapered blades in many greens and dry yellows, dense near the camera, light shining through some blades, soft shadows between them, the lake and hills blurred behind. Real-time 3D game render. No flowers, no people, no text. 16:9. |
| `target-water.jpg` | close-up, water | Low view across the surface of a still lake. Soft small ripples that break the mirrored sky and hills, more reflection towards the horizon (Fresnel), darker clearer water near the camera, a grassy shore on the far side. Real-time 3D game render, physically based water. No boats, no people, no text. 16:9. |

When you add a target, write a row for it in `CREDITS.md` (tool, model,
date, prompt, the terms that apply).

## Photos

All CC0 or public domain. `CREDITS.md` lists the source, author and
licence (checked through the Wikimedia Commons API).

| Time | Photo | Use it for | Ignore |
|---|---|---|---|
| dawn | `dawn-1.jpg` | pastel sky, mist on glassy water, grass bank at eye height | the conifers |
| dawn | `dawn-2.jpg` | low gold sun, sun path on still water | the reeds in the water |
| noon | `noon-1.jpg` | blue sky, clouds, bright grass, lake reflection | the conifers, the snow |
| noon | `noon-2.jpg` | rolling green hill shape, noon light | the marsh, the scrub |
| dusk | `dusk-1.jpg` | low warm sun, lit clouds in the water, tall grass | the fence |
| dusk | `dusk-2.jpg` | pink and teal sky mirrored on still water | the snow peaks |
| night | `night-1.jpg` | starfield, dark hills, stars in the water | the trees |
| night | `night-2.jpg` | blue hour: deep blue sky, pink horizon band | the small dam |
