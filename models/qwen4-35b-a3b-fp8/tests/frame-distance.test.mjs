// frame-distance.test.mjs — ticket #304 review round 2: census guards on
// the rendered frame, part 2 of 2: the distance fade (look 2/9 and the fog
// band finding) and the cast shadow (look 5/6: the sun must cast, not read
// ambient). Part 1 lives in frame-census.test.mjs (pink fringe and sky);
// the split keeps each file well under the gate's 60 s per-file cap. The
// shared server + browser + pixel helpers are world-harness.mjs.
//
// Hermetic: local server + system Chrome, nothing downloaded. Run from the
// sandbox folder:  node tests/frame-distance.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createWorldSession, BROWSER_SKIP_REASON } from "./world-harness.mjs";

let session;

before(async () => {
  if (BROWSER_SKIP_REASON) return; // clean gate checkout: no browser library
  session = await createWorldSession({ width: 640, height: 400 });
  await session.openWorld();
});

after(async () => {
  if (session) await session.close();
});

// Static: the census holds the pose it names (#305 review r1).
const setWalk = () =>
  session.page.evaluate(() => {
    const mw = window.mineworld;
    const h = (x, z) => window.__stackAt(x, z).height;
    mw.setView([70, h(70, 70) + 1.8, 70], [35, h(35, 35) + 1.0, 35], { static: true });
  });

// --------------------------------------------------------------------------

// Guard for look 2/9 and the fog band finding: distance must read as fade.
// Metric: distance to the horizon token colour. Near terrain stays far from
// it (saturated); the far rim must come much closer (melted into the haze).
test("frame: the far rim melts toward the horizon colour while near terrain stays saturated", { skip: BROWSER_SKIP_REASON }, async () => {
  await setWalk();
  const out = await session.page.evaluate(() => {
    const mw = window.mineworld;
    const st = mw.stage;
    const f = window.__grab(false);
    // The fade target is the rendered sky horizon pixel in this very frame:
    // the fog colour is sampled sky radiance (HDR, above display range), so
    // converting a fog colour to bytes would clip. Reading the sky band the
    // rim silhouettes against keeps "melts toward the horizon colour" honest.
    const target = window.__px(f, Math.round(f.W * 0.5), Math.round(f.H * 0.38));
    const dist = (c) => Math.hypot(c[0] - target[0], c[1] - target[1], c[2] - target[2]);
    // near: ground ten blocks ahead of the walk camera
    const near = window.__patch(f, 60.5, window.__stackAt(60, 60).height + 0.02, 60.5);
    // far: the farthest rim column whose top the camera can see
    const rim = [];
    for (let x = 0; x < 96; x++) {
      for (let z = 0; z < 96; z++) {
        if (Math.min(x, z, 95 - x, 95 - z) < 4) rim.push([x, z]);
      }
    }
    const cam = st.camera.position;
    rim.sort((a, b) =>
      ((b[0] - cam.x) ** 2 + (b[1] - cam.z) ** 2) - ((a[0] - cam.x) ** 2 + (a[1] - cam.z) ** 2),
    );
    let far = null;
    for (const [fx, fz] of rim) {
      const point = [fx + 0.5, window.__stackAt(fx, fz).height + 0.02, fz + 0.5];
      if (window.__losClear(point)) {
        far = window.__patch(f, point[0], point[1], point[2]);
        break;
      }
    }
    if (!far) throw new Error("no rim column with clear line of sight");
    const sat = (c) => Math.max(...c) - Math.min(...c);
    return { near: dist(near), far: dist(far), nearSat: sat(near), farSat: sat(far) };
  });
  assert.ok(out.nearSat >= 30, `near terrain reads unsaturated: spread ${out.nearSat.toFixed(0)}`);
  const fade = (out.near - out.far) / out.near;
  assert.ok(
    fade >= 0.7,
    `far rim only ${(fade * 100).toFixed(0)}% closer to the horizon colour than near terrain (need 70%)`,
  );
});

// Guard for look 5/6, second half: a cast shadow must darken a top, and a
// shadowed top must stay readable, not black. Find flat tops (all four
// neighbours level) in the close-up and assert the darkest sampled top
// still carries luminance. Measured basis: hemi 1.1 left shadowed tops at
// (25,44,11), luminance 37; the fill was raised until 60+.
test("frame: shadowed flat tops stay readable while the sun still casts", { skip: BROWSER_SKIP_REASON }, async () => {
  const out = await session.page.evaluate(() => {
    const mw = window.mineworld;
    const st = mw.stage;
    const h = (x, z) => window.__stackAt(x, z).height;
    const top = h(50, 50);
    const changes = [];
    for (const dx of [0, 1]) {
      for (const dz of [0, 1]) {
        const t = h(50 + dx, 50 + dz);
        for (let y = t - 6; y < t; y++) changes.push([50 + dx, y, 50 + dz, "air"]);
      }
    }
    mw.setAll(changes);
    mw.setView([54, top + 5.5, 46], [50.5, top - 3, 50.5], { static: true });
    const flat = [];
    for (let z = 40; z < 62 && flat.length < 60; z++) {
      for (let x = 40; x < 62; x++) {
        const hc = h(x, z);
        if (h(x + 1, z) === hc && h(x - 1, z) === hc && h(x, z + 1) === hc && h(x, z - 1) === hc) {
          if (window.__losClear([x + 0.5, hc + 0.02, z + 0.5])) flat.push([x + 0.5, hc + 0.02, z + 0.5]);
        }
        if (flat.length >= 60) break;
      }
    }
    const f = window.__grab(false);
    const lums = flat
      .map((p) => window.__patch(f, p[0], p[1], p[2], 1))
      .filter((c) => c)
      .map((c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]);
    const withShadow = lums.slice();
    st.key.castShadow = false;
    st.key.shadow.map?.dispose();
    st.key.shadow.map = null;
    const f2 = window.__grab(false);
    const without = flat
      .map((p) => window.__patch(f2, p[0], p[1], p[2], 1))
      .filter((c) => c)
      .map((c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]);
    st.key.castShadow = true;
    return {
      minWith: Math.min(...withShadow),
      maxWithout: Math.max(...without),
      darkest: Math.min(...withShadow.filter((v) => v < Math.max(...without) - 15)),
    };
  });
  assert.ok(
    out.darkest >= 40,
    `the darkest shadowed top reads luminance ${out.darkest.toFixed(0)}, below the readable floor of 40`,
  );
  assert.ok(
    out.maxWithout - out.minWith >= 15,
    `shadows barely darken: ${out.minWith.toFixed(0)} with shadow off is only ${(out.maxWithout - out.minWith).toFixed(0)} apart`,
  );
});

// Guard for look 5/6: the sun casts. A column one block taller than its
// neighbour in the sun's x-direction lays a shadow band over the lower top.
// Compare that point with the shadow pass off: a real cast shadow darkens
// it measurably; an ambient-looking light does not.
test("frame: a one-block step casts a visible shadow on the lower top", { skip: BROWSER_SKIP_REASON }, async () => {
  await setWalk();
  const out = await session.page.evaluate(() => {
    const mw = window.mineworld;
    const st = mw.stage;
    // find a step h(x,z) = h(x+1,z)+1 whose lower top the camera sees
    const spot = (() => {
      for (let z = 40; z < 80; z++) {
        for (let x = 40; x < 80; x++) {
          const ha = window.__stackAt(x, z).height;
          const hb = window.__stackAt(x + 1, z).height;
          if (ha !== hb + 1 || hb < 5) continue;
          if (window.__losClear([x + 1.5, hb + 0.02, z + 0.5])) return { x, z, y: hb };
        }
      }
      return null;
    })();
    if (!spot) return { skipped: true };
    const point = [spot.x + 1.5, spot.y + 0.02, spot.z + 0.5];
    const withShadow = window.__patch(window.__grab(false), point[0], point[1], point[2]);
    st.key.castShadow = false;
    st.key.shadow.map?.dispose();
    st.key.shadow.map = null;
    const without = window.__patch(window.__grab(false), point[0], point[1], point[2]);
    st.key.castShadow = true;
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    return { spot, withShadow: lum(withShadow), without: lum(without) };
  });
  assert.ok(!out.skipped, "no one-block step with clear line of sight found");
  assert.ok(
    out.without - out.withShadow >= 15,
    `the step shadow only darkens by ${(out.without - out.withShadow).toFixed(1)} luminance (need 15): the sun reads ambient`,
  );
});
// Guard for the round-3 fog curve (fix 1): the start overlook, the high
// camera the round-3 captures showed milking the whole middle ground. Same
// metric as the walk fade, plus the gradient the cut-out band lacked: the
// near rim (side of the world, inside the gradient) must sit clearly
// further from the horizon colour than the far corner (melted), and near
// terraces ten blocks out must stay saturated.
test("frame: the start overlook keeps near terraces saturated while the rim fades inside the gradient", { skip: BROWSER_SKIP_REASON }, async () => {
  await session.page.evaluate(() => {
    window.mineworld.setView([86, 34, 86], [40, 10, 40], { static: true });
  });
  const out = await session.page.evaluate(() => {
    const mw = window.mineworld;
    const st = mw.stage;
    const f = window.__grab(false);
    // Fade target: the rendered sky horizon pixel of this frame (the fog
    // colour is sampled HDR sky radiance, not a displayable byte triple).
    const target = window.__px(f, Math.round(f.W * 0.5), Math.round(f.H * 0.22));
    const dist = (c) => Math.hypot(c[0] - target[0], c[1] - target[1], c[2] - target[2]);
    // near: a terrace inside the vertical field of view, saturated by design
    const nx = 70, nz = 70;
    const near = window.__patch(f, nx + 0.5, window.__stackAt(nx, nz).height + 0.02, nz + 0.5);
    // the rim ring: nearest visible column (inside the gradient) vs the far
    // corner (melted). A column counts only when its top patch lands on
    // screen, so off-screen rims never enter the comparison.
    const rim = [];
    for (let x = 0; x < 96; x++) {
      for (let z = 0; z < 96; z++) {
        if (Math.min(x, z, 95 - x, 95 - z) < 4) rim.push([x, z]);
      }
    }
    const cam = st.camera.position;
    const d2 = (a, b) => (b[0] - cam.x) ** 2 + (b[1] - cam.z) ** 2;
    const seen = [];
    for (const [rx, rz] of rim) {
      const point = [rx + 0.5, window.__stackAt(rx, rz).height + 0.02, rz + 0.5];
      if (!window.__losClear(point)) continue;
      const patch = window.__patch(f, point[0], point[1], point[2]);
      if (!patch) continue;
      seen.push({ d: d2(cam, [rx, rz]), patch });
    }
    seen.sort((a, b) => a.d - b.d);
    if (seen.length < 2) throw new Error("too few rim columns with clear line of sight");
    const side = seen[0].patch;
    const far = seen[seen.length - 1].patch;
    const sat = (c) => Math.max(...c) - Math.min(...c);
    return {
      near: dist(near),
      far: dist(far),
      side: dist(side),
      nearSat: sat(near),
      nearLos: window.__losClear([nx + 0.5, window.__stackAt(nx, nz).height + 0.02, nz + 0.5]),
    };
  });
  assert.ok(out.nearLos, "the near terrace sample has no clear line of sight");
  assert.ok(out.nearSat >= 30, `near terrain reads unsaturated: spread ${out.nearSat.toFixed(0)}`);
  const fade = (out.near - out.far) / out.near;
  assert.ok(
    fade >= 0.7,
    `far corner only ${(fade * 100).toFixed(0)}% closer to the horizon colour than near terrain (need 70%)`,
  );
  assert.ok(
    out.far <= out.side * 0.25,
    `the rim carries no gradient: corner at ${out.far.toFixed(0)} from the horizon colour vs side rim ${out.side.toFixed(0)}`,
  );
  assert.ok(
    out.side >= out.near * 0.2,
    `the near side rim saturates into a cut-out band: ${out.side.toFixed(0)} from the horizon colour against ${out.near.toFixed(0)} near terrain (need a fifth)`,
  );
});
