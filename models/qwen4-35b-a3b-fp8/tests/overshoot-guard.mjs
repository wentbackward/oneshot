// overshoot-guard.mjs — the hull-overshoot flood of the aim-outline proof
// (ticket #309 round 3 guard, rewritten for ticket #312 review round 1
// MUST FIX 2). The outline must not leave the aimed cell's projected
// silhouette beyond a small tolerance. The guard floods the pale token mass
// seeded from the in-silhouette token run and counts what reaches outside.
//
// The round-1 rewrite walked only the points MORE than HULL_TOLERANCE
// outside the hull, so an inside seed could never step onto one: an
// 8-adjacent neighbour of an inside point sits within sqrt(2) of the
// boundary, far inside the tolerance. The queue drained empty on every
// frame, paleOut and backingOut stayed 0, and the clauses could never
// fail — a synthetic frame with 289 pale outside pixels printed paleOut: 0
// (the repro of the review). The flood now walks EVERY window pixel: the
// silhouette interior, the tolerance band and the outside are all reachable,
// so a connected pale mass that spills past the tolerance is counted. The
// dark casing pixels are not pale, so the outline's backing still cuts the
// warm horizon band (legitimately in the pale token family at eye level)
// off from the token run: only CONNECTED pale mass counts as overshoot.
//
// Constants, measured (kept from the round-3 guard): HULL_TOLERANCE 6 px
// absorbs the ribbon overhang and the corner lift parallax (the single
// antialiased corner pixel measured 4.08 px on the 720-wide proof frame)
// while round 3's 24-36 px backing spikes stay far clear. The 24 px window
// span around every hull vertex and edge midpoint still covers that class.
//
// Pure: no DOM, no imports. frame-look-309.test.mjs injects this source
// into the page (the export keywords stripped) and imports it directly for
// the synthetic-frame proof.

// Convex-hull predicates for a caller-built hull polygon. inside(): the
// cross-product sign test; distBoundary(): distance to the nearest edge.
export function hullPredicates(points) {
  const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const inside = (x, y) => {
    let sign = 0;
    for (let i = 0; i < points.length; i++) {
      const c = cross(points[i], points[(i + 1) % points.length], [x, y]);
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
    for (let i = 0; i < points.length; i++) d = Math.min(d, segDist(x, y, points[i], points[(i + 1) % points.length]));
    return d;
  };
  return { inside, distBoundary };
}

// The overshoot census over one grabbed frame. windows(): hull vertices and
// edge midpoints; every pixel within `span` of a window joins the walk map.
// px(x, y): the frame's pixel at [r, g, b]. pale()/backing(): the two token
// classifiers. Returns { paleOut, backingOut, worstOut }:
//   paleOut    reached pale pixels outside the hull beyond `tolerance`;
//   backingOut dark casing pixels beyond `tolerance` that touch reached pale;
//   worstOut   the largest boundary distance among the counted pixels.
export function floodOvershoot({
  W, H, px, pale, backing, inside, distBoundary, windows, tolerance = 6, span = 24,
}) {
  // Every window pixel in one map: the walk region. The old guard walked
  // only the outside-tolerance slice of it, which drained the queue; this
  // map carries the silhouette interior and the tolerance band too, so the
  // flood can climb out of the seed run along connected pale mass.
  const cells = new Map();
  for (const [wx, wy] of windows) {
    for (let dy = -span; dy <= span; dy++) {
      for (let dx = -span; dx <= span; dx++) {
        const x = Math.round(wx) + dx, y = Math.round(wy) + dy;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const k = x + "," + y;
        if (!cells.has(k)) cells.set(k, { x, y, d: distBoundary(x, y), c: px(x, y) });
      }
    }
  }
  // Seeds: the in-silhouette token run.
  const seen = new Set();
  const queue = [];
  for (const p of cells.values()) {
    if (inside(p.x, p.y) && pale(p.c)) {
      seen.add(p.x + "," + p.y);
      queue.push(p);
    }
  }
  // Flood through every pale window pixel, any region, 8-connected. A dark
  // (non-pale) pixel stops the flood, so the casing still separates the
  // horizon-band background components from the token run.
  for (let qi = 0; qi < queue.length; qi++) {
    const p = queue[qi];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const k = p.x + dx + "," + (p.y + dy);
        if (seen.has(k)) continue;
        const np = cells.get(k);
        if (!np || !pale(np.c)) continue;
        seen.add(k);
        queue.push(np);
      }
    }
  }
  // Counted overshoot: reached pale pixels outside the hull beyond the
  // tolerance. The tolerance band itself is legal (ribbon overhang, lift
  // parallax); only mass past it belongs to the spike class.
  let paleOut = 0;
  let worstOut = 0;
  for (const k of seen) {
    const p = cells.get(k);
    if (inside(p.x, p.y) || p.d <= tolerance) continue;
    paleOut++;
    worstOut = Math.max(worstOut, p.d);
  }
  // A casing pixel spilled outside the silhouette must touch a token pixel:
  // lone dark warm specks on the lawn are the world's texture bleed
  // (ticket 312), not the outline, and must not redden this proof.
  let backingOut = 0;
  for (const p of cells.values()) {
    if (inside(p.x, p.y) || p.d <= tolerance || !backing(p.c)) continue;
    let near = false;
    for (let dy = -2; dy <= 2 && !near; dy++) {
      for (let dx = -2; dx <= 2 && !near; dx++) {
        if (seen.has(p.x + dx + "," + (p.y + dy))) near = true;
      }
    }
    if (near) {
      backingOut++;
      worstOut = Math.max(worstOut, p.d);
    }
  }
  return { paleOut, backingOut, worstOut };
}