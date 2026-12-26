#!/usr/bin/env node
// The settings and help proof (ticket #288): the browser half of the
// acceptance criteria. Node has no DOM, so the panel behaviour, the
// persistence and the live bindings are proven here, from a real page: the
// driver serves the sandbox over a local port in the ticket's reserved range
// (8621..8630) and drives ONE named agent-browser session, and it cleans
// both up before exiting (root AGENTS.md, "Dev loop conventions").
//
// The claims, per the ticket:
//  1. the page boots on the start screen at the 1.6 reference aspect (the
//     proof's precondition: at 1280x800 the adaptive fov formula returns the
//     reference degrees exactly, so "camera fov 85" reads as 85);
//  2. Walk, the pause button and the pause-menu Settings entry open the
//     panel, and the menu hides behind it;
//  3. invert-Y on, FOV 85 and volume 0.3 apply live: the camera fov reads
//     85 through the debug hook, the audio master gain scales to 0.8 x 0.3
//     (a synthetic pointerdown builds the bed first — the audio proof's
//     pattern, since an untrusted .click() fires no pointerdown), the sound
//     toggle mutes the master to 0 and restores 0.24 through the same seam
//     (the review residue: a future edit to the applySettings ternary turns
//     this claim red), and the store holds all three;
//  4. after a reload the panel shows the stored values, the scene still
//     reflects them, state.reducedMotion is untouched, and the stored
//     volume scales the master gain once a gesture builds the bed;
//  5. Help (from the pause menu) lists the purpose line, P, C, Esc, F, the
//     [ and ] keys, the touch line and the credits;
//  6. a keyboard-only run: Enter opens the panel from the start-screen
//     entry, the arrow keys adjust the sensitivity range, Space toggles the
//     invert-Y checkbox, Esc closes the panel back to the start screen;
//  7. zero page errors and zero console errors; the session closes.
//
// Call economy: under load every eval costs seconds (the page's software-
// rendered frame loop starves the main thread), so each step batches into
// ONE eval that polls its conditions in-page — the capture plan's bounded
// retry pattern (eval awaits promises). Real keys ride only the keyboard-
// only run, which is the claim that needs them.
//
// Usage: settings-proof.mjs
import { createServer } from "node:http";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const sandbox = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.join(sandbox, "..", "..");
// The dispatch brief reserves this range for the ticket's servers; the
// first free port wins.
const PORT_FROM = 8621;
const PORT_TO = 8630;
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2", ".woff": "font/woff",
  ".ttf": "font/ttf",
};
// The in-page helpers every batched eval composes: wait polls a condition
// every 100 ms up to 20 s (the debug hook) or 10 s (a phase transition) and
// throws on timeout, so a wrong frame fails loudly instead of hanging.
const WAIT_HOOK = `const waitHook = async () => { const t0 = Date.now(); while (Date.now() - t0 < 20000) { if (window.__stillwaterDebug) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error("the debug hook never appeared"); };`;
const waitPhase = (phase, name) =>
  `const ${name} = async () => { const t0 = Date.now(); while (Date.now() - t0 < 10000) { if (window.__stillwaterDebug.getState().phase === "${phase}") return; await new Promise((r) => setTimeout(r, 50)); } throw new Error("phase ${phase} never arrived"); };`;
const waitPanel = (name) =>
  `const wq = async () => { const t0 = Date.now(); while (Date.now() - t0 < 10000) { if (window.__stillwaterDebug.getState().panel === "${name}") return; await new Promise((r) => setTimeout(r, 50)); } throw new Error("panel ${name} never opened"); };`;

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
    // A malformed percent-escape throws URIError; uncaught in the request
    // handler it takes the proof server down mid-run. Answer 400 instead.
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

const session = `settings-proof-${process.pid}`;
function browser(...cmd) {
  return new Promise((resolve, reject) => {
    execFile("agent-browser", ["--session", session, ...cmd], { encoding: "utf8", timeout: 90_000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`agent-browser ${cmd.join(" ")}: ${(stderr || stdout || err.message).trim()}`));
      else resolve(stdout.trim());
    });
  });
}
// The eval output is the JSON serialization of the returned value (objects
// included), so one parse serves objects and strings alike.
const evalJson = async (expr) => JSON.parse(await browser("eval", expr));

let closed = false;
function cleanup() {
  if (closed) return;
  closed = true;
  // Log the close result: a missed close can leave headless Chrome alive,
  // and the log is where the next reader looks.
  const close = spawnSync("agent-browser", ["--session", session, "close"], { encoding: "utf8", timeout: 30_000 });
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

  // 1. the boot state at the reference aspect. The session's profile is
  // ephemeral, so the store is empty: this is the first run.
  const boot = await evalJson(`(async () => { ${WAIT_HOOK} await waitHook();
    const s = window.__stillwaterDebug.getState();
    return { phase: s.phase, aspect: s.aspect, reducedMotion: s.reducedMotion,
      startUp: !document.getElementById("stillwater-start").hidden };
  })()`);
  expect("the page boots on the start screen at the 1.6 reference aspect",
    boot.phase === "start" && boot.startUp && Math.abs(boot.aspect - 1.6) < 0.01,
    JSON.stringify(boot));

  // 2. Walk, the pause button, and the pause-menu Settings entry.
  const opened = await evalJson(`(async () => { ${WAIT_HOOK} ${waitPhase("walking", "wWalk")} ${waitPhase("paused", "wPause")} ${waitPanel("settings")} await waitHook();
    window.dispatchEvent(new PointerEvent("pointerdown")); // the first gesture: the bed starts (audio-proof's pattern)
    document.getElementById("stillwater-walk").click();
    await wWalk();
    document.getElementById("stillwater-pause-button").click();
    await wPause();
    document.getElementById("stillwater-settings").click();
    await wq();
    return { panel: window.__stillwaterDebug.getState().panel,
      settingsUp: !document.getElementById("stillwater-settings-panel").hidden,
      pauseHidden: document.getElementById("stillwater-pause").hidden };
  })()`);
  expect("the pause-menu Settings entry opens the panel and hides the menu behind it",
    opened.panel === "settings" && opened.settingsUp && opened.pauseHidden,
    JSON.stringify(opened));

  // 3. the live effects: invert-Y on, FOV 85, volume 0.3, and the sound
  // toggle mutes and restores through the same setVolume seam (the #288
  // review residue: the applySettings ternary at scene.js is the wiring this
  // claim exists to guard).
  const live = await evalJson(`(() => {
    document.getElementById("stillwater-inverty").click();
    const fov = document.getElementById("stillwater-setting-fov");
    fov.value = "85"; fov.dispatchEvent(new Event("input", { bubbles: true }));
    const vol = document.getElementById("stillwater-setting-volume");
    vol.value = "0.3"; vol.dispatchEvent(new Event("input", { bubbles: true }));
    const sound = document.getElementById("stillwater-setting-sound");
    sound.click(); // off: the ternary routes setVolume(0) — the bed mutes
    const off = window.__stillwaterDebug.getState();
    const masterOff = off.audioMaster;
    const storedOff = off.settings.soundOn;
    sound.click(); // on: the stored volume returns
    const s = window.__stillwaterDebug.getState();
    return { fov: s.fov, master: s.audioMaster, masterOff, storedOff,
      storedSoundOn: s.settings.soundOn, stored: s.settings,
      inverty: document.getElementById("stillwater-inverty").checked };
  })()`);
  expect("invert-Y, FOV 85 and volume 0.3 apply live: camera fov 85, master gain 0.8 x 0.3, store holds them; sound off mutes to 0, on restores 0.24",
    live.inverty === true && Math.abs(live.fov - 85) < 0.01
    && Math.abs(live.master - 0.24) < 0.001
    && live.masterOff === 0 && live.storedOff === false && live.storedSoundOn === true
    && live.stored.invertY === true && live.stored.fov === 85 && live.stored.volume === 0.3,
    JSON.stringify(live));

  // 4. the reload: the stored values come back through the start-screen
  // entry, and the scene reflects them.
  await browser("reload");
  const stored = await evalJson(`(async () => { ${WAIT_HOOK} ${waitPanel("settings")} await waitHook();
    document.getElementById("stillwater-settings-start").click();
    await wq();
    const s = window.__stillwaterDebug.getState();
    return { panel: s.panel, startHidden: document.getElementById("stillwater-start").hidden,
      inverty: document.getElementById("stillwater-inverty").checked,
      fov: document.getElementById("stillwater-setting-fov").value,
      volume: document.getElementById("stillwater-setting-volume").value,
      sensitivity: document.getElementById("stillwater-setting-sensitivity").value,
      quality: document.getElementById("stillwater-setting-quality").value,
      sound: document.getElementById("stillwater-setting-sound").checked,
      reduced: document.getElementById("stillwater-setting-reducedmotion").checked,
      fovHook: s.fov, reducedHook: s.reducedMotion };
  })()`);
  expect("after a reload the panel shows the stored values and the scene reflects them",
    stored.panel === "settings" && stored.startHidden
    && stored.inverty === true && stored.fov === "85" && stored.volume === "0.3"
    && stored.sensitivity === "1" && stored.quality === "medium"
    && stored.sound === true && stored.reduced === boot.reducedMotion
    && Math.abs(stored.fovHook - 85) < 0.01 && stored.reducedHook === boot.reducedMotion,
    JSON.stringify(stored));
  // The master gain needs the bed graph: one synthetic gesture builds it at
  // the stored volume, 0.3.
  const master = await evalJson(`(async () => {
    window.dispatchEvent(new PointerEvent("pointerdown"));
    await new Promise((r) => setTimeout(r, 300));
    return window.__stillwaterDebug.getState().audioMaster;
  })()`);
  expect("the stored volume scales the audio master gain once a gesture builds the bed",
    Math.abs(master - 0.24) < 0.001, `master=${master}`);

  // 5. Help from the pause menu: the pinned copy, present as text.
  const help = await evalJson(`(async () => { ${WAIT_HOOK} ${waitPhase("walking", "wWalk")} ${waitPhase("paused", "wPause")} ${waitPanel("help")} await waitHook();
    document.getElementById("stillwater-settings-close").click(); // back to the start screen
    document.getElementById("stillwater-walk").click();
    await wWalk();
    document.getElementById("stillwater-pause-button").click();
    await wPause();
    document.getElementById("stillwater-help").click();
    await wq();
    return document.getElementById("stillwater-help-panel").textContent;
  })()`);
  const needles = [
    "A calm walk through a valley at dusk — there is no goal.",
    "P — photo mode", "C — saves", "Esc — opens the menu", "F — full screen",
    "[ and ] keys", "tap the pause button",
    "All visuals and sound are made in code. Three.js (MIT) renders the scene.",
  ];
  const missing = needles.filter((n) => !String(help).includes(n));
  expect("Help lists the purpose line, every control key, the touch line and the credits",
    missing.length === 0, missing.join(" | "));

  // 6. the keyboard-only run (fresh page: the start screen). The focus
  // calls are setup; every open, adjustment, toggle and close is a real key.
  await browser("reload");
  const kbBefore = await evalJson(`(async () => { ${WAIT_HOOK} await waitHook();
    return { panel: window.__stillwaterDebug.getState().panel,
      sens: document.getElementById("stillwater-setting-sensitivity").value,
      inv: document.getElementById("stillwater-inverty").checked };
  })()`);
  await browser("focus", "#stillwater-settings-start");
  await browser("press", "Enter");
  await browser("focus", "#stillwater-setting-sensitivity");
  await browser("press", "ArrowRight");
  await browser("press", "Tab"); // the next focusable is the invert-Y checkbox
  await browser("press", "Space");
  const kbAfter = await evalJson(`({ panel: window.__stillwaterDebug.getState().panel,
    sens: document.getElementById("stillwater-setting-sensitivity").value,
    inv: document.getElementById("stillwater-inverty").checked,
    focus: document.activeElement.id })`);
  await browser("press", "Escape");
  const kbClosed = await evalJson(`({ panel: window.__stillwaterDebug.getState().panel,
    startUp: !document.getElementById("stillwater-start").hidden })`);
  expect("a keyboard-only run adjusts a range, toggles the checkbox and closes with Esc",
    kbBefore.panel === null && kbAfter.panel === "settings"
    && kbAfter.sens !== kbBefore.sens && kbAfter.inv === !kbBefore.inv
    && kbAfter.focus === "stillwater-inverty"
    && kbClosed.panel === null && kbClosed.startUp,
    JSON.stringify({ kbBefore, kbAfter, kbClosed }));

  // 7. zero page errors, zero console errors.
  const pageErrors = (await browser("errors")).trim();
  expect("zero page errors", pageErrors === "", pageErrors);
  const consoleLines = (await browser("console")).split("\n").map((l) => l.trim()).filter(Boolean);
  const consoleErrors = consoleLines.filter((l) => l.startsWith("[error]"));
  expect("zero console errors", consoleErrors.length === 0, consoleErrors.join(" | "));

  console.log(failures ? "PROOF FAIL" : "PROOF PASS: the settings and help meet the ticket in a real browser");
  process.exitCode = failures ? 1 : 0;
} catch (err) {
  console.error(`settings-proof: ${err.message}`);
  process.exitCode = 1;
} finally {
  cleanup();
}
