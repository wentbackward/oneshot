// world-harness.mjs — the shared browser harness for the two world test
// files (ticket #304, review finding 9). One static server on an ephemeral
// port, one headless Chrome, one page. The suite is split in two so each
// file stays well under the gate's 300 s per-file cap: world.test.mjs checks
// the world data, world-session.test.mjs checks the session behaviours
// (viewport changes, get/set, reload). Hermetic: nothing is downloaded at
// run time; the Chrome binary is the system one.
//
// Not a test file: the gate runs tests/*.test.mjs only.

import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

// The gate runs a clean checkout: no node_modules anywhere, and the gate
// installs nothing (ticket #304 fix round). puppeteer-core exists only in
// the dev worktree's uncommitted node_modules, so the import is dynamic
// and guarded: where it cannot resolve, BROWSER_SKIP_REASON tells the
// browser test files to skip instead of killing the gate's test loop with
// ERR_MODULE_NOT_FOUND.
let puppeteer = null;
let puppeteerLoadError = null;
try {
  puppeteer = (await import("puppeteer-core")).default;
} catch (err) {
  puppeteerLoadError = err;
}

export const BROWSER_SKIP_REASON = puppeteer
  ? false
  : `puppeteer-core unavailable (${puppeteerLoadError?.code ?? "unknown"}): browser tests run in the dev worktree only; the gate checkout installs nothing`;

const SANDBOX = path.resolve(import.meta.dirname, "..");
export const PAGE = "/mineworld/index.html";
export const READY_TIMEOUT_MS = 45_000;
export const FRAME_TIMEOUT_MS = 20_000;
// The shell's asynchronous settles (ticket #310, the review-319 carry):
// full screen transitions, phase switches and the pointer lock all land
// asynchronously. The suites name these budgets here instead of scattering
// bare numbers through the proofs.
export const FULLSCREEN_TIMEOUT_MS = 8_000;
export const PHASE_TIMEOUT_MS = 10_000;
export const LOCK_TIMEOUT_MS = 2_500;

// Waits for the simulation's phase to reach `want` — the signal the product
// exposes for "the world is running" (ticket #328). Polls on a 50 ms
// interval, never a single read: the Enter-on-New-world proof read the
// phase once right after the seed flipped and caught a stale "paused"
// under load (review-326 measured 3 fails in 7 runs at that read). Bounded;
// rejects on timeout — a phase that never arrives is a failure, not a wait.
export async function waitForPhase(page, want, timeoutMs = PHASE_TIMEOUT_MS) {
  await page.waitForFunction(
    (w) => window.mineworld.phase === w,
    { timeout: timeoutMs, polling: 50 },
    want,
  );
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return assert.fail("no Chrome binary found; set CHROME_PATH to one");
}

// Injected into the page after every load (it defines the sampling helpers
// on window; page.evaluate transfers function source only, so each helper
// is self-contained).
export function installSamplers() {
  window.__stackAt = function (x, z) {
    const mw = window.mineworld;
    let height = 0;
    while (height < 64 && mw.get(x, height, z) !== "air") height++;
    const stack = [];
    for (let y = 0; y < height; y++) stack.push(mw.get(x, y, z));
    return { height, stack };
  };
  window.__sampleColumns = function (step) {
    const columns = [];
    for (let z = 0; z < 96; z += step) {
      for (let x = 0; x < 96; x += step) {
        columns.push({ x, z, ...window.__stackAt(x, z) });
      }
    }
    return columns;
  };
  window.__rimRingColumns = function () {
    const columns = [];
    for (let z = 0; z < 96; z++) {
      for (let x = 0; x < 96; x++) {
        const d = Math.min(x, z, 95 - x, 95 - z);
        if (d < 4) columns.push({ x, z, ...window.__stackAt(x, z) });
      }
    }
    return columns;
  };
  // Frame census helpers (ticket 304 review round 2): render and read the
  // pixels in one task, so the drawing buffer is still valid. withPost false
  // skips the composer: the post chain only blooms and vignettes, so face,
  // fog and shadow censuses are unaffected and much faster.
  window.__grab = function (withPost = true) {
    const st = window.mineworld.stage;
    if (withPost) st.composer.render();
    else st.renderer.render(st.scene, st.camera);
    const gl = st.renderer.getContext();
    const W = gl.drawingBufferWidth;
    const H = gl.drawingBufferHeight;
    const buf = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    return { W, H, buf };
  };
  window.__px = function (f, x, y) {
    const yy = f.H - 1 - y;
    const i = (yy * f.W + x) * 4;
    return [f.buf[i], f.buf[i + 1], f.buf[i + 2]];
  };
  window.__patch = function (f, wx, wy, wz, r = 2) {
    const cam = window.mineworld.stage.camera;
    const m = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse);
    const e = m.elements;
    const cw = e[3] * wx + e[7] * wy + e[11] * wz + e[15];
    const cx = e[0] * wx + e[4] * wy + e[8] * wz + e[12];
    const cy = e[1] * wx + e[5] * wy + e[9] * wz + e[13];
    const sx = Math.round((cx / cw * 0.5 + 0.5) * f.W);
    const sy = Math.round((1 - (cy / cw * 0.5 + 0.5)) * f.H);
    let n = 0, rSum = 0, gSum = 0, bSum = 0;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = sx + dx, y = sy + dy;
        if (x < 0 || y < 0 || x >= f.W || y >= f.H) continue;
        const [pr, pg, pb] = window.__px(f, x, y);
        rSum += pr; gSum += pg; bSum += pb; n++;
      }
    }
    return n ? [rSum / n, gSum / n, bSum / n] : null;
  };
  // Line of sight from the stage camera to a world point, through cell
  // centres: a census point behind a terrace samples the wrong surface.
  window.__losClear = function (point) {
    const mw = window.mineworld;
    const cam = mw.stage.camera.position;
    for (let t = 0.05; t < 0.86; t += 0.02) {
      const px = cam.x + (point[0] - cam.x) * t;
      const py = cam.y + (point[1] - cam.y) * t;
      const pz = cam.z + (point[2] - cam.z) * t;
      if (mw.get(Math.floor(px), Math.floor(py), Math.floor(pz)) !== "air") return false;
    }
    return true;
  };
  // Independent recount of the culling rule: a block enters an instanced
  // mesh only when at least one of its six faces is open to air.
  window.__cullAudit = function () {
    const mw = window.mineworld;
    const solid = (x, y, z) => mw.get(x, y, z) !== "air";
    const count = { grass: 0, dirt: 0, stone: 0 };
    const exposed = { grass: 0, dirt: 0, stone: 0 };
    let total = 0;
    for (let y = 0; y < 64; y++) {
      for (let z = 0; z < 96; z++) {
        for (let x = 0; x < 96; x++) {
          const type = mw.get(x, y, z);
          if (type === "air") continue;
          total++;
          count[type]++;
          const open =
            !solid(x + 1, y, z) || !solid(x - 1, y, z) ||
            !solid(x, y + 1, z) || !solid(x, y - 1, z) ||
            !solid(x, y, z + 1) || !solid(x, y, z - 1);
          if (open) exposed[type]++;
        }
      }
    }
    return { total, count, exposed, stats: mw.stats() };
  };
}

// Starts server + browser + page and returns the session handles. The
// caller drives openWorld()/close() and owns the page.
export async function createWorldSession({ width = 900, height = 540 } = {}) {
  assert.ok(puppeteer, BROWSER_SKIP_REASON);
  const consoleErrors = [];
  const pageErrors = [];

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const file = path.join(SANDBOX, path.normalize(url.pathname));
    if (!file.startsWith(SANDBOX)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const browser = await puppeteer.launch({
    executablePath: findChrome(),
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--hide-scrollbars",
    ],
  });
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  const session = {
    baseUrl,
    page,
    browser,
    consoleErrors,
    pageErrors,
    async openWorld({ presentation = true } = {}) {
      await page.goto(baseUrl + PAGE, { waitUntil: "load", timeout: 30_000 });
      await page.waitForFunction("window.mineworld && window.mineworld.ready === true", {
        timeout: READY_TIMEOUT_MS,
      });
      // Simulation-only suites skip the composer render BEFORE the frame
      // wait: the frame loop, physics, input and hooks keep running, and
      // frames() advances at the rAF rate instead of the ~0.3 fps software
      // GL render rate (ticket #305, review round 1 should-fix 2: the
      // fixed wait must not eat the gate budget).
      if (!presentation) {
        await page.evaluate(() => window.mineworld.setPresentation(false));
      }
      await page.waitForFunction("window.mineworld.frames() >= 2", { timeout: FRAME_TIMEOUT_MS });
      await page.evaluate(installSamplers);
    },
    // Enters the world through the real start screen (ticket 306): clicks
    // the Play button and waits for the phase flip. Suites that drive the
    // simulation call this before any input proof: frozen means physics,
    // input and look wait for Play (the render loop keeps drawing behind
    // the start screen, which the ticket allows).
    async play() {
      await page.waitForSelector("#play", { visible: true, timeout: 10_000 });
      await page.click("#play");
      await page.waitForFunction(
        () => window.mineworld && window.mineworld.phase === "playing",
        { timeout: PHASE_TIMEOUT_MS, polling: 50 },
      );
    },
    async reloadWorld({ presentation = true } = {}) {
      await page.reload({ waitUntil: "load", timeout: 30_000 });
      await page.waitForFunction("window.mineworld && window.mineworld.ready === true", {
        timeout: READY_TIMEOUT_MS,
      });
      // Same deal as openWorld: shell-only suites reload with the
      // composer off, so the frame wait runs at the rAF rate instead of
      // the ~0.3 fps software GL render rate (ticket #306, code review
      // should-fix 1: the reduced-motion second run was paying composer
      // frames for shell-only proofs).
      if (!presentation) {
        await page.evaluate(() => window.mineworld.setPresentation(false));
      }
      await page.waitForFunction("window.mineworld.frames() >= 2", { timeout: FRAME_TIMEOUT_MS });
      await page.evaluate(installSamplers);
    },
    async close() {
      // Teardown races under load surface as puppeteer dispose crashes;
      // they must not fail an otherwise green run (the gate wraps each
      // file in timeout 300 and reads the exit code).
      try {
        // Stop the frame loop first: closing the browser mid-frame is the
        // race the dispose crash comes from.
        await page.evaluate(() => {
          const st = window.mineworld && window.mineworld.stage;
          if (st) st.renderer.setAnimationLoop(null);
        });
      } catch { /* the page may already be gone */ }
      try {
        if (browser) await browser.close();
      } catch { /* teardown noise only */ }
      try {
        server.close();
        server.closeAllConnections?.();
      } catch { /* teardown noise only */ }
    },
  };
  return session;
}
