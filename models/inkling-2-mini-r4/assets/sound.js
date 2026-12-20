// Stillwater sound — the code-made wind bed and the quiet dawn birds.
//
// The module builds the audio graph lazily: no AudioContext, gain node
// or oscillator is created before the first user action (a #walk click
// or a first key press), which is when the caller calls ensureStarted().
//
// The chain is one master gain fed by the persisted volume setting (0..1,
// owned by the shell settings), with two group gains below the master —
// wind at the token level and birds at the token level. Both cues are
// made in code: the wind bed is a generated noise buffer through a
// low-pass filter, and the birds are oscillator partials pulsed by a
// chirp envelope. Neither cue ships an audio file.
//
// No timers are used: the bed loops on the source, the chirp envelope
// is driven by an LFO oscillator, and the time of day drives the bird
// group gain directly — the birds sound only while t < the dawn-bird
// cutoff token. The master level token (0.75) is deliberately unused:
// the shell volume setting is the single sound control.

import { tokens } from "./tokens.js";

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

export function createSound(window, options = {}) {
  const settings = options.settings ?? {};
  let ctx = null;
  let master = null;
  let windGain = null;
  let birdsGain = null;
  let started = false;
  let time = 0;

  // The birds sound only while the time of day is before the dawn-bird
  // cutoff — at the cutoff (and by noon onwards) the bird group is 0.
  function birdLevel() {
    return time < tokens.soundLevels.dawnBirdCutoff ? tokens.soundLevels.birds : 0;
  }

  function ensureStarted() {
    if (started) return true;
    started = true;
    const Ctor =
      typeof window.AudioContext === "function" ? window.AudioContext
        : typeof window.webkitAudioContext === "function" ? window.webkitAudioContext
          : null;
    if (!Ctor) return false;

    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = clamp01(settings.volume);
    master.connect(ctx.destination);

    // Wind — a looped generated noise buffer through a low-pass filter.
    windGain = ctx.createGain();
    windGain.gain.value = tokens.soundLevels.wind;
    windGain.connect(master);
    const length = Math.max(1, Math.round(ctx.sampleRate * tokens.sound.windBufferSeconds));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = tokens.sound.windFilterHz;
    filter.Q.value = tokens.sound.windFilterQ;
    src.connect(filter);
    filter.connect(windGain);
    src.start();

    // Birds — oscillator partials pulsed by a chirp envelope (an LFO
    // driving the envelope peak), at the birds group level.
    birdsGain = ctx.createGain();
    birdsGain.gain.value = birdLevel();
    birdsGain.connect(master);
    const envelope = ctx.createGain();
    envelope.gain.value = tokens.sound.envelopePeak;
    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = tokens.sound.chirpRateHz;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = tokens.sound.chirpDepth;
    lfo.connect(lfoDepth);
    lfoDepth.connect(envelope.gain);
    lfo.start();
    for (const ratio of tokens.sound.birdHarmonics) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = tokens.sound.birdPitchHz * ratio;
      osc.connect(envelope);
      osc.start();
    }
    envelope.connect(birdsGain);
    return true;
  }

  function setTime(t) {
    const v = Number(t);
    time = Number.isFinite(v) ? Math.min(Math.max(v, 0), 1) : time;
    if (birdsGain) birdsGain.gain.value = birdLevel();
    return time;
  }

  function setVolume(v) {
    const volume = clamp01(v);
    if (master) master.gain.value = volume;
    return volume;
  }

  return { ensureStarted, setTime, setVolume, isStarted: () => started };
}

export default { createSound };
