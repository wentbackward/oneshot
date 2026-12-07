// asteroids/sound.js — procedural Web Audio sound effects (PRD §5).
//
// Pure ESM module with no browser APIs at import time — the product injects (or
// lazily creates) the AudioContext, so the module is hermetically testable in
// node. No audio files, no remote URLs: every clip is synthesized procedurally
// at play time.
//
// Contract (locked by tests/asteroids-sound.test.mjs):
//   - SOUND_EVENTS — every event the product can speak: shoot, explosion
//     (impact), hit (ship hit), wave and game-over;
//   - CLIPS — the named shape per event: an oscillator beep (square/triangle/
//     sawtooth with a from→to sweep) or a noise burst (explosion/hit);
//   - DEFAULT_SOUND_SETTINGS — the documented defaults (sound on, volume 0.7);
//   - sanitizeSoundSettings(raw) — normalise any value into a complete, in-range
//     { sound, volume } object (unknown keys dropped, wrong types fall back,
//     volume clamped to [0, 1]);
//   - MAX_SAMPLE_RATE — the noise buffer's sampleRate is clamped to this
//     (a garbage/hostile rate never drives a multi-hundred-million-frame
//     buffer; a non-finite or non-positive rate falls back to FALLBACK_SAMPLE_RATE
//     (44100, the default audio rate));
//   - playSound(ctx, event, settings) — builds and starts the clip through the
//     injected context; returns true when the clip was started, false when the
//     sound is off or silent, the event is unknown, the context is missing or
//     unusable. Never throws — a missing or throwing context is swallowed;
//   - createAudio({ factory, settings }) — the lazy-creation seam the game loop
//     will use: the factory is called lazily on the first play() and never at
//     import time; its truthy result is cached permanently — a successful or
//     broken context alike. A throwing or falsy-returning factory is re-tried
//     on each play() after the failure, and a missing factory is swallowed
//     just like a missing context. Returns { play(event, overrideSettings?) }:
//     play() runs the clip through the cached context with the per-play
//     override settings when given, or the constructor settings when the
//     override is null/omitted.

// --- named-constant block (PRD §Tuning) ---

// Clamp for the noise buffer's sampleRate: a garbage/hostile context can lie
// about its rate (e.g. 1e9), and an unguarded `rate` drives a multi-hundred-
// million-frame buffer plus a fill loop. 192000 is the top rate any real
// AudioContext reports.
export const MAX_SAMPLE_RATE = 192000;

// Envelope shape: the floor the two exponential ramps never cross — exponential
// ramps require a positive value, so the clip fades to this silent-but-valid
// floor instead of zero — and the attack ramp time (short enough to read as
// instant at clip start).
export const ENVELOPE_FLOOR = 0.0001;
export const ATTACK_SECONDS = 0.02;

// The sampleRate used when a context reports a missing/garbage rate: the
// default audio rate honest browsers report.
export const FALLBACK_SAMPLE_RATE = 44100;

export const SOUND_EVENTS = Object.freeze(["shoot", "explosion", "hit", "wave", "game-over"]);

export const CLIPS = Object.freeze({
  // "shoot" — a short square blip: a quick laser shot.
  shoot: Object.freeze({ type: "osc", wave: "square", from: 620, to: 180, peak: 0.18, dur: 0.10, sweep: 0.07 }),
  // "explosion" — a noise burst with a fast attack/decay (a hazard impact).
  explosion: Object.freeze({ type: "noise", peak: 0.26, dur: 0.30 }),
  // "hit" — a noise burst, slightly louder and longer (the ship takes damage).
  hit: Object.freeze({ type: "noise", peak: 0.30, dur: 0.26 }),
  // "wave" — a triangle rise announcing the next wave.
  wave: Object.freeze({ type: "osc", wave: "triangle", from: 300, to: 700, peak: 0.16, dur: 0.18, sweep: 0.12 }),
  // "game-over" — a sawtooth fall, the end of the run.
  "game-over": Object.freeze({ type: "osc", wave: "sawtooth", from: 440, to: 70, peak: 0.22, dur: 0.60, sweep: 0.45 }),
});

export const DEFAULT_SOUND_SETTINGS = Object.freeze({
  sound: true,
  volume: 0.7,
});

// Normalise any raw value into a complete, in-range settings object.
export function sanitizeSoundSettings(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const volume = typeof src.volume === "number" && Number.isFinite(src.volume)
    ? Math.min(1, Math.max(0, src.volume))
    : DEFAULT_SOUND_SETTINGS.volume;
  return {
    sound: typeof src.sound === "boolean" ? src.sound : DEFAULT_SOUND_SETTINGS.sound,
    volume,
  };
}

// Build and start one clip through `ctx`. Returns true when the clip started.
// Never throws: every failure path — missing/partial/throwing context, unknown
// event, disabled sound — returns false instead.
export function playSound(ctx, event, settings) {
  // Everything above the context build — settings normalisation and the
  // own-property clip lookup — lives inside the try so that any hostile
  // value (a settings proxy whose get traps throw, an event whose toString
  // throws during ToPropertyKey coercion) is swallowed, never propagated.
  try {
    const s = sanitizeSoundSettings(settings);
    if (!s.sound) return false;
    if (s.volume <= 0) return false;
    // Own-property lookup: an unknown event name that matches an Object.prototype
    // key ("constructor", "toString", "__proto__", ...) must be rejected, never
    // resolved as a truthy "clip" through the prototype chain.
    const clip = Object.hasOwn(CLIPS, event) ? CLIPS[event] : undefined;
    if (!clip) return false;
    if (!ctx) return false;

    const t = typeof ctx.currentTime === "number" && Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0;
    const gain = ctx.createGain();
    if (!gain || !gain.gain) return false;
    const g = gain.gain;
    if (typeof g.setValueAtTime !== "function" || typeof g.exponentialRampToValueAtTime !== "function") return false;
    // Wire the destination BEFORE anything is built/started: a hostile gain
    // whose connect() throws must yield false with no source ever started,
    // matching the documented "returns true when the clip was started".
    if (ctx.destination !== undefined) gain.connect(ctx.destination);
    g.setValueAtTime(ENVELOPE_FLOOR, t);
    g.exponentialRampToValueAtTime(clip.peak * s.volume, t + ATTACK_SECONDS);
    g.exponentialRampToValueAtTime(ENVELOPE_FLOOR, t + clip.dur);
    if (clip.type === "osc") {
      const osc = ctx.createOscillator();
      if (!osc) return false;
      osc.type = clip.wave;
      if (osc.frequency && typeof osc.frequency.setValueAtTime === "function" && typeof osc.frequency.exponentialRampToValueAtTime === "function") {
        osc.frequency.setValueAtTime(clip.from, t);
        osc.frequency.exponentialRampToValueAtTime(clip.to, t + clip.sweep);
      }
      osc.connect(gain);
      osc.start(t);
      osc.stop(t + clip.dur);
    } else {
      // noise burst: white noise into the gain envelope
      // A non-number/NaN/Infinity/non-positive rate falls back to the default;
      // the rest is clamped to MAX_SAMPLE_RATE so a hostile rate never drives a
      // multi-hundred-million-frame buffer (the review's garbage-context case).
      const rawRate = typeof ctx.sampleRate === "number" && Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0 ? ctx.sampleRate : FALLBACK_SAMPLE_RATE;
      const rate = Math.min(rawRate, MAX_SAMPLE_RATE);
      const length = Math.max(1, Math.floor(clip.dur * rate));
      const buffer = ctx.createBuffer(1, length, rate);
      if (!buffer || typeof buffer.getChannelData !== "function") return false;
      const data = buffer.getChannelData(0);
      if (!data) return false;
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      if (!src) return false;
      src.buffer = buffer;
      src.connect(gain);
      src.start(t);
      src.stop(t + clip.dur);
    }
    return true;
  } catch {
    return false;
  }
}

// The lazy-creation seam: build and cache the AudioContext on the first
// play(), never at construction time. The factory's truthy result is cached
// permanently (a successful or broken context alike); a throwing or
// falsy-returning factory is re-tried on each subsequent play(). Failures are
// swallowed by playSound's contract.
export function createAudio({ factory, settings } = {}) {
  let ctx = null;
  function getContext() {
    if (ctx) return ctx;
    if (typeof factory !== "function") return null;
    try {
      ctx = factory() ?? null;
    } catch {
      return null;
    }
    return ctx;
  }
  return {
    play(event, overrideSettings = null) {
      const c = getContext();
      if (!c) return false;
      return playSound(c, event, overrideSettings ?? settings);
    },
  };
}
