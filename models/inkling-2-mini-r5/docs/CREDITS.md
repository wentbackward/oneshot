# Credits — Inkling 2 mini (stillwater)

STANDARDS.md §3 record for this sandbox.

**No external media ships.** Every visual and every sound in the product
is made in code — the terrain, the sky gradient, the clouds, the stars,
the water and its mirror, the grass, the sun disc and halo, the wind bed
and the bird chirps are all procedural. The shipped tree holds no image,
model, audio or font file: not one byte of media is downloaded or copied
at run time.

The records behind that line:

- **Three.js 0.187.0 (MIT)** is vendored under `stillwater/vendor/` as a
  library, not as media. Its licence text ships beside it
  (`stillwater/vendor/three-0.187.0/LICENSE`); the vendoring decision
  rides in `docs/DECISIONS.md` (2026-12-22, #280). The import map and
  every module specifier are relative, so no shipped file loads three
  from a remote URL.
- **Fonts**: the token file names system font stacks only
  (`stillwater/src/design/tokens.js`, typeFamilies). No font file ships;
  the browser supplies its own faces.
- **Reference images**: the look targets under the repo's
  `design/references/stillwater/` are comparison material for the design
  and look stages (PRD "Reference images"). They are never loaded by the
  product and never shipped — `scripts/package-oneshot.sh` copies only
  the sandbox's shipped files.
- **Sound**: the wind bed and the bird chirps are synthesized in
  `stillwater/src/audio.js` (noise buffers and oscillators built in
  code). No audio file ships.