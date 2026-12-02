# HITL — Human-in-the-loop asset review

Durable review surface for image assets before they are adopted into the products. Per
[`docs/ASSET-SOURCING.md`](../docs/ASSET-SOURCING.md), each asset is **visually approved by a human**
(and its licence verified) before it is shipped. This folder is where the options for that review live,
version-controlled, so they can be browsed anywhere.

**How to review**
- Open the `contact-sheet.png` in a decision folder for a quick side-by-side overview.
- Open the individual PNGs in that folder for full-resolution inspection.

**Adoption flow**
1. Options are generated (via asset-forge) and staged here with a labelled contact sheet.
2. A human picks one (or none) and approves its licence/terms.
3. The chosen asset moves into `assets/<game>/` (swapped in), the game `manifest.json` /
   provenance and `LICENSE.txt` are updated with the recorded terms, and the change goes through the
   normal dev-loop pipeline: implement → review → gate → squash-merge → deploy.
4. Once adopted, the review folder may be kept (as the audit trail) or trimmed.

---

## Pending decisions

### Fishtank backdrop — [`fishtank-bg/`](fishtank-bg/)
**Context.** The fishtank is an *illustrated* (not pixel) product; its backdrop is a non-tiling
960×600 "bare tank" image the game paints substrate, plants and fish on top of. The spec demands a
*bare* volume — **no plants, no fish, no glass** — because the game composites its own flora.

Currently shipped: **Qwen-Image-2512** (Apache-2.0) — clean, bare, correct. Under consideration:
**MiniMax-H3-Image** (MiniMax Community License), which produced a brighter, more illustrated
render. Six MiniMax candidates are staged alongside the current image.

**Options** (see [`contact-sheet.png`](fishtank-bg/contact-sheet.png)):

| Slot | File | Notes |
|------|------|-------|
| CURRENT | `current-shipped-qwen.png` | Qwen-Image-2512 · Apache-2.0 (what is live today) |
| #1 | `mm-101.png` | MiniMax-H3 · seed 101 · rock off-centre left |
| #2 | `mm-410.png` | MiniMax-H3 · seed 410 · small centred rock |
| #3 | `mm-800.png` | MiniMax-H3 · seed 800 · rock right, strong light |
| #4 | `mm-1234.png` | MiniMax-H3 · seed 1234 · centred rock, even shafts |
| #5 | `mm-5678.png` | MiniMax-H3 · seed 5678 |
| #6 | `mm-9021.png` | MiniMax-H3 · seed 9021 |

**Open items before adopting a MiniMax option**
- Attribution: MiniMax's Community License requires a credit (incl. in the product UI). Proposal:
  a central **“About Oneshot”** page (purpose + full model/asset credits) rather than per-game
  footer lines.
- Licence sign-off: territory (Community License excludes US/EU/UK/KR without a waiver) and
  hosted-service considerations are the owner's call.

### Fishtank backdrop (v2) — caustic/surface-free — [`fishtank-bg-clean/`](fishtank-bg-clean/)
The set above baked in a frozen caustic floor and a bright frozen surface, which the game's animated
caustics/surface can't fully mask (the backdrop's static light outweighs the procedural light). This
v2 set is generated so the backdrop contributes only **mood/geometry** — deep teal volume, one distant
rock, soft light from above, a **plain dark featureless floor** and **no water surface** — leaving all
light/motion to the game's existing animated caustic tile, light shafts and surface ripples. Same six
seeds; pick one (or none). See [`contact-sheet.png`](fishtank-bg-clean/contact-sheet.png).
