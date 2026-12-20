# MINEWORLD reference images

`MINEWORLD.PRD.md` names these images. They show what the hilly block world must look like.
They are NOT product assets: never copy, load or ship them.
`design/` is not shipped.

Each target is one frame of the product as it should look, made with an
image generator. When a capture and a target differ, the target is right.
Targets show the look only: menus, HUD and text are judged by the design
stage, not against these images. Small things the product does not have
(an extra object, a fake word): ignore them.

A file listed in `PLACEHOLDERS` is not made yet: ignore it. To add a
target, save the image under its name, remove its line from
`PLACEHOLDERS` and fill in its row in `CREDITS.md`.

| File | View | Prompt for the image generator |
|---|---|---|
| `target-walk.jpg` | walk view | First-person view at eye height across a small hilly voxel world made of cubic blocks: grass blocks on top with green tops and earthy sides, dirt and grey stone showing on cut slopes, terraced hills stepping into the distance under a soft blue sky with a few clouds, warm afternoon sun from the side, soft shadows in the block corners (ambient occlusion), light haze fading the far hills. Real-time 3D game render with crisp block edges and subtle texture on each block face, Minecraft-like but more refined. No text, no letters, no numbers, no logos, no UI, no watermark. No people, no animals. 16:9. |
| `target-closeup.jpg` | close-up of blocks | Close view at eye height of a hillside of cubic voxel blocks: a few blocks removed to show layers of grass, dirt and stone, one block face slightly highlighted, crisp block edges, small pixel-style texture on each face (grass blades on top, pebbles in dirt, cracks in stone), soft shadows where blocks meet (ambient occlusion), warm sun from the side. Real-time 3D game render. No text, no letters, no numbers, no logos, no UI, no watermark. No people, no tools, no hands. 16:9. |
