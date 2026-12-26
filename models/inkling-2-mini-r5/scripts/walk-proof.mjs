#!/usr/bin/env node
// The walk proof (ticket #290): the functional proof from the user's
// side, re-runnable outside the gate. The gate suite tests/e2e.test.mjs
// carries the ticket's Playable clause inside the 90 s budget; this
// script is the fuller surface the dispatch names — WASD movement,
// mouse-look, the time SLIDER (the pause menu's real control, not the ]
// keys), photo mode with the exact chrome restore, the C save,
// pause/resume/restart (Resume as a real button click), Help/Settings
// interactions, reduced motion (the time change snaps without
// animation), settings persistence, and the clean console.
//
// Pattern: the proof scripts (settings-proof, audio-proof, tier-proof).
// The driver serves the repo over a local port in the ticket's reserved
// range (8621..8630) and drives ONE named agent-browser session; it
// cleans both up before exiting (root AGENTS.md, "Dev loop conventions").
// Call economy still applies — under a software renderer every frame
// costs seconds — so each batched eval polls its conditions in-page and
// returns diagnostics on timeout; real keys and clicks ride only the
// claims that need them.
//
// Usage: node scripts/walk-proof.mjs
import { createServer } from "node:http";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { register } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

// grass.js says `import ... from "three"`; the proof's hermetic pins
// resolve it through the locked vendor copy (tests/three-loader.mjs).
register(new URL("../tests/three-loader.mjs", import.meta.url).href, import.meta.url);
const { PLAYER_START } = await import("../stillwater/src/grass.js");
const { DAY_STOPS } = await import("../stillwater/src/time.js");
const { tokens } = await import("../stillwater/src/design/tokens.js");

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.join(sandbox, "..", "..");
const PORT_FROM = 8621;
const PORT_TO = 8630;
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml", ".webp": "image/webp",
};
const WAIT_HOOK = `const waitHook = async () => { const t0 = Date.now(); while (Date.now() - t0 < 15000) { if (window.__stillwaterDebug) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error("the debug hook never appeared"); };`;
const pollHead = (budgetMs) => `const t0 = Date.now(); while (Date.now() - t0 < ${budgetMs}) {`;

let failures = 0;
const expect = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failures++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

const server = createServer((req, res) => {
  let rel;
  try {
    rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
  } catch {
    res.writeHead(400).end("bad request uri");
    return;
  }
  let file = path.join(root, rel);
  if (path.relative(root, file).startsWith("..")) { res.writeHead(403).end(); return; }
  if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!existsSync(file)) { res.writeHead(404).end("not found"); return; }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
  res.end(readFileSync(file));
});

async function listenOnRange() {
  for (let port = PORT_FROM; port <= PORT_TO; port++) {
    const bound = await new Promise((resolve) => {
      const onError = () => { cleanupListeners(); resolve(false); };
      const onListening = () => { cleanupListeners(); resolve(true); };
      const cleanupListeners = () => {
        server.removeListener("error", onError);
        server.removeListener("listening", onListening);
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, "127.0.0.1");
    });
    if (bound) return port;
  }
  throw new Error(`no free port in ${PORT_FROM}..${PORT_TO}`);
}

const session = `walk-proof-${process.pid}`;
const BROWSER_ENV = { ...process.env, AGENT_BROWSER_DEFAULT_TIMEOUT: "120000" };
function browser(...cmd) {
  return new Promise((resolve, reject) => {
    execFile("agent-browser", ["--session", session, ...cmd],
      { encoding: "utf8", timeout: 150_000, env: BROWSER_ENV },
      (err, stdout, stderr) => {
        if (err) reject(new Error(`agent-browser ${cmd[0]}: ${(stderr || stdout || err.message).trim()}`));
        else resolve(stdout.trim());
      });
  });
}
const evalJson = async (expr) => {
  // One retry on a CDP timeout: under tenant load a renderer frame can
  // outlast the CLI's ~30 s CDP cap, and a repeated poll of settled state
  // is idempotent (the same retry the gate suite carries, ticket 290).
  for (let attempt = 0; ; attempt++) {
    try {
      return JSON.parse(await browser("eval", expr));
    } catch (err) {
      if (attempt === 0 && /CDP command timed out/.test(err.message)) {
        console.log("-- eval timed out on the CDP call; retrying once");
        continue;
      }
      throw err;
    }
  }
};

// The hit-test settle: a CLI click aims at the element's centre and
// agent-browser refuses a click the canvas covers, so a click on a panel
// control waits until the control is up AND is the top element at its own
// centre (measured 2026-12-26: a menu-internal click landed mid-opening
// and the agent read the canvas underneath).
const settleHit = (id) => evalJson(`(async () => { ${pollHead(10000)}
  const el = document.getElementById(${JSON.stringify(id)});
  if (el && !el.hidden) {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (hit === el || el.contains(hit)) return true;
  }
  await new Promise((r) => setTimeout(r, 100));
} return false; })()`);

// The click with retry: under renderer contention the agent's pre-click
// hit test can misreport the covering canvas; settle on the target and
// retry, bounded (measured 2026-12-26 across proof runs).
const clickSel = async (sel) => {
  for (let attempt = 0; ; attempt++) {
    try {
      return await browser("click", sel);
    } catch (err) {
      if (attempt < 2 && /covered by/.test(err.message)) {
        await settleHit(sel.slice(1));
        continue;
      }
      throw err;
    }
  }
};

let closed = false;
function cleanup() {
  if (closed) return;
  closed = true;
  const close = spawnSync("agent-browser", ["--session", session, "close"], { encoding: "utf8", timeout: 30_000, env: BROWSER_ENV });
  const detail = (close.stderr || close.stdout || "").trim();
  if (close.error || close.status !== 0) {
    console.error(`cleanup: agent-browser close failed: ${close.error?.message ?? `exit ${close.status}`} ${detail}`.trim());
  } else {
    console.log("cleanup: agent-browser session closed");
  }
  server.close();
  server.closeAllConnections?.();
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { cleanup(); process.exit(130); });

try {
  const port = await listenOnRange();
  const base = `http://127.0.0.1:${port}/${path.relative(root, sandbox).split(path.sep).join("/")}/stillwater/index.html`;
  console.log(`serving ${base}`);

  await browser("open", "about:blank");
  await browser("set", "viewport", "1280", "800");
  await browser("open", base);

  // 1. the boot state.
  const boot = await evalJson(`(async () => { ${WAIT_HOOK} await waitHook();
    // The start panel is frame-gated: wait for it to show before the Walk
    // click that follows, or the click lands on the covering canvas
    // (measured 2026-12-26 at a quiet load, same race the gate suite waits out).
    ${pollHead(10000)}
      if (!document.getElementById("stillwater-start").hidden) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const start = document.getElementById("stillwater-start");
    return { phase: window.__stillwaterDebug.getState().phase,
      startUp: !start.hidden,
      title: document.querySelector("#stillwater-start .title").textContent.trim(),
      subtitle: document.querySelector("#stillwater-start .subtitle").textContent.trim() };
  })()`);
  expect("the page boots on the start screen",
    boot.phase === "start" && boot.startUp && boot.title === "Stillwater"
    && boot.subtitle === "Walk the valley",
    JSON.stringify(boot));

  // 2. the real Walk click.
  await clickSel("#stillwater-walk");
  const walked = await evalJson(`(async () => { ${pollHead(15000)}
    const s = window.__stillwaterDebug.getState();
    const hint = document.getElementById("stillwater-hint");
    const btn = document.getElementById("stillwater-pause-button");
    if (s.phase === "walking" && !hint.hidden && !btn.hidden) {
      return { phase: s.phase, hintShown: true, pauseButtonShown: true };
    }
    await new Promise((r) => setTimeout(r, 100));
  } return { phase: window.__stillwaterDebug.getState().phase, timedOut: true }; })()`);
  expect("Walk turns the phase, shows the hint and the touch pause button",
    walked.phase === "walking" && walked.hintShown === true && walked.pauseButtonShown === true,
    JSON.stringify(walked));

  // 3. WASD, mouse-look and the "]" keys — one frame window, three claims.
  const before = await evalJson(`(() => { const s = window.__stillwaterDebug.getState();
    return { x: s.walk.x, z: s.walk.z, yaw: s.walk.yaw, sun: s.sample.sunElevation, target: s.target };
  })()`);
  // The held W rides a synthetic keydown on window, the element the
  // walker's own listener sits on: agent-browser's keydown hold sends an
  // EMPTY event.code (measured 2026-12-26) and the walker samples
  // MOVE_KEYS[event.code] per frame, so a trusted hold never reaches the
  // sampler; a full press releases between frames and is sampled by none.
  await evalJson(`(() => { window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW", key: "w", bubbles: true })); return true; })()`);
  await browser("mouse", "move", "640", "400");
  await browser("mouse", "down", "left");
  await browser("mouse", "move", "790", "410");
  await browser("mouse", "up", "left");
  await browser("press", "]");
  await browser("press", "]");
  const after = await evalJson(`(async () => { ${pollHead(18000)}
    const s = window.__stillwaterDebug.getState();
    const moved = Math.hypot(s.walk.x - ${before.x}, s.walk.z - ${before.z}) > 0.05;
    const looked = Math.abs(s.walk.yaw - ${before.yaw}) > 1e-4;
    const skyChanged = Math.abs(s.sample.sunElevation - ${before.sun}) > 1e-9;
    if (moved && looked && skyChanged) {
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW", key: "w", bubbles: true }));
      return { moved, looked, skyChanged, target: s.target, time: s.time,
        walkedMetres: Math.hypot(s.walk.x - ${before.x}, s.walk.z - ${before.z}) };
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  const s = window.__stillwaterDebug.getState();
  window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW", key: "w", bubbles: true }));
  return { timedOut: true, moved: Math.hypot(s.walk.x - ${before.x}, s.walk.z - ${before.z}) > 0.05,
    looked: Math.abs(s.walk.yaw - ${before.yaw}) > 1e-4,
    skyChanged: Math.abs(s.sample.sunElevation - ${before.sun}) > 1e-9 };
  })()`);
  expect("WASD walks, the mouse drag looks, and the ] keys step the time (the sampled sky follows)",
    after.moved === true && after.looked === true && after.skyChanged === true
    && Math.abs(after.target - (before.target + 2 * tokens.timeControl.keyStep)) < 1e-9,
    JSON.stringify({ before, after }));
  console.log(`--   walked ${after.walkedMetres?.toFixed(2) ?? "?"} m on the held W`);

  // 4. the time SLIDER: a real control in the pause menu.
  await browser("press", "Escape");
  const sliderBefore = await evalJson(`(async () => { ${pollHead(15000)}
    const s = window.__stillwaterDebug.getState();
    if (s.phase === "paused") return { target: s.target, slider: document.getElementById("time-of-day").value };
    await new Promise((r) => setTimeout(r, 100));
  } return { timedOut: true }; })()`);
  await browser("focus", "#time-of-day");
  await browser("press", "ArrowRight");
  await browser("press", "ArrowRight");
  const sliderAfter = await evalJson(`(() => { const s = window.__stillwaterDebug.getState();
    return { target: s.target, slider: document.getElementById("time-of-day").value };
  })()`);
  expect("the pause-menu time slider steps the target through a real control (arrow keys)",
    !sliderBefore.timedOut && !sliderAfter.timedOut
    && Math.abs(Number(sliderAfter.slider) - Number(sliderBefore.slider) - 2 * tokens.timeControl.step) < 1e-6
    && Math.abs(sliderAfter.target - (sliderBefore.target + 2 * tokens.timeControl.step)) < 1e-6,
    JSON.stringify({ sliderBefore, sliderAfter }));
  await browser("press", "Escape"); // back to the walk

  // 5. photo mode: P hides the chrome, P again restores it EXACTLY.
  const chromeBefore = await evalJson(`(() => ({
    hint: document.getElementById("stillwater-hint").hidden,
    pauseButton: document.getElementById("stillwater-pause-button").hidden,
  }))()`);
  await browser("press", "p");
  const photoOn = await evalJson(`(() => { const s = window.__stillwaterDebug.getState();
    const nodes = Array.from(document.querySelectorAll("[data-chrome]"));
    return { photoMode: s.photoMode, count: nodes.length, allHidden: nodes.every((el) => el.hidden) };
  })()`);
  await browser("press", "p");
  const photoOff = await evalJson(`(() => { const s = window.__stillwaterDebug.getState();
    return { photoMode: s.photoMode,
      hint: document.getElementById("stillwater-hint").hidden,
      pauseButton: document.getElementById("stillwater-pause-button").hidden };
  })()`);
  expect("P hides every data-chrome element and P again restores each element's exact state",
    photoOn.photoMode === true && photoOn.allHidden === true && photoOn.count === 2
    && photoOff.photoMode === false
    && photoOff.hint === chromeBefore.hint && photoOff.pauseButton === chromeBefore.pauseButton,
    JSON.stringify({ chromeBefore, photoOn, photoOff }));

  // 6. the C save: a real PNG blob with the PNG magic.
  await browser("press", "c");
  const photo = await evalJson(`(async () => { ${pollHead(18000)}
    const info = window.__stillwaterDebug.lastPhoto();
    if (info) {
      const blob = window.__stillwaterDebug.lastPhotoBlob();
      const buf = new Uint8Array(await blob.arrayBuffer());
      const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
      return { info, blobSize: blob.size, magic: sig.every((b, i) => buf[i] === b) };
    }
    await new Promise((r) => setTimeout(r, 100));
  } return { timedOut: true }; })()`);
  expect("C saves the view: image/png, size above zero, PNG magic, the first save number",
    !!photo.info && photo.info.type === "image/png" && photo.info.size > 0
    && photo.blobSize > 0 && photo.magic === true && photo.info.name === "stillwater-1.png",
    JSON.stringify(photo));

  // 7. pause, Resume (a real button), pause again, Restart.
  await browser("press", "Escape");
  const paused = await evalJson(`(async () => { ${pollHead(15000)}
    const s = window.__stillwaterDebug.getState();
    if (s.phase === "paused") return { phase: s.phase };
    await new Promise((r) => setTimeout(r, 100));
  } return { timedOut: true }; })()`);
  await clickSel("#stillwater-resume");
  const resumed = await evalJson(`(async () => { ${pollHead(15000)}
    const s = window.__stillwaterDebug.getState();
    if (s.phase === "walking") return { phase: s.phase };
    await new Promise((r) => setTimeout(r, 100));
  } return { phase: window.__stillwaterDebug.getState().phase, timedOut: true }; })()`);
  await browser("press", "Escape");
  await evalJson(`(async () => { ${pollHead(15000)}
    const s = window.__stillwaterDebug.getState();
    if (s.phase === "paused") return true;
    await new Promise((r) => setTimeout(r, 100));
  } return false; })()`);
  await evalJson(`(() => { window.__proofMarker = true; return true; })()`);
  await clickSel("#stillwater-restart");
  const restarted = await evalJson(`(async () => { ${pollHead(15000)}
    const s = window.__stillwaterDebug.getState();
    if (s.phase === "start") {
      return { phase: s.phase, startUp: !document.getElementById("stillwater-start").hidden,
        markerSurvived: window.__proofMarker === true,
        x: s.walk.x, z: s.walk.z,
        eyeWithin: Math.abs(s.camera.y - window.__stillwaterDebug.expectedEyeY()),
        time: s.time };
    }
    await new Promise((r) => setTimeout(r, 100));
  } return { timedOut: true }; })()`);
  const duskStop = DAY_STOPS.indexOf("dusk");
  expect("Esc pauses, Resume walks again, and Restart returns to the start screen with the boot pose and the dusk stop",
    paused.phase === "paused" && resumed.phase === "walking"
    && restarted.phase === "start" && restarted.startUp === true
    && restarted.markerSurvived === true
    && restarted.x === PLAYER_START.x && restarted.z === PLAYER_START.z
    && restarted.eyeWithin < 0.02 && restarted.time === duskStop,
    JSON.stringify({ paused, resumed, restarted }));

  // 8. Help and Settings from the start screen: the entries, the copy, the rows.
  await clickSel("#stillwater-help-start");
  const help = await evalJson(`(async () => { ${pollHead(15000)}
    const panel = document.getElementById("stillwater-help-panel");
    if (!panel.hidden) {
      const text = panel.textContent;
      return { up: true, startHidden: document.getElementById("stillwater-start").hidden,
        hasPurpose: text.includes("there is no goal"),
        hasKeys: text.includes("P") && text.includes("C") && text.includes("Esc") && text.includes("F"),
        hasCredits: text.includes("made in code") };
    }
    await new Promise((r) => setTimeout(r, 100));
  } return { up: false }; })()`);
  expect("Help opens from the start screen with the purpose line, the keys and the credits",
    help.up === true && help.startHidden === true && help.hasPurpose
    && help.hasKeys && help.hasCredits,
    JSON.stringify(help));
  await browser("press", "Escape");
  await clickSel("#stillwater-settings-start");
  const settings = await evalJson(`(async () => { ${pollHead(15000)}
    const panel = document.getElementById("stillwater-settings-panel");
    if (!panel.hidden) {
      const ids = ["stillwater-setting-sensitivity", "stillwater-inverty", "stillwater-setting-fov",
        "stillwater-setting-quality", "stillwater-setting-volume", "stillwater-setting-sound",
        "stillwater-setting-reducedmotion"];
      return { up: true, rows: ids.every((id) => !!document.getElementById(id)) };
    }
    await new Promise((r) => setTimeout(r, 100));
  } return { up: false }; })()`);
  expect("Settings opens from the start screen with all seven labelled rows",
    settings.up === true && settings.rows === true,
    JSON.stringify(settings));
  // A real interaction: the sound checkbox toggles the store live.
  await clickSel("#stillwater-setting-sound");
  const sound = await evalJson(`(() => { const s = window.__stillwaterDebug.getState();
    return { checked: document.getElementById("stillwater-setting-sound").checked, stored: s.settings.soundOn };
  })()`);
  expect("the sound checkbox toggles the store live",
    sound.checked === false && sound.stored === false,
    JSON.stringify(sound));
  await clickSel("#stillwater-setting-sound"); // back on
  await browser("press", "Escape");

  // 9. reduced motion: the checkbox, then the time change SNAPS without animation.
  await clickSel("#stillwater-settings-start");
  await evalJson(`(async () => { ${pollHead(15000)}
    if (!document.getElementById("stillwater-settings-panel").hidden) return true;
    await new Promise((r) => setTimeout(r, 100));
  } return false; })()`);
  await clickSel("#stillwater-setting-reducedmotion");
  const reduced = await evalJson(`(() => { const s = window.__stillwaterDebug.getState();
    return { checked: document.getElementById("stillwater-setting-reducedmotion").checked,
      flag: s.reducedMotion, stored: s.settings.reducedMotion };
  })()`);
  expect("the reduced-motion checkbox drives the shared flag and the store",
    reduced.checked === true && reduced.flag === true && reduced.stored === true,
    JSON.stringify(reduced));
  await browser("press", "Escape"); // close Settings back to the start screen
  await clickSel("#stillwater-walk");
  await evalJson(`(async () => { ${pollHead(15000)}
    if (window.__stillwaterDebug.getState().phase === "walking") return true;
    await new Promise((r) => setTimeout(r, 100));
  } return false; })()`);
  const snapBefore = await evalJson(`window.__stillwaterDebug.getState().time`);
  await browser("press", "]");
  const snapped = await evalJson(`(async () => { ${pollHead(18000)}
    const s = window.__stillwaterDebug.getState();
    if (s.time !== ${snapBefore}) {
      return { changed: true, time: s.time, target: s.target, snapped: Math.abs(s.time - s.target) < 1e-9 };
    }
    await new Promise((r) => setTimeout(r, 50));
  } return { changed: false }; })()`);
  expect("with reduced motion on, one ] press moves the time to the target without animation",
    snapped.changed === true && snapped.snapped === true
    && Math.abs(snapped.target - (snapBefore + tokens.timeControl.keyStep)) < 1e-9,
    JSON.stringify({ snapBefore, snapped }));

  // 10. persistence: invert-Y across a reload.
  await browser("press", "Escape"); // pause opens over the walk
  await clickSel("#stillwater-settings");
  await evalJson(`(async () => { ${pollHead(15000)}
    if (!document.getElementById("stillwater-settings-panel").hidden) return true;
    await new Promise((r) => setTimeout(r, 100));
  } return false; })()`);
  await clickSel("#stillwater-inverty");
  const stored = await evalJson(`(() => { const s = window.__stillwaterDebug.getState();
    return { stored: s.settings.invertY, raw: localStorage.getItem("stillwater.settings.v1") };
  })()`);
  expect("invert-Y toggles and persists under the pinned key",
    stored.stored === true && typeof stored.raw === "string" && stored.raw.includes('"invertY":true'),
    JSON.stringify(stored));
  await browser("reload");
  const restored = await evalJson(`(async () => { ${WAIT_HOOK} await waitHook();
    ${pollHead(18000)}
      const s = window.__stillwaterDebug.getState();
      if (s.walk.invertY === true) {
        return { checked: document.getElementById("stillwater-inverty").checked,
          stored: s.settings.invertY, applied: s.walk.invertY };
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    const s = window.__stillwaterDebug.getState();
    return { timedOut: true, checked: document.getElementById("stillwater-inverty").checked,
      stored: s.settings.invertY, applied: s.walk.invertY };
  })()`);
  expect("after the reload invert-Y is restored and applied",
    !restored.timedOut && restored.checked === true && restored.stored === true
    && restored.applied === true,
    JSON.stringify(restored));

  // 11. the clean console.
  const pageErrors = (await browser("errors")).trim();
  expect("zero page errors", pageErrors === "", pageErrors);
  const consoleErrors = (await browser("console")).split("\n")
    .map((l) => l.trim()).filter((l) => l.startsWith("[error]"));
  expect("zero console errors", consoleErrors.length === 0, consoleErrors.join(" | "));

  console.log(failures ? "PROOF FAIL" : "PROOF PASS: the walk meets the ticket from the user's side");
  process.exitCode = failures ? 1 : 0;
} catch (err) {
  console.error(`walk-proof: ${err.message}`);
  process.exitCode = 1;
} finally {
  cleanup();
}