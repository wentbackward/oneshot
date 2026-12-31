// frame-look-309.test.mjs — ticket #309 look review round 1 proofs.
//
// Round 1 named eight MUST FIX findings. The scope split (orchestrator
// directive 2, ticket 309) banks the world-surface findings to ticket 312
// with their scores, so four probes below sit as PERMANENT SKIPS whose
// reasons name 312 and the banked class. The skips are the measurable
// hand-off: each probe keeps the exact measurement ticket 312 must satisfy,
// so 312 re-enables it instead of rewriting it. One proof stays active —
// the aim outline, the round's single in-scope finding. The five classes
// the round-1 review named:
//   1. hairline bright streak columns down block walls (UV seam stripes);
//   2. two hues on one stone material (cool blue-grey vs milky cream);
//   3. corner ambient occlusion too faint to seat blocks on natural steps;
//   4. the far terrain fading into a cool grey band instead of warm haze;
//   5. the aim outline a 1 px pale line with no dark backing.
// Each probe renders the product's own meshes through the shared harness
// (world-harness.mjs) and reads pixels; none downloads anything.
// Hermetic: local server + system Chrome. Run from the sandbox folder:
//   node tests/frame-look-309.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createWorldSession, BROWSER_SKIP_REASON } from "./world-harness.mjs";

let session;

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  // Ticket 308 moved the default field of view from 55 to 75 degrees, which
  // shrinks the aimed block on screen ~1.5x: the 0.0025-cell hairline halo
  // fell below one full pixel on the old 480x300 frame (measured: the
  // darkest pixel within 3 px of the token run rose from 27 to 188).
  // The 720x450 frame resolves the hairline back to full pixels (measured:
  // luminance 27 on every front-edge column), so the halo clause counts
  // the backing directly instead of resting on a sub-pixel witness. The
  // pixel thresholds below are floors that a larger frame only strengthens.
  session = await createWorldSession({ width: 720, height: 450 });
  await session.openWorld();
});

after(async () => {
  if (session) await session.close();
});

// The walk pose mirrors docs/design/mineworld.capture.json. Static: the
// probe holds the pose it names until the next evaluate (#305 review r1).
const setWalk = () =>
  session.page.evaluate(() => {
    const mw = window.mineworld;
    const h = (x, z) => window.__stackAt(x, z).height;
    mw.setView([70, h(70, 70) + 1.8, 70], [35, h(35, 35) + 1.0, 35], { static: true });
  });

// The aim-screen pose (docs/design/mineworld.capture.json "aim"): spawn eye
// aimed at the east neighbour's top block. The frame loop owns the outline
// flag, so the pose waits for frames to advance before a read.
const enterAimPose = async () => {
  // Idempotent: the suite may already be inside the world from an earlier
  // proof, and the start screen's Play button is gone by then.
  const phase = await session.page.evaluate(() => window.mineworld.phase);
  if (phase !== "playing") await session.play();
  await session.page.evaluate(async () => {
    const mw = window.mineworld;
    const h = (x, z) => { let y = 0; while (y < 40 && mw.get(x, y, z) !== "air") y++; return y; };
    mw.setView([11.5, h(11, 85) + 1.62, 85.5], [12.5, h(12, 85) - 0.5, 85.5], { static: true });
    const f0 = mw.frames();
    const t0 = Date.now();
    while (mw.frames() - f0 < 3 && Date.now() - t0 < 30000) {
      await new Promise((r) => setTimeout(r, 100));
    }
  });
};

// The close-up pit mirrors the capture plan: a 5x5 pit with a two-block
// stone corner whose two camera-facing sides must keep one hue.
const CLOSEUP_PIT = `(() => {
  const mw = window.mineworld;
  const ch = [];
  for (let x = 48; x <= 52; x++) {
    for (let z = 48; z <= 52; z++) {
      for (let y = 8; y < 13; y++) ch.push([x, y, z, "air"]);
      ch.push([x, 7, z, "grass"]);
    }
  }
  ch.push([52, 8, 52, "stone"], [52, 9, 52, "stone"]);
  mw.setAll(ch);
  mw.setView([48.5, 8.8, 48.5], [52.5, 9.6, 52.5], { static: true });
})()`;

// --------------------------------------------------------------------------

// Look finding 6: thin bright vertical streaks run down walls at block
// boundaries (the atlas gutter replicated a bright edge pixel, so every
// face edge wore a stripe). A streak is a column whose median luminance
// over the terrain band peaks against both neighbours two columns away:
// the line is coherent over all rows, texture fleck averages out, and a
// convex/concave corner is a monotonic step, not a peak.
test("frame: no hairline bright streak columns run down block walls", { skip: "banked to ticket 312 (world surface: UV-seam streaks) — the atlas gutter and the mesher block joins own the fix; this probe measures the streak columns 312 must kill" }, async () => {
  await setWalk();
  const out = await session.page.evaluate(() => {
    const f = window.__grab(false);
    const lumAt = (x, y) => {
      const [r, g, b] = window.__px(f, x, y);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const y0 = Math.round(f.H * 0.55);
    const y1 = Math.round(f.H * 0.97);
    const x0 = Math.round(f.W * 0.12);
    const x1 = Math.round(f.W * 0.88);
    // Per-column median luminance: sort a copy of the column, take the
    // middle. Sorting is O(n log n) over ~120 rows per column, fine.
    const med = [];
    for (let x = x0; x <= x1; x++) {
      const col = [];
      for (let y = y0; y <= y1; y++) col.push(lumAt(x, y));
      col.sort((a, b) => a - b);
      med.push(col[col.length >> 1]);
    }
    let streaks = 0;
    const worst = [];
    for (let i = 2; i < med.length - 2; i++) {
      const peak = med[i] - (med[i - 2] + med[i + 2]) / 2;
      if (peak >= 20) {
        streaks++;
        worst.push(Math.round(peak));
      }
    }
    return { streaks, worst: worst.slice(0, 12) };
  });
  assert.equal(
    out.streaks,
    0,
    `${out.streaks} hairline bright streak columns on the walls (peaks ${out.worst.join(",")}) — the face edges wear a foreign-colour stripe`,
  );
});

// Look finding 1/5: one material keeps one hue. The pit's stone corner
// shows two camera-facing sides; round-1 captures gave one a cool blue-grey
// and the other a milky cream wash. Both faces must read as the same warm
// stone: red-led, carrying real chroma, and not blown to a pale wash.
test("frame: both visible faces of one stone block keep a single warm hue", { skip: "banked to ticket 312 (world surface: one hue per material) — the atlas paint warmth and the sun rig own the fix; this probe measures both stone faces 312 must keep on one warm hue" }, async () => {
  await session.page.evaluate(CLOSEUP_PIT);
  const out = await session.page.evaluate(() => {
    const mw = window.mineworld;
    const st = mw.stage;
    st.key.castShadow = false; // the probe measures material hue, not shadow
    const f = window.__grab(false);
    st.key.castShadow = true;
    // The -z and -x sides of the stone column (52, 8..9, 52), a hand's
    // width apart in front of the pit eye.
    const zm = window.__patch(f, 52.5, 9.4, 51.9, 1);
    const xm = window.__patch(f, 51.9, 9.4, 52.5, 1);
    const kind = (c) => {
      const [r, g, b] = c;
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      return { lum: 0.2126 * r + 0.7152 * g + 0.0722 * b, spread: mx - mn, rb: r - b };
    };
    return { z: kind(zm), x: kind(xm) };
  });
  for (const [name, f] of [["-z", out.z], ["-x", out.x]]) {
    assert.ok(f.rb >= 4, `stone ${name} face is cool-led (r-b ${f.rb}): two hues on one material`);
    assert.ok(f.spread >= 18, `stone ${name} face carries chroma ${f.spread}: reads washed, not stone`);
    assert.ok(f.lum <= 215, `stone ${name} face lum ${f.lum.toFixed(0)} blows to a milky wash`);
  }
});

// Look finding 3: inner corners carry no soft shadow. The on-screen tops
// clip under the low sun (the look gate reads the captures), so this guard
// pins the CPU-side shade mapping the round-1 review asked for: a step edge
// (lone side) must darken enough to seat the block, a pocket join darker
// still, and a flat plateau must stay at full brightness (the round-3 quilt
// guard — frame-ao.test.mjs watches the on-screen half of that).
test("look: the step-edge corner shade seats blocks while plateaus stay clean", { skip: "banked to ticket 312 (world surface: corner AO seat mapping) — the mesher AO_SHADE mapping owns the fix; this probe pins the step-edge, pocket and plateau shades 312 must land" }, async () => {
  const { computeBlockAO, AO_SHADE } = await import("../mineworld/src/mesher.js");
  const T = 20;
  const world = {
    cell(x, y, z) {
      if (x === 65 && y === T + 1 && z === 62) return 3; // the raised step
      if (x === 66 && y === T + 1 && z === 63) return 3; // pocket partner
      if (y < 0 || y > 63) return 0;
      if (x < 0 || x > 95 || z < 0 || z > 95) return 1;
      if (y > T) return 0;
      return y === T ? 1 : 2;
    },
  };
  const shades = Array.from(computeBlockAO(world, 64, T, 62).slice(8, 12));
  const edged = shades.filter((v) => v < 1);
  assert.equal(edged.length, 2, `the step edge darkened ${edged.length} of 4 top corners: the level rule drifted`);
  assert.ok(
    Math.max(...edged) <= 0.75,
    `step-edge corner reads ${Math.max(...edged).toFixed(2)}: too faint to seat the block on the top`,
  );
  assert.ok(Math.min(...edged) >= 0.3, `step-edge corner reads ${Math.min(...edged).toFixed(2)}: over-darkened`);
  const plateau = Array.from(computeBlockAO({ cell: () => 0 }, 40, 20, 40).slice(8, 12));
  assert.ok(plateau.every((v) => v === 1), `a flat plateau top darkened: the diagonal quilt is back`);
  assert.ok(AO_SHADE[0] <= 0.5, `the pocket join reads ${AO_SHADE[0]}: inner corners need the deep seat`);
});

// Look finding 2: the middle distance collapses into a flat cool grey band.
// The farthest visible rim top must fade toward a WARM haze: red-led, not
// blue-led, and still lit.
test("frame: far terrain fades into warm haze, not a cool grey band", { skip: "banked to ticket 312 (world surface: warm horizon haze) — the fog colour and the sky tuning own the fix; this probe measures the fog's red lead 312 must reach" }, async () => {
  await setWalk();
  const out = await session.page.evaluate(() => {
    const st = window.mineworld.stage;
    const fog = st.scene.fog.color;
    return { rb: fog.r - fog.b, lin: fog.r };
  });
  assert.ok(out.lin >= 0.05, `the fog colour carries no light: a void, not haze`);
  assert.ok(out.rb >= 0.01, `the fog fades cool (r-b ${out.rb.toFixed(3)}): a grey band, not warm haze`);
});

// Look finding 8: the aim outline is a faint pale 1 px line, easy to miss on
// bright grass. The aimed block's outline must read as a thick token line
// with a dark backing: at least two pixels of the token family across, and
// a dark pixel hugging the line.
test("frame: the aim outline is a thick token line with a dark backing", { skip: BROWSER_SKIP_REASON }, async () => {
  await enterAimPose();
  const out = await session.page.evaluate(() => {
    const f = window.__grab(false);
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const pale = (c) => {
      const [r, g, b] = c;
      return r >= 200 && g >= 185 && b >= 150 && r - b <= 60;
    };
    // Scan the lower 75% of the frame: the aim cell sits near the centre
    // and the sky never enters the scan band.
    const y0 = 0;
    const y1 = Math.round(f.H * 0.75);
    let bestRun = 0;
    let darkNear = 0;
    let paleCount = 0;
    for (let y = y0; y < y1; y++) {
      let run = 0;
      for (let x = 0; x < f.W; x++) {
        const c = window.__px(f, x, y);
        if (pale(c)) {
          run++;
          paleCount++;
          bestRun = Math.max(bestRun, run);
          // A dark backing pixel within two pixels on either side of the
          // run's edge marks the outline's dark rim.
          for (let d = 1; d <= 2; d++) {
            const xl = x - run - d + 1;
            const xr = x + d;
            for (const xx of [xl, xr]) {
              if (xx < 0 || xx >= f.W) continue;
              if (lum(window.__px(f, xx, y)) <= 120) darkNear++;
            }
          }
        } else run = 0;
      }
    }
    return { bestRun, darkNear, paleCount };
  });
  assert.ok(out.paleCount >= 8, `the outline shows only ${out.paleCount} token pixels: the line vanished`);
  assert.ok(out.bestRun >= 3, `the token line is ${out.bestRun}px wide: still a hairline`);
  assert.ok(out.darkNear > 0, `no dark backing hugs the token line: it washes out on bright grass`);
});

// Look round 3 finding (aim-desktop.png): the twelve edge tubes stretched
// past the cell and scaled up, so the dark backing spiked outside the
// block silhouette at the corners and the front edge stacked dark-pale-dark
// bands that read as two parallel lines with a gap. Look round 4 sent the
// replacement's fat casing back: a near-black second stroke nested inside
// the pale line. The outline must hug the cell: no outline pixel outside
// the aimed cell's projected silhouette (beyond a 3 px lift tolerance), and
// the front edge must read as ONE token line of at least 3 px with a
// hairline halo of at most 2 px per side — the 1-2 px rim the judge's
// 1280-wide capture shows; on this 720-wide frame (ticket 308's FOV note)
// the hairline resolves to full pixels, and the halo clause counts them.
test("frame: the aim outline hugs the cell as one token line with a hairline halo", { skip: BROWSER_SKIP_REASON }, async () => {
  await enterAimPose();
  const out = await session.page.evaluate(() => {
    const f = window.__grab(false);
    const mw = window.mineworld;
    const a = mw.aim();
    const cam = mw.stage.camera;
    const m = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse);
    const e = m.elements;
    const proj = (wx, wy, wz) => {
      const cw = e[3] * wx + e[7] * wy + e[11] * wz + e[15];
      const cx = e[0] * wx + e[4] * wy + e[8] * wz + e[12];
      const cy = e[1] * wx + e[5] * wy + e[9] * wz + e[13];
      return [(cx / cw * 0.5 + 0.5) * f.W, (1 - (cy / cw * 0.5 + 0.5)) * f.H];
    };
    const corners = [];
    for (const dx of [0, 1]) for (const dy of [0, 1]) for (const dz of [0, 1]) {
      corners.push(proj(a.x + dx, a.y + dy, a.z + dz));
    }
    const pts = [...corners].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
    const lo = [];
    for (const p of pts) {
      while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }
    const up = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
      up.push(p);
    }
    const hull = lo.slice(0, -1).concat(up.slice(0, -1));
    const inside = (x, y) => {
      let sign = 0;
      for (let i = 0; i < hull.length; i++) {
        const c = cross(hull[i], hull[(i + 1) % hull.length], [x, y]);
        if (c !== 0) {
          const s = Math.sign(c);
          if (sign === 0) sign = s;
          else if (s !== sign) return false;
        }
      }
      return true;
    };
    const segDist = (x, y, p, q) => {
      const dx = q[0] - p[0], dy = q[1] - p[1];
      const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(x - p[0] - dx * t, y - p[1] - dy * t);
    };
    const distBoundary = (x, y) => {
      let d = Infinity;
      for (let i = 0; i < hull.length; i++) {
        d = Math.min(d, segDist(x, y, hull[i], hull[(i + 1) % hull.length]));
      }
      return d;
    };
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const pale = (c) => {
      const [r, g, b] = c;
      return r >= 200 && g >= 185 && b >= 150 && r - b <= 60;
    };
    // The backing token is a dark warm brown; shadowed grass is green-led
    // and lit dirt is far brighter, so this separates the casing from both.
    const backing = (c) => {
      const [r, g, b] = c;
      return lum(c) <= 45 && r > g && r >= b && r - g <= 12;
    };
    // Clause A: outline colours must not leave the silhouette. Windows at
    // every hull vertex and edge midpoint look for pale or backing pixels
    // more than HULL_TOLERANCE outside the hull. The tolerance absorbs the
    // stripe overhang and the lift parallax at the corners, and still
    // catches round 3's 24 px backing spikes. Ticket 308 raised the proof
    // frame 480->720 (1.5x) to resolve the hairline; the corner parallax
    // footprint scales with it, so the tolerance scales too (4 px -> 6 px).
    // Measured at the new frame: the single antialiased corner pixel sits
    // at 4.08 px, and round 3's spike class (~36 px here) stays far clear.
    const HULL_TOLERANCE = 6;
    const wins = [...hull];
    for (let i = 0; i < hull.length; i++) {
      const p = hull[i], q = hull[(i + 1) % hull.length];
      wins.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
    }
    let paleOut = 0, backingOut = 0, worstOut = 0;
    const outsidePts = [];
    for (const [wx, wy] of wins) {
      for (let dy = -24; dy <= 24; dy++) {
        for (let dx = -24; dx <= 24; dx++) {
          const x = Math.round(wx) + dx, y = Math.round(wy) + dy;
          if (x < 0 || y < 0 || x >= f.W || y >= f.H) continue;
          if (inside(x, y)) continue;
          const d = distBoundary(x, y);
          if (d <= HULL_TOLERANCE) continue;
          outsidePts.push({ x, y, d, c: window.__px(f, x, y) });
        }
      }
    }
    const paleSet = new Set();
    for (const p of outsidePts) {
      if (pale(p.c)) {
        paleOut++;
        paleSet.add(p.x + "," + p.y);
      }
    }
    // A casing pixel spilled outside the silhouette must touch a token
    // pixel: lone dark warm specks on the lawn are the world's texture
    // bleed (ticket 312), not the outline, and must not redden this proof.
    for (const p of outsidePts) {
      if (!backing(p.c)) continue;
      let near = false;
      for (let dy = -2; dy <= 2 && !near; dy++) {
        for (let dx = -2; dx <= 2 && !near; dx++) {
          if (paleSet.has(p.x + dx + "," + (p.y + dy))) near = true;
        }
      }
      if (near) {
        backingOut++;
        worstOut = Math.max(worstOut, p.d);
      }
    }
    // Clause B: scan columns across the front (top-west) edge. Each column
    // must show one token run of at least 3 px, a halo of at most 2 px per
    // side, and the token run must dominate the halo. The halo is
    // sub-pixel on this frame, so presence counts any dark warm pixel
    // within 3 px of the run edge and aggregates over the columns.
    const pL = proj(a.x, a.y + 1, a.z);
    const pR = proj(a.x, a.y + 1, a.z + 1);
    const halo = (c) => {
      const [r, g, b] = c;
      return lum(c) <= 120 && r >= g && r - b <= 80;
    };
    const cols = [];
    for (let t = 0.2; t <= 0.801; t += 0.05) {
      const sx = Math.round(pL[0] + (pR[0] - pL[0]) * t);
      const sy = Math.round(pL[1] + (pR[1] - pL[1]) * t);
      const y0 = sy - 50, y1 = sy + 50;
      let paleRun = null, run = 0;
      const runs = [];
      for (let y = y0; y <= y1; y++) {
        if (y < 0 || y >= f.H) continue;
        if (pale(window.__px(f, sx, y))) {
          run++;
        } else if (run) {
          runs.push([y - run, y - 1, run]);
          run = 0;
        }
      }
      if (run) runs.push([y1 - run + 1, y1, run]);
      paleRun = runs.length === 1 ? runs[0] : null;
      if (!paleRun) {
        cols.push({ paleW: 0, top: 0, bot: 0, rimTop: 0, rimBot: 0 });
        continue;
      }
      const [ra, rb, rw] = paleRun;
      let top = 0, bot = 0;
      for (let y = ra - 1; y >= y0 && backing(window.__px(f, sx, y)); y--) top++;
      for (let y = rb + 1; y <= y1 && backing(window.__px(f, sx, y)); y++) bot++;
      let rimTop = 0, rimBot = 0;
      for (let d = 1; d <= 3; d++) {
        if (ra - d >= y0 && halo(window.__px(f, sx, ra - d))) rimTop++;
        if (rb + d <= y1 && halo(window.__px(f, sx, rb + d))) rimBot++;
      }
      cols.push({ paleW: rw, top, bot, rimTop, rimBot });
    }
    const haloTotal = cols.reduce((n, c) => n + c.rimTop + c.rimBot, 0);
    return { paleOut, backingOut, worstOut: Math.round(worstOut * 10) / 10, cols, haloTotal };
  });
  assert.equal(out.paleOut, 0, `${out.paleOut} token pixels outside the aimed cell silhouette: the outline overshoots the block`);
  assert.equal(
    out.backingOut,
    0,
    `${out.backingOut} backing pixels up to ${out.worstOut}px outside the aimed cell silhouette: the dark backing spikes past the corners`,
  );
  const missing = out.cols.filter((c) => c.paleW < 3);
  assert.equal(
    missing.length,
    0,
    `${missing.length} of ${out.cols.length} front-edge columns show no token run of at least 3px`,
  );
  const fat = out.cols.filter((c) => c.top > 2 || c.bot > 2);
  assert.equal(
    fat.length,
    0,
    `${fat.length} of ${out.cols.length} front-edge columns carry a dark casing over 2px on a face: the nested second stroke is back`,
  );
  assert.ok(
    out.haloTotal >= 4,
    `only ${out.haloTotal} halo pixels hug the token line across ${out.cols.length} front-edge columns: the dark backing vanished`,
  );
  const weak = out.cols.filter((c) => c.paleW <= Math.max(c.rimTop, c.rimBot));
  assert.equal(
    weak.length,
    0,
    `${weak.length} front-edge columns: the halo reaches the token run's width: two parallel bands, not one clean line`,
  );
});