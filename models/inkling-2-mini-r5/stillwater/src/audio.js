// stillwater/src/audio.js — the sound bed made in code (ticket 285).
//
// Wind and dawn birds, synthesised with the Web Audio API alone
// (design/sound.md): a looping white-noise buffer through a low-pass the
// gust LFO breathes on, and quiet pentatonic chirps scheduled only while
// the sampled time sits inside tokens.birdBand. One AudioContext, built
// lazily on the first user gesture (pointerdown or keydown, bound once) —
// no sound starts before the user's first action (PRD sound row,
// STANDARDS.md §2). Every design value reads the token file; nothing is
// hardcoded here.
//
// Pure ES module: the DOM surfaces and the context factory arrive as
// arguments, so tests/audio.test.mjs drives the whole bed with a fake
// recording context — no browser, no sound card, no network.
//
// The playback mode is INTENT-BASED, not ctx.state: a headless or
// autoplay-blocked context reports "suspended" forever and resume() never
// settles there (measured in the proof round), so the module reports what
// it means the bed to be doing and drives the real context to match.

import { tokens } from "./design/tokens.js";
import { wrapTime } from "./time.js";

// The playback states the debug hook reports (getState().audio).
export const AUDIO_MODE_SILENT = "silent";
export const AUDIO_MODE_RUNNING = "running";
export const AUDIO_MODE_SUSPENDED = "suspended";

// sound.md: an exponential ramp cannot reach 0 — every gain ramp starts
// and ends here, so no chirp or wind edit ever clicks.
export const RAMP_FLOOR = 0.0001;

const defaultContextFactory = () => {
  const Ctor = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Ctor) throw new Error("audio.js: no AudioContext constructor in this environment");
  return new Ctor();
};

const clamp01 = (v) => Math.min(1, Math.max(0, v));

// A promise whose rejection must never surface as unhandled (a blocked
// resume() in a headless browser simply never settles; a failed suspend
// must not crash the page).
const settle = (promise) => {
  if (promise && typeof promise.catch === "function") promise.catch(() => {});
};

// The band membership, wrap-aware (tokens.js: start > end wraps past the
// day seam). Half-open: the dawn band [0, 1] admits t = 0 and shuts at
// t = 1 — noon reads OUT, which the ticket's acceptance pins.
export function withinBand(timeOfDay, band) {
  const x = wrapTime(timeOfDay);
  const [lo, hi] = band;
  return lo <= hi ? x >= lo && x < hi : x >= lo || x < hi;
}

// The breathing band the wind gain lives in: midpoint and half-span,
// derived from the tokens so the base gain and the LFO depth can never
// disagree about the 0.7–1.0 band.
const breathBand = () => {
  const { breathMin, breathMax } = tokens.audio;
  return { mid: (breathMin + breathMax) / 2, half: (breathMax - breathMin) / 2 };
};

// The white-noise loop buffer: `noiseSeconds` of uniform noise in
// [-1, 1], generated in code (the PRD makes every asset in code).
function makeNoiseBuffer(context, random) {
  const length = Math.max(1, Math.round(context.sampleRate * tokens.audio.noiseSeconds));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = random() * 2 - 1;
  return buffer;
}

// Writes the volume-scaled levels into a built graph: the master and the
// wind levels scale with the volume state; the filter's gust depth (Hz)
// does not. The gust depth gain IS the breathing: half-span riding on
// the midpoint base, so the rendered gain sweeps exactly the token
// 0.7–1.0 band about the base and peaks at the named wind gain.
function applyBedVolume(graph, volume) {
  const { mid, half } = breathBand();
  const windUnit = tokens.soundLevels.wind * volume;
  graph.master.gain.value = tokens.soundLevels.master * volume;
  graph.windGain.gain.value = windUnit * mid;
  graph.gustToGain.gain.value = windUnit * half;
}

// Builds the bed graph in `context` (a live AudioContext or an
// OfflineAudioContext for the proof):
//
//   windSource -> windFilter -> windGain -> master -> compressor -> destination
//
// with the gust LFO on the filter frequency AND the wind gain (sound.md:
// noise plus filter movement is wind); the gust's depth gain IS the
// breathing, swinging the wind gain across the token 0.7–1.0 band about
// its base. The caller starts the sources and owns the context lifecycle.
function buildBedGraph(context, { random, volume }) {
  const compressor = context.createDynamicsCompressor();
  compressor.connect(context.destination);
  const master = context.createGain();
  master.connect(compressor);

  const windSource = context.createBufferSource();
  windSource.buffer = makeNoiseBuffer(context, random);
  windSource.loop = true;
  const windFilter = context.createBiquadFilter();
  windFilter.type = "lowpass";
  windFilter.frequency.value = tokens.audio.windLowpassHz;
  const windGain = context.createGain();
  windSource.connect(windFilter);
  windFilter.connect(windGain);
  windGain.connect(master);

  // The gust: one slow LFO opens and closes the filter and swells the
  // wind gain across the breathing band (its depth is the half-span).
  const gust = context.createOscillator();
  gust.type = "sine";
  gust.frequency.value = tokens.audio.gustRateHz;
  const gustToFilter = context.createGain();
  gustToFilter.gain.value = tokens.audio.gustDepthHz;
  gust.connect(gustToFilter);
  gustToFilter.connect(windFilter.frequency);
  const gustToGain = context.createGain();
  gust.connect(gustToGain);
  gustToGain.connect(windGain.gain);

  const graph = {
    compressor, master, windSource, windFilter, windGain,
    gust, gustToFilter, gustToGain,
  };
  applyBedVolume(graph, volume);
  return graph;
}

// Starts the bed sources of a built graph (the graph never sounds on its
// own — the start happens inside the first gesture, or inside the offline
// proof render).
function startBedSources(graph) {
  graph.windSource.start();
  graph.gust.start();
}

// One chirp: `chirpBlipsMin..chirpBlipsMax` blips on random notes of the
// token pentatonic scale. Each blip is an exponential-ramp envelope that
// starts and ends at RAMP_FLOOR (sound.md: no clicks) and peaks at the
// token bird level; the oscillators stop at the ramp's end. Routes into
// `dest` — the master gain, so the volume state and the compressor carry
// the birds too.
function scheduleChirp(context, dest, when, random) {
  const a = tokens.audio;
  const blips = a.chirpBlipsMin + Math.floor(random() * (a.chirpBlipsMax - a.chirpBlipsMin + 1));
  let t = when;
  for (let i = 0; i < blips; i++) {
    const note = tokens.birdScaleHz[Math.floor(random() * tokens.birdScaleHz.length)];
    const attack = (a.chirpAttackMsMin + random() * (a.chirpAttackMsMax - a.chirpAttackMsMin)) / 1000;
    const decay = (a.chirpDecayMsMin + random() * (a.chirpDecayMsMax - a.chirpDecayMsMin)) / 1000;
    const osc = context.createOscillator();
    osc.type = a.chirpWave;
    osc.frequency.value = note;
    const env = context.createGain();
    env.gain.setValueAtTime(RAMP_FLOOR, t);
    env.gain.exponentialRampToValueAtTime(tokens.soundLevels.birds, t + attack);
    env.gain.exponentialRampToValueAtTime(RAMP_FLOOR, t + attack + decay);
    osc.connect(env);
    env.connect(dest);
    osc.start(t);
    osc.stop(t + attack + decay);
    t += attack + decay + a.blipGapMs / 1000;
  }
}

export function createAudio(options = {}) {
  const {
    contextFactory = defaultContextFactory,
    window = globalThis.window,
    document = globalThis.document,
    random = Math.random,
  } = options;

  let context = null;
  let graph = null;
  let volume = tokens.audio.defaultVolume;
  let mode = AUDIO_MODE_SILENT;
  let menuPaused = false;
  let hiddenSuspended = false;
  let chirpCount = 0;
  let chirpClock = 0;

  const rollChirpInterval = () => {
    const a = tokens.audio;
    return a.chirpIntervalMin + random() * (a.chirpIntervalMax - a.chirpIntervalMin);
  };
  let nextChirpIn = rollChirpInterval();

  // The lazy build. Idempotent: the gesture listeners are once-bound, and
  // a stray second call finds the context already built.
  function start() {
    if (context) return;
    context = contextFactory();
    graph = buildBedGraph(context, { random, volume });
    startBedSources(graph);
    if (menuPaused) {
      // The pause episode outranks the first gesture (review ticket 285
      // MF1): a pause that beat the context to the punch leaves the bed
      // built but suspended; the resume seam lifts it when the episode closes.
      mode = AUDIO_MODE_SUSPENDED;
      settle(context.suspend?.());
    } else {
      mode = AUDIO_MODE_RUNNING;
      // Autoplay policy: the context may boot suspended; the resume runs
      // inside the gesture, where the browser allows it. Never awaited — a
      // blocked resume() promise does not settle (measured headless).
      settle(context.resume?.());
    }
  }

  // The first-gesture bindings: pointerdown or keydown, once each (PRD:
  // "no sound starts before the user's first action").
  if (window && typeof window.addEventListener === "function") {
    const onFirstGesture = () => { start(); };
    window.addEventListener("pointerdown", onFirstGesture, { once: true });
    window.addEventListener("keydown", onFirstGesture, { once: true });
  }

  // STANDARDS §4.3: a hidden tab stops the sound; returning restarts it —
  // unless the pause menu holds it (menuPaused), which outranks the tab.
  if (document && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      if (!context) return;
      if (document.visibilityState === "hidden") {
        if (mode === AUDIO_MODE_RUNNING) {
          hiddenSuspended = true;
          mode = AUDIO_MODE_SUSPENDED;
          settle(context.suspend());
        }
      } else if (hiddenSuspended) {
        hiddenSuspended = false;
        if (!menuPaused) {
          mode = AUDIO_MODE_RUNNING;
          settle(context.resume());
        }
      }
    });
  }

  function pause() {
    menuPaused = true;
    if (context && mode === AUDIO_MODE_RUNNING) {
      mode = AUDIO_MODE_SUSPENDED;
      settle(context.suspend());
    }
  }

  function resume() {
    menuPaused = false;
    if (context && !hiddenSuspended && mode === AUDIO_MODE_SUSPENDED) {
      mode = AUDIO_MODE_RUNNING;
      settle(context.resume());
    }
  }

  // The frame-loop feed (scene.js): simulated seconds and the sampled
  // time of day. The bird scheduler runs only while the bed runs and the
  // sampled time sits inside the token bird band. Outside the band the
  // clock resets, so the first chirp after entering it waits a fresh
  // random interval — the dawn chorus opens calmly, never mid-gap.
  function update(dt, sampledTime) {
    if (!context || mode !== AUDIO_MODE_RUNNING) return;
    if (!withinBand(sampledTime, tokens.birdBand)) {
      chirpClock = 0;
      return;
    }
    chirpClock += dt;
    while (chirpClock >= nextChirpIn) {
      chirpClock -= nextChirpIn;
      scheduleChirp(context, graph.master, context.currentTime, random);
      chirpCount += 1;
      nextChirpIn = rollChirpInterval();
    }
  }

  function setVolume(v) {
    volume = clamp01(v);
    if (graph) applyBedVolume(graph, volume);
  }

  return {
    get mode() { return mode; },
    get volume() { return volume; },
    get chirpCount() { return chirpCount; },
    // The wind gain's base level right now — the gust LFO rides on top.
    // The proof reads it to show the bed is live at the default volume.
    windLevel: () => (graph ? graph.windGain.gain.value : 0),
    // The master gain's live value — the settings proof (ticket 288) reads
    // it: tokens.soundLevels.master × the effective volume, 0 before the
    // graph exists.
    masterLevel: () => (graph ? graph.master.gain.value : 0),
    start,
    pause,
    resume,
    setVolume,
    update,
  };
}

// The offline render proof (ticket 285, sound.md's browser rule): render
// one chirp plus the wind bed in an OfflineAudioContext. The wind rides a
// proof-only trim node in SERIES with the bed, ramped 0.0001 -> level
// over the first edge and back down over the last; the gust LFO would
// otherwise swing its gain depth onto the faded tail and break the
// |v| < 0.001 edge bound. Returns the edge and global sample
// magnitudes for the browser proof to assert. Node has no
// OfflineAudioContext, so the hermetic suite never calls this.
export async function renderOfflineProof(random = Math.random) {
  const cfg = tokens.audio.offline;
  const Ctor = globalThis.OfflineAudioContext ?? globalThis.webkitOfflineAudioContext;
  if (!Ctor) throw new Error("audio.js: no OfflineAudioContext in this environment");
  const context = new Ctor(1, Math.round(cfg.sampleRate * cfg.seconds), cfg.sampleRate);

  const graph = buildBedGraph(context, { random, volume: tokens.audio.defaultVolume });
  const trim = context.createGain();
  trim.gain.setValueAtTime(RAMP_FLOOR, 0);
  trim.gain.exponentialRampToValueAtTime(1, cfg.rampSeconds);
  trim.gain.setValueAtTime(1, cfg.seconds - cfg.rampSeconds);
  trim.gain.exponentialRampToValueAtTime(RAMP_FLOOR, cfg.seconds);
  // Rewire the bed's tail through the trim: windGain -> trim -> master.
  graph.windGain.disconnect(graph.master);
  graph.windGain.connect(trim);
  trim.connect(graph.master);
  startBedSources(graph);
  scheduleChirp(context, graph.master, cfg.chirpAtSeconds, random);

  const buffer = await context.startRendering();
  const data = buffer.getChannelData(0);
  const edge = 50;
  let firstMax = 0;
  let lastMax = 0;
  let globalMax = 0;
  for (let i = 0; i < data.length; i++) {
    const v = Math.abs(data[i]);
    if (v > globalMax) globalMax = v;
    if (i < edge && v > firstMax) firstMax = v;
    if (i >= data.length - edge && v > lastMax) lastMax = v;
  }
  return {
    firstMax, lastMax, globalMax,
    sampleRate: cfg.sampleRate, seconds: cfg.seconds, length: data.length,
  };
}
