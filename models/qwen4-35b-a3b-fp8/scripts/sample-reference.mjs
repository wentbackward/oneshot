#!/usr/bin/env node
// sample-reference.mjs — measures the reference JPEGs themselves (ticket #312
// look round 5, anti-oscillation directive).
//
// The look scores oscillated round over round because every round tuned by
// eye against the previous judge's words (round 3 wanted warm haze, round 4
// pale blue-white). This probe samples the references' OWN numbers so the
// shipped constants can be driven from measurements, not opinions:
//   target-walk.jpg    fog band luminance/chroma, sky top-to-horizon
//                      gradient, grass hue/luminance, far-hill residual
//                      texture, lit vs shaded dirt and grass.
//   target-closeup.jpg stone base luminance (lit and shaded faces), crack
//                      coverage, wall azimuth split, corner shade.
//
// Hermetic: reads the read-only reference files from design/, decodes them
// in headless Chrome through a canvas (no node JPEG decoder, nothing
// downloaded). Prints one JSON object. Run from the sandbox folder:
//   node scripts/sample-reference.mjs
//
// Region coordinates are fractions of each image's width/height, picked by
// eye on the committed JPEGs; every region is a rectangle of averaged
// pixels so a few JPEG speckle pixels cannot move a number.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SANDBOX = path.resolve(import.meta.dirname, "..");
const REF_DIR = path.join(SANDBOX, "..", "..", "design", "references", "mineworld");

let puppeteer = null;
let loadError = null;
try {
  puppeteer = (await import("puppeteer-core")).default;
} catch (err) {
  loadError = err;
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  throw new Error("no Chrome binary found; set CHROME_PATH to one");
}

// Fractional rectangles [x0, y0, x1, y1] per image, named by what they cover.
const REGIONS = {
  "target-walk.jpg": {
    skyTop: [0.42, 0.02, 0.58, 0.1],
    skyMid: [0.42, 0.16, 0.58, 0.24],
    fogBand: [0.6, 0.3, 0.74, 0.36], // pale band just above the far ridge
    farHill: [0.78, 0.34, 0.92, 0.44], // far terraces through the haze
    grassLit: [0.3, 0.8, 0.5, 0.92],
    grassShade: [0.02, 0.6, 0.12, 0.7],
    dirtLit: [0.06, 0.4, 0.2, 0.52],
    dirtShade: [0.4, 0.5, 0.5, 0.6],
  },
  "target-closeup.jpg": {
    stoneLit: [0.37, 0.55, 0.48, 0.8], // lit face of the aimed pillar
    stoneShade: [0.52, 0.55, 0.65, 0.8], // shaded face of the same pillar
    stoneTopRight: [0.86, 0.08, 0.98, 0.24], // shaded block, upper right
    dirtWallLit: [0.6, 0.6, 0.9, 0.8],
    dirtWallShade: [0.05, 0.6, 0.25, 0.8],
    cornerSeam: [0.3, 0.6, 0.36, 0.8], // the inner corner between the walls
    grassCap: [0.3, 0.52, 0.6, 0.58],
    grassFloor: [0.3, 0.88, 0.6, 0.98],
  },
};

// In-page sampler: draws one image, averages every rectangle, returns the
// numbers with hue/saturation/value in the same convention the atlas tests
// use (hue degrees, sat = df/max, val = max/255).
function sampleInPage(src, regions) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const W = img.naturalWidth;
        const H = img.naturalHeight;
        const cv = document.createElement("canvas");
        cv.width = W;
        cv.height = H;
        const ctx = cv.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const out = { size: [W, H], regions: {} };
        for (const [name, [fx0, fy0, fx1, fy1]] of Object.entries(regions)) {
          const x0 = Math.round(fx0 * W), y0 = Math.round(fy0 * H);
          const rw = Math.max(1, Math.round((fx1 - fx0) * W));
          const rh = Math.max(1, Math.round((fy1 - fy0) * H));
          const d = ctx.getImageData(x0, y0, rw, rh).data;
          let r = 0, g = 0, b = 0, n = 0;
          const lums = [];
          for (let i = 0; i < d.length; i += 4) {
            r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
            lums.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
          }
          r /= n; g /= n; b /= n;
          const lum = lums.reduce((s, v) => s + v, 0) / n;
          const varr = lums.reduce((s, v) => s + (v - lum) * (v - lum), 0) / n;
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          const df = mx - mn || 1;
          const hue = mx === g ? 60 * ((b - r) / df + 2) : mx === r ? 60 * ((g - b) / df) : 60 * ((r - g) / df + 4);
          // Crack coverage on the stone faces: share of pixels sitting far
          // below the region's own median line — thin fine cracks keep this
          // small, thick black squiggles push it up.
          const sorted = [...lums].sort((a, b2) => a - b2);
          const med = sorted[Math.floor(sorted.length / 2)];
          const dark = lums.filter((v) => v < med * 0.78).length / n;
          out.regions[name] = {
            rgb: [Math.round(r), Math.round(g), Math.round(b)],
            lum: Math.round(lum),
            lumSd: Math.round(Math.sqrt(varr) * 10) / 10,
            hue: Math.round(hue),
            sat: Math.round((df / mx) * 100) / 100,
            val: Math.round((mx / 255) * 100) / 100,
            chroma: Math.round(df),
            darkShare: Math.round(dark * 100) / 100,
          };
        }
        resolve(out);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error("decode failed"));
    img.src = src;
  });
}

async function main() {
  if (!puppeteer) {
    console.error(`puppeteer-core unavailable (${loadError?.code ?? "unknown"}): the sampler runs in the dev worktree only`);
    process.exit(1);
  }
  const browser = await puppeteer.launch({
    executablePath: findChrome(),
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  try {
    const page = await browser.newPage();
    const result = {};
    for (const [file, regions] of Object.entries(REGIONS)) {
      const bytes = await readFile(path.join(REF_DIR, file));
      const src = `data:image/jpeg;base64,${bytes.toString("base64")}`;
      result[file] = await page.evaluate(sampleInPage, src, regions);
    }
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});