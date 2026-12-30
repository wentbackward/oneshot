// outline.js — the aim outline geometry (ticket 309, look rounds 1 and 3).
//
// Round 1 replaced the 1 px wireframe hairline with twelve edge tubes. Look
// round 3 sent the tubes back: stretched past the cell and group-scaled,
// their dark backing spiked outside the block silhouette at the corners
// (measured 24 px outside on the capture) and the front edge stacked
// dark-pale-dark bands that read as two parallel lines with a gap.
//
// The replacement is a flat frame ribbon: on each of the six cell faces,
// four ribbons (one per face edge) lay the outline ON the face itself — a
// token-colour core stripe (the one crisp line) with a hairline dark halo
// hugging its face-side margin — a hair's lift above the face plane so it
// never z-fights. Each stripe may cross the edge line by a few thousandths
// of a cell so the two faces' stripes meet without a seam, and nothing
// else leaves the cell footprint: the outline hugs the block edges exactly
// from every view. Look round 4 sent the fat casing back: at 0.035 of a
// cell inside the core it drew on the capture as a near-black second
// stroke nested inside the pale line. The casing is now a halo of
// OUTLINE_RIM_WIDTH (about 1-2 px on the 1280-wide capture), tucked inside
// the core's silhouette overhang so the pale tip stays outermost: each
// edge reads as ONE token line with a hairline dark rim, not stacked bands.
//
// Plain ES module on the gate's node-reachable pattern — no three and no
// DOM, so tests/outline.test.mjs pins the geometry hermetically and main.js
// wraps the returned arrays in a THREE.BufferGeometry. The ribbons are
// built CENTRED ON THE ORIGIN: main.js places the outline group at the
// aimed cell's centre (cell + 0.5), so a geometry spanning 0..1 would sit
// half a cell off the block; the centring test guards that placement.

// Production widths, overhangs and lifts (cell fractions): the token core
// stripe (the one crisp line), the dark halo stripe that hugs it, how far
// each stripe may cross the edge line (so the two faces' stripes meet
// without a seam), and the hair's lift that keeps each stripe in front of
// the face (and the core in front of the halo) without ever clearing the
// silhouette by more than the overhang. The halo and the casing stripe are
// DERIVED from the core and the rim, so the proportions have one source:
// the casing reaches OUTLINE_RIM_WIDTH past the core's face-side margin
// (about 2 px on the 1280-wide capture at ~966 px per cell, a sub-pixel
// hairline on the 480-wide proof frame) and stops OUTLINE_BACKING_TUCK
// short of the core's silhouette overhang, so no dark pixel sits outside
// the pale tip.
export const OUTLINE_CORE_WIDTH = 0.05;
export const OUTLINE_CORE_OVERHANG = 0.009;
export const OUTLINE_RIM_WIDTH = 0.0025;
export const OUTLINE_BACKING_TUCK = 0.001;
export const OUTLINE_BACKING_OVERHANG = OUTLINE_CORE_OVERHANG - OUTLINE_BACKING_TUCK;
export const OUTLINE_BACKING_WIDTH =
  OUTLINE_CORE_WIDTH - OUTLINE_CORE_OVERHANG + OUTLINE_RIM_WIDTH + OUTLINE_BACKING_OVERHANG;
export const OUTLINE_CORE_LIFT = 0.002;
export const OUTLINE_BACKING_LIFT = 0.001;

// The merged frame-ribbon geometry for one stripe width, overhang and lift:
// four ribbons per face x six faces = 24 quads, 4 vertices and 6 indices
// each, centred on the origin. Each ribbon lies on its face plane at
// +- (0.5 + lift), runs the full edge length along one tangent, and crosses
// the face border by the overhang along the other: the stripe straddles the
// edge line, so the two faces' stripes meet at the corner without a seam,
// and the spill past the silhouette stays inside the overhang. Wound
// counter-clockwise seen from outside the face.
export function edgeFrameGeometry(width, overhang, lift) {
  const positions = [];
  const indices = [];
  for (let a = 0; a < 3; a++) {
    for (const s of [1, -1]) {
      // Tangent axes kept right-handed against the face normal s * e_a, so
      // a counter-clockwise quad in (ta, tb) winds outward for either sign.
      const [ta, tb] = s > 0 ? [(a + 1) % 3, (a + 2) % 3] : [(a + 2) % 3, (a + 1) % 3];
      for (const eAxis of [ta, tb]) {
        const cAxis = eAxis === ta ? tb : ta;
        for (const sv of [-1, 1]) {
          // The edge line at sv on the cross axis: the stripe runs inward
          // by `width - overhang` and crosses the border by `overhang`.
          const border = sv * 0.5;
          const lo = sv > 0 ? border - (width - overhang) : border - overhang;
          const hi = sv > 0 ? border + overhang : border + (width - overhang);
          const uRange = eAxis === ta ? [-0.5, 0.5] : [lo, hi];
          const vRange = eAxis === ta ? [lo, hi] : [-0.5, 0.5];
          const off = positions.length / 3;
          for (const [u, v] of [
            [uRange[0], vRange[0]],
            [uRange[1], vRange[0]],
            [uRange[1], vRange[1]],
            [uRange[0], vRange[1]],
          ]) {
            const p = [0, 0, 0];
            p[a] = s * (0.5 + lift);
            p[ta] = u;
            p[tb] = v;
            positions.push(p[0], p[1], p[2]);
          }
          indices.push(off, off + 1, off + 2, off, off + 2, off + 3);
        }
      }
    }
  }
  return { positions, indices };
}