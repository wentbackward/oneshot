// outline.test.mjs — ticket #309: the aim outline geometry.
//
// Look round 1 replaced the 1 px wireframe hairline with twelve edge tubes;
// look round 3 sent the tubes back: stretched and group-scaled, their dark
// backing spiked outside the block silhouette at the corners and the front
// edge stacked dark-pale-dark bands that read as two parallel lines. The
// replacement lays flat frame ribbons on the six cell faces (a token core
// stripe inside a wider dark casing stripe), so nothing leaves the cell
// footprint and each edge reads as one clean line.
//
// main.js places the outline group at the aimed cell's CENTRE (cell + 0.5),
// so the ribbons must be built centred on the origin: a geometry spanning
// 0..1 sits half a cell off the block and misses the aimed cell entirely.
// Hermetic: plain arrays, no three, no DOM, nothing downloaded. Run from
// the sandbox folder:  node tests/outline.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  edgeFrameGeometry,
  OUTLINE_CORE_WIDTH,
  OUTLINE_BACKING_WIDTH,
  OUTLINE_CORE_OVERHANG,
  OUTLINE_BACKING_OVERHANG,
  OUTLINE_CORE_LIFT,
  OUTLINE_BACKING_LIFT,
} from "../mineworld/src/outline.js";

// The bounding box of a position array, per axis.
function bounds(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], positions[i + k]);
      max[k] = Math.max(max[k], positions[i + k]);
    }
  }
  return { min, max };
}

// One quad: its four positions.
function quad(positions, q) {
  return positions.slice(q * 12, (q + 1) * 12);
}

test("outline: the frame ribbons sit centred on the origin and hug the cell", () => {
  const { positions } = edgeFrameGeometry(OUTLINE_CORE_WIDTH, OUTLINE_CORE_OVERHANG, OUTLINE_CORE_LIFT);
  const { min, max } = bounds(positions);
  for (let k = 0; k < 3; k++) {
    assert.ok(
      Math.abs(min[k] + max[k]) < 1e-12,
      `axis ${k} spans ${min[k].toFixed(3)}..${max[k].toFixed(3)}: the ribbons are not centred, so the group placed at the cell centre lands half a cell off the block`,
    );
    assert.ok(
      Math.abs(max[k] - (0.5 + OUTLINE_CORE_OVERHANG)) < 1e-12,
      `axis ${k} reaches ${max[k].toFixed(4)}: the outline clears the cell face by more than the stripe overhang and overshoots the silhouette`,
    );
  }
  // The spill past the face is the stripe overhang: a hair, never a scaled
  // bulge. Round 3's tubes stood 0.025 of a cell proud of the face before
  // the capture showed the corner spikes.
  assert.ok(OUTLINE_CORE_OVERHANG <= 0.012, `the core overhang ${OUTLINE_CORE_OVERHANG} spills too far past the edge line`);
  assert.ok(OUTLINE_BACKING_OVERHANG <= 0.012, `the backing overhang ${OUTLINE_BACKING_OVERHANG} spills too far past the edge line`);
  assert.ok(OUTLINE_CORE_LIFT <= 0.005, `the core lift ${OUTLINE_CORE_LIFT} is no longer a hair's lift`);
  assert.ok(OUTLINE_BACKING_LIFT <= 0.005, `the backing lift ${OUTLINE_BACKING_LIFT} is no longer a hair's lift`);
});

test("outline: twenty-four face ribbons tile each face's border ring", () => {
  const { positions, indices } = edgeFrameGeometry(
    OUTLINE_BACKING_WIDTH,
    OUTLINE_BACKING_OVERHANG,
    OUTLINE_BACKING_LIFT,
  );
  // Four ribbons per face x six faces: 96 vertices, 144 indices.
  assert.equal(positions.length / 3, 96, "not twenty-four face ribbons of 4 vertices");
  assert.equal(indices.length, 144, "not twenty-four face ribbons of 6 indices");
  const perFace = new Map();
  for (let q = 0; q < 24; q++) {
    const p = quad(positions, q);
    // Exactly one axis constant at the face plane: the face the ribbon lays
    // on. The other two: one runs the full edge length, the other the
    // stripe width inward from the border.
    const constAxis = [0, 1, 2].find((k) => {
      const v = [p[k], p[3 + k], p[6 + k], p[9 + k]];
      return Math.abs(v[0] - v[1]) < 1e-12 && Math.abs(v[1] - v[2]) < 1e-12 && Math.abs(v[2] - v[3]) < 1e-12;
    });
    assert.notEqual(constAxis, undefined, `ribbon ${q} does not lie on a cell face plane`);
    const s = Math.sign(p[constAxis]);
    assert.ok(
      Math.abs(Math.abs(p[constAxis]) - (0.5 + OUTLINE_BACKING_LIFT)) < 1e-12,
      `ribbon ${q} lies off the face plane by more than the lift`,
    );
    const key = `${constAxis}:${s}`;
    perFace.set(key, (perFace.get(key) ?? 0) + 1);
    const spans = [];
    for (const k of [0, 1, 2].filter((k) => k !== constAxis)) {
      const v = [p[k], p[3 + k], p[6 + k], p[9 + k]];
      spans.push([Math.min(...v), Math.max(...v)]);
    }
    spans.sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
    assert.ok(
      Math.abs(spans[0][0] + 0.5) < 1e-12 && Math.abs(spans[0][1] - 0.5) < 1e-12,
      `ribbon ${q} does not run the full edge length on its face`,
    );
    const [lo, hi] = spans[1];
    assert.ok(
      Math.abs(hi - lo - OUTLINE_BACKING_WIDTH) < 1e-12,
      `ribbon ${q} is ${hi - lo} wide, not the casing width ${OUTLINE_BACKING_WIDTH}`,
    );
    assert.ok(
      Math.abs(Math.abs(hi) - 0.5) <= OUTLINE_BACKING_OVERHANG + 1e-12 ||
        Math.abs(Math.abs(lo) - 0.5) <= OUTLINE_BACKING_OVERHANG + 1e-12,
      `ribbon ${q} sits ${Math.min(Math.abs(hi), Math.abs(lo)).toFixed(3)} off the face border: the ring would float inside the face`,
    );
  }
  assert.equal(perFace.size, 6, "the ribbons do not cover all six cell faces");
  for (const [key, n] of perFace) assert.equal(n, 4, `face ${key} carries ${n} ribbons, not 4`);
});

test("outline: every ribbon winds outward so the casing reads from outside the face", () => {
  const { positions } = edgeFrameGeometry(
    OUTLINE_BACKING_WIDTH,
    OUTLINE_BACKING_OVERHANG,
    OUTLINE_BACKING_LIFT,
  );
  for (let q = 0; q < 24; q++) {
    const p = quad(positions, q);
    const pt = (n) => [p[n * 3], p[n * 3 + 1], p[n * 3 + 2]];
    const [a0, b0, c0] = [pt(0), pt(1), pt(2)];
    const u = [b0[0] - a0[0], b0[1] - a0[1], b0[2] - a0[2]];
    const v = [c0[0] - a0[0], c0[1] - a0[1], c0[2] - a0[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    // The constant axis is the face normal: the winding must point out of
    // the cell along it, or the ribbon faces the block and never shows.
    const k = [0, 1, 2].find((k) => {
      const v = [p[k], p[3 + k], p[6 + k], p[9 + k]];
      return Math.abs(v[0] - v[1]) < 1e-12 && Math.abs(v[1] - v[2]) < 1e-12 && Math.abs(v[2] - v[3]) < 1e-12;
    });
    assert.notEqual(k, undefined, `ribbon ${q} does not lie on a cell face plane`);
    assert.ok(
      n[k] * Math.sign(p[k]) > 0,
      `ribbon ${q} winds inward on its face: the outline would hide inside the block`,
    );
  }
});

test("outline: the token core is a dominant line inside a thin dark casing", () => {
  // The casing margin on each side of the core sets how the line reads: at
  // half the core or fatter it stacks as parallel bands (look round 3); at
  // a quarter the token line dominates with a thin dark rim (round 1's ask
  // kept: a dark backing hugging the token colour).
  const margin = (OUTLINE_BACKING_WIDTH - OUTLINE_CORE_WIDTH) / 2;
  assert.ok(margin > 0, "the casing is not wider than the core: no dark rim can hug it");
  assert.ok(
    OUTLINE_CORE_WIDTH >= 2 * margin,
    `the casing margin ${margin} reaches ${(margin / OUTLINE_CORE_WIDTH).toFixed(2)} of the core width: the front edge reads as two parallel bands`,
  );
  assert.ok(
    OUTLINE_BACKING_OVERHANG <= OUTLINE_CORE_OVERHANG,
    `the casing overhang ${OUTLINE_BACKING_OVERHANG} crosses the edge line further than the core ${OUTLINE_CORE_OVERHANG}: a dark sliver would cut the token run at the silhouette`,
  );
  assert.ok(
    OUTLINE_CORE_LIFT > OUTLINE_BACKING_LIFT,
    `the core lift ${OUTLINE_CORE_LIFT} is not in front of the backing lift ${OUTLINE_BACKING_LIFT}: the casing would cover the token line`,
  );
});

test("outline: the dark halo is a hairline rim hugging the dominant token line", () => {
  // Look round 4 sent the fat casing back: at 0.035 of a cell inside the
  // core it drew as a near-black second stroke nested inside the pale line
  // ("a pale outer band wraps a heavy near-black inner line"). The
  // reconciled target: the token core is the one crisp line and the casing
  // shrinks to a minimal halo directly behind it — 1-2 px on the judge's
  // 1280-wide capture (~966 px per cell), a sub-pixel hairline on the
  // 480-wide proof frame. The halo is measured off the two geometries, not
  // off the constants, so a future reshape cannot hide behind a rename.
  const stripedInner = (positions) => {
    // Quad 0 lies on one face plane: the constant axis is the face normal,
    // one tangent runs the full edge, the other carries the stripe. Its
    // inner endpoint is how far the stripe reaches from the cell centre.
    const p = quad(positions, 0);
    const vals = [0, 1, 2].map((k) => [p[k], p[3 + k], p[6 + k], p[9 + k]]);
    const constAxis = vals.findIndex((v) => v.every((n) => Math.abs(n - v[0]) < 1e-12));
    const spanAxis = [0, 1, 2].find(
      (k) => k !== constAxis && !(Math.abs(vals[k][0] + 0.5) < 1e-12 && Math.abs(vals[k][1] - 0.5) < 1e-12),
    );
    const v = vals[spanAxis];
    return Math.min(Math.abs(Math.min(...v)), Math.abs(Math.max(...v)));
  };
  const { positions: corePositions } = edgeFrameGeometry(
    OUTLINE_CORE_WIDTH, OUTLINE_CORE_OVERHANG, OUTLINE_CORE_LIFT,
  );
  const { positions: backingPositions } = edgeFrameGeometry(
    OUTLINE_BACKING_WIDTH, OUTLINE_BACKING_OVERHANG, OUTLINE_BACKING_LIFT,
  );
  const rim = stripedInner(corePositions) - stripedInner(backingPositions);
  assert.ok(rim > 0, "the casing does not reach past the core on the face side: no halo hugs the line");
  assert.ok(
    rim <= 0.0025 + 1e-9,
    `the halo reaches ${rim.toFixed(4)} of a cell inside the core: about ${Math.round(rim * 966)} px on the judge capture, a second stroke instead of a halo`,
  );
  assert.ok(
    OUTLINE_CORE_WIDTH >= 10 * rim,
    `the token core reaches only ${(OUTLINE_CORE_WIDTH / rim).toFixed(1)}x the halo: the line does not dominate`,
  );
  assert.ok(
    OUTLINE_BACKING_OVERHANG < OUTLINE_CORE_OVERHANG,
    `the casing overhangs ${OUTLINE_BACKING_OVERHANG} past the edge line, not tucked inside the core's ${OUTLINE_CORE_OVERHANG}: a dark fringe would leave the silhouette`,
  );
});