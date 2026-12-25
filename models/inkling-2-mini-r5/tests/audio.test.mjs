#!/usr/bin/env node
// ================================================================
// Tests — the sound bed made in code (ticket #285, PRD "Sound" row).
//
// The product module (stillwater/src/audio.js) is pure ES: the DOM
// surfaces and the AudioContext factory arrive as arguments, so this
// suite drives the whole bed with a FAKE RECORDING AUDIO CONTEXT —
// no browser, no sound card, no network (sound.md's test recipe:
// "record the calls on a fake audio context"). Node has no
// OfflineAudioContext; the offline render proof lives in the browser
// block (scripts/audio-proof.mjs), not here.
//
// Pins, per the ticket's acceptance criteria:
//  1. no context and no node exists before the first gesture;
//  2. the first pointerdown builds the bed once, however many gestures
//     follow (the listeners are once-bound and the start idempotent);
//  3. a keydown alone also starts the bed;
//  4. the master gain sits at soundLevels.master · the default volume;
//  5. the master routes through the DynamicsCompressor to the
//     destination (sound.md's mix);
//  6. the wind source loops a generated noise buffer of the token
//     length (2 s, filled, in [-1, 1]);
//  7. one low-pass filter carries the wind, fed by an LFO on its
//     frequency AND on the wind gain (the gusts);
//  8. the wind gain sits at soundLevels.wind · volume · the breathing
//     midpoint (the 0.7–1.0 band's centre);
//  9. setVolume scales the master and the wind gains — the breathing
//     depth keeps the exact 0.7–1.0 sweep — and clamps to 0..1, before
//     and after the gesture alike;
// 10. a dawn chirp ramps 0.0001 → the bird peak (≤ 0.10) → 0.0001 on a
//     note within 1 % of birdScaleHz, 2–3 blips, stop at or past the
//     ramp end;
// 11. the envelope bounds hold at the busy rng extreme (3 blips, the
//     20 ms attack cap, the 300 ms decay cap);
// 12. no chirp is scheduled while the sampled time sits outside the
//     bird band (noon t = 1 reads OUT — the acceptance pin);
// 13. the band check is half-open and wrap-aware (start > end crosses
//     the day seam; t normalises onto the [0, 4) circle);
// 14. pause() suspends the context and blocks the scheduler; resume()
//     restarts both;
// 15. visibilitychange hidden suspends the context and visible resumes
//     it (STANDARDS §4.3);
// 16. the bed restarts when the walk closes the pause episode: click,
//     Esc, W leaves it running, and one episode emits one resume (the
//     review's failure scenario 1);
// 17. an Esc-first gesture builds the bed suspended, never running, and
//     the walk resume lifts it (the review's failure scenario 2).
//
// Hermetic: one pure module plus the token file. No network.
// Run: node tests/audio.test.mjs
// ================================================================
import { createAudio, withinBand, RAMP_FLOOR } from "../stillwater/src/audio.js";
import { createWalkControls, PAUSE_EVENT, RESUME_EVENT } from "../stillwater/src/controls.js";
import { tokens } from "../stillwater/src/design/tokens.js";

let failed = 0;
const check = (name, ok, detail = "") => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failed++;
    console.error(`FAIL ${name} ${detail}`);
  }
};

// --- the doubles ------------------------------------------------------------

// An event bus with real `once` semantics, standing in for window or
// document (the controls suite uses the same shape).
const makeSurface = () => {
  const listeners = [];
  return {
    addEventListener(type, fn, options) {
      listeners.push({ type, fn, once: Boolean(options && options.once) });
    },
    removeEventListener(type, fn) {
      const i = listeners.findIndex((l) => l.type === type && l.fn === fn);
      if (i >= 0) listeners.splice(i, 1);
    },
    dispatchEvent(event) {
      const due = listeners.filter((l) => l.type === event.type);
      for (const l of due) {
        if (l.once) {
          const i = listeners.indexOf(l);
          if (i >= 0) listeners.splice(i, 1);
        }
        l.fn(event);
      }
      return true;
    },
  };
};

// A recording AudioParam: every scheduled op lands in `ops`, and the
// incoming edge list (`in`) records which nodes feed it.
const makeParam = (value) => ({
  _param: true,
  value,
  ops: [],
  in: [],
  setValueAtTime(v, t) { this.ops.push({ method: "setValueAtTime", value: v, time: t }); this.value = v; return this; },
  exponentialRampToValueAtTime(v, t) { this.ops.push({ method: "exponentialRampToValueAtTime", value: v, time: t }); this.value = v; return this; },
  linearRampToValueAtTime(v, t) { this.ops.push({ method: "linearRampToValueAtTime", value: v, time: t }); this.value = v; return this; },
});

// The fake recording AudioContext: every node it creates is tracked in
// `nodes`, in creation order, with its outgoing connections and its
// params' recorded ops.
const makeFakeContext = () => {
  const track = (n) => { ctx.nodes.push(n); return n; };
  const makeNode = (kind) => ({
    kind,
    out: [],
    connect(target) {
      this.out.push(target);
      if (target && target._param) target.in.push(this);
      return target;
    },
  });
  const ctx = {
    nodes: [],
    sampleRate: 48000,
    currentTime: 0,
    suspends: 0,
    resumes: 0,
    destination: { kind: "destination", out: [], connect() {} },
    createBuffer(_channels, length, sampleRate) {
      const data = new Float32Array(length);
      return { length, sampleRate, getChannelData: () => data, _data: data };
    },
    createBufferSource() {
      const n = makeNode("buffersource");
      n.buffer = null;
      n.loop = false;
      n.starts = [];
      n.start = (t) => n.starts.push(t ?? 0);
      return track(n);
    },
    createBiquadFilter() {
      const n = makeNode("biquad");
      n.type = "";
      n.frequency = makeParam(350);
      n.gain = makeParam(0);
      n.Q = makeParam(1);
      return track(n);
    },
    createGain() {
      const n = makeNode("gain");
      n.gain = makeParam(1);
      return track(n);
    },
    createOscillator() {
      const n = makeNode("oscillator");
      n.type = "sine";
      n.frequency = makeParam(440);
      n.starts = [];
      n.stops = [];
      n.start = (t) => n.starts.push(t ?? 0);
      n.stop = (t) => n.stops.push(t ?? 0);
      return track(n);
    },
    createDynamicsCompressor() {
      const n = makeNode("compressor");
      n.threshold = makeParam(-24);
      n.knee = makeParam(30);
      n.ratio = makeParam(12);
      return track(n);
    },
    suspend() { ctx.suspends += 1; return Promise.resolve(); },
    resume() { ctx.resumes += 1; return Promise.resolve(); },
  };
  return ctx;
};

// A context factory that counts what it built.
const makeFactory = () => {
  const made = [];
  return {
    made,
    factory: () => { const c = makeFakeContext(); made.push(c); return c; },
  };
};

// A deterministic rng stand-in: `constant` pins one draw; `lcg` gives a
// varying stream (the noise buffer needs variation to prove it filled).
const constantRng = (v) => () => v;
const lcgRng = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

// The harness every check builds: fresh factory, surfaces, audio.
const makeRig = (rng = constantRng(0)) => {
  const { made, factory } = makeFactory();
  const window = makeSurface();
  const document = makeSurface();
  document.visibilityState = "visible";
  const audio = createAudio({ contextFactory: factory, window, document, random: rng });
  return { made, window, document, audio };
};

// BFS over the recorded graph: does any node reachable from `start`
// (through node connections only) reach `param`?
const reachesParam = (start, param) => {
  const seen = new Set();
  const stack = [start];
  while (stack.length) {
    const cur = stack.pop();
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const next of cur.out ?? []) {
      if (next === param) return true;
      if (next && next.out) stack.push(next);
    }
  }
  return false;
};

const gesture = (rig, type) => rig.window.dispatchEvent({ type });

// --- 1. silence before the first gesture ------------------------------------
{
  const rig = makeRig();
  check("no context and no node exists before the first gesture",
    rig.made.length === 0 && rig.audio.mode === "silent",
    `contexts=${rig.made.length} mode=${rig.audio.mode}`);
}

// --- 2. the first pointerdown builds the bed once ----------------------------
{
  const rig = makeRig(lcgRng(7));
  gesture(rig, "pointerdown");
  gesture(rig, "pointerdown");
  gesture(rig, "keydown");
  const ctx = rig.made[0];
  const counts = { gain: 0, biquad: 0, buffersource: 0, oscillator: 0, compressor: 0 };
  for (const n of ctx?.nodes ?? []) counts[n.kind] = (counts[n.kind] ?? 0) + 1;
  // The bed holds one gust LFO and four gains: master, wind, gust-to-filter,
  // gust-to-gain.
  check("the first pointerdown builds the bed once, however many gestures follow",
    rig.made.length === 1 && rig.audio.mode === "running"
      && counts.buffersource === 1 && counts.biquad === 1 && counts.compressor === 1
      && counts.oscillator === 1 && counts.gain === 4,
    `contexts=${rig.made.length} mode=${rig.audio.mode} counts=${JSON.stringify(counts)}`);
}

// --- 3. a keydown alone also starts the bed ----------------------------------
{
  const rig = makeRig(lcgRng(11));
  gesture(rig, "keydown");
  check("a keydown alone also starts the bed",
    rig.made.length === 1 && rig.audio.mode === "running",
    `contexts=${rig.made.length} mode=${rig.audio.mode}`);
}

// The shared post-gesture rig for the graph assertions (checks 4-8).
const graphRig = makeRig(lcgRng(3));
gesture(graphRig, "pointerdown");
const graphCtx = graphRig.made[0];
const byKind = (kind) => graphCtx.nodes.filter((n) => n.kind === kind);
const master = byKind("gain").find((n) => n.out.some((t) => t.kind === "compressor"));
const compressor = byKind("compressor")[0];
const windSource = byKind("buffersource")[0];
const windFilter = byKind("biquad")[0];
const windGain = byKind("gain").find((n) => n.out.includes(master));
const gustOsc = byKind("oscillator").find((n) => Math.abs(n.frequency.value - tokens.audio.gustRateHz) < 1e-9);
const breathMid = (tokens.audio.breathMin + tokens.audio.breathMax) / 2;
const windBase = tokens.soundLevels.wind * tokens.audio.defaultVolume * breathMid;

// --- 4. the master gain at boot ----------------------------------------------
check("the master gain sits at soundLevels.master times the default volume",
  master !== undefined && master.gain.value === tokens.soundLevels.master * tokens.audio.defaultVolume,
  `master=${master?.gain.value}`);

// --- 5. the mix route ----------------------------------------------------------
check("the master routes through the compressor to the destination",
  master !== undefined && compressor !== undefined
    && master.out.includes(compressor) && compressor.out.includes(graphCtx.destination),
  "master→compressor→destination broken");

// --- 6. the wind source ---------------------------------------------------------
{
  const data = windSource?.buffer?._data ?? new Float32Array(0);
  let min = Infinity;
  let max = -Infinity;
  let filled = data.length > 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (v < min) min = v;
    if (v > max) max = v;
    if (!Number.isFinite(v) || v < -1 || v > 1) filled = false;
  }
  const expectedLength = Math.round(graphCtx.sampleRate * tokens.audio.noiseSeconds);
  check("the wind source loops a generated noise buffer of the token length",
    windSource?.loop === true && data.length === expectedLength && filled && min < max,
    `loop=${windSource?.loop} length=${data.length} expected=${expectedLength} min=${min} max=${max}`);
}

// --- 7. the low-pass filter and the gust LFO -----------------------------------
{
  const lfoFeedsFilter = gustOsc !== undefined && reachesParam(gustOsc, windFilter?.frequency);
  const lfoFeedsWindGain = gustOsc !== undefined && windGain !== undefined && reachesParam(gustOsc, windGain.gain);
  check("one low-pass filter carries the wind, LFO-fed on frequency and gain",
    windFilter?.type === "lowpass"
      && Math.abs(windFilter.frequency.value - tokens.audio.windLowpassHz) < 1e-9
      && lfoFeedsFilter && lfoFeedsWindGain,
    `type=${windFilter?.type} cutoff=${windFilter?.frequency.value} lfoFilter=${lfoFeedsFilter} lfoGain=${lfoFeedsWindGain}`);
}

// --- 8. the wind gain base -------------------------------------------------------
check("the wind gain sits at the wind level times volume times the breathing mid",
  windGain !== undefined && Math.abs(windGain.gain.value - windBase) < 1e-12,
  `windGain=${windGain?.gain.value} expected=${windBase}`);

// --- 9. setVolume -----------------------------------------------------------------
{
  const rig = makeRig(lcgRng(5));
  rig.audio.setVolume(0.5);
  gesture(rig, "pointerdown");
  const ctx = rig.made[0];
  const gains = ctx.nodes.filter((n) => n.kind === "gain");
  const m = gains.find((n) => n.out.some((t) => t.kind === "compressor"));
  const w = gains.find((n) => n.out.includes(m));
  // A volume set BEFORE the gesture carries into the built graph.
  const scaledBefore = m.gain.value === tokens.soundLevels.master * 0.5
    && Math.abs(w.gain.value - tokens.soundLevels.wind * 0.5 * breathMid) < 1e-12;
  // The clamps at both ends.
  rig.audio.setVolume(1.5);
  const clampedHigh = m.gain.value === tokens.soundLevels.master;
  rig.audio.setVolume(-0.25);
  const clampedLow = m.gain.value === 0 && rig.audio.volume === 0;
  // A later setVolume rescales the live graph, the LFO depth included:
  // ONE gain feeds the wind gain, and the gust depth gain carries the
  // breathing half-span — base ± depth then sweeps exactly the token
  // 0.7–1.0 band, with no second depth node stacking onto it.
  rig.audio.setVolume(0.5);
  const gust = ctx.nodes.find((n) => n.kind === "oscillator"
    && Math.abs(n.frequency.value - tokens.audio.gustRateHz) < 1e-9);
  const depthNodes = w.gain.in.filter((n) => n.kind === "gain");
  // Nodes track outgoing edges only; the gust LFO's own out list names
  // its depth gain among them.
  const gustDepth = depthNodes.find((n) => gust.out.includes(n));
  const windUnit = tokens.soundLevels.wind * 0.5;
  const halfSpan = (tokens.audio.breathMax - tokens.audio.breathMin) / 2;
  const depthsOk = depthNodes.length === 1 && gustDepth !== undefined
    && Math.abs(gustDepth.gain.value - windUnit * halfSpan) < 1e-12
    && Math.abs((w.gain.value + gustDepth.gain.value) - windUnit * tokens.audio.breathMax) < 1e-12
    && Math.abs((w.gain.value - gustDepth.gain.value) - windUnit * tokens.audio.breathMin) < 1e-12;
  check("setVolume scales the master and the wind gains and clamps to 0..1",
    scaledBefore && clampedHigh && clampedLow && depthsOk,
    `scaledBefore=${scaledBefore} clampedHigh=${clampedHigh} clampedLow=${clampedLow} depthsOk=${depthsOk}`);
}

// --- 10. the dawn chirp shape (quiet rng extreme) --------------------------------
{
  const rig = makeRig(constantRng(0));
  gesture(rig, "pointerdown");
  const ctx = rig.made[0];
  rig.audio.update(tokens.audio.chirpIntervalMin, 0); // dawn, one full interval
  const notes = tokens.birdScaleHz;
  const chirpOscs = ctx.nodes.filter((n) => n.kind === "oscillator"
    && notes.some((f) => Math.abs(n.frequency.value - f) <= f * 0.01));
  const masterNode = ctx.nodes.filter((n) => n.kind === "gain")
    .find((n) => n.out.some((t) => t.kind === "compressor"));
  const envelopesOk = chirpOscs.length >= 2 && chirpOscs.length <= 3 && chirpOscs.every((osc) => {
    const env = osc.out.find((t) => t.kind === "gain");
    if (!env || !env.out.includes(masterNode)) return false;
    const ops = env.gain.ops;
    if (ops.length !== 3) return false;
    const [start, peak, end] = ops;
    const attack = peak.time - start.time;
    const decay = end.time - peak.time;
    return start.method === "setValueAtTime" && start.value === RAMP_FLOOR
      && peak.method === "exponentialRampToValueAtTime"
      && peak.value === tokens.soundLevels.birds && peak.value <= 0.10
      && end.method === "exponentialRampToValueAtTime" && end.value === RAMP_FLOOR
      && attack >= 0.005 && attack <= 0.02
      && decay > 0 && decay <= 0.3
      && osc.starts[0] === start.time && osc.stops[0] >= end.time;
  });
  check("a dawn chirp ramps 0.0001 to the bird peak and back on a scale note",
    rig.audio.chirpCount === 1 && envelopesOk,
    `chirps=${rig.audio.chirpCount} blips=${chirpOscs.length} envelopesOk=${envelopesOk}`);
}

// --- 11. the busy rng extreme: 3 blips inside the caps ------------------------------
{
  const rig = makeRig(constantRng(0.99));
  gesture(rig, "pointerdown");
  const ctx = rig.made[0];
  rig.audio.update(tokens.audio.chirpIntervalMax, 0);
  const notes = tokens.birdScaleHz;
  const chirpOscs = ctx.nodes.filter((n) => n.kind === "oscillator"
    && notes.some((f) => Math.abs(n.frequency.value - f) <= f * 0.01));
  const blipsOk = chirpOscs.length === tokens.audio.chirpBlipsMax;
  const boundsOk = chirpOscs.every((osc) => {
    const env = osc.out.find((t) => t.kind === "gain");
    const [start, peak, end] = env?.gain.ops ?? [];
    const attack = peak && peak.time - start.time;
    const decay = end && end.time - peak.time;
    return attack >= 0.005 && attack <= 0.02 && decay > 0 && decay <= 0.3;
  });
  // The blips of one chirp sit one token gap apart.
  let gapOk = true;
  for (let i = 1; i < chirpOscs.length; i++) {
    const prevEnv = chirpOscs[i - 1].out.find((t) => t.kind === "gain");
    const env = chirpOscs[i].out.find((t) => t.kind === "gain");
    const prevEnd = prevEnv?.gain.ops.at(-1)?.time;
    const nextStart = env?.gain.ops[0]?.time;
    const gap = nextStart - prevEnd;
    if (Math.abs(gap - tokens.audio.blipGapMs / 1000) > 1e-9) gapOk = false;
  }
  check("the chirp envelope bounds hold at the busy rng extreme (3 blips, 20 ms, 300 ms)",
    rig.audio.chirpCount === 1 && blipsOk && boundsOk && gapOk,
    `chirps=${rig.audio.chirpCount} blips=${chirpOscs.length} boundsOk=${boundsOk} gapOk=${gapOk}`);
}

// --- 12. the band gate at noon --------------------------------------------------------
{
  const rig = makeRig(constantRng(0));
  gesture(rig, "pointerdown");
  // Ten simulated seconds at noon: the acceptance pin says the counter
  // stays 0 (the band [0, 1) shuts at t = 1).
  rig.audio.update(10, 1);
  const noonSilent = rig.audio.chirpCount === 0;
  // Ten simulated seconds at dawn: the counter rises (every interval is
  // at most chirpIntervalMax < 10 s).
  rig.audio.update(10, 0);
  const dawnLoud = rig.audio.chirpCount >= 1;
  check("no chirp is scheduled while the sampled time sits outside the bird band",
    noonSilent && dawnLoud,
    `noonSilent=${noonSilent} chirpsAfterNoonAndDawn=${rig.audio.chirpCount}`);
}

// --- 13. the band check itself ----------------------------------------------------------
{
  const band = tokens.birdBand; // [0, 1] on the 0–4 day axis
  const wrapBand = [3.5, 0.5];
  const cases = [
    ["dawn t=0 is inside", withinBand(0, band), true],
    ["late morning t=0.999 is inside", withinBand(0.999, band), true],
    ["noon t=1 is outside (half-open)", withinBand(1, band), false],
    ["dusk t=2 is outside", withinBand(2, band), false],
    ["t past the seam wraps (4.5 -> 0.5)", withinBand(4.5, band), true],
    ["negative t wraps backwards (-0.5 -> 3.5)", withinBand(-0.5, band), false],
    ["a wrapped band admits t=3.9", withinBand(3.9, wrapBand), true],
    ["a wrapped band admits t=0.2", withinBand(0.2, wrapBand), true],
    ["a wrapped band shuts at t=2", withinBand(2, wrapBand), false],
  ];
  let allOk = true;
  const bad = [];
  for (const [name, got, want] of cases) {
    if (got !== want) { allOk = false; bad.push(`${name}: got ${got}`); }
  }
  check("the band check is half-open and wrap-aware", allOk, bad.join("; "));
}

// --- 14. pause and resume ---------------------------------------------------------------
{
  const rig = makeRig(constantRng(0));
  gesture(rig, "pointerdown");
  const ctx = rig.made[0];
  // start() itself resumes once (the autoplay-policy attempt), so every
  // assertion counts the DELTA, not the absolute.
  const suspendsBefore = ctx.suspends;
  rig.audio.pause();
  const pausedOk = ctx.suspends === suspendsBefore + 1 && rig.audio.mode === "suspended";
  rig.audio.update(10, 0); // the scheduler must stay shut while paused
  const blockedOk = rig.audio.chirpCount === 0;
  const resumesBefore = ctx.resumes;
  rig.audio.resume();
  const resumedOk = ctx.resumes === resumesBefore + 1 && rig.audio.mode === "running";
  rig.audio.update(tokens.audio.chirpIntervalMin, 0);
  const schedulesAgain = rig.audio.chirpCount === 1;
  check("pause() suspends the context and blocks the scheduler; resume() restarts it",
    pausedOk && blockedOk && resumedOk && schedulesAgain,
    `pausedOk=${pausedOk} blockedOk=${blockedOk} resumedOk=${resumedOk} schedulesAgain=${schedulesAgain}`);
}

// --- 15. the hidden tab --------------------------------------------------------------------
{
  const rig = makeRig(lcgRng(13));
  gesture(rig, "pointerdown");
  const ctx = rig.made[0];
  // start() itself resumes once (the autoplay-policy attempt), so the
  // hidden and visible clauses count DELTAS, not absolutes (test 14's
  // pattern): an absolute count cannot fail for a visibility bug.
  const suspendsBefore = ctx.suspends;
  const resumesBefore = ctx.resumes;
  rig.document.visibilityState = "hidden";
  rig.document.dispatchEvent({ type: "visibilitychange" });
  const hiddenOk = ctx.suspends === suspendsBefore + 1 && rig.audio.mode === "suspended";
  rig.document.visibilityState = "visible";
  rig.document.dispatchEvent({ type: "visibilitychange" });
  const visibleOk = ctx.resumes === resumesBefore + 1 && rig.audio.mode === "running";
  check("a hidden tab suspends the context and a visible tab resumes it",
    hiddenOk && visibleOk,
    `hiddenOk=${hiddenOk} visibleOk=${visibleOk}`);
}

// --- 16-17. the pause-resume seam (review #285 MF1) -------------------------------
// The real controls module wired exactly like scene.js: controls first, then
// audio, then the two event listeners — so the gestures arrive in the
// product's own listener order. Failure scenario 1: click, Esc, W used to
// leave the bed suspended for the session. Failure scenario 2: an Esc-first
// gesture used to play the bed while the pause episode was open.
const makeSeamEnv = () => {
  const window = makeSurface();
  window.Event = class SeamEvent { constructor(type) { this.type = type; } };
  const document = makeSurface();
  document.visibilityState = "visible";
  const canvas = makeSurface();
  return { window, document, canvas };
};
{
  const env = makeSeamEnv();
  const { factory } = makeFactory();
  createWalkControls(env);
  const audio = createAudio({ contextFactory: factory, window: env.window, document: env.document, random: lcgRng(17) });
  env.window.addEventListener(PAUSE_EVENT, () => audio.pause());
  env.window.addEventListener(RESUME_EVENT, () => audio.resume());
  let resumeSeen = 0;
  env.window.addEventListener(RESUME_EVENT, () => { resumeSeen += 1; });
  // The first gesture starts the bed (pointerdown, as the proof sends it).
  env.window.dispatchEvent({ type: "pointerdown" });
  const startedRunning = audio.mode === "running";
  // Esc: the pause episode opens and the bed suspends.
  env.window.dispatchEvent({ type: "keydown", code: "Escape" });
  const escSuspended = audio.mode === "suspended";
  // W: the walk resume closes the episode — the seam must lift the bed.
  env.window.dispatchEvent({ type: "keydown", code: "KeyW" });
  const resumedRunning = audio.mode === "running";
  // Idempotent: a gesture with no open episode emits no second resume.
  env.canvas.dispatchEvent({ type: "mousedown", button: 0, clientX: 5, clientY: 5 });
  check("the bed restarts when the walk closes the pause episode (click, Esc, W)",
    startedRunning && escSuspended && resumedRunning && resumeSeen === 1,
    `started=${startedRunning} esc=${escSuspended} resumed=${resumedRunning} resumeEvents=${resumeSeen}`);
}
{
  const env = makeSeamEnv();
  const { made, factory } = makeFactory();
  // Controls registers its keydown listener before audio does (scene.js
  // order): Esc pauses BEFORE the context exists, then audio's own
  // keydown listener builds the bed — it must stay suspended.
  createWalkControls(env);
  const audio = createAudio({ contextFactory: factory, window: env.window, document: env.document, random: lcgRng(23) });
  env.window.addEventListener(PAUSE_EVENT, () => audio.pause());
  env.window.addEventListener(RESUME_EVENT, () => audio.resume());
  env.window.dispatchEvent({ type: "keydown", code: "Escape" });
  const builtSuspended = made.length === 1 && audio.mode === "suspended";
  // The walk resume lifts the bed once the episode closes.
  env.window.dispatchEvent({ type: "keydown", code: "KeyW" });
  check("an Esc-first gesture builds the bed suspended, never running",
    builtSuspended && audio.mode === "running",
    `builtSuspended=${builtSuspended} afterWalk=${audio.mode} contexts=${made.length}`);
}

if (failed) console.error(`${failed} check(s) failed`);
else console.log("audio.test.mjs: all checks passed");
process.exitCode = failed ? 1 : 0;
