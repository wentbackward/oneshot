#!/usr/bin/env node
// diagnose-r6.mjs — ticket #312 look round 6, DUTY 1: the invisibility
// diagnosis. Measures, in one headless session:
//   1. the sky column of the shipped round-5 captures and of the references
//      (where does the gradient die?),
//   2. the corner-seam profile of the shipped closeup and the reference
//      closeup (how dark is the crease the eye reads?),
//   3. a LIVE differential at the capture poses: render the frame with the
//      shipped aAO seat, then with aAO forced to 1.0, and subtract — the
//      per-pixel luminance delta is the AO's true contribution at capture
//      scale. A delta near zero everywhere means the seat never reaches the
//      eye; a delta that lives only at close range means capture-scale
//      invisibility.
// Hermetic: local server + system Chrome through tests/world-harness.mjs.
// Run from the sandbox folder: node scripts/diagnose-r6.mjs [pngDir]
import { readFileSync } from "node:fs";
import path from "node:path";
import { createWorldSession, BROWSER_SKIP_REASON } from "../tests/world-harness.mjs";

if (BROWSER_SKIP_REASON) {
  console.error(`diagnose-r6: ${BROWSER_SKIP_REASON}`);
  process.exit(2);
}

const PNG_DIR = process.argv[2] ??
  "/home/code/.multipi/oneshot/logs/stage-look-312r5/mineworld";
const REFS = path.resolve(import.meta.dirname, "../../../design/references/mineworld");

const b64 = (p) => readFileSync(p).toString("base64");

// Decodes base64 images through a canvas and returns per-image sample sets.
async function sampleImages(page, images) {
  return page.evaluate(async (imgs) => {
    const load = (src) =>
      new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error("decode fail"));
        im.src = src;
      });
    const data = (im) => {
      const cv = document.createElement("canvas");
      cv.width = im.naturalWidth;
      cv.height = im.naturalHeight;
      const cx = cv.getContext("2d");
      cx.drawImage(im, 0, 0);
      return cx.getImageData(0, 0, cv.width, cv.height);
    };
    const at = (d, x, y) => {
      const i = (y * d.width + x) * 4;
      return [d.data[i], d.data[i + 1], d.data[i + 2]];
    };
    const out = {};
    for (const { name, src } of imgs) {
      const d = data(await load(src));
      const W = d.width;
      const H = d.height;
      const entry = { size: [W, H] };
      if (name.includes("walk") || name.includes("play")) {
        // sky column down the middle: fractions of height
        entry.skyColumn = [];
        for (let fy = 0.02; fy <= 0.40; fy += 0.02) {
          entry.skyColumn.push({ fy: +fy.toFixed(2), rgb: at(d, Math.round(0.5 * W), Math.round(fy * H)) });
        }
      }
      if (name.includes("closeup")) {
        // horizontal profile across the wall corner seam at mid height
        entry.seamRow = [];
        for (let fx = 0.30; fx <= 0.72; fx += 0.01) {
          entry.seamRow.push({ fx: +fx.toFixed(2), rgb: at(d, Math.round(fx * W), Math.round(0.25 * H)) });
        }
      }
      out[name] = entry;
    }
    return out;
  }, images);
}

// The capture plan's play and closeup poses, verbatim in spirit.
const PLAY_POSE = `(async () => {
  const mw = window.mineworld;
  const h = (x, z) => { let y = 0; while (y < 40 && mw.get(x, y, z) !== 'air') y++; return y; };
  const px = 70, pz = 70, tx = 35, tz = 35;
  const py = h(70, 70); const ty = h(35, 35) + 1.0;
  const dx = tx - px, dy = ty - py, dz = tz - pz;
  const len = Math.hypot(dx, dy, dz) || 1;
  mw.pose({ x: px, y: py, z: pz, yaw: Math.atan2(-dx, -dz), pitch: Math.asin(dy / len), hold: true });
  const f0 = mw.frames(); const t0 = Date.now();
  while (mw.frames() - f0 < 2 && Date.now() - t0 < 30000) await new Promise((r) => setTimeout(r, 100));
})()`;

const CLOSEUP_POSE = `(async () => {
  const mw = window.mineworld;
  const ch = [];
  for (let x = 48; x <= 52; x++) { for (let z = 48; z <= 52; z++) { for (let y = 8; y < 14; y++) ch.push([x, y, z, 'air']); ch.push([x, 7, z, 'grass']); } }
  for (let i = 47; i <= 53; i++) { for (const [x, z] of [[i, 47], [i, 53], [47, i], [53, i]]) { for (let y = 8; y <= 12; y++) ch.push([x, y, z, y === 8 ? 'stone' : y <= 11 ? 'dirt' : 'grass']); } }
  ch.push([52, 8, 52, 'stone'], [52, 9, 52, 'stone']);
  mw.setAll(ch);
  const ex = 49.8, ey = 8, ez = 49.8, tx = 52.8, ty = 10.2, tz = 52.8;
  const dx = tx - ex, dy = ty - (ey + 1.62), dz = tz - ez;
  const len = Math.hypot(dx, dy, dz) || 1;
  mw.pose({ x: ex, y: ey, z: ez, yaw: Math.atan2(-dx, -dz), pitch: Math.asin(dy / len), hold: true });
  const a = mw.aim(); if (!a) throw new Error('closeup aim reads nothing');
  const f0 = mw.frames(); const t0 = Date.now();
  while (mw.frames() - f0 < 2 && Date.now() - t0 < 30000) await new Promise((r) => setTimeout(r, 100));
})()`;

// Renders the live frame twice (AO as shipped, AO forced to 1) and returns
// the per-pixel luminance delta statistics plus the sky column of the first.
async function grabAndDiff(page) {
  return page.evaluate(() => {
    const mw = window.mineworld;
    const st = mw.stage;
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const meshes = [];
    st.scene.traverse((o) => {
      if (o.isMesh && o.geometry.attributes.aAO) meshes.push(o);
    });
    const saved = meshes.map((m) => m.geometry.attributes.aAO.array.slice());
    const first = window.__grab(true);
    const col = [];
    for (let y = 4; y <= 400; y += 16) {
      col.push({ y, rgb: window.__px(first, Math.round(first.W / 2), y) });
    }
    const row = [];
    for (let x = 0; x < first.W; x += 8) {
      row.push({ x, rgb: window.__px(first, x, Math.round(first.H * 0.25)) });
    }
    for (const m of meshes) {
      m.geometry.attributes.aAO.array.fill(1);
      m.geometry.attributes.aAO.needsUpdate = true;
    }
    const second = window.__grab(true);
    meshes.forEach((m, i) => {
      m.geometry.attributes.aAO.array.set(saved[i]);
      m.geometry.attributes.aAO.needsUpdate = true;
    });
    // delta = lum(no AO) - lum(shipped AO): positive means AO darkened here
    let sum = 0, n = 0, max = 0, maxAt = null, dark4 = 0, dark8 = 0;
    const hist = [0, 0, 0, 0, 0];
    for (let y = 0; y < first.H; y++) {
      for (let x = 0; x < first.W; x++) {
        const i = (y * first.W + x) * 4;
        const a = 0.2126 * first.buf[i] + 0.7152 * first.buf[i + 1] + 0.0722 * first.buf[i + 2];
        const b = 0.2126 * second.buf[i] + 0.7152 * second.buf[i + 1] + 0.0722 * second.buf[i + 2];
        const d = b - a;
        sum += d; n++;
        if (d >= 4) dark4++;
        if (d >= 8) dark8++;
        if (d > max) { max = d; maxAt = [x, y]; }
        hist[Math.min(4, Math.floor(d / 4))]++;
      }
    }
    return {
      skyColumn: col,
      seamRow: row,
      ao: {
        meanDelta: +(sum / n).toFixed(2),
        maxDelta: +max.toFixed(1),
        maxAt,
        shareGE4: +(dark4 / n).toFixed(4),
        shareGE8: +(dark8 / n).toFixed(4),
        histPer4Lum: hist,
      },
    };
  });
}

const session = await createWorldSession({ width: 1280, height: 800 });
try {
  await session.openWorld();
  await session.play(); // the capture screens enter the world through the real Play button
  const images = [
    { name: "shipped-play", src: "data:image/png;base64," + b64(path.join(PNG_DIR, "play-desktop.png")) },
    { name: "shipped-closeup", src: "data:image/png;base64," + b64(path.join(PNG_DIR, "closeup-desktop.png")) },
    { name: "ref-walk", src: "data:image/jpeg;base64," + b64(path.join(REFS, "target-walk.jpg")) },
    { name: "ref-closeup", src: "data:image/jpeg;base64," + b64(path.join(REFS, "target-closeup.jpg")) },
  ];
  const sampled = await sampleImages(session.page, images);
  await session.page.evaluate(PLAY_POSE);
  const play = await grabAndDiff(session.page);
  await session.page.evaluate(CLOSEUP_POSE);
  const closeup = await grabAndDiff(session.page);
  console.log(JSON.stringify({ sampled, play, closeup }, null, 1));
} finally {
  await session.close();
}